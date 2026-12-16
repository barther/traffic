"""Registration study: where do the lidar, NAIP and OpenStreetMap put the same things?

Nothing is shifted to fit anything else. Each source is measured in the local frame as delivered and the
differences are reported.

Measurements
  track    the railroad centreline from (i) the primary lidar (rails in the ground returns), (ii) the secondary
           lidar where it covers, (iii) each NAIP year (the two dark rails), (iv) the OpenStreetMap way.
           Offsets are across the track only (a line constrains one direction).
  edges    the pavement edges of US 78 and Sweetwater Road from lidar intensity and from NAIP NDVI, by the same
           half-level rule; the mean of the two edges gives the cross-road shift.
  2-D      normalised cross-correlation of NAIP NDVI against lidar intensity (both low on asphalt, high on
           grass) on a lattice of 100 m tiles, buildings and tree canopy masked; and the same
           between NAIP years and between the two lidar surveys.
"""

from __future__ import annotations

import json

import numpy as np
from scipy import ndimage
from shapely.geometry import LineString

import reg_track
import step_lidar
import step_naip
import step_osm
import step_terrain
from reg_image import half_level_edges, robust, strip, tile_shifts
from site_frame import EXTENT, FRAME_ID, ORIGIN_LAT, ORIGIN_LON, Grid
from site_paths import arclength, bearing, clip_to_box, normals, resample, tangents
from site_raster import bin_stat, fill_nearest, smooth_fill

NAIP_YEARS = (2025, 2023, 2021, 2019)
ROADS = {
    "us78": {"names": ("Veterans Memorial Highway",), "order": "x", "label": "US 78 (Veterans Memorial Highway)"},
    "sweetwater": {"names": ("North Sweetwater Road", "South Sweetwater Road"), "order": "-y", "label": "Sweetwater Road (north and south legs)"},
}
EDGE_LIMIT = 230.0  # road stations are measured inside |x|, |y| <= this
LIDAR_EDGE_CONTRAST = 2500.0  # verge minus pavement, raw intensity units, below which no edge is sought
NAIP_EDGE_CONTRAST = 0.08  # the same for NDVI
# 2021 (15 November, low sun) is measured like the others but its track and correlation results are not trusted: see the note written with them.
UNRELIABLE_YEARS = {2021: "15 November image: low contrast and long shadows (sun about 35 degrees high). The track detector locks on to a dark band "
                          "about 2 m north of the rails at most stations, and shadows north of every object bias the correlation northwards."}


# ----------------------------------------------------------------------------- track

def lidar_track(cache, log):
    pts = step_lidar.load_points(cache)
    cloud = reg_track.Cloud(pts)
    with np.load(cache.work / "rasters_50cm.npz") as z:
        dem = z["dem"].astype(np.float64)
    coarse = reg_track.coarse_path(cloud, dem, Grid(EXTENT, 0.5))
    stations = reg_track.refine(cloud, coarse, min_score=0.35)
    line, used, resid, rejected = reg_track.centreline(stations)
    log(f"registration: lidar track from {len(used)} rail stations ({rejected} rejected), residual rms {np.sqrt((resid**2).mean()):.3f} m")
    return cloud, coarse, stations, line, used, resid, rejected


def aggregate_rail_profile(cloud, line):
    """Mean cross profile of the ground returns about the final centreline, for the record."""
    tan = tangents(line, 3)
    acc, grid = [], None
    for i in range(10, len(line) - 10, 15):
        t = tan[i] if tan[i][0] >= 0 else -tan[i]
        prof = reg_track.cross_profile(cloud, line[i], t, reg_track.curvature_at(line, i))
        if prof is not None:
            grid = prof[0]
            acc.append(prof[1])
    mean = np.mean(acc, axis=0)
    sel = (grid >= -3.0 - 1e-9) & (grid <= 3.0 + 1e-9)
    by_spacing = {}
    for spacing in (1.2, 1.35, 1.507, 1.65, 1.8):
        off, score, amp = reg_track.match_rails(grid, mean, spacing=spacing)
        by_spacing[f"{spacing:g}"] = {"offset": round(off, 3), "correlation": round(score, 3)}
    k = sel & (np.arange(grid.size) % 2 == 0)
    return {
        "windows": len(acc),
        "offsetM": [round(float(v), 2) for v in grid[k]],
        "heightBelowHighestM": [round(float(v), 3) for v in (mean[k] - mean[sel].max())],
        "templateOffsetBySpacing": by_spacing,
        "reading": "two crests about 1.4-1.5 m apart with a 7-9 cm trough between them: the rail heads seen through a 0.5 m footprint; "
                   "the template offset moves by less than 7 cm whatever spacing is assumed",
    }


