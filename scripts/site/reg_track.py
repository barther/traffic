"""Locating the railroad track in the lidar, independently of every other source.

1. Seed: the only outside fact used is that the crossing is within a few metres of the frame origin.
2. Coarse: a column-wise ridge score on the ground DEM (track bed higher than the ground 4 m to either side)
   followed by dynamic programming gives the ridge near the origin; from x = -40 and x = +40 the ridge is then
   followed outwards in 5 m steps with profiles perpendicular to the current heading.
3. Fine: in a window about each station the ground returns' heights (grade removed) are profiled across the
   track. The two rails show as two bumps a few centimetres high 1.5 m apart; a two-bump template is slid
   across the profile and the best match is the track centre for that station.
4. A smoothing spline through the accepted stations is the centreline.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

from site_frame import EXTENT, Grid
from site_paths import arclength, clip_to_box, normals, resample, smooth_path, tangents

GAUGE = 1.435
RAIL_SPACING = 1.507  # centre to centre of the rail heads for standard gauge
STEP = 5.0
WINDOW_HALF = 7.5  # metres along the track either side of a station
PROFILE_STEP = 0.05
KERNEL_SIGMA = 0.12
RAIL_SIGMA = 0.22  # the rail head seen through a 0.5 m laser footprint


class Cloud:
    """Ground + unclassified, non-withheld returns with a spatial index."""

    def __init__(self, pts, classes=(1, 2)):
        keep = np.isin(pts["cls"], classes) & ((pts["flags"] & 0b0100) == 0)
        self.x, self.y, self.z = pts["x"][keep], pts["y"][keep], pts["z"][keep]
        self.intensity = pts["intensity"][keep].astype(np.float64)
        self.cls = pts["cls"][keep]
        self.tree = cKDTree(np.column_stack([self.x, self.y]))

    def window(self, p, t, half_s, half_o):
        idx = np.asarray(self.tree.query_ball_point(p, float(np.hypot(half_s, half_o))), dtype=np.int64)
        if idx.size == 0:
            return idx, np.empty(0), np.empty(0)
        dx, dy = self.x[idx] - p[0], self.y[idx] - p[1]
        s = dx * t[0] + dy * t[1]
        o = -dx * t[1] + dy * t[0]
        keep = (np.abs(s) <= half_s) & (np.abs(o) <= half_o)
        return idx[keep], s[keep], o[keep]


def coarse_seed(dem, grid: Grid):
    """Ridge near the origin by dynamic programming; returns y at x = -40 .. +40 (every 0.5 m)."""
    top = ndimage.uniform_filter1d(dem, size=5, axis=0)
    side = ndimage.uniform_filter1d(dem, size=4, axis=0)
    off = 8  # 4 m
    score = top - np.maximum(np.roll(side, off, axis=0), np.roll(side, -off, axis=0))
    score[: off + 2] = -1
    score[-off - 2 :] = -1
    score = ndimage.uniform_filter1d(np.clip(score, -0.3, 0.8), size=9, axis=1)
    xs, ys = grid.centres()
    c0 = int(np.argmin(np.abs(xs - 0.25)))

    def run(cols):
        best = np.where(np.abs(ys) < 6.0, 0.0, -1e9)  # the crossing is within a few metres of the origin
        back = []
        for c in cols:
            cand = np.stack([np.r_[-1e9, best[:-1]], best, np.r_[best[1:], -1e9]])
            back.append(cand.argmax(axis=0))
            best = cand.max(axis=0) + score[:, c]
        r = int(best.argmax())
        path = []
        for arg in reversed(back):
            path.append(r)
            r = r + (arg[r] - 1)
        return path[::-1]

    c_w = int(np.argmin(np.abs(xs + 60.0)))
    c_e = int(np.argmin(np.abs(xs - 60.0)))
    east = run(range(c0, c_e + 1))
    west = run(range(c0 - 1, c_w - 1, -1))
    rows = np.r_[west[::-1], east]
    return np.column_stack([xs[c_w : c_e + 1], ys[rows]])


def ridge_centre(cloud, p, t, half_s=5.0, search=3.0):
    """Centre of the track-bed crown in a perpendicular profile: (score, offset) or None."""
    idx, s, o = cloud.window(p, t, half_s, 8.0)
    if idx.size < 80:
        return None
    z = cloud.z[idx]
    near = np.abs(o) < 2.0
    if near.sum() < 10:
        return None
    zr = z - np.polyval(np.polyfit(s[near], z[near], 1), s)
    edges = np.arange(-8.0, 8.0 + 1e-9, 0.25)
    ctr = (edges[:-1] + edges[1:]) / 2
    b = np.clip(np.floor((o + 8.0) / 0.25).astype(int), 0, ctr.size - 1)
    prof = np.full(ctr.size, np.nan)
    for i in np.unique(b):
        q = b == i
        if q.sum() >= 2:
            prof[i] = np.median(zr[q])
    ok = ~np.isnan(prof)
    if ok.sum() < 0.7 * ctr.size:
        return None
    prof = np.interp(ctr, ctr[ok], prof[ok])
    best = None
    for o0 in np.arange(-search, search + 1e-9, 0.05):
        d = ctr - o0
        top = prof[np.abs(d) <= 1.5]
        left = prof[(d >= -4.0) & (d <= -2.6)]
        right = prof[(d >= 2.6) & (d <= 4.0)]
        sc = top.mean() - max(left.mean(), right.mean()) - 2.0 * top.std()
        if best is None or sc > best[0]:
            best = (float(sc), float(o0))
    return best


def follow(cloud, seed_points, direction):
    """Follow the ridge outwards from the end of `seed_points` (ordered in the direction of travel)."""
    pts = [np.asarray(p, dtype=np.float64) for p in seed_points]
    x0, y0, x1, y1 = EXTENT
    misses = 0
    while True:
        heading = pts[-1] - pts[-4]
        heading /= np.hypot(*heading)
        guess = pts[-1] + STEP * heading
        if not (x0 - 15 <= guess[0] <= x1 + 15 and y0 - 15 <= guess[1] <= y1 + 15):
            break
        t = heading if direction > 0 else -heading  # profiles always use a west-to-east tangent
        found = ridge_centre(cloud, guess, t, search=1.5)
        if found is None or found[0] < 0.08:
            misses += 1
            pts.append(guess)  # bridge (the road crossing, or the edge of the point cloud)
            if misses > 6:
                break
            continue
        misses = 0
        n = np.array([-t[1], t[0]])
        pts.append(guess + found[1] * n)
    return np.array(pts)


def coarse_path(cloud, dem, grid):
    seed = coarse_seed(dem, grid)
    west_seed = seed[(seed[:, 0] >= -60) & (seed[:, 0] <= -40)][::-1][::10]  # travelling west, 5 m apart
    east_seed = seed[(seed[:, 0] >= 40) & (seed[:, 0] <= 60)][::10]
    west = follow(cloud, west_seed, -1)
    east = follow(cloud, east_seed, +1)
    middle = seed[(seed[:, 0] > -40) & (seed[:, 0] < 40)][::10]
    path = np.vstack([west[::-1], middle, east])
    # Light smoothing, then even 1 m spacing.
    smooth, _ = smooth_path(path, rms=0.25, step=1.0)
    return smooth


def cross_profile(cloud, p, t, curvature=0.0, half_s=WINDOW_HALF, half_o=4.0, values="z"):
    """Kernel-smoothed profile across the track about station p. Offsets are measured from the curved path."""
    idx, s, o = cloud.window(p, t, half_s, half_o + 0.5)
    if idx.size < 150:
        return None
    o = o - 0.5 * curvature * s**2
    if values == "z":
        v = cloud.z[idx]
        near = np.abs(o) < 1.2
        if near.sum() < 20:
            return None
        v = v - np.polyval(np.polyfit(s[near], v[near], 1), s)
    else:
        v = cloud.intensity[idx]
    grid = np.arange(-half_o, half_o + 1e-9, PROFILE_STEP)
    w = np.exp(-0.5 * ((grid[:, None] - o[None, :]) / KERNEL_SIGMA) ** 2)
    den = w.sum(axis=1)
    if (den < 1.5).mean() > 0.1:
        return None
    return grid, (w @ v) / np.maximum(den, 1e-9), int(idx.size)


def rail_template(grid, o0, spacing=RAIL_SPACING, sigma=RAIL_SIGMA):
    return np.exp(-0.5 * ((grid - o0 - spacing / 2) / sigma) ** 2) + np.exp(-0.5 * ((grid - o0 + spacing / 2) / sigma) ** 2)


def match_rails(grid, prof, search=1.2, sign=+1.0, spacing=RAIL_SPACING, sigma=RAIL_SIGMA, detrend=0.9, centre=0.0):
    """Slide a two-rail template over a profile. Returns (offset, correlation, amplitude).

    The profile is high-passed (a Gaussian of `detrend` metres removed) so that the crown of the ballast does
    not masquerade as a rail. sign = +1 looks for two bumps, -1 for two dips.
    """
    hp = sign * (prof - ndimage.gaussian_filter1d(prof, detrend / PROFILE_STEP, mode="nearest"))
    offsets = centre + np.arange(-search, search + 1e-9, PROFILE_STEP)
    scores = np.empty(offsets.size)
    amps = np.empty(offsets.size)
    for i, o0 in enumerate(offsets):
        win = np.abs(grid - o0) <= spacing / 2 + 3 * sigma
        tpl = rail_template(grid[win], o0, spacing, sigma)
        tpl = ndimage.gaussian_filter1d(tpl, 1) - tpl.mean()
        seg = hp[win] - hp[win].mean()
        den = np.sqrt((tpl**2).sum() * (seg**2).sum())
        scores[i] = (tpl * seg).sum() / den if den > 0 else 0.0
        amps[i] = (tpl * seg).sum() / (tpl**2).sum()
    k = int(scores.argmax())
    off = offsets[k]
    if 0 < k < offsets.size - 1:  # parabolic refinement
        a, b, c = scores[k - 1], scores[k], scores[k + 1]
        den = a - 2 * b + c
        if den < 0:
            off += PROFILE_STEP * 0.5 * (a - c) / den
    return float(off), float(scores[k]), float(amps[k])


def match_band(grid, prof, search=3.0, width=2.6, detrend=3.0):
    """Centre of a dark band `width` metres wide (the ties and rails against lighter ballast): (offset, correlation)."""
    hp = -(prof - ndimage.gaussian_filter1d(prof, detrend / PROFILE_STEP, mode="nearest"))
    offsets = np.arange(-search, search + 1e-9, PROFILE_STEP)
    scores = np.empty(offsets.size)
    for i, o0 in enumerate(offsets):
        win = np.abs(grid - o0) <= width / 2 + 1.5
        tpl = (np.abs(grid[win] - o0) <= width / 2).astype(np.float64)
        tpl = ndimage.gaussian_filter1d(tpl, 0.3 / PROFILE_STEP) 
        tpl = tpl - tpl.mean()
        seg = hp[win] - hp[win].mean()
        den = np.sqrt((tpl**2).sum() * (seg**2).sum())
        scores[i] = (tpl * seg).sum() / den if den > 0 else 0.0
    k = int(scores.argmax())
    return float(offsets[k]), float(scores[k])


def curvature_at(path, i, span=10):
    """Signed curvature (1/m, positive = turning left) from three path points `span` vertices apart."""
    a, b, c = path[max(i - span, 0)], path[i], path[min(i + span, len(path) - 1)]
    ab, bc, ac = np.hypot(*(b - a)), np.hypot(*(c - b)), np.hypot(*(c - a))
    cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    return 0.0 if ab * bc * ac == 0 else float(2.0 * cross / (ab * bc * ac))


def refine(cloud, path, min_score=0.45):
    """Rail-based centre at stations every STEP metres along a 1 m path. Returns a list of station records."""
    tan = tangents(path, 3)
    out = []
    for i in range(0, len(path), int(STEP)):
        p, t = path[i], tan[i]
        if t[0] < 0:
            t = -t
        n = np.array([-t[1], t[0]])
        kappa = curvature_at(path, i)
        rec = {"i": i, "x": float(p[0]), "y": float(p[1]), "tx": float(t[0]), "ty": float(t[1]), "ok": False}
        prof = cross_profile(cloud, p, t, kappa)
        ridge = ridge_centre(cloud, p, t, search=2.0)
        rec["ridgeOffset"] = None if ridge is None else ridge[1]
        rec["ridgeScore"] = None if ridge is None else ridge[0]
        if prof is not None:
            off, score, amp = match_rails(prof[0], prof[1])
            rec.update(railOffset=off, railScore=score, railAmplitude=amp, returns=prof[2])
            if score >= min_score and amp > 0.01:
                rec["ok"] = True
                c = p + off * n
                rec["cx"], rec["cy"] = float(c[0]), float(c[1])
        out.append(rec)
    return out


def centreline(stations, rms=0.06):
    """Smoothing spline through the accepted rail stations, clipped to the extent, 1 m spacing west to east."""
    good = [s for s in stations if s["ok"]]
    xy = np.array([[s["cx"], s["cy"]] for s in good])
    # Reject stations more than 0.35 m from a first, stiffer fit (a rail template that locked one rail off).
    first, resid = smooth_path(xy, rms=0.15, step=1.0)
    keep = resid < 0.35
    xy = xy[keep]
    line, resid = smooth_path(xy, rms=rms, step=0.5)
    # Extend straight to the extent edge if the last stations stop short of it.
    for end in (0, -1):
        a = line[end]
        d = line[0] - line[6] if end == 0 else line[-1] - line[-7]
        d = d / np.hypot(*d)
        ext = [a + d * k for k in np.arange(1.0, 40.0, 1.0)]
        line = np.vstack([ext[::-1], line]) if end == 0 else np.vstack([line, ext])
    line = clip_to_box(line, EXTENT)
    line = resample(line, 1.0)
    return line, xy, resid, int((~keep).sum())
