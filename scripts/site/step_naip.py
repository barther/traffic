"""USDA NAIP orthoimagery: find the items over the site, read the window (COG range reads), resample.

The imagery is read from the cloud-optimised GeoTIFFs hosted by the Microsoft Planetary Computer (the
files are USDA's, unchanged; reading needs a short-lived anonymous SAS token, which is never stored).
Only the window over the site is downloaded, in its native grid (NAD83 / UTM 16N); it is stored in the
cache and hashed. Resampling to the local frame goes local -> lon/lat -> UTM with no datum shift, at
the image's native ground sample distance (never finer), bicubic.
"""

from __future__ import annotations

import hashlib
import json

import numpy as np
import rasterio
from PIL import Image
from rasterio.windows import Window
from scipy import ndimage

from site_fetch import sha256_file
from site_frame import EXTENT, FRAME_ID, ORIGIN_LAT, ORIGIN_LON, PROJ4, Grid, local_to_projected
from site_raster import stretch8, write_geotiff, write_png

STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
SAS = "https://planetarycomputer.microsoft.com/api/sas/v1/token/naip"
# Pinned so that a rerun is reproducible. The step still searches the catalogue and warns if a newer or
# finer image has appeared; adopting one is a reviewed change (new ids here, new hashes in sources.json).
PRIMARY = "ga_m_3308411_se_16_030_20251015"  # 2025-10-15, 0.3 m: the most recent AND the finest
OTHERS = (
    "ga_m_3308411_se_16_060_20231004_20240103",  # 2023-10-04, 0.6 m
    "ga_m_3308411_se_16_060_20211115",  # 2021-11-15, 0.6 m
    "ga_m_3308411_se_16_060_20190911_20200102",  # 2019-09-11, 0.6 m (four months before the lidar flight)
)
MARGIN = 40.0  # metres of source imagery read beyond the extent
MIN_PIXEL = 0.3  # never resample finer than this
JPEG_QUALITY = 85
PUBLIC_DOMAIN = (
    "Public domain. From the image file's own description tag: \"Image courtesy of USDA Farm Service Agency's National "
    "Agriculture Imagery Program (NAIP) ... Imagery has been placed in the public domain and may be used and reproduced "
    "without permission or fee. Please credit 'NAIP imagery provided by USDA Farm Service Agency' on any use.\""
)
ACCURACY = (
    "NAIP specification (FGDC metadata of the 2019 image): 'From 2009 to present all NAIP imagery acquisitions used the "
    "+/- 6 meters to ground specification.' No tested accuracy is published for this quarter-quad."
)


def _site_polygon():
    from site_frame import local_to_lonlat

    x0, y0, x1, y1 = EXTENT
    ring = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]
    return [[float(v) for v in local_to_lonlat(x, y)] for x, y in ring]


def _search(cache):
    """The catalogue search, cached like any other download (POST body is fixed)."""
    rel = "naip/stac-search.json"
    if not cache.have(rel):
        body = {"collections": ["naip"], "intersects": {"type": "Polygon", "coordinates": [_site_polygon()]}, "limit": 100}
        r = cache.session.post(STAC + "/search", json=body, timeout=120)
        r.raise_for_status()
        path = cache.downloads / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(r.content)
        cache.record(rel, STAC + "/search", note="POST; body = collections [naip], intersects = the site extent polygon")
    return json.loads((cache.downloads / rel).read_text())


def _read_window(cache, item, log):
    """Download the site window of one item in its native grid; returns the cached GeoTIFF path."""
    rel = f"naip/{item['id']}_site-window.tif"
    href = item["assets"]["image"]["href"]
    if cache.have(rel):
        return cache.downloads / rel
    token = cache.session.get(SAS, timeout=60).json()["token"]
    env = rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
                       GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="3")
    with env, rasterio.open(f"/vsicurl/{href}?{token}") as src:
        x0, y0, x1, y1 = EXTENT
        xs = np.array([x0 - MARGIN, x1 + MARGIN, x0 - MARGIN, x1 + MARGIN])
        ys = np.array([y0 - MARGIN, y0 - MARGIN, y1 + MARGIN, y1 + MARGIN])
        px, py = local_to_projected(src.crs.to_wkt(), xs, ys)
        col0 = int(np.floor((px.min() - src.transform.c) / src.transform.a))
        col1 = int(np.ceil((px.max() - src.transform.c) / src.transform.a))
        row0 = int(np.floor((src.transform.f - py.max()) / -src.transform.e))
        row1 = int(np.ceil((src.transform.f - py.min()) / -src.transform.e))
        window = Window(col0, row0, col1 - col0, row1 - row0)
        data = src.read(window=window)
        profile = {
            "driver": "GTiff", "height": data.shape[1], "width": data.shape[2], "count": data.shape[0],
            "dtype": data.dtype.name, "crs": src.crs, "transform": src.window_transform(window),
            "compress": "deflate", "predictor": 2, "tiled": True, "blockxsize": 512, "blockysize": 512,
        }
        tags = src.tags()
    path = cache.downloads / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(data)
        dst.update_tags(**{k: v for k, v in tags.items() if k.startswith("TIFFTAG")},
                        SOURCE_HREF=href, SOURCE_WINDOW=f"col_off={col0} row_off={row0} width={col1 - col0} height={row1 - row0}")
    cache.record(rel, href, note=f"window col_off={col0} row_off={row0} width={col1 - col0} height={row1 - row0} of the COG, "
                                 "read by HTTP range requests and re-encoded losslessly (deflate); pixels unchanged")
    log(f"naip: read {item['id']} window {data.shape}")
    return path