def offsets_along(line, other, step=5):
    """Signed offset (left positive) of another polyline from `line`, at stations every `step` metres."""
    tan = tangents(line, 3)
    nrm = normals(tan)
    other_ls = LineString(other)
    out = []
    for i in range(0, len(line), step):
        p, n = line[i], nrm[i]
        probe = LineString([p - 25 * n, p + 25 * n])
        hit = probe.intersection(other_ls)
        if hit.is_empty:
            out.append(None)
            continue
        if hit.geom_type != "Point":
            hit = min(hit.geoms, key=lambda g: (g.x - p[0]) ** 2 + (g.y - p[1]) ** 2)
        out.append(float((hit.x - p[0]) * n[0] + (hit.y - p[1]) * n[1]))
    return out


def naip_track(cache, year, line, log):
    """Track centre in one NAIP year at stations every 5 m along the lidar centreline (search +-3 m)."""
    rgbn, ndvi, grid = step_naip.load(cache, year)
    brightness = rgbn[:3].astype(np.float32).mean(axis=0)
    o, s_bright = strip(brightness, grid, line, 6.0)
    _, s_ndvi = strip(ndvi, grid, line, 6.0)
    sigma = 0.25 if grid.cell <= 0.31 else 0.40
    half = 7  # +-7 m of path vertices (1 m apart)
    recs = []
    for i in range(half, len(line) - half, 5):
        win = slice(i - half, i + half + 1)
        prof = np.nanmedian(s_bright[win], axis=0)
        veg = float(np.nanmedian(s_ndvi[win][:, np.abs(o) <= 1.5]))
        if not np.isfinite(prof).all() or veg > 0.12 or np.nanmedian(prof) < 70:
            recs.append({"i": i, "ok": False, "why": "canopy or shadow"})
            continue
        # Stage 1: the dark band of ties and rails (2.6 m) on the lighter ballast, anywhere within +-3 m. Stage 2: the two
        # rails within +-0.6 m of it. Searching for the rails alone over +-3 m locks one rail off (an alias at +-1.5 m).
        band, band_score = reg_track.match_band(o, prof, search=3.0)
        off, score, amp = reg_track.match_rails(o, prof, search=0.6, sign=-1.0, sigma=sigma, centre=band)
        recs.append({"i": i, "ok": bool(band_score >= 0.5 and score >= 0.4 and amp > 1.0), "offset": off, "score": score,
                     "amplitude": amp, "bandOffset": band, "bandScore": band_score})
    good = [r["offset"] for r in recs if r["ok"]]
    log(f"registration: NAIP {year} track at {len(good)} of {len(recs)} stations, median offset {np.median(good):+.2f} m")
    return recs


# ----------------------------------------------------------------------------- road edges

def road_path(osm, names, order):
    """OSM nodes of the named ways as one polyline (used only as a search corridor for the edge finder)."""
    pts = {}
    for r in osm["roads"]:
        if r["name"] in names:
            for nid, p in zip(r["nodeIds"], r["line"]):
                pts[nid] = p
    xy = np.array(list(pts.values()), dtype=np.float64)
    key = xy[:, 0] if order == "x" else -xy[:, 1]
    xy = xy[np.argsort(key)]
    path = resample(xy, 1.0)
    keep = (np.abs(path[:, 0]) <= EDGE_LIMIT) & (np.abs(path[:, 1]) <= EDGE_LIMIT)
    return path[keep]


def lidar_edge_profiles(cloud, path, half=18.0, along=3.0, step=5):
    tan = tangents(path, 3)
    o = np.arange(-half, half + 1e-9, 0.1)
    profs = []
    for i in range(0, len(path), step):
        idx, s, off = cloud.window(path[i], tan[i], along, half + 1.0)
        if idx.size < 100:
            profs.append(np.full(o.size, np.nan))
            continue
        w = np.exp(-0.5 * ((o[:, None] - off[None, :]) / 0.3) ** 2)
        den = w.sum(axis=1)
        prof = (w @ cloud.intensity[idx]) / np.maximum(den, 1e-9)
        prof[den < 1.0] = np.nan
        profs.append(prof)
    return o, np.array(profs)


def image_edge_profiles(raster, grid, path, half=18.0, along=3, step=5):
    o, s = strip(raster, grid, path, half, step_o=0.1)
    profs = []
    for i in range(0, len(path), step):
        profs.append(np.nanmedian(s[max(0, i - along) : i + along + 1], axis=0))
    return o, np.array(profs)


def edges_from_profiles(o, profs, min_contrast):
    """Edges per station. The verge level is the 75th percentile of everything 8 m or more from the corridor centre."""
    outer = profs[:, np.abs(o) >= 8.0]
    grass = float(np.nanpercentile(outer, 75))
    out = []
    for prof in profs:
        left, right, road = half_level_edges(o, prof, grass, min_contrast)
        out.append((left, right))
    return out, grass


# ----------------------------------------------------------------------------- 2-D correlation

