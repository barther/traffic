# Site data pipeline

Builds the public-data foundation of the site reconstruction (`data/site/`, `public/site/`) from public,
redistributable sources only: USGS 3DEP lidar, USDA NAIP orthoimagery and OpenStreetMap. No Google imagery or
anything traced over it is read. Nothing here is an input of the traffic simulation.

```bash
pip install -r scripts/site/requirements.txt          # Python 3.11 or later
python3 scripts/site/build_site_data.py --cache /path/outside/the/repo
python3 scripts/site/build_site_data.py --cache DIR --only registration,pavement   # some steps only
```

`--cache` defaults to `$SWEETWATER_SITE_CACHE`, or `<system temp>/sweetwater-site`. It must be outside the
repository. No credentials are needed: the lidar bucket and the OSM API are anonymous, and NAIP is read with a
short-lived anonymous token from the Planetary Computer that is never stored.

## Cache layout

| Folder       | Contents                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `downloads/` | Everything fetched, byte for byte, and `manifest.json` (URL, SHA-256, size, retrieval time of each file) |
| `work/`      | Intermediate arrays (decoded points, grids, the track) passed between steps                              |
| `analysis/`  | Analysis rasters: GeoTIFF in the site frame plus PNG and `.pgw` world file; `INDEX.json` describes them  |
| `review/`    | Review images with a labelled grid, for a person digitising lanes; `INDEX.json` lists them               |

A file in `downloads/` is reused only if its SHA-256 still matches the manifest. With the same cache, a rerun
reproduces every output byte for byte (checked: see "Determinism"). With an empty cache the steps download again
and compare against the hashes in `data/site/sources.json`:

- lidar tiles, hierarchy files and the USGS reports are published as immutable: a different hash stops the run;
- NAIP windows are compared by the hash of their pixels (the local GeoTIFF encoding depends on the GDAL build):
  different pixels stop the run;
- OpenStreetMap and the catalogue searches are live: a difference is reported at the end of the run, and the
  new outputs need review before they are committed. The OpenStreetMap response differs on every download in one
  header attribute (the server process id); `contentSha256` in `osm.json` ignores it, and `osm: NOTE ...` is logged
  only when the map data itself changed.

## Steps (in order)

| Step           | Module                                                 | What it does                                                                                                                                                                                                             | Writes                                                             |
| -------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `lidar`        | `step_lidar.py`                                        | Walks the EPT octree of `GA_Central_6_2018` (primary) and `GA_Statewide_B2_2018` (secondary, cross-check only), downloads every node over the extent plus 12 m, decodes LAZ, converts EPSG:3857 -> lon/lat -> site frame | `work/lidar_points_*.npz`, `work/lidar_stats_*.json`               |
| `terrain`      | `step_terrain.py`                                      | TIN of class-2 returns sampled at grid nodes                                                                                                                                                                             | `public/site/terrain-*.bin`, `data/site/terrain.json`              |
| `rasters`      | `step_rasters.py`                                      | Intensity (0.25 m, 0.5 m), hillshade, slope, height above ground of classes 5/6, classification                                                                                                                          | `analysis/*`                                                       |
| `osm`          | `step_osm.py`                                          | One OSM API map call; roads, railways, buildings, signals, crossings in site metres                                                                                                                                      | `data/site/osm.json`                                               |
| `naip`         | `step_naip.py`                                         | Catalogue search; reads the site window of four pinned NAIP years by COG range requests; bicubic resample to the site frame at native GSD                                                                                | `public/site/ortho.jpg`, `data/site/ortho.json`, `analysis/naip_*` |
| `structures`   | `step_structures.py`                                   | Buildings from class 6, tree crowns from class 5                                                                                                                                                                         | `data/site/buildings.json`, `vegetation.json`                      |
| `registration` | `step_registration.py`, `reg_track.py`, `reg_image.py` | Track centreline from the lidar rails; the same track in NAIP and OSM; pavement edges; 2-D correlation; crossing angle                                                                                                   | `data/site/railroad.json`, `registration.json`                     |
| `pavement`     | `step_pavement.py`                                     | Surface classes at 0.25 m over the core and their polygons                                                                                                                                                               | `data/site/pavement.json`, `analysis/pavement_*`                   |
| `review`       | `step_review.py`                                       | Gridded review images and overlays                                                                                                                                                                                       | `review/*`                                                         |
| `sources`      | `step_sources.py`                                      | Fetches the USGS reports quoted for accuracy; writes the source records and output hashes                                                                                                                                | `data/site/sources.json`                                           |

Shared code: `site_frame.py` (the frame and grids), `site_fetch.py` (cache and hashes), `site_raster.py`
(gridding and writers), `site_paths.py` (polylines).

## The frame

`sweetwater-site/1`: azimuthal equidistant about longitude -84.66090, latitude 33.79420 on the WGS84 ellipsoid
(`+proj=aeqd +lat_0=33.7942 +lon_0=-84.6609 +datum=WGS84 +units=m`), no rotation. x = east metres, y = north
metres, z = NAVD88 metres as delivered by the lidar. Every source is converted through its own
longitude/latitude; no Web Mercator or UTM distance is used as a ground distance, and **no datum shift and no
registration shift is applied to any source**. `data/site/registration.json` reports how far apart the sources
are.

## Determinism

Checked on 2026-12-14: three runs on the same cache gave byte-identical files in `data/site`, `public/site`,
`analysis/*.tif` and `review/*.png`; a run on an empty cache differed only in `ortho.json`, `osm.json` and
`sources.json` (retrieval times and the hashes of the live downloads).

No random numbers, clocks or thread-order dependence enter any output. Points are sorted (GPS time, x, y, z)
before use; downloads run on four threads but are hashed and decoded in a fixed order. Retrieval times written
into the JSON come from the cache manifest, not from the clock, so a rerun on the same cache is byte-identical.
Across machines, identical results additionally need the pinned package versions (Qhull in SciPy, GDAL/PROJ in
rasterio and pyproj, libjpeg in Pillow).

## Adopting newer data

The NAIP items are pinned in `step_naip.py`; the step warns when the catalogue holds a newer or finer image.
Changing a pinned item, re-downloading OpenStreetMap, or changing any threshold changes the committed data: treat
it as a reviewed data change (see `AGENTS.md`), rerun the whole pipeline, and commit `data/site/sources.json`
with the outputs.

## Not done here

No deployment, no network writes, no secrets. The pipeline does not read `private/` or any dataset derived from
Google imagery.