def _resample(path, pixel):
    """Bicubic resample of the cached window onto the local frame. Returns (array[4, rows, cols], grid, info)."""
    half = np.ceil(EXTENT[2] / pixel - 1e-9) * pixel  # outer edge, a whole number of pixels from the origin
    grid = Grid((-half, -half, half, half), pixel)
    xs, ys = grid.centres()
    gx, gy = np.meshgrid(xs, ys)
    with rasterio.open(path) as src:
        data = src.read()
        px, py = local_to_projected(src.crs.to_wkt(), gx, gy)
        col = (px - src.transform.c) / src.transform.a - 0.5
        row = (src.transform.f - py) / -src.transform.e - 0.5
        info = {"crs": src.crs.to_string(), "nativePixel": src.transform.a, "tags": src.tags(),
                "pixelSha256": hashlib.sha256(data.tobytes()).hexdigest()}
    out = np.empty((data.shape[0],) + grid.shape, dtype=np.uint8)
    for b in range(data.shape[0]):
        v = ndimage.map_coordinates(data[b].astype(np.float32), [row, col], order=3, mode="nearest")
        out[b] = np.clip(np.rint(v), 0, 255).astype(np.uint8)
    return out, grid, info


def run(cache, log):
    search = _search(cache)
    items = {f["id"]: f for f in search["features"]}
    available = sorted(
        ({"id": f["id"], "date": f["properties"]["datetime"][:10], "gsd": f["properties"]["gsd"]} for f in items.values()),
        key=lambda a: a["date"],
    )
    newest = max(available, key=lambda a: a["date"])
    finest = min(available, key=lambda a: (a["gsd"], a["date"]))
    for wanted in (PRIMARY, *OTHERS):
        if wanted not in items:
            raise RuntimeError(f"NAIP item {wanted} is no longer in the catalogue")
    if newest["id"] != PRIMARY or finest["gsd"] < items[PRIMARY]["properties"]["gsd"]:
        log(f"naip: WARNING a newer or finer image than the pinned one exists: newest {newest}, finest {finest}")

    # Pixel hashes of the windows the committed data was built from (data/site/sources.json), to compare a fresh download with.
    recorded = {}
    sources_path = cache.data_dir / "sources.json"
    if sources_path.exists():
        for rec in json.loads(sources_path.read_text()).get("records", []):
            for it in rec.get("items", []):
                recorded[it["itemId"]] = it.get("windowPixelSha256")
    records = []
    for item_id in (PRIMARY, *OTHERS):
        item = items[item_id]
        path = _read_window(cache, item, log)
        pixel = max(float(item["properties"]["gsd"]), MIN_PIXEL)
        rgbn, grid, info = _resample(path, pixel)
        want = recorded.get(item_id)
        if want and want != info["pixelSha256"]:
            raise RuntimeError(f"NAIP {item_id}: the window's pixels differ from those the committed data was built from "
                               f"(sha256 {info['pixelSha256']} against {want}). Nothing further was regenerated.")
        year = item["properties"]["naip:year"]
        write_geotiff(cache.analysis / f"naip_{year}_rgbn.tif", rgbn, grid)
        write_png(cache.analysis / f"naip_{year}_rgb.png", np.moveaxis(rgbn[:3], 0, -1), grid)
        red = rgbn[0].astype(np.float32)
        nir = rgbn[3].astype(np.float32)
        ndvi = (nir - red) / np.maximum(nir + red, 1.0)
        write_geotiff(cache.analysis / f"naip_{year}_ndvi.tif", ndvi.astype(np.float32), grid)
        write_png(cache.analysis / f"naip_{year}_ndvi.png", stretch8(ndvi, -0.3, 0.6), grid)
        np.savez(cache.work / f"naip_{year}.npz", rgbn=rgbn, ndvi=ndvi.astype(np.float32), bounds=np.array([grid.xmin, grid.ymin, grid.xmax, grid.ymax]), cell=grid.cell)
        entry = cache.entry(f"naip/{item_id}_site-window.tif")
        records.append({
            "itemId": item_id,
            "year": int(year),
            "acquired": item["properties"]["datetime"][:10],
            "gsdMetres": float(item["properties"]["gsd"]),
            "nativeCrs": info["crs"],
            "href": item["assets"]["image"]["href"],
            "stacItem": f"{STAC}/collections/naip/items/{item_id}",
            "windowSha256": entry["sha256"],
            "windowPixelSha256": info["pixelSha256"],
            "retrieved": entry["retrieved"],
            "localPixelMetres": pixel,
            "localSizePixels": [grid.ncols, grid.nrows],
            "contractorTag": info["tags"].get("TIFFTAG_ARTIST"),
            "scratchFiles": [f"analysis/naip_{year}_rgbn.tif", f"analysis/naip_{year}_rgb.png", f"analysis/naip_{year}_ndvi.tif"],
        })
        if item_id == PRIMARY:
            ortho_path = cache.public_dir / "ortho.jpg"
            Image.fromarray(np.moveaxis(rgbn[:3], 0, -1)).save(ortho_path, quality=JPEG_QUALITY, optimize=True, subsampling="4:2:0")
            primary_grid = grid
            primary_record = records[-1]
    (cache.work / "naip_records.json").write_text(json.dumps({"available": available, "used": records}, indent=1) + "\n")

    g = primary_grid
    doc = {
        "frame": FRAME_ID,
        "origin": {"lon": ORIGIN_LON, "lat": ORIGIN_LAT},
        "projection": PROJ4,
        "sources": ["usda-naip"],
        "basis": "derived",
        "condition": "existing",
        "file": "ortho.jpg",
        "extent": {"x0": round(g.xmin, 4), "y0": round(g.ymin, 4), "x1": round(g.xmax, 4), "y1": round(g.ymax, 4)},
        "width": g.ncols,
        "height": g.nrows,
        "pixelSize": g.cell,
        "orientation": "north up; pixel (col 0, row 0) is the north-west corner; the centre of pixel (col, row) is at "
                       "x = x0 + (col + 0.5) * pixelSize, y = y1 - (row + 0.5) * pixelSize",
        "bands": "RGB, 8 bit, JPEG quality 85 (4:2:0 chroma)",
        "bytes": ortho_path.stat().st_size,
        "sha256": sha256_file(ortho_path),
        "credits": f"Imagery: USDA NAIP {primary_record['year']} (public domain; NAIP imagery provided by USDA Farm Service Agency)",
        "item": primary_record,
        "acquired": primary_record["acquired"],
        "licence": PUBLIC_DOMAIN,
        "statedAccuracy": ACCURACY,
        "method": (
            "Window of the NAIP cloud-optimised GeoTIFF read in its native grid (NAD83 / UTM zone 16N); each output pixel "
            "centre is converted local -> longitude/latitude -> UTM (no datum shift) and the image sampled bicubically. The "
            "output pixel equals the native ground sample distance; nothing is upsampled, sharpened, colour-corrected or shifted."
        ),
        "otherYearsInScratch": [r for r in records if r["itemId"] != PRIMARY],
        "catalogue": available,
        "limitations": [
            "An orthophoto is rectified to a terrain model: roofs, poles, signal heads, vehicles and tree crowns lean away from the "
            "nadir line and are NOT at their true plan position; only ground-level features are.",
            "Leaf-on (mid October): tree crowns hide parts of the pavement edges and of the track.",
            "Absolute horizontal accuracy is specified only as +/- 6 m; see data/site/registration.json for what was measured against the lidar.",
            "The photograph shows 15 October 2025; the lidar terrain is from 26 January 2020.",
        ],
    }
    (cache.data_dir / "ortho.json").write_text(json.dumps(doc, indent=2) + "\n")
    log(f"naip: ortho.jpg {g.ncols}x{g.nrows} at {g.cell} m, {ortho_path.stat().st_size} bytes; years in scratch {[r['year'] for r in records]}")


def load(cache, year):
    with np.load(cache.work / f"naip_{year}.npz") as z:
        return z["rgbn"], z["ndvi"], Grid(tuple(z["bounds"]), float(z["cell"]))