def intensity_on(grid, pts):
    """Lidar intensity of ground returns on an image grid, and the cells that hold or adjoin a return."""
    keep = (pts["cls"] == 2) & ((pts["flags"] & 0b0100) == 0)
    raw = bin_stat(grid, pts["x"][keep], pts["y"][keep], pts["intensity"][keep], "mean")
    filled = np.where(np.isnan(raw), smooth_fill(raw, 1.2), raw)
    filled = fill_nearest(filled, max_distance_cells=1.2 / grid.cell)
    valid = ~np.isnan(filled)
    for cls, grow in ((6, 3.0), (5, 1.5)):
        k = pts["cls"] == cls
        occupied = bin_stat(grid, pts["x"][k], pts["y"][k], None, "count") > 0
        valid &= ~ndimage.binary_dilation(occupied, iterations=int(round(grow / grid.cell)))
    return np.nan_to_num(np.log(np.maximum(filled, 1.0)), nan=0.0).astype(np.float32), valid


def summarise_tiles(tiles):
    if not tiles:
        return {"tiles": 0}
    dx = [t["dx"] for t in tiles]
    dy = [t["dy"] for t in tiles]
    return {"tiles": len(tiles), "east": robust(dx), "north": robust(dy),
            "medianVector": [round(float(np.median(dx)), 2), round(float(np.median(dy)), 2)],
            "medianLength": round(float(np.hypot(np.median(dx), np.median(dy))), 2)}


# ----------------------------------------------------------------------------- run

