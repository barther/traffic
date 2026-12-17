"""Gridding helpers and writers for the analysis rasters (north-up, cell-registered, local frame)."""

from __future__ import annotations

import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_origin
from scipy import ndimage

from site_frame import PROJ4, Grid


def bin_stat(grid: Grid, x, y, v, stat="mean"):
    """Per-cell mean/max/min/count of point values. Empty cells are NaN (count: 0)."""
    row, col, inside = grid.index(x, y)
    flat = row[inside] * grid.ncols + col[inside]
    n = grid.nrows * grid.ncols
    count = np.bincount(flat, minlength=n).astype(np.float64)
    if stat == "count":
        return count.reshape(grid.shape)
    vals = np.asarray(v, dtype=np.float64)[inside]
    if stat == "mean":
        total = np.bincount(flat, weights=vals, minlength=n)
        with np.errstate(invalid="ignore", divide="ignore"):
            out = total / count
    elif stat in ("max", "min"):
        out = np.full(n, -np.inf if stat == "max" else np.inf)
        (np.maximum if stat == "max" else np.minimum).at(out, flat, vals)
        out[count == 0] = np.nan
    else:
        raise ValueError(stat)
    return out.reshape(grid.shape)


def fill_nearest(a, max_distance_cells=None):
    """Replace NaN by the value of the nearest valid cell (optionally only within a distance)."""
    invalid = np.isnan(a)
    if not invalid.any():
        return a.copy()
    dist, idx = ndimage.distance_transform_edt(invalid, return_indices=True)
    out = a[tuple(idx)]
    if max_distance_cells is not None:
        out[dist > max_distance_cells] = np.nan
    return out


def smooth_fill(a, sigma_cells):
    """Normalised Gaussian convolution: a smooth estimate that ignores NaN cells."""
    valid = ~np.isnan(a)
    num = ndimage.gaussian_filter(np.where(valid, a, 0.0), sigma_cells, mode="nearest")
    den = ndimage.gaussian_filter(valid.astype(np.float64), sigma_cells, mode="nearest")
    with np.errstate(invalid="ignore", divide="ignore"):
        out = num / den
    out[den < 1e-3] = np.nan
    return out


def bounded_fill(raw, sigma_cells, radius_cells):
    """Smooth gaps only within radius of an original observation."""
    filled = fill_nearest(raw, max_distance_cells=radius_cells)
    smooth = smooth_fill(raw, sigma_cells)
    use = np.isnan(raw) & np.isfinite(filled) & np.isfinite(smooth)
    filled[use] = smooth[use]
    return filled


def median_known(a):
    """3 by 3 median of measured or supported neighbours, preserving the unknown mask."""
    known = np.isfinite(a)
    out = ndimage.median_filter(a, size=3)
    # Only windows touching a gap need a slower masked reduction.
    edge = known & ~ndimage.minimum_filter(known, size=3)
    windows = np.lib.stride_tricks.sliding_window_view(np.pad(a, 1, mode="symmetric"), (3, 3))
    out[edge] = np.nanmedian(windows[edge], axis=(1, 2))
    out[~known] = np.nan
    return out


def hillshade(z, cell, azimuth=315.0, altitude=45.0, z_factor=1.0):
    """Standard hillshade of a north-up elevation raster (row 0 = north). Returns 0..255 uint8."""
    dz_dy, dz_dx = np.gradient(z * z_factor, cell)  # rows increase southwards
    dz_dy = -dz_dy  # now the rise northwards
    slope = np.arctan(np.hypot(dz_dx, dz_dy))
    # The direction the slope faces (downhill), counter-clockwise from east: (-dz/dx, -dz/dy north). With +dz_dy here
    # the light came from 225 degrees (south-west) where 315 was asked for.
    aspect = np.arctan2(-dz_dy, -dz_dx)
    az = np.radians(360.0 - azimuth + 90.0)
    alt = np.radians(altitude)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    return np.clip(shade * 255.0, 0, 255).astype(np.uint8)


def stretch8(a, lo=None, hi=None, p=(1, 99), gamma=1.0):
    """Percentile stretch to uint8 (NaN -> 0)."""
    valid = a[np.isfinite(a)]
    if lo is None:
        lo = float(np.percentile(valid, p[0]))
    if hi is None:
        hi = float(np.percentile(valid, p[1]))
    out = np.clip((a - lo) / max(hi - lo, 1e-9), 0, 1) ** gamma
    out = np.where(np.isfinite(a), out, 0.0)
    return (out * 255.0 + 0.5).astype(np.uint8)


def write_geotiff(path, array, grid: Grid, nodata=None):
    """Write a (rows, cols) or (bands, rows, cols) array as a GeoTIFF georeferenced in the local frame."""
    a = np.asarray(array)
    if a.ndim == 2:
        a = a[None]
    profile = {
        "driver": "GTiff",
        "height": grid.nrows,
        "width": grid.ncols,
        "count": a.shape[0],
        "dtype": a.dtype.name,
        "crs": PROJ4,
        "transform": from_origin(grid.xmin, grid.ymax, grid.cell, grid.cell),
        "compress": "deflate",
        "predictor": 2 if a.dtype.kind in "iu" else 3,
    }
    if nodata is not None:
        profile["nodata"] = nodata
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(a)


def write_png(path, array8, grid: Grid | None = None):
    """Write a uint8 (rows, cols) or (rows, cols, 3) PNG, with an ESRI world file (.pgw) if a grid is given."""
    Image.fromarray(np.asarray(array8)).save(path, optimize=True)
    if grid is not None:
        with open(str(path)[:-4] + ".pgw", "w") as f:
            f.write(grid.world_file())


def sample_bilinear(a, grid: Grid, x, y):
    """Bilinear sample of a cell-registered raster at local coordinates (NaN outside)."""
    fx = (np.asarray(x, dtype=np.float64) - grid.xmin) / grid.cell - 0.5
    fy = (grid.ymax - np.asarray(y, dtype=np.float64)) / grid.cell - 0.5
    return ndimage.map_coordinates(a, [fy, fx], order=1, mode="constant", cval=np.nan)
