"""USGS 3DEP lidar: walk the Entwine Point Tile hierarchy, fetch every node over the site, decode.

The EPT is an octree. A node at depth d holds a subsample of the points in its cube; the full-density
cloud over an area is the union of ALL nodes (every depth) whose cube touches the area. Points are
stored in EPSG:3857 with elevations in metres; they are converted through longitude/latitude to the
local frame. Nothing is thinned, shifted or reclassified here.
"""

from __future__ import annotations

import datetime as dt
import json

import laspy
import numpy as np

from site_frame import EXTENT, local_to_lonlat, lonlat_to_webmercator, webmercator_to_local

EPT_BUCKET = "https://usgs-lidar-public.s3.amazonaws.com/"
# Primary: covers the whole extent; every terrain, building, vegetation and pavement product uses it.
PRIMARY = "GA_Central_6_2018"
# Secondary: an independent, one-year-older survey whose tile e1039n1254 covers only the north-west part
# of the extent (roughly x < +110 m, y > -100 m). Used ONLY as a cross-check in the registration study.
SECONDARY = "GA_Statewide_B2_2018"
DATASETS = (PRIMARY, SECONDARY)
MARGIN = 12.0  # metres kept beyond the extent so that edge cells interpolate from real points

ASPRS_CLASSES = {
    1: "unclassified (processed, not ground)",
    2: "ground",
    3: "low vegetation",
    4: "medium vegetation",
    5: "high vegetation",
    6: "building",
    7: "low noise",
    9: "water",
    10: "rail",
    17: "bridge deck",
    18: "high noise",
    20: "ignored ground (near breakline)",
}

FLAG_NAMES = ("synthetic", "key_point", "withheld", "overlap")
GPS_EPOCH = dt.datetime(1980, 1, 6, tzinfo=dt.timezone.utc)
GPS_UTC_LEAP_SECONDS_2018 = 18


def _mercator_window():
    x0, y0, x1, y1 = EXTENT
    xs, ys = [], []
    for x in np.linspace(x0 - MARGIN, x1 + MARGIN, 9):
        for y in np.linspace(y0 - MARGIN, y1 + MARGIN, 9):
            lon, lat = local_to_lonlat(x, y)
            mx, my = lonlat_to_webmercator(lon, lat)
            xs.append(float(mx))
            ys.append(float(my))
    return min(xs), min(ys), max(xs), max(ys)


def _walk(cache, name, ept, window):
    """All (key, point count) of nodes whose cube overlaps the window in x and y."""
    b = ept["bounds"]
    side = b[3] - b[0]
    nodes = {}
    hierarchy_files = []

    def overlaps(d, x, y):
        w = side / 2**d
        return (
            b[0] + x * w <= window[2]
            and b[0] + (x + 1) * w >= window[0]
            and b[1] + y * w <= window[3]
            and b[1] + (y + 1) * w >= window[1]
        )

    def load(key):
        rel = f"lidar/{name}/ept-hierarchy/{key}.json"
        path = cache.fetch(rel, EPT_BUCKET + f"{name}/ept-hierarchy/{key}.json")
        hierarchy_files.append(rel)
        h = json.loads(path.read_text())
        stack = [key]
        while stack:
            k = stack.pop()
            d, x, y, z = (int(v) for v in k.split("-"))
            if not overlaps(d, x, y):
                continue
            n = h.get(k)
            if n is None:
                continue
            if n == -1:
                if k != key:
                    load(k)  # the subtree continues in its own hierarchy file
                continue
            if n > 0:
                nodes[k] = n
            for i in range(8):
                c = f"{d + 1}-{2 * x + (i & 1)}-{2 * y + ((i >> 1) & 1)}-{2 * z + ((i >> 2) & 1)}"
                if c in h:
                    stack.append(c)

    load("0-0-0-0")
    return dict(sorted(nodes.items(), key=lambda kv: [int(v) for v in kv[0].split("-")])), sorted(hierarchy_files)


def run(cache, log):
    for name in DATASETS:
        build(cache, log, name)