def run(cache, log):
    osm = step_osm.load(cache)
    stats = step_lidar.load_stats(cache)
    cloud, coarse, stations, line, used, resid, rejected = lidar_track(cache, log)
    tan = tangents(line, 3)
    nrm = normals(tan)
    pts = step_lidar.load_points(cache)
    surface = step_terrain.GroundSurface(pts)
    line_z = surface.z_at(line[:, 0], line[:, 1])
    np.save(cache.work / "track_lidar.npy", np.column_stack([line, line_z]))
    profile_record = aggregate_rail_profile(cloud, line)

    # --- track in the other sources, as offsets from the lidar centreline (left of west-to-east travel positive)
    track = {}
    pts_b = step_lidar.load_points(cache, step_lidar.SECONDARY)
    stats_b = step_lidar.load_stats(cache, step_lidar.SECONDARY)
    cloud_b = reg_track.Cloud(pts_b)
    st_b = reg_track.refine(cloud_b, line, min_score=0.35)
    b_off = [s["railOffset"] for s in st_b if s["ok"] and abs(s["railOffset"]) < 1.0]
    track["lidarSecondary"] = {"stations": len(b_off), "offset": robust(b_off),
                               "coverage": "x from %.0f to %.0f m along the track" % (min((s["x"] for s in st_b if s["ok"]), default=np.nan),
                                                                                    max((s["x"] for s in st_b if s["ok"]), default=np.nan))}
    naip_recs = {}
    for year in NAIP_YEARS:
        recs = naip_track(cache, year, line, log)
        naip_recs[year] = recs
        good = [r for r in recs if r["ok"]]
        track[f"naip{year}"] = {"stations": len(good), "stationsTried": len(recs), "offset": robust([r["offset"] for r in good])}
    osm_rail = max(osm["railways"], key=lambda r: len(r["line"]))
    osm_line = np.asarray(osm_rail["line"], dtype=np.float64)
    osm_off = offsets_along(line, osm_line)
    track["osm"] = {"osmWayId": osm_rail["id"], "stations": sum(v is not None for v in osm_off), "offset": robust(osm_off),
                    "maxAbs": round(float(np.nanmax(np.abs([v for v in osm_off if v is not None]))), 2)}
    log(f"registration: OSM track offset {track['osm']['offset']}")

    # --- the datum term (information only; nothing is shifted)
    datum = datum_difference()
    osm_expected = [float(nrm[i] @ np.array(datum["wgs84MinusNad83"])) for i in range(0, len(line), 5)]
    track["osm"]["expectedFromDatumAlone"] = round(float(np.median(osm_expected)), 2)
    track["osm"]["medianMinusDatumTerm"] = round(track["osm"]["offset"]["median"] - float(np.median(osm_expected)), 2)

    # --- pavement edges
    edges = {}
    edge_lines = {}
    road_centre = {}
    ground_cloud = cloud_ground(pts)
    naip = {year: step_naip.load(cache, year) for year in NAIP_YEARS}
    road_paths = {}
    for key, spec in ROADS.items():
        path = road_path(osm, spec["names"], spec["order"])
        road_paths[key] = path
        ptan = tangents(path, 3)
        pnrm = normals(ptan)
        o, profs = lidar_edge_profiles(ground_cloud, path)
        lid, grass_l = edges_from_profiles(o, profs, LIDAR_EDGE_CONTRAST)
        idx = list(range(0, len(path), 5))
        mean_n = pnrm[idx].mean(axis=0)
        mean_n = mean_n / np.hypot(*mean_n)
        rec = {"label": spec["label"], "stations": len(idx),
               "searchCorridor": "the OpenStreetMap centreline, +-16 m (corridor only; no OSM position enters the result)",
               "meanLeftNormal": [round(float(mean_n[0]), 3), round(float(mean_n[1]), 3)],
               "lidar": {"signal": "intensity of ground returns", "vergeLevel": round(grass_l),
                         "leftEdgesFound": sum(1 for a, b in lid if a is not None), "rightEdgesFound": sum(1 for a, b in lid if b is not None),
                         "widthWhereBothFound": robust([a - b for a, b in lid if a is not None and b is not None])}}
        edge_lines[key] = {"lidar": _edge_polylines(path, pnrm, idx, lid)}
        for year in NAIP_YEARS:
            rgbn, ndvi, grid = naip[year]
            o2, profs2 = image_edge_profiles(ndvi, grid, path)
            img, grass_i = edges_from_profiles(o2, profs2, NAIP_EDGE_CONTRAST)
            d_left = [il - ll for (ll, lr), (il, ir) in zip(lid, img) if il is not None and ll is not None and abs(il - ll) < 3.0]
            d_right = [ir - lr for (ll, lr), (il, ir) in zip(lid, img) if ir is not None and lr is not None and abs(ir - lr) < 3.0]
            left_s, right_s = robust(d_left), robust(d_right)
            centre = None
            if left_s["n"] >= 8 and right_s["n"] >= 8:
                centre = {"shift": round(0.5 * (left_s["median"] + right_s["median"]), 2),
                          "standardError": round(0.5 * float(np.hypot(left_s["standardErrorOfMedian"], right_s["standardErrorOfMedian"])), 2),
                          "widthDifference": round(left_s["median"] - right_s["median"], 2)}
            rec[f"naip{year}"] = {"signal": "NDVI", "vergeLevel": round(grass_i, 3), "leftEdgeDifference": left_s,
                                  "rightEdgeDifference": right_s, "centre": centre}
            road_centre[(key, year)] = (mean_n, centre)
            if year == NAIP_YEARS[0]:
                edge_lines[key]["naip%d" % year] = _edge_polylines(path, pnrm, idx, img)
        edges[key] = rec
        log(f"registration: {key} edges, NAIP {NAIP_YEARS[0]} centre {rec['naip%d' % NAIP_YEARS[0]]['centre']}")

    # --- 2-D correlation
    rgbn0, _, g0 = naip[NAIP_YEARS[0]]
    lid_int, lid_valid = intensity_on(g0, pts)
    ncc = {}
    index = {}
    for year in NAIP_YEARS:
        rgbn, ndvi, grid = naip[year]
        band = ndvi.astype(np.float32)
        if grid.cell != g0.cell:  # bring the 0.6 m years onto the 0.3 m grid (bilinear) so one routine serves all
            xs, ys = g0.centres()
            gx, gy = np.meshgrid(xs, ys)
            band = ndimage.map_coordinates(band, [(grid.ymax - gy) / grid.cell - 0.5, (gx - grid.xmin) / grid.cell - 0.5], order=1, mode="nearest")
        index[year] = band
        tiles = tile_shifts(lid_int, band, lid_valid, g0, min_peak=0.25)
        ncc[f"naip{year}_vs_lidar"] = summarise_tiles(tiles) | {"tilesDetail": tiles}
        log(f"registration: NCC NAIP {year} vs lidar: {ncc[f'naip{year}_vs_lidar'].get('medianVector')} from {len(tiles)} tiles")
    for year in NAIP_YEARS[1:]:
        tiles = tile_shifts(index[NAIP_YEARS[0]], index[year], lid_valid, g0, min_peak=0.25)
        ncc[f"naip{year}_vs_naip{NAIP_YEARS[0]}"] = summarise_tiles(tiles) | {"tilesDetail": tiles}
        log(f"registration: NCC NAIP {year} vs NAIP {NAIP_YEARS[0]}: {ncc[f'naip{year}_vs_naip{NAIP_YEARS[0]}'].get('medianVector')} from {len(tiles)} tiles")
    b_int, b_valid = intensity_on(g0, pts_b)
    tiles = tile_shifts(lid_int, b_int, lid_valid, g0, min_peak=0.25, mov_valid=b_valid)
    ncc["lidarSecondary_vs_lidar"] = summarise_tiles(tiles) | {"tilesDetail": tiles}
    log(f"registration: NCC secondary lidar vs primary: {ncc['lidarSecondary_vs_lidar'].get('medianVector')} from {len(tiles)} tiles")

    # --- least-squares vector from the one-dimensional features (track + both roads), per NAIP year
    vectors = {}
    for year in NAIP_YEARS:
        rows, rhs, kinds = [], [], []
        for r in naip_recs[year]:
            if r["ok"]:
                rows.append(nrm[r["i"]])
                rhs.append(r["offset"])
                kinds.append("track")
        a, b = np.array(rows), np.array(rhs)
        keep = np.ones(len(b), dtype=bool)
        for _ in range(4):  # iterate with 2.5-sigma trimming
            d, *_ = np.linalg.lstsq(a[keep], b[keep], rcond=None)
            res = b - a @ d
            sig = 1.4826 * np.median(np.abs(res[keep] - np.median(res[keep])))
            keep = np.abs(res) < max(2.5 * sig, 0.3)
        cov = np.linalg.inv(a[keep].T @ a[keep]) * float((res[keep] ** 2).sum() / max(keep.sum() - 2, 1))
        vectors[f"naip{year}"] = {
            "east": round(float(d[0]), 2), "north": round(float(d[1]), 2), "length": round(float(np.hypot(*d)), 2),
            "formalSigma": [round(float(np.sqrt(cov[0, 0])), 3), round(float(np.sqrt(cov[1, 1])), 3)],
            "trackStations": int(keep.sum()),
            "trackNormalBearingRangeDegrees": [round(float(np.degrees(np.arctan2(a[keep][:, 0], a[keep][:, 1])).min()), 0),
                                               round(float(np.degrees(np.arctan2(a[keep][:, 0], a[keep][:, 1])).max()), 0)],
            "residualRms": round(float(np.sqrt((res[keep] ** 2).mean())), 3),
        }
        # What that vector predicts across each road, beside what the edges measured there.
        for key in ROADS:
            mean_n, centre = road_centre[(key, year)]
            vectors[f"naip{year}"][f"{key}CentreShiftPredicted"] = round(float(mean_n @ d), 2)
            vectors[f"naip{year}"][f"{key}CentreShiftMeasured"] = None if centre is None else centre["shift"]
        if year in UNRELIABLE_YEARS:
            vectors[f"naip{year}"]["unreliable"] = UNRELIABLE_YEARS[year]
            track[f"naip{year}"]["unreliable"] = UNRELIABLE_YEARS[year]
            ncc[f"naip{year}_vs_lidar"]["unreliable"] = UNRELIABLE_YEARS[year]
        log(f"registration: NAIP {year} minus lidar, least squares over the track: {vectors[f'naip{year}']}")

    # --- crossing geometry
    crossing = crossing_geometry(line, tan, line_z, road_paths["sweetwater"], edge_lines["sweetwater"], osm, surface)
    log(f"registration: crossing at {crossing['point']}, angle {crossing['angleDegrees']} deg")

    # --- write railroad.json
    out_line = resample(line, 2.0)
    out_z = surface.z_at(out_line[:, 0], out_line[:, 1])
    rms = float(np.sqrt((resid**2).mean()))
    railroad = {
        "frame": FRAME_ID,
        "origin": {"lon": ORIGIN_LON, "lat": ORIGIN_LAT},
        "sources": ["usgs-lidar-ga-central-2018"],
        "basis": "derived",
        "condition": "existing",
        "acquired": stats["acquisitionDatesUtc"],
        "coordinates": "local metres [x east, y north]; z metres NAVD88",
        "tracks": [{
            "name": "Norfolk Southern main track (single track through the extent)",
            "centreline": [[round(float(x), 2), round(float(y), 2)] for x, y in out_line],
            "z": [round(float(v), 2) for v in out_z],
            "zMeaning": "ground TIN (class-2 returns) under the centreline: about the top of ties / ballast between the rails, "
                        "NOT top of rail (the rail head is roughly 0.18 m higher); at the road crossing it is the crossing surface",
            "spacing": 2.0,
            "order": "west to east, from the west edge of the extent (x = -320) to the edge where the track leaves it",
            "gauge": reg_track.GAUGE,
            "gaugeBasis": "standard gauge, 1.435 m (OpenStreetMap tags the line gauge=1435; not measured here)",
            "method": (
                "Primary lidar only. A ridge follower on the ground DEM gives a first path (seeded only by the fact that the "
                "crossing is within a few metres of the origin). At stations every 5 m the ground and unclassified returns "
                "within +-7.5 m along the track are profiled across it (grade removed, Gaussian kernel 0.12 m) and a template "
                "of two rail heads 1.507 m apart is slid across the profile; the best match is the track centre. A cubic "
                "smoothing spline through the accepted stations is the centreline. No other source was used and no shift applied."
            ),
            "uncertainty": 0.3,
            "uncertaintyBreakdown": {
                "relativeAcrossTrack": round(max(rms, 0.05), 2),
                "relativeNote": f"rms distance of {len(used)} station centres from the spline is {rms:.3f} m; {rejected} stations rejected as outliers",
                "absolute": 0.3,
                "absoluteNote": "the lidar's absolute horizontal accuracy is not tested in the project metadata; 0.3 m is a judgement from the "
                                "sensor specification (0.20 m at 2000 m) and the 0.07 m agreement with an independent second lidar survey",
            },
            "stationsUsed": len(used),
        }],
        "trackCount": 1,
        "trackCountNote": "one track is present in the lidar rail signature, in NAIP 2025 and in OpenStreetMap across the whole extent; no siding",
        "crossingAngleDegrees": crossing["angleDegrees"],
        "crossing": crossing,
        "railProfileEvidence": profile_record,
        "comparison": "data/site/registration.json",
    }
    _dump(cache.data_dir / "railroad.json", railroad)

    # --- judgement and registration.json
    b_vec = ncc["lidarSecondary_vs_lidar"].get("medianVector")
    doc = {
        "frame": FRAME_ID,
        "origin": {"lon": ORIGIN_LON, "lat": ORIGIN_LAT},
        "sources": ["usgs-lidar-ga-central-2018", "usda-naip", "openstreetmap"],
        "basis": "derived",
        "condition": "existing",
        "purpose": "How far apart the public sources place the same features in the site frame. Nothing was shifted to fit.",
        "conventions": {
            "trackOffsets": "metres across the track from the primary-lidar centreline, positive to the LEFT of west-to-east travel (the north side)",
            "edgeDifferences": "NAIP edge minus lidar edge, metres along the road's left normal (US 78 is walked west to east: left = north; Sweetwater north to south: left = east)",
            "vectors": "[east, north] metres: position in the named source minus position in the primary lidar",
            "statistics": "median; madSigma = 1.4826 x median absolute deviation; p16/p84 percentiles; n = stations or tiles",
        },
        "datum": datum,
        "secondaryLidar": {
            "dataset": step_lidar.SECONDARY,
            "project": "GA_Statewide_2018_B18_DRRA, work unit GA_Statewide_B2_2018",
            "acquired": stats_b["acquisitionDatesUtc"],
            "coverage": stats_b["coverage"],
            "role": "independent check only; not used in any product",
            "registryNote": "no id for this dataset exists in data/reference/sources.json; it is recorded in data/site/sources.json (records) and cited here by name",
        },
        "track": track,
        "pavementEdges": edges,
        "correlation2d": {k: {kk: vv for kk, vv in v.items() if kk != "tilesDetail"} for k, v in ncc.items()},
        "correlationMethod": "100 m tiles every 80 m over |x|,|y| <= 240 m; search +-4.5 m; lidar = log intensity of ground returns on the 0.3 m image grid, "
                             "cells within 3 m of a building return or 1.5 m of a high-vegetation return excluded (the same cells are excluded in the NAIP-to-NAIP runs); "
                             "NAIP = NDVI (the near-infrared band alone separates dry October grass from asphalt too weakly); tiles with a peak correlation under 0.25 "
                             "or a peak on the edge of the search dropped; sub-pixel peak by parabola",
        "leastSquaresFromTrack": vectors,
        "leastSquaresMethod": "one constant vector d per NAIP year from n . d = offset over the track stations (n = the track's left normal there), 2.5-sigma trimmed. "
                              "The track's normal swings through only about 40 degrees, so the east component is the weaker one; the formal sigmas ignore that the "
                              "stations overlap. The road centre shifts are not in the fit: 'Predicted' is n_road . d, 'Measured' is what the edges gave.",
        "edgePolylines": edge_lines,
        "tiles": {k: v.get("tilesDetail", []) for k, v in ncc.items() if k.endswith("_vs_lidar")},
    }
    doc["judgement"] = judgement(doc, b_vec)
    _dump(cache.data_dir / "registration.json", doc)
    (cache.work / "registration.json").write_text(json.dumps({"naipTrack": {str(y): r for y, r in naip_recs.items()},
                                                               "osmTrackOffsets": osm_off, "stations": stations}, default=float))
    np.savez(cache.work / "road_paths.npz", **road_paths)


