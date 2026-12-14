# Site data (`data/site`, `public/site`)

Public-data foundation for a geographically accurate reconstruction of the US 78 / Sweetwater Road / Temple
Street intersection and the Norfolk Southern grade crossing 726570V in Lithia Springs, Georgia.

Everything here is **derived from public remote sensing and volunteer mapping. None of it is a field survey,
and none of it has been checked on the ground.** It describes the site as the sources saw it: the lidar on
26 January 2020, the photograph on 15 October 2025, OpenStreetMap on the retrieval date in `sources.json`.
It is not an input of the traffic simulation.

Regenerate with `python3 scripts/site/build_site_data.py --cache DIR` (see `scripts/site/README.md`). Do not
edit these files by hand. `roadway.json` and `frame.json` in this folder are not written by this pipeline and are
not described here.

## Frame and units

- Frame id `sweetwater-site/1`. Origin longitude -84.66090, latitude 33.79420.
- `x` = metres east of the origin, `y` = metres north, by an azimuthal equidistant projection on the WGS84
  ellipsoid: `+proj=aeqd +lat_0=33.7942 +lon_0=-84.6609 +datum=WGS84 +units=m`. No rotation. One unit is one
  ground metre (projection scale error below 1 part per million inside the extent).
- `z` and every `groundZ` = metres NAVD88 (GEOID12B) as delivered by the lidar. Heights "above ground" are
  metres above the lidar ground surface.
- Extent: x and y from -320 to +320. Core (fine terrain): -160 to +160. Pavement core: -200 to +200.
- Coordinates are `[x, y]` pairs. Longitude/latitude are taken as each source delivers them (NAD83(2011) for
  the lidar, NAD83 for NAIP, WGS84 for OpenStreetMap); **no datum shift and no registration shift is applied
  to anything**. See "Known limitations".

Every JSON file carries `frame`, `origin`, `sources` (ids of `data/reference/sources.json`), and where it
applies `basis` and `condition` in that registry's vocabulary.

## Files

### `terrain.json` + `public/site/terrain-1m.bin`, `terrain-1m-mask.bin`, `terrain-core-50cm.bin`, `terrain-core-50cm-mask.bin`

Bare-earth ground surface: a TIN of the lidar class-2 returns sampled at grid nodes.

`terrain.json.grids.site` and `.core` each give:

| Field | Meaning |
| --- | --- |
| `file`, `maskFile` | File names under `public/site/` (served at `/site/...`) |
| `x0`, `y0` | x of column 0 and y of the SOUTH-most row (metres) |
| `cell` | Node spacing in metres (site 1, core 0.5) |
| `nx`, `ny` | Nodes per row, rows (641 x 641 for both grids) |
| `z0` | Offset in metres (320.0) |
| `encoding` | `int16-cm-le` |
| `rowOrder` | `south-first` |

Decoding: the file is `nx * ny` little-endian signed 16-bit integers, no header. Sample `(ix, iy)` is at byte
offset `2 * (iy * nx + ix)`, at `x = x0 + ix * cell`, `y = y0 + iy * cell`, and `z = z0 + value / 100`. Rows
run south to north, each row west to east. Samples are AT the nodes (not cell centres); interpolate bilinearly
between them.

The mask file has the same layout with one unsigned byte per node: `1` = a ground return lies within
`maskRadius` (1 m) of the node, `0` = the node is interpolated across a gap (under a building, a vehicle or
dense canopy).

There is no 0.25 m grid: ground returns are about 0.7 m apart (2.1 per square metre), which supports 1 m fully
and 0.5 m marginally. `resolutionSupported`, `noise` and `statedAccuracy` in the JSON give the figures.

### `ortho.json` + `public/site/ortho.jpg`

NAIP 2025 (0.3 m) resampled to the frame, RGB JPEG. `extent` `{x0, y0, x1, y1}` are the OUTER edges of the image
(x0 west, y1 north); `width`, `height` in pixels; `pixelSize` in metres. Pixel `(col, row)` has its centre at
`x = x0 + (col + 0.5) * pixelSize`, `y = y1 - (row + 0.5) * pixelSize`; row 0 is the north edge. The extent is
-320.1 to +320.1 (2134 px at exactly 0.3 m). `credits` is the line to show wherever the image is shown. `item`
identifies the source image; `catalogue` lists every NAIP year available over the site.

### `osm.json`

OpenStreetMap extract (ODbL; keep `attribution`). Arrays:

- `roads`: `{id, name, highway, ref, lanes, turnLanes, oneway, maxspeed, tags, line, nodeIds, version, timestamp}`.
  `line` is the centreline `[[x, y], ...]` in way order; `tags` is every tag as mapped; `lanes`, `turnLanes`
  (`turn:lanes`), `oneway`, `maxspeed` are copies of the tags or `null` when the way has none. Ways are whole,
  not clipped to the extent.
- `railways`: `{id, name, railway, tags, line, nodeIds, version, timestamp}`.
- `buildings`: `{id, name, building, tags, footprint, areaM2, ...}`; `footprint` is one ring, counter-clockwise,
  not closed.
- `trafficSignals`, `crossings`, `otherNodes`: `{id, x, y, tags, version, timestamp}`. `crossings` holds the
  level-crossing node tagged `ref:fra_crossing = 726570V`.

`id` is the OSM way or node id. No `turn:lanes` tags exist on any road here; `lanes` is present on some ways only.

### `buildings.json`

