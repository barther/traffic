# Traced geometry: an optional reference dataset and overlay

On 14 December 2026 the requester supplied a geometry package for the intersection: travel paths, curbs, rails,
pavement markings and stop bars digitized over aerial imagery, a terrain mesh from public lidar, 3D vehicle and
hardware models, and reference material. This note records what was taken from it, how it is drawn, how it was
checked, and where it disagrees with the geometry the simulation uses.

**The traced geometry is a tracing over imagery. Nothing in it was surveyed or checked in the field. The simulation
does not read it, no model value was changed because of it, and no study was run or republished for this work.** A
difference between the tracing and the model says the two disagree; it does not say which is right.

## Versions this was staged against

| What                        | Version                                                                                             |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| Simulation engine           | `SIMULATION_VERSION` 2.0.0, the default; 1.0.0 (the legacy behaviour) remains selectable. Unchanged |
| Model geometry              | `sweetwater-model-geometry@1.0.1`. Unchanged                                                        |
| Published study results     | Seven datasets in `study/results/published/`, all run on simulation 1.0.0. Unchanged                |
| Corrected result set        | `study/results/corrected/2.0.0`. Unchanged                                                          |
| Traced geometry (new)       | `sweetwater-traced-geometry@1.0.0`, `data/reference/traced-geometry.json`                           |
| Geometry package it is from | `Sweetwater-Geometry`, 14 December 2026; all 76 files matched the package's `SHA256SUMS`            |

## What is in the repository, and what is not

Imported, by `scripts/geometry/import-traced-geometry.ts`, into one file, `data/reference/traced-geometry.json`:

- the sixteen directed travel paths of the package's `travel_connected` layer, 7 curbs, 2 rails, 14 markings and 8
  stop-bar polygons, in the package's local frame (metres), exactly as the package wrote the coordinates;
- the 22 joins, the frame definition, and twelve control points (longitude, latitude and local coordinates);
- from the terrain mesh: its extent, the ground height at every metre along each path (null where the path is outside
  the mesh), and where the mesh shows the track bed against the traced rails;
- the SHA-256 of every package file the import read.

Not imported: the `travel_original` layer. It is the same sixteen paths in the tracer's vertex order, before five were
reversed and join vertices were added; the import checks that every interior vertex of it is in the imported paths,
and each path records whether it was reversed. With one travel layer in the file, the two cannot be drawn at once.

Kept out of the repository altogether, because the repository and its build are public and the package describes
itself as an internal working collection whose reuse rights have not been cleared:

- the aerial images and the photograph of the roadside sign, the GDOT concept report PDF, and the earlier diagram and
  analyses (`reference/aerial`, `reference/prior`);
- the public GIS extracts (GDOT routes, signals, crossing inventory, projects, estimated right of way, the crash
  records of the whole bounding box, the OpenStreetMap extract) and their refresh script;
- the eight train observations (`observations/trains.csv`);
- the GeoPackage, the source KML, the GeoJSON copy, the terrain mesh and the point cloud, and the 33 GLB models.

The traced vectors themselves are in the repository. The package asks that reuse rights for traces made over Google
Earth imagery be verified before redistribution; that review has not been done and is the owner's to make (see
[open items](#open-items)).

To rebuild the dataset from the package, and the generated review from the dataset:

```bash
node scripts/geometry/import-traced-geometry.ts /path/to/Sweetwater-Geometry
node scripts/geometry/traced-geometry-review.ts
node scripts/docs/assumptions-register.ts
```

The import refuses to write unless the package files match their checksums, every one of the 835 vertices of the
package's WGS84 GeoJSON projects onto the same vertex of its local-frame file (the largest difference was 0.7
micrometres), the joins and lengths agree with the geometry, and the heights it reads from the mesh reproduce the
package's own samples.

## Frames, handedness and units

|              | Traced local frame                                            | Model drawing frame                                | 3D scene                              |
| ------------ | ------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------- |
| Units        | metres                                                        | metres                                             | metres                                |
| Axes         | +X bears 068°, +Y bears 338°                                  | x east, y **south**                                | (model x − 60, height, model y − 100) |
| Handedness   | right-handed seen from above                                  | left-handed seen from above (screen axes)          | right-handed                          |
| Origin       | 84.660900° W, 33.794200° N, height zero at 1040 ft NAVD88     | the model's own                                    | the model's own                       |
| Construction | WGS84 azimuthal equidistant about the origin, rotated by −22° | straightened legs, bent to true angles by `warp()` | as the model's true layout            |