def datum_difference():
    """NAD83(2011) -> ITRF2014 at the origin, epoch 2020.0, from the EPSG operation in PROJ. Reported, never applied."""
    import pyproj

    tr = pyproj.Transformer.from_crs("EPSG:6318", "EPSG:7912", always_xy=True)
    lon, lat, _, _ = tr.transform(ORIGIN_LON, ORIGIN_LAT, 300.0, 2020.0)
    geod = pyproj.Geod(ellps="GRS80")
    az, _, dist = geod.inv(ORIGIN_LON, ORIGIN_LAT, lon, lat)
    east, north = dist * np.sin(np.radians(az)), dist * np.cos(np.radians(az))
    return {
        "wgs84MinusNad83": [round(float(east), 2), round(float(north), 2)],
        "length": round(float(dist), 2),
        "meaning": "the ITRF2014 (= current WGS84 to a few centimetres) coordinates of a fixed ground point, minus its NAD83(2011) coordinates, "
                   "at the origin, epoch 2020.0, by the EPSG operation 'ITRF2014 to NAD83(2011) (1)' as implemented in PROJ",
        "consequence": "A source whose coordinates really are WGS84/ITRF (OpenStreetMap, traced over GNSS-aligned imagery) and a source in NAD83(2011) (the lidar) "
                       "put the same ground point this far apart when both are read as plain longitude/latitude, as this frame does. The term is reported so "
                       "that it can be recognised in the offsets; it is NOT removed from any coordinate in data/site.",
        "applied": False,
    }


