"""Analysis rasters from the lidar, written to the cache (not committed).

All rasters are north-up and cell-registered in the local frame: GeoTIFF (CRS = the site aeqd projection)
plus an 8-bit PNG with an ESRI world file (.pgw) for viewing.
"""

from __future__ import annotations

import json

import numpy as np

import step_lidar
import step_terrain
from site_frame import EXTENT, Grid
from site_raster import bin_stat, fill_nearest, hillshade, smooth_fill, stretch8, write_geotiff, write_png

CLASS_COLOURS = {
    0: (0, 0, 0),
    1: (200, 200, 200),  # unclassified
    2: (150, 110, 70),  # ground
    3: (170, 220, 120),
    4: (90, 190, 90),
    5: (20, 120, 40),  # high vegetation
    6: (220, 40, 40),  # building
    7: (255, 0, 255),
}


def intensity_raster(pts, grid, classes=(1, 2)):
    """Mean intensity of the chosen classes per cell; (raw with NaN gaps, filled, count)."""
    keep = np.isin(pts["cls"], classes) & ((pts["flags"] & 0b0100) == 0)
    raw = bin_stat(grid, pts["x"][keep], pts["y"][keep], pts["intensity"][keep], "mean")
    count = bin_stat(grid, pts["x"][keep], pts["y"][keep], None, "count")
    # Fill: Gaussian-weighted neighbours (sigma 0.35 m), then nearest cell up to 2 m; beyond that stays empty.
    smooth = smooth_fill(raw, 0.35 / grid.cell)
    filled = np.where(np.isnan(raw), smooth, raw)
    filled = fill_nearest(filled, max_distance_cells=2.0 / grid.cell)
    return raw, filled, count


def run(cache, log):
    pts = step_lidar.load_points(cache)
    surface = step_terrain.GroundSurface(pts)
    out = cache.analysis
    index = {}

    # Ground elevation, cell-registered at 0.5 m over the whole extent.
    g50 = Grid(EXTENT, 0.5)
    xs, ys = g50.centres()
    gx, gy = np.meshgrid(xs, ys)
    dem = surface.z_at(gx, gy)
    dist = surface.distance(gx, gy)
    write_geotiff(out / "dem_ground_50cm.tif", dem.astype(np.float32), g50)
    index["dem_ground_50cm.tif"] = "TIN of class-2 returns at 0.5 m cell centres, float32 metres NAVD88"
    for zf in (1, 5):
        hs = hillshade(dem, g50.cell, z_factor=zf)
        write_png(out / f"hillshade_50cm_z{zf}.png", hs, g50)
        write_geotiff(out / f"hillshade_50cm_z{zf}.tif", hs, g50)
        index[f"hillshade_50cm_z{zf}.tif"] = f"hillshade of the ground DEM, sun azimuth 315, altitude 45, vertical exaggeration {zf}"
    # Slope (degrees) and local relief (z minus a 15 m mean) help to see embankments and the track bed.
    dzdy, dzdx = np.gradient(dem, g50.cell)
    slope = np.degrees(np.arctan(np.hypot(dzdx, dzdy))).astype(np.float32)
    write_geotiff(out / "slope_50cm.tif", slope, g50)
    index["slope_50cm.tif"] = "ground slope in degrees"

    # Intensity of ground + unclassified returns.
    for cell, tag in ((0.25, "25cm"), (0.5, "50cm")):
        g = Grid(EXTENT, cell)
        raw, filled, count = intensity_raster(pts, g)
        write_geotiff(out / f"intensity_{tag}.tif", np.stack([np.nan_to_num(filled, nan=0).astype(np.float32),
                                                             np.nan_to_num(raw, nan=0).astype(np.float32),
                                                             count.astype(np.float32)]), g, nodata=0)
        lo, hi = np.nanpercentile(raw, [1, 99])
        write_png(out / f"intensity_{tag}.png", stretch8(filled, lo, hi, gamma=0.6), g)
        index[f"intensity_{tag}.tif"] = (
            "lidar intensity (raw 16-bit units) of class 1+2 returns: band 1 gap-filled mean, band 2 unfilled mean (0 = no return), "
            f"band 3 returns per cell; {round(float((count > 0).mean()) * 100, 1)} % of cells hold a return"
        )
        np.save(cache.work / f"intensity_{tag}.npy", filled.astype(np.float32))
        np.save(cache.work / f"intensity_raw_{tag}.npy", raw.astype(np.float32))

    # Height above ground of high vegetation (5) and buildings (6): highest return per 0.5 m cell.
    ground_at_pts = surface.z_at(pts["x"], pts["y"])
    hag = pts["z"] - ground_at_pts
    np.save(cache.work / "lidar_hag.npy", hag.astype(np.float32))
    bands = []
    for cls in (5, 6):
        keep = pts["cls"] == cls
        bands.append(np.nan_to_num(bin_stat(g50, pts["x"][keep], pts["y"][keep], hag[keep], "max"), nan=-1).astype(np.float32))
    write_geotiff(out / "height_above_ground_class5_class6_50cm.tif", np.stack(bands), g50, nodata=-1)
    both = np.maximum(bands[0], bands[1])
    write_png(out / "height_above_ground_50cm.png", stretch8(np.where(both < 0, np.nan, both), 0, 25), g50)
    index["height_above_ground_class5_class6_50cm.tif"] = "highest return above the ground TIN per cell, metres: band 1 class 5 (high vegetation), band 2 class 6 (building); -1 = none"

    # Classification: building > high vegetation > ground > unclassified, per 0.5 m cell.
    cls_raster = np.zeros(g50.shape, dtype=np.uint8)
    for cls in (1, 2, 5, 6):
        keep = pts["cls"] == cls
        cls_raster[bin_stat(g50, pts["x"][keep], pts["y"][keep], None, "count") > 0] = cls
    write_geotiff(out / "classification_50cm.tif", cls_raster, g50, nodata=0)
    rgb = np.zeros(g50.shape + (3,), dtype=np.uint8)
    for cls, colour in CLASS_COLOURS.items():
        rgb[cls_raster == cls] = colour
    write_png(out / "classification_50cm.png", rgb, g50)
    index["classification_50cm.tif"] = "ASPRS class per cell with priority 6 (building) > 5 (high vegetation) > 2 (ground) > 1 (unclassified); 0 = no return"

    # Unclassified returns a little above the ground (rails, kerb tops, vehicles, signs): height above ground.
    keep = (pts["cls"] == 1) & (hag > -0.5) & (hag < 6)
    low = bin_stat(g50, pts["x"][keep], pts["y"][keep], hag[keep], "max")
    write_geotiff(out / "class1_height_above_ground_50cm.tif", np.nan_to_num(low, nan=-1).astype(np.float32), g50, nodata=-1)
    index["class1_height_above_ground_50cm.tif"] = "highest class-1 (unclassified) return above the ground TIN per cell, metres, -1 = none"

    np.savez(cache.work / "rasters_50cm.npz", dem=dem.astype(np.float32), dist=dist.astype(np.float32), slope=slope,
             hag5=bands[0], hag6=bands[1], cls=cls_raster)
    (out / "INDEX.json").write_text(json.dumps({"frame": "sweetwater-site/1", "layout": g50.describe() | {"note": "0.25 m rasters use the same bounds"}, "files": index}, indent=1) + "\n")
    log(f"rasters: {len(index)} rasters in {out}")
