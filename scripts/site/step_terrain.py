"""Bare-earth terrain from the class-2 (ground) lidar returns.

Method: a Delaunay TIN over every class-2 return (withheld points excluded), linearly interpolated at
the grid nodes. Under buildings and dense canopy, where there are no ground returns, the TIN spans the
gap, so those nodes are interpolated across the gap; the mask says which nodes those are.

Layout written (the loader contract): node-registered, rows stored SOUTH to NORTH, each row west to
east, little-endian Int16 = round((z - z0) * 100).
"""

from __future__ import annotations

import json

import numpy as np
from scipy.interpolate import LinearNDInterpolator
from scipy.spatial import Delaunay, cKDTree

import step_lidar
from site_fetch import sha256_file
from site_frame import CORE, EXTENT, FRAME_ID, ORIGIN_LAT, ORIGIN_LON, PROJ4

Z0 = 320.0  # metres NAVD88; stored value = round((z - Z0) * 100)
MASK_RADIUS = 1.0  # a node is "measured" if a ground return lies within this distance (metres)
SITE_CELL = 1.0
CORE_CELL = 0.5


def ground_points(pts):
    keep = (pts["cls"] == 2) & ((pts["flags"] & 0b0100) == 0)
    return pts["x"][keep], pts["y"][keep], pts["z"][keep]


def node_axes(bounds, cell):
    nx = int(round((bounds[2] - bounds[0]) / cell)) + 1
    ny = int(round((bounds[3] - bounds[1]) / cell)) + 1
    return bounds[0] + np.arange(nx) * cell, bounds[1] + np.arange(ny) * cell


class GroundSurface:
    """TIN of the ground returns; evaluates z and the distance to the nearest ground return."""

    def __init__(self, pts):
        self.x, self.y, self.z = ground_points(pts)
        xy = np.column_stack([self.x, self.y])
        self.tree = cKDTree(xy)
        self.tin = LinearNDInterpolator(Delaunay(xy), self.z)

    def z_at(self, x, y):
        x = np.asarray(x, dtype=np.float64)
        y = np.asarray(y, dtype=np.float64)
        z = self.tin(x, y)
        bad = np.isnan(z)
        if bad.any():  # outside the hull of the ground returns: nearest return
            _, idx = self.tree.query(np.column_stack([x[bad], y[bad]]))
            z[bad] = self.z[idx]
        return z

    def distance(self, x, y):
        d, _ = self.tree.query(np.column_stack([np.ravel(x), np.ravel(y)]))
        return d.reshape(np.shape(x))


def _grid(surface, bounds, cell):
    xs, ys = node_axes(bounds, cell)
    gx, gy = np.meshgrid(xs, ys)  # row index = iy, south first
    z = surface.z_at(gx, gy)
    dist = surface.distance(gx, gy)
    return xs, ys, z, dist


def _write(cache, name, mask_name, xs, ys, z, dist, cell):
    q = np.round((z - Z0) * 100.0)
    if q.min() < -32768 or q.max() > 32767:
        raise RuntimeError("terrain does not fit Int16 centimetres about Z0")
    (cache.public_dir / name).write_bytes(q.astype("<i2").tobytes())
    mask = (dist <= MASK_RADIUS).astype(np.uint8)
    (cache.public_dir / mask_name).write_bytes(mask.tobytes())
    return {
        "file": name,
        "maskFile": mask_name,
        "x0": float(xs[0]),
        "y0": float(ys[0]),
        "cell": cell,
        "nx": int(xs.size),
        "ny": int(ys.size),
        "z0": Z0,
        "encoding": "int16-cm-le",
        "maskEncoding": "uint8 (1 = a ground return within maskRadius of the node, 0 = interpolated across a gap)",
        "maskRadius": MASK_RADIUS,
        "rowOrder": "south-first",
        "registration": "node: sample (ix, iy) is at x = x0 + ix*cell, y = y0 + iy*cell; byte offset = 2*(iy*nx + ix)",
        "bytes": int(q.size * 2),
        "sha256": sha256_file(cache.public_dir / name),
        "maskSha256": sha256_file(cache.public_dir / mask_name),
        "stats": {
            "zMin": round(float(z.min()), 2),
            "zMax": round(float(z.max()), 2),
            "zMean": round(float(z.mean()), 2),
            "measuredNodeShare": round(float(mask.mean()), 4),
            "interpolatedNodeShare": round(float(1 - mask.mean()), 4),
            "maxDistanceToGroundReturn": round(float(dist.max()), 2),
        },
    }