def cloud_ground(pts):
    return reg_track.Cloud(pts, classes=(2,))


def _edge_polylines(path, pnrm, idx, edges):
    left = [[round(float(path[i][0] + e[0] * pnrm[i][0]), 2), round(float(path[i][1] + e[0] * pnrm[i][1]), 2)] for i, e in zip(idx, edges) if e[0] is not None]
    right = [[round(float(path[i][0] + e[1] * pnrm[i][0]), 2), round(float(path[i][1] + e[1] * pnrm[i][1]), 2)] for i, e in zip(idx, edges) if e[1] is not None]
    return {"leftEdgePoints": left, "rightEdgePoints": right}


def crossing_geometry(line, tan, line_z, sweetwater_path, sweetwater_edges, osm, surface):
    """Where the track centreline meets the Sweetwater Road centreline, and the angle between them."""
    track_ls = LineString(line)
    guess = track_ls.intersection(LineString(sweetwater_path))
    guess = np.array([guess.x, guess.y]) if guess.geom_type == "Point" else np.array([0.0, 0.0])
    # Road direction from the LIDAR pavement edges on the straight approach north of the crossing. Each edge is fitted
    # separately (the edges flare at the crossing and at the Temple Street junction, so only 25-115 m out is used, and
    # midpoints of the two edges would be pulled by the flare).
    fits = {}
    for side in ("leftEdgePoints", "rightEdgePoints"):
        pts = np.array(sweetwater_edges["lidar"][side])
        dist = np.hypot(*(pts - guess).T)
        sel = pts[(pts[:, 1] > guess[1]) & (dist >= 25.0) & (dist <= 115.0)]
        # Total least squares, trimmed one point at a time: the point farthest from the line is dropped while it is
        # 0.4 m or more off and more than 6 points remain, and the line is fitted again after every drop, so that c, d
        # and res are always those of the points kept. (Dropping every point beyond 0.4 m of the first fit at once let
        # one outlier tilt that fit until fewer than 6 points were within 0.4 m; the trim then stopped with nothing
        # dropped, which is how data/site/railroad.json came to record a right-edge fit of 1.05 m RMS.)
        while True:
            c = sel.mean(axis=0)
            d = np.linalg.svd(sel - c)[2][0]
            res = (sel - c) @ np.array([-d[1], d[0]])
            worst = int(np.argmax(np.abs(res)))
            if abs(res[worst]) < 0.4 or len(sel) <= 6:
                break
            sel = np.delete(sel, worst, axis=0)
        if d[1] > 0:
            d = -d  # walk north to south
        fits[side] = {"c": c, "d": d, "n": int(len(sel)), "rms": float(np.sqrt((res**2).mean())), "bearing": bearing(d) % 180.0}
    d = fits["leftEdgePoints"]["d"] + fits["rightEdgePoints"]["d"]
    d = d / np.hypot(*d)
    nvec = np.array([-d[1], d[0]])
    o_left = float((fits["leftEdgePoints"]["c"] - guess) @ nvec)
    o_right = float((fits["rightEdgePoints"]["c"] - guess) @ nvec)
    centre_point = guess + nvec * 0.5 * (o_left + o_right)
    road_ls = LineString([centre_point - 150 * d, centre_point + 150 * d])
    method = ("each lidar pavement edge of Sweetwater Road fitted by a straight line over the approach 25-115 m north of the crossing; "
              "the road direction is the mean of the two edge directions and its centreline the line midway between them, produced "
              "straight through the crossing")
    n_used = fits["leftEdgePoints"]["n"] + fits["rightEdgePoints"]["n"]
    road_rms = max(fits["leftEdgePoints"]["rms"], fits["rightEdgePoints"]["rms"])
    edge_bearings = [round(fits["leftEdgePoints"]["bearing"], 1), round(fits["rightEdgePoints"]["bearing"], 1)]
    approach_width = round(o_left - o_right, 2)
    hit = track_ls.intersection(road_ls)
    if hit.geom_type != "Point":
        hit = min(hit.geoms, key=lambda g: g.x**2 + g.y**2)
    p = np.array([hit.x, hit.y])
    i = int(np.argmin(np.hypot(*(line - p).T)))
    t = tan[i]
    cosang = abs(float(t @ d))
    angle = float(np.degrees(np.arccos(np.clip(cosang, -1, 1))))
    # The same angle from OpenStreetMap alone, for comparison.
    osm_rail = np.asarray(max(osm["railways"], key=lambda r: len(r["line"]))["line"])
    osm_hit = LineString(osm_rail).intersection(LineString(sweetwater_path))
    osm_angle = None
    if osm_hit.geom_type == "Point":
        q = np.array([osm_hit.x, osm_hit.y])
        rp = resample(clip_to_box(osm_rail, EXTENT), 1.0)
        j = int(np.argmin(np.hypot(*(rp - q).T)))
        rt = rp[min(j + 10, len(rp) - 1)] - rp[max(j - 10, 0)]
        k = int(np.argmin(np.hypot(*(sweetwater_path - q).T)))
        st = sweetwater_path[min(k + 10, len(sweetwater_path) - 1)] - sweetwater_path[max(k - 10, 0)]
        osm_angle = float(np.degrees(np.arccos(abs(rt @ st) / (np.hypot(*rt) * np.hypot(*st)))))
    road_bearing = bearing(d) % 180.0
    track_bearing = bearing(t) % 180.0
    return {
        "point": [round(float(p[0]), 2), round(float(p[1]), 2)],
        "z": round(float(surface.z_at(np.array([p[0]]), np.array([p[1]]))[0]), 2),
        "angleDegrees": round(angle, 1),
        "angleMeaning": "acute angle between the track centreline and the Sweetwater Road centreline where they cross (90 = square crossing)",
        "trackBearingDegrees": round(track_bearing, 1),
        "roadBearingDegrees": round(road_bearing, 1),
        "bearingConvention": "compass bearing of the line, 0-180 (0 = north-south, 90 = east-west)",
        "roadCentrelineMethod": method,
        "roadEdgePointsUsed": n_used,
        "roadEdgeBearingsDegrees": edge_bearings,
        "roadEdgeFitRmsM": round(road_rms, 2),
        "roadApproachWidthM": approach_width,
        "roadApproachWidthNote": "between the half-level intensity edges of the pavement on the fitted approach (asphalt to verge), not a lane or kerb measurement",
        "angleUncertaintyDegrees": 2.0,
        "angleUncertaintyNote": "the track tangent is good to a few tenths of a degree; the road direction is that of the approach 25-115 m north of the "
                                "crossing and the road is ASSUMED straight from there through the crossing (the two edges agree to within the difference of "
                                "roadEdgeBearingsDegrees). Read by eye off the NAIP 2025 review crop, the yellow centre line through the crossing bears "
                                "about 160-162 degrees, which would make the angle 90-92 degrees; OpenStreetMap alone gives osmOnlyAngleDegrees. "
                                "Treat the crossing as square to within about 2 degrees.",
        "osmOnlyAngleDegrees": None if osm_angle is None else round(osm_angle, 1),
        "osmCrossingNode": next(({"id": c["id"], "x": c["x"], "y": c["y"], "fraCrossing": c["tags"].get("ref:fra_crossing")}
                                 for c in osm["crossings"] if c["tags"].get("railway") == "level_crossing"), None),
    }


