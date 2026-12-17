"""Image-side measurements for the registration study: straightened strips, edges, 2-D correlation."""

from __future__ import annotations

import numpy as np
from scipy import ndimage

from site_frame import Grid
from site_paths import normals, tangents


def strip(raster, grid: Grid, path, half, step_o=0.05, order=1):
    """Sample a raster along normals of a path: rows = path vertices, columns = offsets -half..+half (left positive)."""
    path = np.asarray(path, dtype=np.float64)
    t = tangents(path, 3)
    n = normals(t)
    o = np.arange(-half, half + 1e-9, step_o)
    x = path[:, 0][:, None] + o[None, :] * n[:, 0][:, None]
    y = path[:, 1][:, None] + o[None, :] * n[:, 1][:, None]
    col = (x - grid.xmin) / grid.cell - 0.5
    row = (grid.ymax - y) / grid.cell - 0.5
    return o, ndimage.map_coordinates(np.asarray(raster, dtype=np.float32), [row, col], order=order, mode="constant", cval=np.nan)


def half_level_edges(o, prof, grass_level, min_contrast, road_half=2.5, max_out=16.0, sustain=1.5, smooth=0.3):
    """Pavement edges of a cross profile in which pavement is DARK and the verge bright.

    The pavement level is the median within +-road_half of the profile centre. Walking outwards on each side,
    the edge is where the smoothed profile first rises above the half level between pavement and verge and stays
    above it for `sustain` metres; the crossing is interpolated linearly. Returns (left, right) offsets or None.
    A symmetric blur moves neither half-level crossing, so resolution differences between sources cancel.
    """
    step = o[1] - o[0]
    ok = np.isfinite(prof)
    if ok.mean() < 0.9:
        return None, None, None
    p = np.interp(o, o[ok], prof[ok])
    p = ndimage.gaussian_filter1d(p, smooth / step, mode="nearest")
    road = float(np.median(p[np.abs(o) <= road_half]))
    if grass_level - road < min_contrast:
        return None, None, road
    level = road + 0.5 * (grass_level - road)
    need = int(round(sustain / step))
    out = []
    centre = int(np.argmin(np.abs(o)))
    for direction in (+1, -1):
        found = None
        i = centre
        while 0 <= i + direction * need < o.size and abs(o[i]) <= max_out:
            j = i + direction
            if p[i] < level <= p[j]:
                seg = p[j : j + direction * need : direction]
                if seg.size >= need and (seg >= level).mean() > 0.9:
                    frac = (level - p[i]) / (p[j] - p[i])
                    found = float(o[i] + direction * step * frac)
                    break
            i = j
        out.append(found)
    return out[0], out[1], road


def ncc_shift(ref, mov, valid, max_shift, min_valid=0.25, mov_valid=None):
    """Shift (in pixels) that best aligns `mov` to `ref` by normalised cross-correlation over the valid cells.

    Returns (d_col, d_row, peak) or None. A feature at (row, col) in ref is found at
    (row + d_row, col + d_col) in mov.
    """
    h, w = ref.shape
    m = max_shift
    core = (slice(m, h - m), slice(m, w - m))
    v = valid[core]
    if v.mean() < min_valid:
        return None
    a = ref[core][v].astype(np.float64)
    a = a - a.mean()
    na = np.sqrt((a**2).sum())
    if na == 0:
        return None
    scores = np.full((2 * m + 1, 2 * m + 1), np.nan)
    for dr in range(-m, m + 1):
        for dc in range(-m, m + 1):
            window = (slice(m + dr, h - m + dr), slice(m + dc, w - m + dc))
            # For two lidar images, the second validity mask moves with its samples.
            keep = v
            if mov_valid is not None:
                keep = v & mov_valid[window]
                if keep.mean() < min_valid:
                    continue
                a = ref[core][keep].astype(np.float64)
                a -= a.mean()
                na = np.sqrt((a**2).sum())
                if na == 0:
                    continue
            b = mov[window][keep].astype(np.float64)
            b = b - b.mean()
            nb = np.sqrt((b**2).sum())
            if nb > 0:
                scores[dr + m, dc + m] = (a * b).sum() / (na * nb)
    if not np.isfinite(scores).any():
        return None
    k = np.unravel_index(int(np.nanargmax(scores)), scores.shape)
    peak = float(scores[k])
    if k[0] in (0, 2 * m) or k[1] in (0, 2 * m):
        return None  # the best match is at the edge of the search: not a real peak
    dr = k[0] - m
    dc = k[1] - m
    # Parabolic sub-pixel refinement on each axis.
    def sub(a_, b_, c_):
        if not np.isfinite([a_, b_, c_]).all():
            return 0.0
        den = a_ - 2 * b_ + c_
        return 0.0 if den >= 0 else 0.5 * (a_ - c_) / den

    fr = sub(scores[k[0] - 1, k[1]], peak, scores[k[0] + 1, k[1]])
    fc = sub(scores[k[0], k[1] - 1], peak, scores[k[0], k[1] + 1])
    # Sharpness: how far the correlation has fallen 1 m... callers use the peak value and the spread between tiles.
    return dc + fc, dr + fr, peak


def tile_shifts(ref, mov, valid, grid: Grid, tile=100.0, spacing=80.0, max_shift_m=4.5, limit=240.0, min_peak=0.3, mov_valid=None):
    """NCC shifts on a lattice of tiles. Returns records with the shift in METRES east/north of mov relative to ref."""
    m = int(round(max_shift_m / grid.cell))
    half = int(round(tile / 2 / grid.cell))
    out = []
    centres = np.arange(-limit, limit + 1e-9, spacing)
    for cy in centres:
        for cx in centres:
            col = int(round((cx - grid.xmin) / grid.cell))
            row = int(round((grid.ymax - cy) / grid.cell))
            r0, r1, c0, c1 = row - half - m, row + half + m, col - half - m, col + half + m
            if r0 < 0 or c0 < 0 or r1 > grid.nrows or c1 > grid.ncols:
                continue
            tile_area = (slice(r0, r1), slice(c0, c1))
            mask = None if mov_valid is None else mov_valid[tile_area]
            res = ncc_shift(ref[tile_area], mov[tile_area], valid[tile_area], m, mov_valid=mask)
            if res is None:
                continue
            dc, dr, peak = res
            if peak < min_peak:
                continue
            support = valid[tile_area]
            if mask is not None:
                r, c = round(dr), round(dc)
                support = support[m:-m, m:-m] & mask[m+r:m+r+2*half, m+c:m+c+2*half]
            out.append({"x": float(cx), "y": float(cy), "dx": round(dc * grid.cell, 3), "dy": round(-dr * grid.cell, 3),
                        "peak": round(peak, 3), "validShare": round(float(support.mean()), 2)})
    return out


def robust(values):
    """Median, MAD-based sigma, and interquartile range of a list."""
    v = np.asarray([x for x in values if x is not None and np.isfinite(x)], dtype=np.float64)
    if v.size == 0:
        return {"n": 0}
    med = float(np.median(v))
    return {"n": int(v.size), "median": round(med, 3), "madSigma": round(float(1.4826 * np.median(np.abs(v - med))), 3),
            "p16": round(float(np.percentile(v, 16)), 3), "p84": round(float(np.percentile(v, 84)), 3),
            "standardErrorOfMedian": round(float(1.2533 * 1.4826 * np.median(np.abs(v - med)) / np.sqrt(v.size)), 3)}