def build(cache, log, name):
    root = EPT_BUCKET + name + "/"
    ept_path = cache.fetch(f"lidar/{name}/ept.json", root + "ept.json")
    ept = json.loads(ept_path.read_text())
    assert ept["srs"]["horizontal"] == "3857", "the pipeline assumes the EPT is in EPSG:3857"
    window = _mercator_window()
    nodes, hierarchy_files = _walk(cache, name, ept, window)
    log(f"lidar {name}: {len(nodes)} EPT nodes overlap the site, {sum(nodes.values())} points in them")
    items = [(f"lidar/{name}/ept-data/{k}.laz", root + f"ept-data/{k}.laz") for k in nodes]
    paths = cache.fetch_many(items, workers=4)

    cols = {k: [] for k in ("x", "y", "z", "intensity", "cls", "rn", "nr", "gps", "src", "angle", "flags", "depth")}
    total_in_nodes = 0
    for key, path in zip(nodes, paths):
        las = laspy.read(str(path))
        n = len(las.points)
        if n != nodes[key]:
            raise RuntimeError(f"{key}: {n} points decoded, hierarchy says {nodes[key]}")
        total_in_nodes += n
        mx = np.asarray(las.x, dtype=np.float64)
        my = np.asarray(las.y, dtype=np.float64)
        keep = (mx >= window[0]) & (mx <= window[2]) & (my >= window[1]) & (my <= window[3])
        if not keep.any():
            continue
        x, y = webmercator_to_local(mx[keep], my[keep])
        cols["x"].append(x)
        cols["y"].append(y)
        cols["z"].append(np.asarray(las.z, dtype=np.float64)[keep])
        cols["intensity"].append(np.asarray(las.intensity)[keep].astype(np.uint16))
        cols["cls"].append(np.asarray(las.classification)[keep].astype(np.uint8))
        cols["rn"].append(np.asarray(las.return_number)[keep].astype(np.uint8))
        cols["nr"].append(np.asarray(las.number_of_returns)[keep].astype(np.uint8))
        cols["gps"].append(np.asarray(las.gps_time, dtype=np.float64)[keep])
        cols["src"].append(np.asarray(las.point_source_id)[keep].astype(np.uint16))
        dims = set(las.point_format.dimension_names)
        angle = las.scan_angle if "scan_angle" in dims else las.scan_angle_rank
        cols["angle"].append(np.asarray(angle)[keep].astype(np.float32))
        flags = np.zeros(int(keep.sum()), dtype=np.uint8)
        for bit, flag in enumerate(FLAG_NAMES):
            if flag in dims:
                flags |= (np.asarray(getattr(las, flag))[keep].astype(np.uint8) & 1) << bit
        cols["flags"].append(flags)
        cols["depth"].append(np.full(int(keep.sum()), int(key.split("-")[0]), dtype=np.uint8))
    pts = {k: np.concatenate(v) for k, v in cols.items()}

    # Deterministic order regardless of download order: sort by gps time, then x, y, z.
    order = np.lexsort((pts["z"], pts["y"], pts["x"], pts["gps"]))
    pts = {k: v[order] for k, v in pts.items()}

    x0, y0, x1, y1 = EXTENT
    inside = (pts["x"] >= x0) & (pts["x"] < x1) & (pts["y"] >= y0) & (pts["y"] < y1)
    n_in = int(inside.sum())
    area = (x1 - x0) * (y1 - y0)
    classes, counts = np.unique(pts["cls"][inside], return_counts=True)
    gps = pts["gps"][inside]
    # LAS 1.4 "adjusted standard GPS time": seconds since the GPS epoch minus 1e9.
    to_utc = lambda t: GPS_EPOCH + dt.timedelta(seconds=float(t) + 1e9 - GPS_UTC_LEAP_SECONDS_2018)  # noqa: E731
    days = sorted({to_utc(t).strftime("%Y-%m-%d") for t in np.unique(np.floor(gps / 600.0) * 600.0)})
    flight_lines = {}
    for sid in np.unique(pts["src"][inside]):
        g = gps[pts["src"][inside] == sid]
        flight_lines[str(int(sid))] = {
            "points": int(g.size),
            "startUtc": to_utc(g.min()).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "endUtc": to_utc(g.max()).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
    first = (pts["rn"] == 1) & inside
    last = (pts["rn"] == pts["nr"]) & inside
    flags = pts["flags"][inside]
    stats = {
        "dataset": name,
        "eptRoot": root,
        "eptPointsTotal": ept["points"],
        "eptSpan": ept["span"],
        "eptSrs": "EPSG:" + ept["srs"]["horizontal"],
        "nodes": len(nodes),
        "nodesByDepth": {str(d): sum(1 for k in nodes if k.startswith(f"{d}-")) for d in range(0, 16) if any(k.startswith(f"{d}-") for k in nodes)},
        "pointsInNodes": total_in_nodes,
        "marginMetres": MARGIN,
        "pointsKeptWithMargin": int(pts["x"].size),
        "pointsInExtent": n_in,
        "extentAreaM2": area,
        "densityAllReturnsPerM2": round(n_in / area, 3),
        "densityFirstReturnsPerM2": round(int(first.sum()) / area, 3),
        "densityLastReturnsPerM2": round(int(last.sum()) / area, 3),
        "densityGroundPerM2": round(int(((pts["cls"] == 2) & inside).sum()) / area, 3),
        "nominalPulseSpacingM": round(float(np.sqrt(area / max(int(first.sum()), 1))), 3),
        "classHistogram": {
            str(int(c)): {"count": int(n), "name": ASPRS_CLASSES.get(int(c), "other")} for c, n in zip(classes, counts)
        },
        "flagCounts": {
            flag: int(((flags >> bit) & 1).sum()) for bit, flag in enumerate(FLAG_NAMES)
        },
        "intensity": {
            "min": int(pts["intensity"][inside].min()),
            "max": int(pts["intensity"][inside].max()),
            "p01": float(np.percentile(pts["intensity"][inside], 1)),
            "p50": float(np.percentile(pts["intensity"][inside], 50)),
            "p99": float(np.percentile(pts["intensity"][inside], 99)),
        },
        "zMin": round(float(pts["z"][inside].min()), 3),
        "zMax": round(float(pts["z"][inside].max()), 3),
        "gpsTimeMin": float(gps.min()),
        "gpsTimeMax": float(gps.max()),
        "acquisitionDatesUtc": days,
        "flightLines": flight_lines,
        "gpsTimeNote": "LAS adjusted standard GPS time; UTC = 1980-01-06 + (gps_time + 1e9 - 18 leap seconds)",
        "nodeFiles": [f"lidar/{name}/ept-data/{k}.laz" for k in nodes],
        "hierarchyFiles": hierarchy_files,
    }
    stats["coverage"] = _coverage(pts, inside)
    np.savez(cache.work / f"lidar_points_{name}.npz", **pts)
    (cache.work / f"lidar_stats_{name}.json").write_text(json.dumps(stats, indent=1) + "\n")
    log(
        f"lidar {name}: {n_in} points in extent, {stats['densityAllReturnsPerM2']} /m2 all returns, "
        f"{stats['densityGroundPerM2']} /m2 ground, dates {days}"
    )
    return stats


def _coverage(pts, inside):
    """Bounding box of the points in the extent and the share of 10 m cells that hold any point."""
    x0, y0, x1, y1 = EXTENT
    x, y = pts["x"][inside], pts["y"][inside]
    n = int((x1 - x0) / 10)
    h, _, _ = np.histogram2d(x, y, bins=n, range=[[x0, x1], [y0, y1]])
    return {
        "xmin": round(float(x.min()), 2),
        "xmax": round(float(x.max()), 2),
        "ymin": round(float(y.min()), 2),
        "ymax": round(float(y.max()), 2),
        "shareOf10mCellsWithPoints": round(float((h > 0).mean()), 4),
    }


def load_points(cache, name=PRIMARY):
    with np.load(cache.work / f"lidar_points_{name}.npz") as z:
        return {k: z[k] for k in z.files}


def load_stats(cache, name=PRIMARY):
    return json.loads((cache.work / f"lidar_stats_{name}.json").read_text())
