# Reference geometry: interchangeable datasets, kept apart from the simulation

A reference dataset describes the intersection as some source shows it: travel paths, curbs, rails, pavement
markings, stop bars, and optionally ground heights. The page can draw one over the 3D view, and a script can measure
one against the geometry the simulation uses. Which dataset that is can be changed without touching anything else.

**A reference dataset is never an input of the simulation.** The engine, the studies and the Worker read none; drawing
or reviewing one changes no simulated result; and no model value has been changed because of one. A difference
between a dataset and the model says the two disagree, not which is right.

## Status: what is public and what is not

On 14 December 2026 the requester supplied a geometry package whose paths, curbs, rails, markings and stop bars were
digitized over Google Earth aerial imagery. A first version of this work put those coordinates, a table of
measurements taken from them and two screenshots of them in the repository. They have been taken out again, because
whether coordinates derived from Google Earth imagery may be redistributed is not settled:

| Kept in the repository                                                                   | Kept out of it                                                       |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| The dataset format, its reader and its checks (`src/geometry/reference-geometry.ts`)     | The package itself                                                   |
| The coordinate transform and the alignment with the model                                | The dataset built from its tracing                                   |
| The importer for the package (`scripts/geometry/import-geometry-package.ts`): the method | Any review of that dataset: its tables are derived from the tracing  |
| The review (`scripts/geometry/reference-geometry-review.ts`) and the overlay             | Any image of that dataset drawn over the model                       |
| A synthetic dataset generated from the model, and tests that use only synthetic fixtures | Any figure quoted from it, in a document, a test or a commit message |

