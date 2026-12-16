"""Surface classes for the core (x, y in [-200, 200]) at 0.25 m, from lidar intensity, NDVI and flatness.

Classes (uint8): 0 unknown (no ground information), 1 asphalt roadway, 2 asphalt parking/driveway,
3 concrete, 4 ballast, 5 vegetation, 6 building, 7 other (gravel, bare soil, anything unresolved).

What decides each class is written into data/site/pavement.json ("rules"). The lidar decides the geometry
(it is the registration reference); NAIP 2025 NDVI and brightness only vote on vegetation and concrete and
are NOT shifted to the lidar (they sit about 0.7 m west of it: see registration.json), so the outlines of
those two classes are that much softer.
"""

from __future__ import annotations

import json

import numpy as np
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage
from shapely.geometry import LineString, shape
from shapely.ops import unary_union

import step_lidar
import step_naip
import step_osm
from site_frame import FRAME_ID, ORIGIN_LAT, ORIGIN_LON, PAVEMENT_CORE, Grid
from site_raster import bin_stat, fill_nearest, sample_bilinear, smooth_fill, write_geotiff, write_png

CELL = 0.25
DARK_MAX = 4700.0  # raw intensity: asphalt and ballast are below this (asphalt median about 2700, grass about 8500)
CONCRETE_RANGE = (4700.0, 8200.0)
VEG_MIN = 6200.0
ROUGH_SMOOTH_MAX = 0.035  # metres: local roughness below which a surface counts as paved-smooth
BALLAST_HALF_WIDTH = 2.6
ROAD_HALF_WIDTH = {"primary": 9.5, "secondary": 7.5, "tertiary": 6.0, "residential": 5.0, "unclassified": 5.0}
ROAD_CONNECT = 1.5  # roadway must be dark asphalt connected to within this distance of a public-road centreline
COLOURS = {0: (0, 0, 0), 1: (70, 70, 80), 2: (130, 130, 160), 3: (235, 225, 200), 4: (150, 110, 60), 5: (60, 150, 60), 6: (200, 50, 50), 7: (215, 190, 120)}
NAMES = {0: "unknown", 1: "asphalt-roadway", 2: "asphalt-parking-driveway", 3: "concrete", 4: "ballast", 5: "vegetation", 6: "building", 7: "other"}


def _polygons(mask, grid, min_area, simplify, min_hole):
    """Vectorise a boolean raster: list of polygons, each a list of rings (outer first), rings not closed."""
    transform = from_origin(grid.xmin, grid.ymax, grid.cell, grid.cell)
    geoms = [shape(g) for g, v in features.shapes(mask.astype(np.uint8), mask=mask, transform=transform, connectivity=4) if v == 1]
    out = []
    for geom in geoms:
        geom = geom.buffer(0).simplify(simplify, preserve_topology=True)
        parts = geom.geoms if geom.geom_type == "MultiPolygon" else [geom]
        for poly in parts:
            if poly.is_empty or poly.area < min_area:
                continue
            rings = [[[round(x, 2), round(y, 2)] for x, y in list(poly.exterior.coords)[:-1]]]
            if not poly.exterior.is_ccw:
                rings[0] = rings[0][::-1]
            for hole in poly.interiors:
                from shapely.geometry import Polygon

                if Polygon(hole).area >= min_hole:
                    ring = [[round(x, 2), round(y, 2)] for x, y in list(hole.coords)[:-1]]
                    rings.append(ring if not hole.is_ccw else ring[::-1])
            out.append((poly.area, rings))
    out.sort(key=lambda t: (-t[0], t[1][0][0]))
    return [r for _, r in out], [round(a, 1) for a, _ in out]