The overlay maps traced local to the model's true layout by a translation and a mirror of Y, with no rotation and no
scale (`src/geometry/traced.ts`). No rotation, because the traced +Y axis (338°) and the "up" of the model's own north
arrow (338.97°) agree within a degree; no scale, because both are in metres. The translation puts the point where the
traced Sweetwater centreline meets the centreline of the traced track on the model's crossing point (x 60, y 88.1).
The rails therefore coincide by construction, and every other difference between the tracing and the model is left
visible. The package's instruction not to rotate the local export a second time is respected: the −22° rotation is
part of the frame and is applied once, by the projection.

Path lengths in local metres and in the package's grid (EPSG:2240, US survey feet) agree to within the grid scale
factor, under 0.05%.

## The overlay

Open the page with `?overlay=traced` (it combines with `?simulation=`):

![The traced geometry over the 3D view, overhead](img/traced-overlay-preview.jpg)

A group of checkboxes appears under the map, one per layer: terrain coverage, curbs, pavement markings, rail traces,
stop bars, movement paths with direction arrows (through movements, turns from US 78, and turns at Sweetwater and
Temple Street in three colours), join points, and, off by default, the simulation's own sixteen paths for
comparison. The second image is the crossing with that last layer on (white dashes):

![The crossing, with the simulation's own paths](img/traced-overlay-crossing.jpg)

Both images are the model's 3D view with the tracing drawn over it. The ground, roads and vehicles in them are the
model's drawing, not imagery; the coloured lines are the tracing.

- The overlay is drawn on the 3D view only. The flat map (shown when WebGL is unavailable) straightens every leg, and
  traces drawn over it would show differences that are not there; the panel says so instead.
- Without the query parameter the page is unchanged: the overlay code and the dataset are a separate chunk that is not
  downloaded, and the page markup is the legacy markup.
- The overlay is read-only. `src/app.ts` hands it a getter for the stage number and three path lengths; its modules
  import nothing from the simulation or signal code except types. It adds one sheet to the 3D scene and one group of
  controls to the page.
- Outside the dashed boundary the package has no terrain heights. Six paths run beyond it (the four through paths,
  the eastbound right and the northbound left); their heights there are recorded as unknown, never as zero.

## Checks

Automated, in the ordinary test run (`npm test`), `tests/unit/traced-geometry.test.ts` and
`tests/unit/traced-overlay.test.ts`:

- **Transform.** Twelve control points at the ends of the through paths and the rails, up to 123 m from the origin,
  project from longitude and latitude onto their local coordinates within a millimetre, through an independent
  implementation of the projection (Vincenty's inverse geodesic on WGS84). The axes bear 068° and 338°; a point due
  north of the origin lands at bearing 0 and one due east at 90; the frame is right-handed and the Three.js axis order
  the package gives keeps it so.
- **Units.** Local metres against grid US survey feet for every path; the two rails are a standard gauge apart within
  the precision of a tracing.
- **Topology.** Exactly sixteen paths and the 22 directed joins; every join is an exact shared vertex; every turn
  leaves and merges with the flow of the path it shares the vertex with; every turn starts on its origin approach and
  ends on its destination; the through paths run the way their names say; the Temple Street movements connect as the
  package describes (the Temple right splits from the Temple left after the stop bar, the southbound left into Temple
  merges into the northbound right's path); both US 78 left-turn bays and both right-turn lanes leave their through
  path before the stop bar.
- **Alignment.** The traced crossing point lands on the model's; the mapping keeps lengths, mirrors Y and does not
  rotate; the whole tracing falls inside the 3D ground sheet.
- **Terrain.** Heights are null exactly where a path is outside the mesh, and never zero in place of unknown.
- **Currency.** The generated review and the assumption register match the data.

Evidence that the engine's results are unchanged with the overlay enabled:

1. No file under `src/simulation`, `src/signals`, `study`, `src/workers`, `worker` or `data/geometry`, `data/timing`,
   `data/traffic`, `data/scenarios` was changed, `SIMULATION_VERSION` is unchanged, and a test checks that none of the
   engine, study or worker code refers to the traced dataset.
2. A unit test runs the engine through 240 simulated seconds at stages 1 and 4 with a train, painting every overlay
   layer between steps, and compares the full canonical state (the serializer of the regression suite, bit-exact
   numbers) with the same run without painting: identical at all 24 checkpoints.
3. A browser test (`tests/browser/traced-overlay.spec.ts`) loads the built page with and without `?overlay=traced`,
   toggles every layer while it runs, steps both pages to 400 simulated seconds and compares the full canonical state
   of the page's engine: identical. It also checks the overlay loads under the production Content-Security-Policy with
   no errors and no outside requests, and that the default page does not download it.
4. The regression suite, which compares the engine with the frozen legacy engine and with the 2.0.0 baselines, was run
   after the change and passes unchanged (see the commit message for the run).

## What the tracing and the model disagree on

All figures are in the generated [review](traced-geometry-review.md), with how each is taken. The main points:

**Agree, within about a metre.** Along Sweetwater the model's positions of the westbound and eastbound through lanes,
of the point where the southbound left leaves for Temple Street and of the stop bar before the railroad are within 0.7
to 1.2 m of the tracing. The distance from the south rail to the north curb line of US 78 is 12.4 m in both, and from
the edge of the model's track clearance zone to that curb line 10.1 m (33 ft) in both.

**The southbound stop bar at US 78.** The model puts the stop line 0.2 m before the edge of the intersection. The
traced stop bar is 4.5 m (15 ft) back from the curb line, so the traced distance from the track to the stop bar is 4.2
m shorter than the model's: 8.0 m against 12.2 m from the south rail, and 5.7 m against 9.9 m from the edge of the
track clearance zone. This is the storage between the tracks and the US 78 stop line, one of the inputs the
assumptions note names as mattering most (KI-06). The traced stop bar is also 6.9 m wide, and the southbound right
and left turn paths leave the through path 5.1 m and 3.4 m before it; the model has a single lane to the stop line and
turns that leave 0.3 m past it.

**The size of the US 78 intersection.** Stop bar to stop bar the traced intersection is about 10 m longer each way
than the model's: 29.0 m against 19.1 m north to south, 25.2 m against 14.5 m east to west. The traced northbound stop
bars are 5.7 m (through and right lane) and 8.3 m (left lane) further from the track than the model's single line, and
every traced turn is longer from its stop line to its new path than the model's arc, by 3.5 to 17.7 m. Part of that is
where the tracer chose to rejoin the receiving path. KI-06 already records that the model's crossing width (57 ft) is
below what the GDOT drawing suggests (63 to 74 ft).

**The US 78 turn bays.** Measured the same way on both (the distance over which the turning path stands at least 3.0
m to the side of the path it left, and the taper before it):

| Bay             | Model: opens / full offset, m | Traced: opens / full offset / taper, m |
| --------------- | ----------------------------- | -------------------------------------- |
| Eastbound left  | 30.0 / 22.2                   | 35.1 / 16.8 / 18.3                     |
| Westbound left  | 31.5 / 24.1                   | 46.4 / 31.0 / 15.4                     |
| Westbound right | 35.5 / 27.7                   | 46.1 / 21.9 / 24.2                     |

The traced westbound left bay is longer than the model's 31.5 m (KI-07, whose geometry study shows PM results depend
heavily on this length): it opens 46.4 m before the stop bar, and its traced lane line is 46.1 m long. How much of
that is full-width storage depends on the taper, which on a traced lane centre is the tracer's hand, not a design
taper.

**The westbound right-turn lane and the east approach.** The traced north curb of the east approach gives a reading
that does not depend on the traced path. It runs 1.7 m from the centre of the westbound through lane until 43.6 m
before the stop bar, then widens steadily, and has gained 3.0 m (10 ft) only 19.8 m before the stop bar and 3.3 m (11
ft) 14.8 m before it. On that reading the lane is more than half taper: roughly 24 to 29 m of taper and 15 to 20 m at
full width, where the model draws an 8 m taper and 27.5 m at full width. The traced westbound stop bar does not reach
across this lane, and neither does the eastbound stop bar across the eastbound right-turn lane; both right turns are
measured from abreast of the bar.

**Temple Street.** The traced northbound right into Temple Street leaves the northbound path 3.0 m past the track
centre, 10.5 m sooner than the model's, and the Temple right turn joins the northbound path 7.5 m further north. The
Temple left turn joins the southbound path 4.9 m before the stop bar at the railroad, against 7.8 m in the model. Both
agree on one approach lane, with the right turn splitting at the stop bar.

**Leg directions.** The model's 3D view draws US 78 west of Sweetwater straight; the tracing has it 9.4° toward north
going west. The other legs differ by 0.4° to 3.5°. This changes only the drawing: the simulation is one-dimensional
along each path.

**Lanes of their own.** The model gives the eastbound right and the northbound left a lane from the edge of the
model. The traced eastbound right lane opens 78 m before the stop bar and the traced northbound left 67 m before its
stop bar.

None of these was applied to the model. Each would be a change to an engineering assumption, with a new data version,
a new simulation version, new baselines and republished results (AGENTS.md), and each needs the tracing confirmed
first.

## Terrain, the crest and the sign

- **Registration.** The one feature both sources show sharply is the track bed. Away from the road, the lidar ground
  surface shows the top of the ballast as a flat ridge about 3.8 m wide; over 34 sections along 176 m its centre lies
  1.5 m (1.25 to 1.88 m) south-southeast of the centreline of the traced rails. The tracing and the terrain therefore
  disagree by about 1.5 m across the track. Along the track this comparison says nothing. Separately, of 7,548 lidar
  returns within 1.5 m of a traced travel path, 7,497 are classified ground, 37 high vegetation (tree cover north of
  Temple Street) and none building (a count made on the package's point cloud, which is not in the repository).
  Neither source was shifted to fit the other.
- **Coverage.** The mesh is a 182 m square. About 32 m of each Sweetwater path, 26 to 28 m of each US 78 path, 14.5 m
  of the northbound left and 2.3 m of the eastbound right lie outside it. The overlay shades the area without heights.
- **The crest.** Along the Sweetwater paths the highest ground within 30 m of the track is 1.8 m above the frame
  origin (about 1,046 ft NAVD88) and lies 2.3 m (southbound path) and 3.5 m (northbound path) south of the centreline
  of the traced rails; against the lidar's own track bed that is roughly 1 to 2 m south. Along the southbound path the ground is
  within a quarter metre of its highest point for about 10 m and within a tenth of a metre for about 5 m, so the crest
  is a short plateau, not a point, and its position
  relative to the rails is not resolved better than the 1.5 m by which the two sources disagree. These are 2020 ground
  heights; they say nothing about rail heights, the present surface or vehicle clearance.
- **The sign.** The photograph in the package shows "33 FEET BETWEEN TRACKS & HIGHWAY". The package does not say which
  two points the 33 ft lies between, and nothing in it lets that be verified. On the tracing, readings that suggest
  themselves range from 26 ft (south rail to the stop bar) to 41 ft (south rail to the US 78 curb line); the reading
  the model itself uses, from 7.5 ft beyond the rail to the edge of US 78, gives 33 ft on the tracing as well. That
  agreement is between a model fitted to a map capture and a tracing over imagery; it is not a verification of the
  sign, and 33 ft should not be read as a surveyed distance or as available storage.

No physical conclusion is drawn here from the crest or the sign.

## Vehicle and hardware models

Checked separately from the geometry and from traffic physics; nothing was added to the page, which still builds its
vehicles from boxes. The checks ran in a scratch directory against the package's files with the repository's
three.js r128.

- All 33 files match the checksums in the package manifest. 32 are compressed (they require meshopt geometry
  compression, quantized vertex positions and KTX2/Basis textures, with no PNG fallback); the school bus requires no
  extension.
- three.js r128 has the loaders for all three required extensions. With `MeshoptDecoder` and a `KTX2Loader` set up
  as the package describes, all 33 files loaded and rendered a frame in headless Chromium, with every texture decoded
  and no errors. The decoder files needed are in the installed three.js package.
- **They do not load under the site's current Content-Security-Policy.** The policy blocks WebAssembly compilation
  (the meshopt and Zstandard decoders), `blob:` and `data:` fetches (embedded images) and, in the Basis transcoder
  worker, the string evaluation that transcoder uses. In a test, the compressed files loaded only with
  `'unsafe-eval'` in `script-src` and `blob:` and `data:` in `connect-src`; the school bus needed only `blob:`.
  Loosening the policy is a security decision for the owner and was not made.
- r128 ignores three optional material extensions the files use, so window glass renders opaque and lamp emission is
  weaker than authored.
- The compressed road and rail models face +Z; the page's vehicles are built along +X, so they would need a quarter
  turn. Rail models sit 0.6 m above their origin.
- Sizes against the simulation's vehicle types, which stay authoritative (car 4.6 × 2.0 m, motorcycle 2.2 × 0.9, bus
  12 × 2.5, single-unit truck 9.1 × 2.5, semi 22.4 × 2.6; locomotive 22.9 m, rail car 15.2 m): the cars, motorcycle
  and buses are within about 12% of the simulated lengths. There is no box truck (the only model of that length is an
  articulated dump truck 3.2 m wide), the semi is 20.0 m long, and the locomotive (19.9 m) and tank wagon (12.7 m)
  would have to be stretched 15 to 20%.

## Open items

For the owner:

1. **Reuse rights.** The traced vectors are now on a branch of a public repository. The package asks for the reuse
   terms of traces made over Google Earth imagery to be verified before redistribution. If they cannot be
   redistributed, the dataset, the generated review and the two preview images should be removed before this branch is
   merged.
2. **Which features to confirm first.** The southbound stop bar at US 78, the westbound left and right bays and the
   stop-bar-to-stop-bar size of the intersection are the differences most likely to matter to results. A field
   measurement, or a drawing that shows stop bars, would settle them; the tracing cannot.
3. **The two right-turn lanes.** The tracing has no stop bar across the eastbound and westbound right-turn lanes.
   Whether that is the pavement or the tracing needs checking before either is used.
4. **The model files.** Using them needs a decision on the Content-Security-Policy.

Left for separately versioned work, as the handoff asks: replacing the model's routes with the traced paths, sampling
trains from the observations, phasing changes, and demand or demographic changes. None was started.