The private material lives in `private/`, which git ignores. It is still usable: see
[working with a private dataset](#working-with-a-private-dataset).

Removing files from the current tree does not remove them from earlier commits. The commits of the first version
are still on this working branch; cleaning them out rewrites history and has not been done. See
[open items](#open-items).

## The dataset format

`src/geometry/reference-geometry.ts` defines schema `sweetwater-reference-geometry/2`:

- **`frame`**: metres, right-handed seen from above, with the compass bearings of +X and +Y. A georeferenced dataset
  adds `geodetic`: a WGS84 azimuthal equidistant projection about an origin, then a rotation.
- **`layers`**: `curbs`, `rails`, `markings` (lines), `stopBars` (closed rings) and `paths` (directed lines). A layer
  may be empty.
- **Provenance per layer.** Every layer carries its own `provenance`: sources, basis, condition, confidence, unit,
  how it was made, and its reuse terms. The layers of one dataset can come from different sources with different
  terms, so the dataset as a whole does not answer for them. A dataset without it is refused.
- **`role`** on a feature says what it is (`stop.SB.us78`, `rail.north`, `laneLine.WL`, `curb.us78.northeast`, ...),
  and **`model`** on a path says which simulation path it corresponds to. The review finds features by these, never
  by what a source happened to call them.
- **`joins`**: where a turning path shares a vertex with the path it leaves or enters.
- **`alignment`**: how the dataset is placed on the model. `crossing` anchors it on the point where its Sweetwater
  centreline meets the centreline of its track; `fixed` states the translation.
- **`terrain`** (optional): the area covered, heights along each path (null where unknown, never zero), and optionally
  where the terrain shows the track bed against the dataset's rails.

A dataset is placed on the model by a translation and a mirror of Y (the model draws y south), with no rotation and
no scale, so that everything except the anchor is free to differ and visibly does.

`parseReferenceGeometry()` is the only way a dataset from outside the build gets in. It checks every field the
overlay and the review read, every coordinate for being a finite number within 5 km of the origin, sizes against
fixed limits, and the joins; text from a file is only ever shown as text.

## Datasets

| Dataset               | Where                                              | What it is                                                                                 |
| --------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `synthetic`           | `data/reference/synthetic-reference-geometry.json` | The model's own drawing paths and constants written as a dataset. Describes the model only |
| a private dataset     | `private/reference/` (ignored by git)              | Built from the package by the importer; drawn and reviewed locally                         |
| independently sourced | not yet made                                       | The subject of the [geometry plan](geographic-geometry-plan.md)                            |

The synthetic dataset exists so that the format, the alignment, the checks, the review and the overlay can be run and
tested with no geometry of the real intersection. It is generated
(`node scripts/geometry/synthetic-reference-geometry.ts`; a test fails if the file is stale) and says what it is
wherever it is shown.

A dataset shipped with the page is listed in `DATASETS` in `src/ui/reference-overlay-panel.ts` and loaded on demand.
Only a dataset whose every layer is cleared for publication belongs there.

## The overlay

- `?overlay=synthetic` draws the dataset of that name shipped with the page.
- `?overlay=local` ships nothing: the panel offers a file chooser. The chosen file is read in the browser with the
  File API, checked and drawn. It is not uploaded; the page makes no request with it.

The chooser is there in both cases, so a dataset can be swapped while the simulation runs. The panel shows the
dataset's title and description, a checkbox per layer (terrain coverage, curbs, markings, rails, stop bars, movement
paths with direction arrows, join points, and the simulation's own sixteen paths for comparison), and the provenance
and reuse terms of every layer.

- The overlay is drawn on the 3D view only. The flat map (shown when WebGL is unavailable) straightens every leg, and
  a dataset drawn over it would show differences that are not there; the panel says so instead.
- Without the query parameter the page is unchanged: the overlay code and any dataset are separate chunks that are not
  downloaded, and the page markup is the legacy markup.
- The overlay is read-only. `src/app.ts` hands it a getter for the stage number and three path lengths; its modules
  import nothing from the simulation or signal code except types.

## The review

```bash
node scripts/geometry/reference-geometry-review.ts <dataset.json> [--out <review.md>]
```

writes, beside the dataset unless told otherwise, a Markdown review of the dataset against the model geometry:

- the provenance of every layer, the frames and the alignment, and whether the paths form a complete network of the
  sixteen simulation paths with their twenty-two joins;
- positions along both Sweetwater paths from the centreline of the track (stop lines, rails, where turns leave and
  join, where the US 78 lanes cross);
- readings of the distance between the track and the highway, each beside the same distance in the model;
- the size of the US 78 intersection, stop bar to stop bar;
- for each turn bay, **three separate things**: where it opens, how much of it stands at least 3.0 m (10 ft) to the
  side of the lane it left, continuously to the stop line (the full offset), and the taper between; and, independently
  of any path, the widening of the east approach read from its north curb;
- the length of each turn from its stop line to its new path, the Temple Street distances, and the direction of each
  leg;
- with terrain: how much of each path lies outside it, the crest along Sweetwater, and how the terrain registers with
  the rails.

Every figure is a distance between lines of the dataset or between constants of the model; none is a field
measurement, and the review runs no simulation. A section that needs a feature the dataset does not have says which,
and the rest of the review is still written.

On the model's side a bay is measured in the path coordinate the engine works in; in a dataset it is measured along
the drawn lane, so a taper drawn as a diagonal is a little longer there than the same taper counted along the lane.

## Working with a private dataset

```bash
node scripts/geometry/import-geometry-package.ts /path/to/Sweetwater-Geometry
node scripts/geometry/reference-geometry-review.ts private/reference/traced-geometry.json
```

The first command writes `private/reference/traced-geometry.json`; the second writes the review beside it. To look
at it over the model, open the page with `?overlay=local` and choose the file.

The importer copies out of the package only the vector geometry and what is needed to check it, gives every layer
its provenance (the traced layers are marked as not cleared for redistribution), records the SHA-256 of each package
file it read, and refuses to write unless the package files match their checksums, every vertex of the package's
WGS84 GeoJSON projects onto the same vertex of its local-frame file through this repository's transform, the joins and
lengths agree with the geometry, the heights it reads from the terrain mesh reproduce the package's own samples, and
the paths form a complete network.

Nothing under `private/` is committed, pasted into a document or a test, or deployed. That includes a review, a
screenshot and a figure quoted from one.

## Checks

In the ordinary test run (`npm test`), `tests/unit/reference-geometry.test.ts` and
`tests/unit/reference-overlay.test.ts`, on synthetic fixtures only (`tests/support/reference.ts`):

- **Transform.** The geodesic against closed forms that do not depend on it: the equator, the meridian arc of the
  ellipsoid, and the radii of curvature at the origin; the rotation of a frame (bearings 068 and 338 for a rotation of
  −22°, north at bearing 0 and east at 90 on the ground); handedness, and that the Three.js axis order
  (x, height, −y) keeps it. The importer additionally checks the transform against the package's own coordinates each
  time it runs.
- **Reading a file.** The parser accepts the synthetic dataset and refuses a wrong schema, a coordinate that is not a
  finite number or lies absurdly far away, a layer without provenance, a frame that is not metres or not
  right-handed, an open stop-bar ring, a join that is not a shared vertex, an alignment it cannot compute, and more
  features or longer text than its limits.
- **Topology.** The synthetic dataset is a complete network. A join a millimetre off its vertex, a turn or a through
  path drawn against the direction of travel, a missing path, a missing or extra join and a repeated vertex are each
  found.
- **Alignment.** The dataset's crossing point lands on the model's wherever the dataset puts its origin; the mapping
  keeps lengths, mirrors Y, does not rotate and inverts exactly.
- **The review gives the model back.** The synthetic dataset is the model, so the review must report the model's own
  positions, bays and leg angles on it, and does, within the precision of the sampling.
- **The review finds a known change.** A stop bar moved 4 m in a copy is reported 4 m away and nothing else moves; a
  westbound stop bar moved 5 m shortens both westbound bays by 5 m; a stop bar that does not reach a lane is reported
  as such; a dataset missing features gets those sections marked instead of a failed review.
- **Terrain.** Heights are null exactly where a path is outside the terrain and never zero in place of unknown; the
  crest is found where a synthetic ridge puts it.
- **Currency.** The synthetic dataset and the assumption register match their generators.

Evidence that the engine's results are unchanged with the overlay enabled:

1. No file under `src/simulation`, `src/signals`, `study`, `src/workers`, `worker`, `data/geometry`, `data/timing`,
   `data/traffic` or `data/scenarios` is changed, `SIMULATION_VERSION` is unchanged, and a test checks that none of the
   engine, study or Worker code refers to the reference-geometry modules.
2. A unit test runs the engine through 240 simulated seconds at stages 1 and 4 with a train, painting every overlay
   layer between steps, and compares the full canonical state (the serializer of the regression suite, bit-exact
   numbers) with the same run without painting: identical at all 24 checkpoints.
3. A browser test (`tests/browser/reference-overlay.spec.ts`) loads the built page with and without the overlay,
   toggles every layer and swaps the dataset for one chosen from disk while it runs, steps both pages to 400 simulated
   seconds and compares the full canonical state of the page's engine: identical. It also checks that the overlay
   loads under the production Content-Security-Policy with no errors and no outside requests, that a chosen file
   causes no request, that files which are not datasets are refused, and that the default page downloads none of it.

## The lidar

The package's terrain comes from public USGS airborne lidar, and it is retained as a source
(`usgs-lidar-ga-central-2018`): it is the one input of the package that is free to publish, and it shows the track
bed sharply. No lidar-derived data is in the repository yet, for one reason: the only thing that placed the lidar on
the model was the tracing. The private dataset samples heights along the traced paths and locates the track bed
against the traced rails, so that block is derived from the tracing too. Publishing terrain needs a registration with
the model that does not come from the tracing; that is the first step of the [geometry plan](geographic-geometry-plan.md).

## Open items

For the owner:

1. **History.** The first version's commits on this branch contain the traced coordinates, the measurement tables
   and the screenshots. Taking them out of the tree, as done here, does not take them out of those commits. Removing
   them means rewriting the branch and force-pushing it, or replacing the branch, and asking the host to drop the
   unreachable commits; none of that has been done, and it needs a decision.
2. **Reuse terms of the tracing.** Until they are settled the tracing stays private. If they are settled in its
   favour, the private dataset can be listed in `DATASETS` as it is.
3. **An independently sourced dataset** is what the public overlay and any change to the model need; see the
   [geometry plan](geographic-geometry-plan.md).

The package's 3D models are a separate matter: see [model assets](model-assets.md).