def run(cache, log):
    grid = Grid(PAVEMENT_CORE, CELL)
    pts = step_lidar.load_points(cache)
    hag = np.load(cache.work / "lidar_hag.npy")
    ok = (pts["flags"] & 0b0100) == 0
    xs, ys = grid.centres()
    gx, gy = np.meshgrid(xs, ys)

    # Lidar intensity of ground returns, filled up to 1.5 m; beyond that the ground is unknown.
    g = ok & (pts["cls"] == 2)
    raw = bin_stat(grid, pts["x"][g], pts["y"][g], pts["intensity"][g], "mean")
    # Measure support from real returns only. A smoothed cell cannot extend the fill radius.
    intensity = fill_nearest(raw, max_distance_cells=1.5 / CELL)
    smooth = smooth_fill(raw, 0.5 / CELL)
    use = np.isnan(raw) & np.isfinite(intensity) & np.isfinite(smooth)
    intensity[use] = smooth[use]
    known = ~np.isnan(intensity)
    intensity = ndimage.median_filter(np.nan_to_num(intensity, nan=0.0), size=3)

    # Flatness: spread of ground returns about a local mean plane (1.5 m), from the 0.5 m DEM.
    with np.load(cache.work / "rasters_50cm.npz") as z:
        dem = z["dem"].astype(np.float64)
    from site_frame import EXTENT

    g50 = Grid(EXTENT, 0.5)
    resid = dem - ndimage.uniform_filter(dem, size=7)
    rough50 = np.sqrt(np.maximum(ndimage.uniform_filter(resid**2, size=5) - ndimage.uniform_filter(resid, size=5) ** 2, 0.0))
    rough = sample_bilinear(rough50, g50, gx, gy)

    # NAIP 2025 NDVI and brightness on the same grid (bilinear, as delivered: no shift).
    rgbn, ndvi_img, ngrid = step_naip.load(cache, step_naip_year())
    ndvi = sample_bilinear(ndvi_img, ngrid, gx, gy)
    bright = sample_bilinear(rgbn[:3].astype(np.float32).mean(axis=0), ngrid, gx, gy)

    # Buildings and canopy from the classified returns.
    b = pts["cls"] == 6
    building = ndimage.binary_closing(bin_stat(grid, pts["x"][b], pts["y"][b], None, "count") > 0, structure=np.ones((5, 5), bool))
    building = ndimage.binary_fill_holes(building)
    c = (pts["cls"] == 5) & (hag >= 2.0)
    canopy = ndimage.binary_closing(bin_stat(grid, pts["x"][c], pts["y"][c], None, "count") > 0, structure=np.ones((5, 5), bool))

    dark = known & (intensity < DARK_MAX)
    smooth = rough < ROUGH_SMOOTH_MAX
    asphalt = dark & smooth
    asphalt = ndimage.binary_opening(ndimage.binary_closing(asphalt, structure=np.ones((3, 3), bool)), structure=np.ones((5, 5), bool))
    asphalt &= ~building

    # Ballast: dark cells within BALLAST_HALF_WIDTH of the lidar track centreline, except where a road crosses.
    track = np.load(cache.work / "track_lidar.npy")[:, :2]
    track_ls = LineString(track)
    near_track = features.rasterize([(track_ls.buffer(BALLAST_HALF_WIDTH), 1)], out_shape=grid.shape,
                                    transform=from_origin(grid.xmin, grid.ymax, CELL, CELL), dtype="uint8").astype(bool)

    # Roadway corridors from OpenStreetMap public-road centrelines (a guide to split roadway from lots; not a position source).
    osm = step_osm.load(cache)
    corridors, seeds = [], []
    for r in osm["roads"]:
        half = ROAD_HALF_WIDTH.get(r["highway"])
        if half is None or len(r["line"]) < 2:
            continue
        ls = LineString(r["line"])
        corridors.append(ls.buffer(half, cap_style=2))
        seeds.append(ls.buffer(ROAD_CONNECT))
    transform = from_origin(grid.xmin, grid.ymax, CELL, CELL)
    corridor = features.rasterize([(unary_union(corridors), 1)], out_shape=grid.shape, transform=transform, dtype="uint8").astype(bool)
    seed = features.rasterize([(unary_union(seeds), 1)], out_shape=grid.shape, transform=transform, dtype="uint8").astype(bool)
    crossing_road = corridor & near_track & asphalt  # the road surface over the track
    ballast = near_track & known & (intensity < VEG_MIN) & ~building & ~(corridor & ndimage.binary_dilation(seed, iterations=int(4.0 / CELL)))
    in_corridor = asphalt & corridor & ~ballast
    lab, n = ndimage.label(in_corridor)
    touching = np.unique(lab[seed & in_corridor])
    roadway = np.isin(lab, touching[touching > 0]) | crossing_road
    # Paint (lane lines, arrows, stop bars) is bright in the lidar and leaves slits in the roadway: close them (1.5 m).
    roadway = ndimage.binary_closing(roadway, structure=np.ones((7, 7), bool)) & corridor & ~building & ~ballast
    # Dark, smooth ground under tree canopy that is green from above is forest floor more often than pavement: not asphalt.
    under_green_canopy = canopy & (ndvi > 0.15)
    parking = asphalt & ~roadway & ~ballast & ~under_green_canopy
    parking = ndimage.binary_opening(parking, structure=np.ones((5, 5), bool))

    concrete = (known & ~asphalt & ~building & ~ballast & smooth & (intensity >= CONCRETE_RANGE[0]) & (intensity < CONCRETE_RANGE[1])
                & (ndvi < 0.0) & (bright > 185.0))
    concrete = ndimage.binary_opening(concrete, structure=np.ones((3, 3), bool))
    vegetation = known & ~asphalt & ~building & ~ballast & ~concrete & ((intensity >= VEG_MIN) | (ndvi > 0.12))

    cls = np.zeros(grid.shape, dtype=np.uint8)
    cls[known] = 7
    cls[vegetation] = 5
    cls[concrete] = 3
    cls[parking] = 2
    cls[roadway] = 1
    cls[ballast] = 4
    cls[building] = 6
    cls[~known & canopy & ~building] = 5  # no ground return under dense canopy: counted as vegetation

    out = cache.analysis
    write_geotiff(out / "pavement_classes_25cm.tif", cls, grid, nodata=0)
    rgb = np.zeros(grid.shape + (3,), dtype=np.uint8)
    for k, colour in COLOURS.items():
        rgb[cls == k] = colour
    write_png(out / "pavement_classes_25cm.png", rgb, grid)
    write_geotiff(out / "pavement_features_25cm.tif", np.stack([intensity.astype(np.float32), np.nan_to_num(rough, nan=-1).astype(np.float32),
                                                                np.nan_to_num(ndvi, nan=-2).astype(np.float32), np.nan_to_num(bright, nan=-1).astype(np.float32)]), grid)
    np.save(cache.work / "pavement_classes_25cm.npy", cls)

    area = {NAMES[k]: round(float((cls == k).sum()) * CELL * CELL, 0) for k in NAMES}
    road_polys, road_areas = _polygons(roadway, grid, 25.0, 0.35, 6.0)
    park_polys, park_areas = _polygons(parking, grid, 20.0, 0.5, 6.0)
    conc_polys, conc_areas = _polygons(concrete, grid, 8.0, 0.35, 4.0)
    ball_polys, ball_areas = _polygons(ballast, grid, 25.0, 0.5, 6.0)
    doc = {
        "frame": FRAME_ID,
        "origin": {"lon": ORIGIN_LON, "lat": ORIGIN_LAT},
        "sources": ["usgs-lidar-ga-central-2018", "usda-naip", "openstreetmap"],
        "basis": "estimated",
        "condition": "existing",
        "extent": {"x0": PAVEMENT_CORE[0], "y0": PAVEMENT_CORE[1], "x1": PAVEMENT_CORE[2], "y1": PAVEMENT_CORE[3]},
        "coordinates": "local metres [x east, y north]",
        "polygonFormat": "a polygon is an array of rings; the first ring is the outer boundary (counter-clockwise), later rings are holes (clockwise); rings are NOT closed",
        "rasterCell": CELL,
        "effectiveResolution": "about 1 m: the 0.25 m raster is interpolated from ground returns 0.7 m apart, then opened/closed by 0.5-1 m; outlines are simplified to 0.35-0.5 m",
        "rules": {
            "asphalt": f"ground-return intensity below {DARK_MAX:.0f} (raw units; asphalt median about 2700, grass about 8500) and local roughness of the ground below {ROUGH_SMOOTH_MAX} m, not under a building return",
            "roadway": "asphalt inside a corridor about an OpenStreetMap public road (half width: primary 9.5 m, secondary 7.5 m, residential 5 m) and connected, within the corridor, to within 1.5 m of that centreline. "
                       "OpenStreetMap is used only to tell the street from the lots beside it; where a lot's asphalt runs unbroken into the street the corridor edge is the boundary, which is an assumption, not an observed edge",
            "parking": "all other asphalt (parking lots, driveways, private drives, service roads), except dark smooth ground under lidar tree canopy where NAIP 2025 NDVI is above 0.15 (forest floor); "
                       "pavement under overhanging trees is lost by that rule",
            "roadwayPaint": "slits left by lane paint (bright in the lidar) are closed over 1.5 m inside the corridor",
            "concrete": f"smooth, intensity {CONCRETE_RANGE[0]:.0f}-{CONCRETE_RANGE[1]:.0f}, NAIP 2025 NDVI below 0 and brightness above 185. Tentative: bright gravel and bare compacted soil pass the same test, and narrow kerbs and sidewalks (under 1 m) are below the resolution",
            "ballast": f"non-vegetated ground within {BALLAST_HALF_WIDTH} m of the lidar track centreline, except on a public-road corridor (the crossing surface is roadway). By position only: ballast and asphalt have the same intensity",
            "vegetation": f"intensity at or above {VEG_MIN:.0f} or NAIP 2025 NDVI above 0.12; also ground with no return under tree canopy",
            "building": "lidar class 6 returns, closed and filled",
            "other": "everything else with ground returns (gravel, bare soil, rough or mid-intensity surfaces)",
        },
        "limitations": [
            "Lidar of 26 January 2020; NAIP of 15 October 2025. Paving done between those dates follows the lidar where the two disagree.",
            "Vehicles parked or stopped during the lidar pass leave holes or 'other' patches in the pavement (their returns are class 1, not ground).",
            "Lane lines, stop bars, kerbs and tapers are NOT in this file; it is surface type only.",
            "NAIP is not shifted to the lidar (it lies about 0.7 m west and 0.1-0.35 m north of it), which softens the vegetation and concrete outlines by that much.",
        ],
        "areasM2": area,
        "counts": {"roadway": len(road_polys), "parking": len(park_polys), "concrete": len(conc_polys), "ballast": len(ball_polys)},
        "polygonAreasM2": {"roadway": road_areas, "parking": park_areas, "concrete": conc_areas, "ballast": ball_areas},
        "roadway": road_polys,
        "parking": park_polys,
        "concrete": conc_polys,
        "ballast": ball_polys,
    }
    keys = ("roadway", "parking", "concrete", "ballast")
    head = {k: v for k, v in doc.items() if k not in keys}
    text = json.dumps(head, indent=1, ensure_ascii=False)[:-2]
    for key in keys:
        rows = ",\n".join("  " + json.dumps(p, separators=(",", ":")) for p in doc[key])
        text += f',\n "{key}": [\n{rows}\n ]'
    (cache.data_dir / "pavement.json").write_text(text + "\n}\n")
    log(f"pavement: areas {area}; polygons {doc['counts']}; pavement.json {(cache.data_dir / 'pavement.json').stat().st_size} bytes")


def step_naip_year():
    return int(step_naip.PRIMARY.split("_")[-1][:4])
