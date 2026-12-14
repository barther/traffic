"""Review images for a person digitising lanes: ortho, lidar intensity and hillshade with a labelled grid.

Written to the cache (review/). Each image is north-up in the local frame; grid lines carry their x / y
in metres. Nothing here is an input to anything else.
"""

from __future__ import annotations

import json

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

import step_naip
from site_frame import CORE, EXTENT, Grid
from site_raster import hillshade, stretch8

CROPS = [(0, 0), (0, -30), (-60, -20), (60, -15), (30, 25)]


def _render(raster, grid: Grid, window, ppm, order=3):
    """Resample a north-up raster (rows, cols[, 3]) to `ppm` pixels per metre over window (x0, y0, x1, y1)."""
    x0, y0, x1, y1 = window
    w, h = int(round((x1 - x0) * ppm)), int(round((y1 - y0) * ppm))
    xs = x0 + (np.arange(w) + 0.5) / ppm
    ys = y1 - (np.arange(h) + 0.5) / ppm
    gx, gy = np.meshgrid(xs, ys)
    col = (gx - grid.xmin) / grid.cell - 0.5
    row = (grid.ymax - gy) / grid.cell - 0.5
    a = np.asarray(raster, dtype=np.float32)
    if a.ndim == 2:
        a = a[..., None]
    out = np.stack([ndimage.map_coordinates(a[..., b], [row, col], order=order, mode="nearest") for b in range(a.shape[-1])], axis=-1)
    out = np.clip(np.rint(out), 0, 255).astype(np.uint8)
    return np.repeat(out, 3, axis=-1) if out.shape[-1] == 1 else out


def _grid(img, window, ppm, step, title):
    x0, y0, x1, y1 = window
    im = Image.fromarray(img)
    d = ImageDraw.Draw(im, "RGBA")
    try:
        font = ImageFont.load_default(size=max(12, int(ppm * 1.4)))
    except TypeError:
        font = ImageFont.load_default()
    for x in np.arange(np.ceil(x0 / step) * step, x1 + 1e-9, step):
        px = (x - x0) * ppm
        d.line([(px, 0), (px, im.size[1])], fill=(255, 255, 0, 110 if x else 200), width=1)
        d.text((px + 3, 3), f"x={x:g}", fill=(255, 255, 0, 255), font=font, stroke_width=2, stroke_fill=(0, 0, 0, 255))
    for y in np.arange(np.ceil(y0 / step) * step, y1 + 1e-9, step):
        py = (y1 - y) * ppm
        d.line([(0, py), (im.size[0], py)], fill=(255, 255, 0, 110 if y else 200), width=1)
        d.text((3, py + 3), f"y={y:g}", fill=(255, 255, 0, 255), font=font, stroke_width=2, stroke_fill=(0, 0, 0, 255))
    d.text((im.size[0] // 3, im.size[1] - int(ppm * 2.2) - 6), title, fill=(255, 255, 255, 255), font=font, stroke_width=2, stroke_fill=(0, 0, 0, 255))
    return im


def _overlay(im, window, ppm, cache):
    """Lidar track (red), OSM ways (cyan), lidar pavement edges (yellow dots), NAIP edges (magenta dots), crossing (white cross)."""
    x0, y0, x1, y1 = window
    d = ImageDraw.Draw(im, "RGBA")

    def px(p):
        return ((p[0] - x0) * ppm, (y1 - p[1]) * ppm)

    osm = json.loads((cache.work / "osm.json").read_text())
    for r in osm["roads"] + osm["railways"]:
        d.line([px(p) for p in r["line"]], fill=(0, 255, 255, 200), width=2)
    track = np.load(cache.work / "track_lidar.npy")
    d.line([px(p) for p in track[:, :2]], fill=(255, 0, 0, 230), width=2)
    reg = json.loads((cache.data_dir / "registration.json").read_text())
    for road in reg["edgePolylines"].values():
        for src, colour in (("lidar", (255, 255, 0, 255)), ("naip2025", (255, 0, 255, 255))):
            for side in ("leftEdgePoints", "rightEdgePoints"):
                for p in road.get(src, {}).get(side, []):
                    c = px(p)
                    d.ellipse((c[0] - 3, c[1] - 3, c[0] + 3, c[1] + 3), outline=colour)
    rail = json.loads((cache.data_dir / "railroad.json").read_text())
    c = px(rail["crossing"]["point"])
    d.line([(c[0] - 12, c[1]), (c[0] + 12, c[1])], fill=(255, 255, 255, 255), width=2)
    d.line([(c[0], c[1] - 12), (c[0], c[1] + 12)], fill=(255, 255, 255, 255), width=2)
    return im


def run(cache, log):
    out = cache.review
    year = int(step_naip.PRIMARY.split("_")[-1][:4])
    rgbn, _, ngrid = step_naip.load(cache, year)
    ortho = np.moveaxis(rgbn[:3], 0, -1)
    g25 = Grid(EXTENT, 0.25)
    inten = np.load(cache.work / "intensity_25cm.npy")
    raw = np.load(cache.work / "intensity_raw_25cm.npy")
    lo, hi = np.nanpercentile(raw, [1, 99])
    inten8 = stretch8(inten, lo, hi, gamma=0.6)
    g50 = Grid(EXTENT, 0.5)
    with np.load(cache.work / "rasters_50cm.npz") as z:
        dem = z["dem"].astype(np.float64)
    shade = hillshade(dem, g50.cell, z_factor=4.0)
    layers = {
        "ortho": (ortho, ngrid, 3, f"NAIP {year} (0.3 m), as delivered"),
        "intensity": (inten8, g25, 1, "lidar intensity, ground + unclassified returns, 2020-01-26 (0.25 m raster, returns 0.65 m apart)"),
        "hillshade": (shade, g50, 1, "hillshade of the lidar ground TIN (0.5 m, vertical x4)"),
    }
    written = []
    for name, (raster, grid, order, title) in layers.items():
        img = _render(raster, grid, CORE, 8, order)
        path = out / f"core_{name}_8ppm.png"
        _grid(img, CORE, 8, 20, f"{title} | core, 8 px/m, 20 m grid").save(path)
        written.append(path.name)
        for cx, cy in CROPS:
            window = (cx - 50, cy - 50, cx + 50, cy + 50)
            img = _render(raster, grid, window, 16, order)
            path = out / f"crop_{name}_x{cx:+d}_y{cy:+d}_16ppm.png"
            _grid(img, window, 16, 10, f"{title} | centre ({cx}, {cy}), 16 px/m, 10 m grid").save(path)
            written.append(path.name)
    # Overlays: where each source puts the track and the pavement edges, on the ortho and on the intensity.
    for name in ("ortho", "intensity"):
        raster, grid, order, title = layers[name]
        for window, ppm, step, tag in ((CORE, 8, 20, "core"), ((-50, -50, 50, 50), 16, 10, "crop_x+0_y+0")):
            im = _grid(_render(raster, grid, window, ppm, order), window, ppm, step,
                       f"{title} | red lidar track, cyan OSM, yellow lidar edges, magenta NAIP edges, + crossing")
            path = out / f"overlay_{tag}_{name}.png"
            _overlay(im, window, ppm, cache).save(path)
            written.append(path.name)
    (out / "INDEX.json").write_text(json.dumps({"frame": "sweetwater-site/1", "note": "north up; grid labels are local metres", "files": written}, indent=1) + "\n")
    log(f"review: {len(written)} images in {out}")
