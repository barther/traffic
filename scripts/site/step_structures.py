"""Buildings from lidar class 6 and tree crowns from lidar class 5.

Buildings: class-6 returns are rasterised at 0.5 m, closed by one cell and split into connected clusters.
Each cluster becomes one building: its footprint is the minimum rotated rectangle when the cluster fills
at least 85 % of it, otherwise a rectilinear outline in the frame of its walls. Heights are of the roof returns above
the ground TIN. OpenStreetMap footprints over the extent are carried separately (ODbL) and only matched
by overlap; they do not alter the lidar footprints.

Trees: a 1 m canopy height model of class-5 returns, lightly smoothed; local maxima are crowns, a
watershed on the inverted model assigns each crown its cells; radius = sqrt(area / pi).
"""

from __future__ import annotations

import json

import numpy as np
import shapely
from scipy import ndimage
from shapely.geometry import Polygon, box
from shapely.ops import unary_union
from skimage.feature import peak_local_max
from skimage.segmentation import watershed

import step_lidar
import step_osm
import step_terrain
from site_frame import EXTENT, FRAME_ID, ORIGIN_LAT, ORIGIN_LON, Grid
from site_raster import bin_stat

MIN_BUILDING_AREA = 12.0  # m2
MIN_BUILDING_POINTS = 25
MIN_BUILDING_HEIGHT = 2.0  # m, median roof return above ground
MIN_TREE_HEIGHT = 3.0
TREE_MIN_SPACING = 4  # cells (m) between crown tops
MAX_TREES = 1500
MAX_CROWN_RADIUS = 9.0


def _ring(poly):
    """Exterior ring, counter-clockwise, not closed, rounded to 0.01 m."""
    poly = Polygon(poly.exterior)
    if not poly.exterior.is_ccw:
        poly = Polygon(list(poly.exterior.coords)[::-1])
    return [[round(x, 2), round(y, 2)] for x, y in list(poly.exterior.coords)[:-1]]


def _wall_direction(x, y):
    """Direction (radians, 0..pi/2) of the walls: the one whose bounding rectangle of the returns is smallest.

    The rectangle spans the 0.5th to 99.5th percentile on each axis so that a few stray returns do not turn it.
    (A sharper test on edge histograms was tried and rejected: it locks on to the lidar scan lines.)
    """
    xc, yc = x - x.mean(), y - y.mean()
    best, best_area = 0.0, np.inf
    for t in np.radians(np.arange(0.0, 90.0, 0.5)):
        c, s_ = np.cos(t), np.sin(t)
        u = np.percentile(c * xc + s_ * yc, [0.5, 99.5])
        v = np.percentile(-s_ * xc + c * yc, [0.5, 99.5])
        area = float((u[1] - u[0]) * (v[1] - v[0]))
        if area < best_area:
            best, best_area = float(t), area
    return best


def _rectilinear(x, y, cell=0.8):
    """Outline of a roof cluster with every edge parallel or perpendicular to its walls.

    The returns are rotated into the wall frame, rasterised there, closed, and one-cell jogs removed; the
    outline of the cells is rotated back.
    """
    t = _wall_direction(x, y)
    c, s_ = np.cos(t), np.sin(t)
    u = c * x + s_ * y
    v = -s_ * x + c * y
    u0, v0 = u.min() - 2 * cell, v.min() - 2 * cell
    nu = int(np.ceil((u.max() - u0) / cell)) + 3
    nv = int(np.ceil((v.max() - v0) / cell)) + 3
    occ = np.zeros((nv, nu), dtype=bool)
    occ[((v - v0) / cell).astype(int), ((u - u0) / cell).astype(int)] = True
    occ = ndimage.binary_fill_holes(ndimage.binary_closing(occ, structure=np.ones((3, 3), bool)))
    occ = ndimage.binary_opening(occ, structure=np.ones((2, 2), bool))
    lab, n = ndimage.label(occ)
    if n == 0:
        return None
    if n > 1:
        occ = lab == (1 + int(np.argmax(ndimage.sum_labels(occ, lab, index=np.arange(1, n + 1)))))
    strips = []
    for r in range(nv):
        cols = np.flatnonzero(occ[r])
        if cols.size == 0:
            continue
        breaks = np.flatnonzero(np.diff(cols) > 1)
        for a, b in zip(np.r_[cols[0], cols[breaks + 1]], np.r_[cols[breaks], cols[-1]]):
            strips.append(box(u0 + a * cell, v0 + r * cell, u0 + (b + 1) * cell, v0 + (r + 1) * cell))
    poly = unary_union(strips)
    if poly.geom_type == "MultiPolygon":
        poly = max(poly.geoms, key=lambda g: g.area)
    poly = Polygon(poly.exterior).simplify(0.01)  # drop collinear vertices only
    uv = np.asarray(poly.exterior.coords)
    return Polygon(np.column_stack([c * uv[:, 0] - s_ * uv[:, 1], s_ * uv[:, 0] + c * uv[:, 1]]))