def run(cache, log):
    pts = step_lidar.load_points(cache)
    stats = step_lidar.load_stats(cache)
    surface = GroundSurface(pts)
    site = _grid(surface, EXTENT, SITE_CELL)
    core = _grid(surface, CORE, CORE_CELL)
    np.savez(cache.work / "terrain.npz", site_x=site[0], site_y=site[1], site_z=site[2], site_d=site[3],
             core_x=core[0], core_y=core[1], core_z=core[2], core_d=core[3])

    # What the density supports: mean spacing of ground returns, overall and in the core.
    x, y, _ = surface.x, surface.y, surface.z
    in_core = (x >= CORE[0]) & (x < CORE[2]) & (y >= CORE[1]) & (y < CORE[3])
    core_area = (CORE[2] - CORE[0]) * (CORE[3] - CORE[1])
    core_density = float(in_core.sum()) / core_area
    nn, _ = surface.tree.query(np.column_stack([x[in_core], y[in_core]]), k=2)

    # Vertical self-consistency: leave-one-out is expensive; instead compare each ground return with a
    # plane fitted to its neighbours within 1.5 m on open ground (a roughness / noise measure, not accuracy).
    rng_idx = np.flatnonzero(in_core)[:: max(1, int(in_core.sum() // 20000))]
    resid = []
    for i in rng_idx:
        nb = surface.tree.query_ball_point([x[i], y[i]], 1.5)
        nb = [j for j in nb if j != i]
        if len(nb) < 6:
            continue
        a = np.column_stack([x[nb] - x[i], y[nb] - y[i], np.ones(len(nb))])
        coef, *_ = np.linalg.lstsq(a, surface.z[nb], rcond=None)
        resid.append(surface.z[i] - coef[2])
    resid = np.asarray(resid)

    doc = {
        "frame": FRAME_ID,
        "origin": {"lon": ORIGIN_LON, "lat": ORIGIN_LAT},
        "projection": PROJ4,
        "axes": "x = east metres, y = north metres from the origin (no rotation, true ground metres); z = NAVD88 metres",
        "verticalDatum": "NAVD88 (GEOID12B), metres, as delivered by the lidar",
        "extent": {"x0": EXTENT[0], "y0": EXTENT[1], "x1": EXTENT[2], "y1": EXTENT[3]},
        "grids": {
            "site": _write(cache, "terrain-1m.bin", "terrain-1m-mask.bin", *site, SITE_CELL),
            "core": _write(cache, "terrain-core-50cm.bin", "terrain-core-50cm-mask.bin", *core, CORE_CELL),
        },
        "decode": "z = z0 + int16 / 100; int16 little-endian; rows south to north, each row west to east",
        "sources": ["usgs-lidar-ga-central-2018"],
        "basis": "derived",
        "condition": "existing",
        "provenance": {
            "record": "usgs-3dep-lidar-ga-central-6-2018 (see data/site/sources.json)",
            "collection": "USGS 3DEP lidar point cloud, EPT GA_Central_6_2018 (project GA_Central_2019_B19, work unit GA_Central_6_2019)",
            "acquired": stats["acquisitionDatesUtc"],
            "classUsed": "2 (bare-earth ground), withheld points excluded",
            "groundReturnsInExtent": stats["classHistogram"]["2"]["count"],
        },
        "method": (
            "Delaunay TIN over all class-2 lidar returns (including a 12 m margin beyond the extent), linearly "
            "interpolated at each grid node. No smoothing, no breaklines, no hydro-flattening. Nodes with no ground "
            "return within maskRadius (under buildings, vehicles and dense canopy) take the TIN value that spans the gap "
            "and are 0 in the mask."
        ),
        "resolutionSupported": {
            "groundReturnsPerM2Extent": stats["densityGroundPerM2"],
            "groundReturnsPerM2Core": round(core_density, 3),
            "meanGroundReturnSpacingCoreM": round(float(1 / np.sqrt(core_density)), 3),
            "medianNearestNeighbourCoreM": round(float(np.median(nn[:, 1])), 3),
            "statement": (
                "Ground returns are about 0.7 m apart (roughly 2 per square metre). That supports a 1 m grid fully and a "
                "0.5 m grid marginally; a 0.25 m grid would be 8 interpolated nodes for every measured one, so the core "
                "grid is written at 0.5 m and no 0.25 m grid is produced. Features narrower than about 1 m (kerb faces, "
                "rail heads) are not resolved in this surface."
            ),
        },
        "noise": {
            "what": "residual of each core ground return from a plane fitted to its neighbours within 1.5 m (roughness plus ranging noise; not an accuracy figure)",
            "samples": int(resid.size),
            "medianAbsM": round(float(np.median(np.abs(resid))), 3),
            "p95AbsM": round(float(np.percentile(np.abs(resid), 95)), 3),
        },
        "statedAccuracy": {
            "vertical": "project report 19064 Block 2 (GA_Central_2019_B19): non-vegetated vertical accuracy RMSEz 0.0785 m (0.154 m at 95 %) from 27 check points; vegetated 0.218 m at the 95th percentile from 23",
            "horizontal": "not tested and not stated in the project metadata (the field is blank). Sensor specification: 1/10,000 of flying height = 0.20 m at the 2000 m nominal height; beam footprint about 0.5 m (0.25 mrad)",
        },
        "note": "A surface interpolated from an airborne survey flown 2020-01-26 (the ground as it existed then); not a field survey and not current conditions.",
    }
    (cache.data_dir / "terrain.json").write_text(json.dumps(doc, indent=2) + "\n")
    log(f"terrain: site {doc['grids']['site']['stats']}, core {doc['grids']['core']['stats']}")
    log(f"terrain: core ground density {core_density:.2f}/m2, noise median {doc['noise']['medianAbsM']} m")


def load(cache):
    with np.load(cache.work / "terrain.npz") as z:
        return {k: z[k] for k in z.files}
