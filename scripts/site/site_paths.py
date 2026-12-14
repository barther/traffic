"""Polyline helpers used by the registration study."""

from __future__ import annotations

import numpy as np
from scipy.interpolate import UnivariateSpline


def arclength(xy):
    xy = np.asarray(xy, dtype=np.float64)
    return np.r_[0.0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]


def resample(xy, step):
    """Points every `step` metres along a polyline (end point included)."""
    xy = np.asarray(xy, dtype=np.float64)
    s = arclength(xy)
    t = np.arange(0.0, s[-1] + 1e-9, step)
    if s[-1] - t[-1] > 1e-6:
        t = np.r_[t, s[-1]]
    return np.column_stack([np.interp(t, s, xy[:, 0]), np.interp(t, s, xy[:, 1])])


def tangents(xy, span=2):
    """Unit tangents by central differences over +-span vertices."""
    xy = np.asarray(xy, dtype=np.float64)
    n = len(xy)
    i0 = np.clip(np.arange(n) - span, 0, n - 1)
    i1 = np.clip(np.arange(n) + span, 0, n - 1)
    d = xy[i1] - xy[i0]
    return d / np.hypot(d[:, 0], d[:, 1])[:, None]


def normals(t):
    """Left-hand normals of unit tangents (90 degrees counter-clockwise)."""
    return np.column_stack([-t[:, 1], t[:, 0]])


def smooth_path(xy, weights=None, rms=0.05, step=1.0):
    """Smoothing splines x(s), y(s) through noisy stations; returns points every `step` metres and the fit residuals."""
    xy = np.asarray(xy, dtype=np.float64)
    s = arclength(xy)
    w = np.ones(len(xy)) if weights is None else np.asarray(weights, dtype=np.float64)
    budget = len(xy) * rms**2
    sx = UnivariateSpline(s, xy[:, 0], w=w, k=3, s=budget)
    sy = UnivariateSpline(s, xy[:, 1], w=w, k=3, s=budget)
    t = np.arange(0.0, s[-1] + 1e-9, step)
    out = np.column_stack([sx(t), sy(t)])
    resid = np.hypot(sx(s) - xy[:, 0], sy(s) - xy[:, 1])
    return out, resid


def clip_to_box(xy, bounds):
    """The part of a polyline inside a box, cut exactly at the box edge (assumes one entry and one exit)."""
    from shapely.geometry import LineString, box

    inter = LineString(xy).intersection(box(*bounds))
    if inter.geom_type == "MultiLineString":
        inter = max(inter.geoms, key=lambda g: g.length)
    return np.asarray(inter.coords)


def signed_offset(point, path, path_tangents):
    """Signed distance of points from a densely sampled path (positive to the left of the direction of travel)."""
    from scipy.spatial import cKDTree

    path = np.asarray(path, dtype=np.float64)
    pts = np.atleast_2d(np.asarray(point, dtype=np.float64))
    _, i = cKDTree(path).query(pts)
    d = pts - path[i]
    n = normals(path_tangents)[i]
    t = path_tangents[i]
    return d[:, 0] * n[:, 0] + d[:, 1] * n[:, 1], d[:, 0] * t[:, 0] + d[:, 1] * t[:, 1], i


def bearing(t):
    """Compass bearing in degrees (0 = north, 90 = east) of a direction vector."""
    return float(np.degrees(np.arctan2(t[0], t[1])) % 360.0)