def buildings(cache, pts, hag, dem, g50, osm):
    keep = pts["cls"] == 6
    bx, by, bz, bh = pts["x"][keep], pts["y"][keep], pts["z"][keep], hag[keep]
    count = bin_stat(g50, bx, by, None, "count")
    mask = ndimage.binary_closing(count > 0, structure=np.ones((3, 3), bool))
    mask = ndimage.binary_fill_holes(mask)
    labels, n = ndimage.label(mask, structure=np.ones((3, 3), int))
    row, col, inside = g50.index(bx, by)
    point_label = np.zeros(bx.size, dtype=np.int32)
    point_label[inside] = labels[row[inside], col[inside]]
    xs, ys = g50.centres()
    osm_polys = [(b["id"], b.get("name"), Polygon(b["footprint"])) for b in osm["buildings"] if len(b["footprint"]) >= 3]
    out = []
    slices = ndimage.find_objects(labels)
    for lab in range(1, n + 1):
        sel = point_label == lab
        npts = int(sel.sum())
        sl = slices[lab - 1]
        cells = labels[sl] == lab
        area = float(cells.sum()) * g50.cell**2
        if npts < MIN_BUILDING_POINTS or area < MIN_BUILDING_AREA:
            continue
        h = bh[sel]
        if np.median(h) < MIN_BUILDING_HEIGHT:
            continue
        rr, cc = np.nonzero(cells)
        cx = xs[cc + sl[1].start]
        cy = ys[rr + sl[0].start]
        half = g50.cell / 2
        outline = unary_union([box(x - half, y - half, x + half, y + half) for x, y in zip(cx, cy)])
        if outline.geom_type == "MultiPolygon":
            outline = max(outline.geoms, key=lambda p: p.area)
        outline = Polygon(outline.exterior)
        rect = outline.minimum_rotated_rectangle
        fill = outline.area / rect.area
        if fill >= 0.85:
            footprint, kind = rect, "rectangle"
        else:
            footprint, kind = _rectilinear(bx[sel], by[sel]), "rectilinear"
            if footprint is None or footprint.area < 0.6 * outline.area:
                footprint, kind = outline.buffer(0.5, join_style=2).buffer(-0.5, join_style=2).simplify(1.0), "outline"
                if footprint.geom_type == "MultiPolygon":
                    footprint = max(footprint.geoms, key=lambda p: p.area)
        ground = dem[sl][cells]
        ground_z = float(np.median(ground))
        roof_above = bz[sel] - ground_z
        rc = list(rect.exterior.coords)
        e1 = np.hypot(rc[1][0] - rc[0][0], rc[1][1] - rc[0][1])
        e2 = np.hypot(rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
        long_edge = (rc[1][0] - rc[0][0], rc[1][1] - rc[0][1]) if e1 >= e2 else (rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
        matches = []
        for oid, name, op in osm_polys:
            inter = footprint.intersection(op).area
            if inter > 0.3 * min(footprint.area, op.area):
                matches.append({"osmId": oid, "name": name, "overlapShareOfSmaller": round(inter / min(footprint.area, op.area), 2)})
        c = footprint.centroid
        out.append({
            "footprint": _ring(footprint),
            "footprintKind": kind,
            "centre": [round(c.x, 2), round(c.y, 2)],
            "areaM2": round(footprint.area, 1),
            "clusterAreaM2": round(area, 1),
            "rectangle": {"length": round(max(e1, e2), 2), "width": round(min(e1, e2), 2),
                          "bearingDegrees": round(float(np.degrees(np.arctan2(long_edge[0], long_edge[1])) % 180.0), 1),
                          "fillRatio": round(fill, 2)},
            "groundZ": round(ground_z, 2),
            "groundZRange": [round(float(ground.min()), 2), round(float(ground.max()), 2)],
            "height": round(float(np.median(roof_above)), 2),
            "eaveHeight": round(float(np.percentile(roof_above, 5)), 2),
            "ridgeHeight": round(float(np.percentile(roof_above, 98)), 2),
            "roofZ": {"p05": round(float(np.percentile(bz[sel], 5)), 2), "median": round(float(np.median(bz[sel])), 2),
                      "p98": round(float(np.percentile(bz[sel], 98)), 2)},
            "pointCount": npts,
            "source": "lidar-class6",
            "osmMatches": matches,
        })
    out.sort(key=lambda b: (-b["areaM2"], b["centre"][0], b["centre"][1]))
    for i, b in enumerate(out, 1):
        b_id = {"id": f"L{i:03d}"}
        out[i - 1] = b_id | b
    return out


def osm_footprints(osm, pts, hag, surface):
    """OSM building footprints with the lidar heights found inside them (separate source, ODbL)."""
    keep = pts["cls"] == 6
    bx, by, bh = pts["x"][keep], pts["y"][keep], hag[keep]
    out = []
    for b in osm["buildings"]:
        ring = b["footprint"]
        if len(ring) < 3:
            continue
        poly = Polygon(ring)
        x0, y0, x1, y1 = poly.bounds
        if x1 < EXTENT[0] or x0 > EXTENT[2] or y1 < EXTENT[1] or y0 > EXTENT[3]:
            continue
        cand = np.flatnonzero((bx >= x0) & (bx <= x1) & (by >= y0) & (by <= y1))
        inside = cand[shapely.contains_xy(poly, bx[cand], by[cand])] if cand.size else cand
        c = poly.centroid
        rec = {
            "id": f"osm-{b['id']}",
            "osmId": b["id"],
            "name": b.get("name"),
            "footprint": [[round(x, 2), round(y, 2)] for x, y in ring],
            "areaM2": round(poly.area, 1),
            "groundZ": round(float(surface.z_at(np.array([c.x]), np.array([c.y]))[0]), 2),
            "height": round(float(np.median(bh[inside])), 2) if inside.size >= 10 else None,
            "lidarClass6PointsInside": int(inside.size),
            "source": "osm",
        }
        out.append(rec)
    return out


def trees(pts, hag, g1):
    keep = (pts["cls"] == 5) & (hag >= 2.0) & (hag < 60.0)
    chm = bin_stat(g1, pts["x"][keep], pts["y"][keep], hag[keep], "max")
    canopy = ~np.isnan(chm)
    chm0 = np.where(canopy, chm, 0.0)
    smooth = ndimage.gaussian_filter(chm0, 1.0)
    canopy_mask = ndimage.binary_opening(ndimage.binary_closing(canopy, structure=np.ones((3, 3), bool)), structure=np.ones((2, 2), bool))
    spacing = TREE_MIN_SPACING
    while True:
        peaks = peak_local_max(smooth, min_distance=spacing, threshold_abs=MIN_TREE_HEIGHT, labels=canopy_mask.astype(int), exclude_border=False)
        if len(peaks) <= MAX_TREES:
            break
        spacing += 1
    peaks = peaks[np.lexsort((peaks[:, 1], peaks[:, 0]))]
    markers = np.zeros(g1.shape, dtype=np.int32)
    markers[peaks[:, 0], peaks[:, 1]] = np.arange(1, len(peaks) + 1)
    seg = watershed(-smooth, markers, mask=canopy_mask)
    xs, ys = g1.centres()
    area = ndimage.sum_labels(np.ones_like(seg, dtype=np.float64), seg, index=np.arange(1, len(peaks) + 1)) * g1.cell**2
    top = ndimage.maximum(chm0, seg, index=np.arange(1, len(peaks) + 1))
    com = ndimage.center_of_mass(np.ones_like(seg, dtype=np.float64), seg, index=np.arange(1, len(peaks) + 1))
    out = []
    for i, (r, c) in enumerate(peaks):
        cr, cc = com[i]
        radius = float(np.sqrt(area[i] / np.pi))
        out.append({
            "x": round(float(xs[0] + cc * g1.cell), 1),
            "y": round(float(ys[0] - cr * g1.cell), 1),
            "radius": round(min(radius, MAX_CROWN_RADIUS), 1),
            "height": round(float(top[i]), 1),
            "topX": round(float(xs[c]), 1),
            "topY": round(float(ys[r]), 1),
            "crownAreaM2": round(float(area[i]), 0),
        })
    # Dense canopy patches: contiguous canopy of at least 400 m2, as simplified outlines.
    lab, n = ndimage.label(canopy_mask)
    patches = []
    sizes = ndimage.sum_labels(np.ones_like(lab, dtype=np.float64), lab, index=np.arange(1, n + 1))
    half = g1.cell / 2
    for k in np.flatnonzero(sizes >= 400) + 1:
        rr, cc = np.nonzero(lab == k)
        rows = {}
        for r, c in zip(rr, cc):
            rows.setdefault(r, []).append(c)
        strips = []
        for r, cols in rows.items():
            cols = np.sort(np.asarray(cols))
            breaks = np.flatnonzero(np.diff(cols) > 1)
            starts = np.r_[cols[0], cols[breaks + 1]]
            ends = np.r_[cols[breaks], cols[-1]]
            strips += [box(xs[s] - half, ys[r] - half, xs[e] + half, ys[r] + half) for s, e in zip(starts, ends)]
        poly = unary_union(strips).simplify(1.5)
        if poly.geom_type == "MultiPolygon":
            poly = max(poly.geoms, key=lambda p: p.area)
        heights = chm0[lab == k]
        patches.append({"outline": _ring(poly), "areaM2": round(float(sizes[k - 1]), 0),
                        "meanHeight": round(float(heights[heights > 0].mean()), 1), "maxHeight": round(float(heights.max()), 1)})
    patches.sort(key=lambda p: -p["areaM2"])
    return out, patches, spacing, float(canopy_mask.mean())


def run(cache, log):
    pts = step_lidar.load_points(cache)
    stats = step_lidar.load_stats(cache)
    surface = step_terrain.GroundSurface(pts)
    hag = np.load(cache.work / "lidar_hag.npy").astype(np.float64)
    with np.load(cache.work / "rasters_50cm.npz") as z:
        dem = z["dem"].astype(np.float64)
    g50 = Grid(EXTENT, 0.5)
    osm = step_osm.load(cache)
    common = {"frame": FRAME_ID, "origin": {"lon": ORIGIN_LON, "lat": ORIGIN_LAT},
              "coordinates": "local metres [x east, y north]; heights metres; groundZ metres NAVD88"}

    blds = buildings(cache, pts, hag, dem, g50, osm)
    osm_blds = osm_footprints(osm, pts, hag, surface)
    doc = common | {
        "sources": ["usgs-lidar-ga-central-2018", "openstreetmap"],
        "basis": "derived",
        "condition": "existing",
        "acquired": stats["acquisitionDatesUtc"],
        "method": (
            "Lidar class-6 (building) returns rasterised at 0.5 m, closed by one cell, holes filled, split into 8-connected "
            f"clusters; clusters under {MIN_BUILDING_AREA} m2, under {MIN_BUILDING_POINTS} returns or with a median roof height "
            f"under {MIN_BUILDING_HEIGHT} m are dropped. footprint = minimum rotated rectangle if the cluster fills at least 85 % "
            "of it (footprintKind 'rectangle'); otherwise the returns are rasterised at 0.8 m in the wall frame (the direction of the "
            "smallest bounding rectangle of the returns), closed, one-cell jogs removed, and the cell outline taken, so every edge is "
            "parallel or perpendicular to the walls "
            "('rectilinear'; a plain simplified outline, 'outline', only if that fails). "
            "groundZ = median of the ground TIN under the cluster. height = median of the roof returns above groundZ; "
            "eaveHeight = 5th and ridgeHeight = 98th percentile."
        ),
        "fields": {
            "footprint": "one ring [[x, y], ...], counter-clockwise, not closed",
            "height": "metres above groundZ: median roof return (use for a flat-roofed block)",
            "eaveHeight": "metres above groundZ: 5th percentile of roof returns",
            "ridgeHeight": "metres above groundZ: 98th percentile of roof returns",
            "osmMatches": "OpenStreetMap building ways overlapping at least 30 % of the smaller footprint",
        },
        "limitations": [
            "Footprints are of roofs as seen from above (eaves and canopies included), accurate to about one return spacing (0.7 m) plus the squaring-off; they are not surveyed walls.",
            "Adjoining buildings whose roofs touch come out as one cluster; small sheds and roofs under trees are missed or merged into vegetation by the vendor's classification.",
            "State of 26 January 2020. Buildings altered, built or removed since then are not reflected.",
            "osmFootprints are volunteer tracings (ODbL); they are listed for comparison and naming only.",
        ],
        "osmAttribution": step_osm.ATTRIBUTION,
        "osmLicence": "The osmFootprints array and every osmMatches entry derive from OpenStreetMap and are under the ODbL 1.0 (attribution, share-alike for the data).",
        "counts": {"lidar": len(blds), "osm": len(osm_blds), "lidarWithOsmMatch": sum(1 for b in blds if b["osmMatches"])},
        "buildings": blds,
        "osmFootprints": osm_blds,
    }
    _write(cache.data_dir / "buildings.json", doc, ("buildings", "osmFootprints"))
    log(f"structures: {doc['counts']} buildings")

    g1 = Grid(EXTENT, 1.0)
    tr, patches, spacing, cover = trees(pts, hag, g1)
    doc = common | {
        "sources": ["usgs-lidar-ga-central-2018"],
        "basis": "derived",
        "condition": "existing",
        "acquired": stats["acquisitionDatesUtc"],
        "method": (
            "Canopy height model: highest class-5 (high vegetation) return above the ground TIN per 1 m cell (2 m and higher), "
            f"Gaussian-smoothed (sigma 1 m). Crown tops = local maxima at least {spacing} m apart and {MIN_TREE_HEIGHT} m high; "
            "each top takes the canopy cells that drain to it (marker watershed); x, y = centroid of those cells, "
            f"radius = sqrt(area / pi) capped at {MAX_CROWN_RADIUS} m, height = highest return in the crown. patches = contiguous "
            "canopy of 400 m2 or more, outline simplified to 1.5 m."
        ),
        "fields": {"x": "crown centre east", "y": "crown centre north", "radius": "crown radius, metres", "height": "top above ground, metres",
                   "topX/topY": "position of the highest point", "crownAreaM2": "area of the cells assigned to the crown (before the radius cap)"},
        "limitations": [
            "Leaf-off winter flight (26 January 2020): returns come from branches, so deciduous crown tops and extents are underestimated.",
            "In closed canopy the crowns are a plausible partition of the canopy, not a count of stems.",
            "Class 5 as delivered also holds some poles, wires and signs; nothing was reclassified.",
        ],
        "canopyCoverShare": round(cover, 3),
        "counts": {"trees": len(tr), "patches": len(patches)},
        "trees": tr,
        "patches": patches,
    }
    _write(cache.data_dir / "vegetation.json", doc, ("trees", "patches"))
    log(f"structures: {len(tr)} tree crowns (spacing {spacing} m), {len(patches)} canopy patches, cover {cover:.2f}")


def _write(path, doc, list_keys):
    """Compact JSON with one list item per line."""
    head = {k: v for k, v in doc.items() if k not in list_keys}
    text = json.dumps(head, indent=2, ensure_ascii=False)[:-2]
    for key in list_keys:
        rows = ",\n".join("    " + json.dumps(item, separators=(",", ":"), ensure_ascii=False) for item in doc[key])
        text += f',\n  "{key}": [\n{rows}\n  ]'
    path.write_text(text + "\n}\n")