def judgement(doc, b_vec):
    n25 = doc["correlation2d"].get("naip2025_vs_lidar", {})
    return {
        "mostAccurateHorizontally": "the primary lidar (USGS 3DEP GA_Central_6_2018)",
        "why": [
            "It is a direct range measurement with a calibrated GNSS/inertial trajectory; its position does not depend on a terrain model or on image matching. "
            "The sensor specification is 1/10,000 of flying height (0.20 m at 2000 m) and the project report states swath-to-swath calibration residuals of 2 cm or less.",
            f"An independent second lidar survey flown nine months earlier by a different mission agrees with it to {b_vec} m (2-D correlation median) and "
            f"{doc['track']['lidarSecondary']['offset'].get('median')} m across the track.",
            "NAIP is specified only to +-6 m of true ground. The three NAIP years that could be measured reliably lie 0.3 to 0.8 m from the lidar, each in a "
            "different direction, and up to about 0.9 m from one another (see correlation2d and leastSquaresFromTrack).",
            "OpenStreetMap geometry is hand-traced over imagery of unstated registration and carries no accuracy statement.",
        ],
        "caveats": [
            "The lidar's horizontal accuracy was not tested against ground control in the project metadata (the field is blank); only vertical accuracy was (RMSEz 0.0785 m non-vegetated).",
            "The primary lidar covers the site with a single flight line, so there is no swath overlap inside the extent to check it against itself.",
            "Agreement between two lidar surveys by the same contractor and geodetic framework shows repeatability, not absolute truth.",
        ],
        "noShiftApplied": True,
        "naip2025VersusLidar": n25.get("medianVector"),
    }


def _dump(path, doc):
    """Indented JSON, but with arrays of numbers / coordinate pairs kept on one line."""
    import re

    text = json.dumps(doc, indent=1, ensure_ascii=False)
    text = re.sub(r"\[\s+(-?[\d.eE+-]+),\s+(-?[\d.eE+-]+)\s+\]", r"[\1,\2]", text)
    text = re.sub(r"\],\s+\[(?=-?\d)", "],[", text)
    text = re.sub(r"(?<=\d),\n\s+(?=-?\d)", ",", text)
    path.write_text(text + "\n")