- `buildings`: from lidar class 6. `{id, footprint, footprintKind, centre, areaM2, clusterAreaM2, rectangle,
  groundZ, groundZRange, height, eaveHeight, ridgeHeight, roofZ, pointCount, source, osmMatches}`.
  `footprint`: one ring `[[x, y], ...]`, counter-clockwise, not closed. `groundZ`: metres NAVD88. `height`:
  median roof return above `groundZ` (use it for a flat block); `eaveHeight` / `ridgeHeight`: 5th / 98th
  percentile. `source` is `"lidar-class6"`. `id` is `L001`... in order of decreasing area.
- `osmFootprints`: the OpenStreetMap footprints, a separate source (ODbL), `source: "osm"`, with `height` from
  the lidar returns inside them (or `null`). Do not draw both arrays: they are the same buildings twice.

### `vegetation.json`

- `trees`: `{x, y, radius, height, topX, topY, crownAreaM2}`: crown centre, crown radius (m), top above ground (m).
- `patches`: contiguous canopy of 400 m2 or more: `{outline, areaM2, meanHeight, maxHeight}`; `outline` is one
  ring, counter-clockwise, not closed.

### `railroad.json`

- `tracks[0]`: `{name, centreline, z, spacing, order, gauge, method, uncertainty, ...}`. `centreline` is
  `[[x, y], ...]` every 2 m, west to east across the whole extent; `z` is a parallel array (ground TIN under
  the centreline: about top of tie, NOT top of rail). `gauge` 1.435 m (standard gauge; not measured).
  `uncertainty` in metres (absolute, horizontal). There is one track; no siding.
- `crossingAngleDegrees`: acute angle between the track and Sweetwater Road where they cross.
- `crossing`: `{point, z, angleDegrees, trackBearingDegrees, roadBearingDegrees, ...}` and how each was obtained.
- `railProfileEvidence`: the mean height profile across the track in which the two rails show.

### `registration.json`

The registration study: where the lidar, each NAIP year and OpenStreetMap put the track, the pavement edges of
US 78 and Sweetwater Road, and 2-D image correlation between them. `conventions` states the sign of every
number. `judgement` says which source is taken as the horizontal reference and why. `datum` gives the
NAD83(2011)-to-WGS84 term, which is reported and not applied. `edgePolylines` holds the edge points found in
the lidar and in NAIP 2025; `tiles` the per-tile correlation shifts.

### `pavement.json`

Surface polygons over the pavement core: `roadway`, `parking`, `concrete`, `ballast`. Each is an array of
polygons; a polygon is an array of rings; the first ring is the outer boundary (counter-clockwise), later rings
are holes (clockwise); rings are not closed; each ring is `[[x, y], ...]`. `rules` states exactly what decides
each class and `limitations` what the classes cannot tell. `polygonAreasM2` is parallel to the polygon arrays.

### `sources.json`

`sources` (registry ids), `credits` (one line crediting everything shown), `records` (one per source: `id`,
`registryId`, `title`, `url`, `licence`, `acquired`, `retrieved`, `statedAccuracy`, `usedFor`, and `files`, each
with `cachePath`, `url`, `sha256`, `bytes`, `retrieved`), and `outputs` (SHA-256 and size of every file the
pipeline wrote here and in `public/site`).

## Licences and credit

- USGS 3DEP lidar: U.S. public domain. Credit: U.S. Geological Survey, 3D Elevation Program.
- NAIP: public domain. Credit: "NAIP imagery provided by USDA Farm Service Agency".
- OpenStreetMap: ODbL 1.0. "© OpenStreetMap contributors" must stay with `osm.json`, with `osmFootprints` and
  `osmMatches` in `buildings.json`, and with anything drawn from them. Those data are share-alike: a database
  derived from them may only be distributed under the ODbL. `pavement.json` uses OpenStreetMap centrelines to
  split streets from lots, so its street/lot boundary is OSM-derived too.

## Known limitations

1. **Not surveyed.** Horizontal accuracy of the lidar was not tested by the vendor (vertical: RMSEz 0.0785 m
   on open ground). Its absolute horizontal uncertainty is taken as about 0.3 m; an independent second lidar
   survey agrees with it to about 0.1 m.
2. **The sources are not co-registered and were not made to be.** Measured against the lidar, NAIP 2025
   (`ortho.jpg`) lies about 0.7 m west and 0.1 to 0.35 m north; other NAIP years differ by up to about 0.5 m in
   other directions; the OpenStreetMap track lies about 1.2 m north of the lidar track, of which about 1.0 m is
   the NAD83/WGS84 datum difference. Overlaying `ortho.jpg` or `osm.json` on the terrain, buildings or railroad
   shows these offsets. Figures and their spread are in `registration.json`.
3. **Dates differ.** Terrain, buildings, trees, track and pavement classes are January 2020; the photograph is
   October 2025; OpenStreetMap is current. Anything rebuilt in between disagrees.
4. **Resolution.** Lidar returns are about 0.65 m apart with a 0.5 m footprint: kerb faces, rail heads and
   anything narrower than about 1 m are not in the terrain. NAIP 2025 pixels are 0.3 m.
5. **Lane markings.** Lane lines, stop bars, arrows and hatching are visible in the NAIP 2025 image (not as
   data in any file here) and only partly in lidar intensity. Nothing in this folder gives lane geometry.
   Kerbs are not resolved as height steps in either source.
6. **Orthophoto lean.** Roofs, poles, signal heads, vehicles and tree crowns in `ortho.jpg` are displaced from
   their plan position; only ground-level features are placed correctly (subject to item 2).
7. **Classification is the vendor's.** Building, vegetation and ground classes are as delivered; class 5 also
   holds some poles and wires.
8. **Pavement classes are estimates** from intensity, NDVI and smoothness; `concrete` is tentative, and the
   street/lot boundary where asphalt is continuous is an assumed corridor edge.
