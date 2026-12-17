# Simulation 3.0.0: the geographic reconstruction of the site

Simulation 3.0.0 replaces the schematic intersection with the real one: US 78 (Veterans Memorial Highway), Sweetwater
Road, Temple Street and Norfolk Southern crossing 726570V in Lithia Springs, rebuilt from public data in one
coordinate frame at true scale. This note records what has been built, what it rests on, what has been measured from
it, and what is still to do. It is a status, kept current as the work proceeds.

**3.0.0 is in development.** The engine runs it on the reconstructed geometry (`createSim({ version: '3.0.0' })`:
2.0.0's rules on the site geometry set, plus the switches described below), and the page runs that engine and draws
it in the reconstructed scene. When its address names no version the page opens 3.0.1, which is 3.0.0 with the
corrections of the physical-correctness review (`PAGE_SIMULATION_VERSION`; the others are linked from every page). What moves there is simulated: model
output on a geometry that has not been calibrated or validated, and the page says so. No study has been run on 3.0.0
and it has no baselines. Simulations 1.0.0 and 2.0.0 keep the schematic model geometry; their baselines and every
published result are untouched (the regression suite proves it), and 2.0.0 remains the default of the study runner and
the API. Nothing run on 3.0.0 can be published (`IN_DEVELOPMENT`, `src/simulation/version.ts`); the study results the
page shows are labelled with the version that produced them (1.0.0).

![Simulated traffic on the reconstructed intersection, looking north-west](img/site-live-oblique.jpg)

Simulated: the 2023 PM design hour at stage 1 (the existing signal), five minutes into a run. The vehicles, the
signal indications and the queues are the engine's; none of it is an observation of the real intersection.

## Status

| Priority | Deliverable                            | State                                                                                           |
| -------- | -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1        | Roadway and terrain reconstruction     | Built; geography reviewed and approved with corrections, which are in (roadway data 1.2.0)      |
| 2        | Surrounding environment                | Buildings, trees, poles, cabinets, signal heads, gates; several positions estimated (below)     |
| 3        | Vehicle and railroad models            | In the scene, with progressive loading and level of detail; some equipment has only stand-ins   |
| 4        | Travel paths and vehicle movement      | The sixteen paths are derived from the lanes; the page draws the engine's vehicles on them      |
| 5        | Existing signal and railroad operation | Stages 1 to 3 run on this geometry, with observed trains; nothing is calibrated                 |
| 6        | Proposed unified configuration         | Stage 4 runs on it; the proposal's positions are placed by assumption and await review          |
| 7        | Validation and regression studies      | 1.0.0 and 2.0.0 regress exactly; 3.0.0 has criteria but no baseline, no study and no validation |
| 8        | Performance and deployment readiness   | Level of detail and instancing are in; measured on software rendering only; nothing is deployed |

## One frame

Everything is in the site frame `sweetwater-site/1` (`data/site/frame.json`): x metres east and y metres north of
84.66090° W, 33.79420° N by an azimuthal equidistant projection (no rotation, no map scale: one unit is one physical
metre), z metres NAVD88. The 3D scene is the same frame with Y up and Z south. Source coordinates are converted
through longitude and latitude, never by using projected map distances.

The frame is tied to the ground by the lidar, which the registration study (`data/site/registration.json`) judged the
most accurate horizontally: a direct range measurement that repeats to under 0.1 m against an independent second lidar
survey, where the orthoimagery is specified only to 6 m. The 2025 orthoimage was measured to sit 0.59 m west and 0.27 m
north of the lidar (from the track, pavement edges and image correlation, scatter about 0.3 m). That displacement is
recorded as the image's registration and applied to the image and to everything read from it. Nothing was moved by
eye. The lidar's own absolute horizontal accuracy was not tested against ground control in its project metadata; 0.3 m
is a judgement.

The earlier private tracing disagreed with the lidar by about 1.5 m across the track. Most of that is probably the
difference between the WGS84 and NAD83(2011) datums, about 1 m here, which that work did not account for (an
inference; the private data was not used to check it). OpenStreetMap shows the same 1.2 m.

## Sources

All public, all recorded with their download hashes in `data/site/sources.json` and in the registry:

| Source                                                           | Used for                                                                                  |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| USGS 3DEP lidar, GA_Central_6_2018 (January 2020; public domain) | Ground surface, the track (located from its own two rails), buildings, tree canopy        |
| USDA NAIP orthoimage of 15 October 2025, 0.3 m (public domain)   | The image on the ground; every lane line, stop bar, taper and arrow was read from it      |
| OpenStreetMap (ODbL)                                             | Names and cross-checks only; no coordinate of the reconstruction comes from it            |
| GDOT concept report, drawing 13-0007                             | Cross-check of distances (below); the drawing is not georeferenced and has no lane detail |

No Google imagery and nothing derived from it was used; the agents that built the data were barred from the private
tracing. `scripts/site/` rebuilds the lidar, image and OpenStreetMap products from the public services
(`python3 scripts/site/build_site_data.py`); three runs gave identical files.

The roadway description, `data/site/roadway.json`, is the reconstruction's own work: digitized on the 2025 image and
checked by drawing the result back over the image until lines lay on paint to about a pixel. Every alignment and lane
records its basis: **measured** (read where the feature is clearly visible, to about 0.3 m), **estimated** (hidden by
shadow, vehicles or wear and interpolated), or **unresolved**.

## One description of the roadway

`data/site/roadway.json` is a lane model (`src/site/roadway.ts`): alignments, and along each the lanes, whose two edges
are offsets from the alignment that change with distance. A turn lane's taper is the stretch over which its width
grows from nothing, where it **opens**, to full width, where usable storage begins; the two are separate quantities
by construction. Stop lines are stations on lanes. From that one description are derived the surfaces to pave, the
lines and stop bars to paint, the lane centrelines, and the figures below. The renderer takes its roadway from it,
and so do the movement paths and, through them, every position the engine reads on this geometry (below), so that
moving a stop bar in the data moves it everywhere.

## What the public data shows

- **US 78 has one through lane each way on both legs**, with an eastbound left bay, through lane and right lane on
  the west leg and a westbound right lane, through lane and left bay on the east leg, and hatched painted medians.
- **Neither US 78 right-turn lane has a visible stop bar.**
- **Northbound Sweetwater** widens from one lane into a left-turn lane and a through/right lane, with **staggered
  stop bars** 2.45 m apart.
- **Southbound Sweetwater is one marked lane over the crossing**, which flares between the track and US 78 to a stop
  bar 6.9 m long with no lane line. It is modelled as one lane with that pavement, not as a lane and a turn pocket.
  Drivers standing two abreast in the flare is behaviour, to be an option of the simulation and measured as one.
- Southbound traffic meets **three transverse bars**: north of Temple Street, at the track, and at US 78. Northbound
  traffic has a bar before the track, in an unmarked throat 5.5 m wide.
- **Temple Street** is two lanes with a centre line and one approach lane ending at a stop bar; its south return runs
  straight off the crossing.
- A single track; no siding. It crosses Sweetwater at **88° ± 2°**.
- The west leg was restriped between 2020 and 2025.

## First measurements

From the lane model and the lidar track, on the registered frame. "Measured" positions are good to about 0.3 m and the
frame to about 0.3 m; nothing here is a field measurement.

| Quantity                                                           | Value                                          | Class    | Cross-check                                    |
| ------------------------------------------------------------------ | ---------------------------------------------- | -------- | ---------------------------------------------- |
| Temple Street centre line to track centreline, along Sweetwater    | 18.4 m (60 ft)                                 | measured | GDOT drawing: 60 ft                            |
| Track centreline to the US 78 edge line                            | 11.9 m (39 ft)                                 | measured |                                                |
| Nearest rail to the US 78 edge line                                | 11.1 m (36.5 ft)                               | derived  | GDOT drawing: nearest rail to edge 36 to 39 ft |
| Track centreline to the southbound stop bar at US 78               | 8.8 m (29 ft)                                  | measured |                                                |
| Southbound stop bar to the US 78 edge line                         | 3.0 m (10 ft)                                  | measured |                                                |
| Clear length behind a vehicle at that stop bar, 6 ft from the rail | 6.3 m (20.5 ft): one passenger car             | derived  |                                                |
| Track centreline to the northbound bar before the track            | 8.3 m                                          | measured |                                                |
| Track centreline to the southbound bar at the track                | 6.4 m                                          | measured |                                                |
| Southbound bar at the track to the bar north of Temple Street      | 25 m                                           | measured |                                                |
| Northbound stop bars at US 78, stagger                             | 2.45 m                                         | measured |                                                |
| US 78 lane widths                                                  | 3.4 to 3.7 m                                   | measured |                                                |
| Railroad crossing angle                                            | 88° ± 2°                                       | derived  | GDOT drawing: about 90°                        |
| Crest of Sweetwater at the crossing                                | on the track, 318.8 m NAVD88                   | derived  |                                                |
| Grade of Sweetwater, 3 to 10 m either side of the track            | 6.9% up from the south, 5.8% down to the north | derived  |                                                |
| Grade 10 to 30 m either side                                       | 1.1% (south), 3.1% (north)                     | derived  | GDOT text: maximum grade 2% on the corridor    |

Distances between the track and anything painted combine the lidar (the track) with the image (the paint), so they
carry the 0.3 m uncertainty of the registration between the two, on top of the 0.3 m of reading the paint. Distances
between two painted features do not.

The crossing angle takes the road's direction from straight lines fitted to the two lidar pavement edges on the
approach 25 to 115 m north of the crossing (`crossing_geometry`, `scripts/site/step_registration.py`). In the fit that
produced `data/site/railroad.json` the trim of outlying edge points stopped before dropping any on the right-hand edge
(one outlier tilted the first fit), so that edge was fitted to all 13 points at 1.05 m RMS (`roadEdgeFitRmsM`). The
script now trims one point at a time. Replayed on the edge points recorded in `data/site/registration.json`, the
corrected trim gives the same road direction to 0.002° (so the same 88°), a centreline 0.36 m to one side and an
approach width of 10.10 m in place of 10.96 m. `railroad.json` is left as it was produced until the pipeline is next
run; none of these figures is read by the engine, whose track comes from the rails (`scripts/geometry/site-geometry.ts`).

Turn lanes, each as three separate quantities (metres before the lane's stop line; full width is 3.0 m, or 95% of the
lane's own width where it is narrower):

| Lane                         | Opens | Full width from | Taper | Width at stop | Class                                  |
| ---------------------------- | ----- | --------------- | ----- | ------------- | -------------------------------------- |
| Westbound right (east leg)   | 41.4  | 16.2            | 25.2  | 4.1 m         | edges measured; no stop bar is painted |
| Westbound left (east leg)    | 43.9  | 34.4            | 9.5   | 3.5 m         | measured (± 2 m: yellow paint)         |
| Eastbound left (west leg)    | 32.3  | 11.7            | 20.6  | 2.9 m         | measured (± 2 m); never reaches 3.0 m  |
| Eastbound right (west leg)   | 79.4  | 66.9            | 12.5  | 3.8 m         | estimated; stop line unresolved        |
| Northbound left (Sweetwater) | 65.9  | 33.4            | 32.5  | 3.4 m         | measured                               |

The westbound right-turn lane opens 41 m before the stop line but is full width for only the last 16 m: most of it is
taper. The simulation's present model gives it 35.5 m with an 8 m taper, and gives the westbound left bay 31.5 m where
the image shows it opening 44 m back. These are the first independent figures for the inputs known issues KI-06 and
KI-07 call unverified. No model value has been changed because of them; they enter the engine with 3.0.0's geometry.

### The sign

A roadside sign reads "33 FEET BETWEEN TRACKS & HIGHWAY". Its endpoints are not documented in anything available, so
they are not assumed. What the reconstruction gives for the readings that suggest themselves:

| Reading (along the southbound lane, from the nearest rail)                                | Distance      |
| ----------------------------------------------------------------------------------------- | ------------- |
| To the southbound stop bar                                                                | 27 ft         |
| To the line joining the pavement edges at the ends of the two corner returns              | 36 ft         |
| The same on the GDOT drawing (east side, centre, west side)                               | 36, 37, 39 ft |
| To the US 78 north edge of pavement west of Sweetwater, carried straight across the mouth | 50 ft         |
| Six feet clear of the rail to the line joining the corner returns                         | 30 ft         |
| Six feet clear of the rail to the stop bar                                                | 21 ft         |

None of these is 33 ft within the half metre or so the reconstruction is good to. The readings from the rail to the
edge of the highway fall between 30 and 36 ft depending on whether a clearance from the rail is deducted and where
across the flared mouth the edge is taken; the posted figure lies inside that range, which is as far as the public
data goes. An earlier version of this note called one reading "about 33 ft" by adding an estimated metre of pavement
beyond the edge line; measuring that pavement edge did not bear it out, and the statement is withdrawn. Whatever the
sign measures, the distance that decides whether a stopped vehicle is clear of the track is the one to the stop bar:
27 ft from the rail, and 21 ft from a point six feet clear of it. That is room for one passenger car and nothing
longer. It needs field verification, and the clearance that applies is for the engineer of record to state.

## Movement paths

`src/site/paths.ts` derives the engine's sixteen movement paths from the lane model: for each, a line on the ground in
the direction of travel with the distance travelled at every point, and `pose(path, distance)` for a renderer. Which
lanes each movement uses, the evidence, and what the data leaves open are in `data/site/movements.json`. A through
path chains the single-file centre of its lanes (smoothed over 3 m, so that the piecewise-straight edges of the lane
model leave no corner) and crosses a junction on a curve tangent to both lanes. A turn follows its through path to
where its turn lane **opens**, moves over in proportion as the lane's width grows, and is in the lane where the lane is
**full width**; it then turns on one circular arc between straights, the largest that fits between its stop line and
the start of the lane it enters. `node scripts/geometry/site-geometry.ts --report` prints every path with its stop
lines, rail crossings, junction entries and exits, where it leaves and joins other paths, and where it crosses them.

| Movement | Lanes (approach, then exit)                                                | Radius of the turn | Tightest part of its taper |
| -------- | -------------------------------------------------------------------------- | ------------------ | -------------------------- |
| SB       | `sww-n-sb-north`, `sww-n-sb`, `sww-x-sb-box`, `sww-x-sb-us78`; `sww-s-sb`  |                    |                            |
| NB       | `sww-s-nb`; `sww-x-nb-bar`, `sww-x-nb`; `sww-n-nb`                         |                    |                            |
| EB0      | `us78w-eb-through`; `us78e-eb`                                             |                    |                            |
| WB0      | `us78e-wb`; `us78w-wb`                                                     |                    |                            |
| EL       | EB0 to station 284, `us78w-eb-left`; joins NB at `sww-x-nb-bar`            | 11.4 m             | 9.9 m                      |
| ER       | EB0 to station 237, `us78w-eb-right`; joins SB at `sww-s-sb`               | 9.1 m              | 11.8 m                     |
| WL       | WB0 to station 385.5, `us78e-wb-left`; joins SB at `sww-s-sb`              | 12.7 m             | 4.9 m                      |
| WR       | WB0 to station 383, `us78e-wb-right`; joins NB at `sww-x-nb-bar`           | 4.5 m              | 12.5 m                     |
| NL       | NB to station 237, `sww-s-nb-left`; joins WB0 at `us78w-wb`                | 16.5 m             | 61 m                       |
| NR       | NB (`sww-s-nb`, shared) to its stop line; joins EB0 at `us78e-eb`          | 4.8 m              |                            |
| SR       | SB (the one approach lane) to its stop line; joins WB0 at `us78w-wb`       | 9.1 m              |                            |
| SL       | SB (the one approach lane) to its stop line; joins EB0 at `us78e-eb`       | 12.6 m             |                            |
| TL       | `temple-wb`; joins SB in the boxed lane, 8.0 m before the bar at the track | 6.0 m              |                            |
| TR       | `temple-wb`; joins NB at `sww-n-nb`                                        | 8.2 m              |                            |
| TE       | leaves NB 5.3 m past the track zone; `temple-eb`                           | 9.4 m              |                            |
| TW       | leaves SB 2.7 m past the bar north of Temple Street; `temple-eb`           | 10.8 m             |                            |

What the data leaves open, and how it was decided (each is stated in `data/site/movements.json`):

- **The one southbound approach lane** carries through, left and right; the paths follow its marked single file, not
  the middle of the flare. Two vehicles abreast in the flare is behaviour, not a lane: it is a scenario of its own,
  off unless asked for ("Two abreast in the southbound flare", below).
- **The outer southbound lane north of Temple Street** leads to a private driveway. No movement uses it.
- **Two unmarked flares** (the northbound lane over the crossing where its kerb swings into the Temple Street return,
  and the mouth of Temple Street): a single file is taken to keep the width the lane has before it flares. These two
  edges are estimates, kept in `data/site/movements.json` (`singleFile`) until the lane model carries them.
- **The Temple Street turns have no marked line.** The right turn out and both turns in are the largest arcs that
  fit. The left turn out cannot be: the largest arc from the stop bar (about 14 m) would end at the bar at the track.
  The path runs straight from the stop bar to the edge of the northbound lane and then turns (6.0 m), which leaves a
  vehicle straight in the lane 8 m before that bar.
- **The two US 78 right-turn lanes have no stop bar** (eastbound unresolved, westbound not painted): their stop
  lines are taken level with the through lane's.

Radii are of the path of the middle of the vehicle. Three turns (westbound right 4.5 m, northbound right 4.8 m,
Temple left 6.0 m) and the short taper into the westbound left bay (4.9 m; the bay opens over 9.5 m) are tighter than
the centre-line turning radii commonly quoted for design vehicles (about 6.4 m for a passenger car, 11.5 m for a bus,
11.6 m for a single-unit truck, 12.5 m for a WB-67 combination; these figures are not a registered source of this
repository and were not checked against the publication). Only the northbound left (16.5 m), the southbound left
(12.6 m) and, but for its taper, the westbound left (12.7 m) reach the figures for a bus or a truck; the eastbound
left (11.4 m) is just under them. The engine is one-dimensional and does not use curvature: a truck is moved along
the same line as a car.

## The engine on the site

`data/geometry/site-geometry.json` is the engine's geometry on this site: every position it reads, as a distance
along its paths, generated by `scripts/geometry/site-geometry.ts` from the paths and the track and checked for
currency by `tests/unit/site-geometry-set.test.ts`. Geometry is a property of each simulation (`sim.G`, `sim.K`,
`sim.TURN`, `sim.SWITCH`, built for the geometry set of its version), so 1.0.0 and 2.0.0 keep the model set and 3.0.0
runs on this one. Each value records what it rests on:

- **measured**: a stop bar read from the orthoimage (about 0.3 m);
- **derived**: computed from such features by the geometry of the paths (the track clearance zone from the rails, the
  intersection edges from the junction outline, the turn-lane openings and full-width points, the conflict points);
- **estimated**: resting on a construction where nothing on the ground fixes the path (the Temple Street turns);
- **assumed**: a mechanism of the model with no counterpart on the ground (every detector, the margins of the gap
  rules, the 7.5 ft track clearance, test positions), carried over as the model's own distance from the feature it
  belongs to; or a position of the proposed signal;
- **unresolved**: the eastbound right-turn stop line.

No position is a number copied from the schematic model.

**Positions of the proposed unified signal, placed by assumption** (condition `proposed`, basis `assumed`): the
southbound stop line north of Temple Street, put at the existing transverse bar there; the north end of the clear zone
on the northbound path, put where that path leaves the Temple Street junction, abreast of that bar; the join of the
proposed Temple Street right-turn lane, put one lane width (3.3 m) beyond the existing right turn's; detector zones
`a` (14.5 m before that stop line to 0.5 m past it) and `b` (6.5 m before the bar at the track to 0.5 m past it), with
the model's lengths. The southbound stop-bar detection at US 78, whose model length (8.5 m) would reach back onto the
track, is cut off at the edge of the track clearance zone, since the model's premise is a loop wholly past the tracks.

What the site geometry gives that the model did not have:

| Quantity along the path                                                 | Site           | Model  |
| ----------------------------------------------------------------------- | -------------- | ------ |
| Track clearance zone to the southbound stop bar at US 78                | 5.9 m          | 9.9 m  |
| Southbound bar at the track to the track clearance zone                 | 3.2 m          | 2.3 m  |
| US 78 intersection to the northbound bar before the track               | 1.5 m          | 7.8 m  |
| Northbound bar before the track to the track clearance zone             | 5.1 m          | 2.3 m  |
| Length of the intersection along US 78 (stop line to far edge)          | 24.5 to 24.7 m | 14.5 m |
| Length of the intersection along Sweetwater Road (southbound)           | 27.4 m         | 17.4 m |
| Westbound left bay: opening to stop line, and its full-width part       | 44 m, 34 m     | 31.5 m |
| Eastbound left bay: opening to stop line, and its full-width part       | 33 m, 12 m     | 30 m   |
| Westbound right lane: opening to stop line, and its full-width part     | 41 m, 16 m     | 35.5 m |
| Temple Street left turn joins the southbound lane, before the track bar | 8.0 m          | 7.8 m  |
| Edge of the model to the first southbound stop line (north of Temple)   | 312 m          | 61.5 m |

A single-unit truck (9.1 m) no longer fits between the track and the southbound stop bar, and a northbound car stopped
at the bar before the track stands with its rear 3 m inside the junction outline.

**Structural limits of the engine on this geometry** (not changed; each is a decision for a later step):

- The engine has one path for each of the eastbound right and the northbound left from the edge of the model: their
  vehicles do not interact with through traffic. In the model those paths were separate lanes of 54 m and 80 m; on
  the site they are 237 m of shared lane before the turn lane opens.
- A Temple Street left turn does not see the bar at the track, the gates or a queue past the track until it has
  joined the southbound path, 8 m before that bar.
- Under the unified signal the engine gives Temple Street right turns a path of their own for the whole length of the
  street (the proposed right-turn lane has no stated length).
- The scorecard's tests and several criteria place vehicles at the start of a path with timings written for
  approaches of 55 to 100 m; on approaches of 300 to 435 m the same scripts test other situations (below).
- Offsets the rules measure from a feature are still literals in the code and are the same on both geometries: the
  US 78 detectors (20 m before each stop line), the Temple Street detectors (14 m), the look-ahead distances of the
  gap and right-turn-on-red rules, and the slow-to-turn distance (3.2 m).
- A study batch records what its runs read (`dataVersions` in its manifest, `study/runner/output.ts`): for a batch
  with a 3.0.0 run that includes the site geometry set and the train observations, each with the hash of its content,
  beside the model geometry, whose constants and rules that are not positions are still read. A batch is refused on
  resume if any of them has changed. No 3.0.0 study has been run, and none can be published while the version is in
  development.

### KI-34: the taper of a turn lane

The site separates where a turn lane opens from where it is full width; the model had one number for both. Simulation
3.0.0 applies one more rule, as a switch of its own ([known issues](known-issues.md), KI-34): a vehicle that has moved
into a turn lane keeps holding the through lane until its rear has passed the full-width point. A full bay therefore
queues back through its taper, blocking the through lane, and then in the through lane. Where the geometry does not
state the full-width point the rule changes nothing (`tests/unit/taper-rule.test.ts`).

### First runs

`createSim({ version: '3.0.0' })` runs all four stages with the documented demand, trains and every scorecard test to
a verdict (`tests/unit/site-geometry-set.test.ts`, which leaves out the two sustained heavy-traffic tests; those were
run by hand). These runs are checks that the engine works on the geometry. They are not a study: one seed, no
calibration, nothing published.

The criteria that run on every version (`tests/safety/model-checks.test.ts`) all hold on 3.0.0. Two of them needed
their scenario's timing restated for this geometry; what they require was not changed, and the model versions run
them as before.

- **KI-29, a northbound vehicle standing on the tracks raises the zone alarm.** The test stalls a vehicle for 90 s
  counted from the moment it picks it. On the model the vehicle is at most 91 m from the track; on the site the one
  picked was 229 m away, reached the track 83 s later and stood 8 s of the 30 s the criterion asks for. On the site
  set the 90 s now run from the vehicle's arrival at the track. The alarm is raised 4 s after it stops there.
- **KI-31, recovery after a train.** The test ran 1500 s of the study's hour, enough when the model's one train held
  the crossing for under a minute. With an observed train (below) it is 200 s from the first train's call to its gates rising, and
  the queue then takes 710 s to recover, by which time the run had ended. On a version with observed trains the test
  runs 3000 s. A second train 5 minutes after the first is then called while the first is still recovering, and the
  first train's recovery is reported as interrupted, as the criterion requires.

The scorecard's verdicts on 3.0.0 differ from 2.0.0's in several cells (for example the left-turn queue discharge
test fails at every stage because only one of its four vehicles has reached the bay, 285 m from where the test puts
them, when the arrow comes up). They are not comparable with 2.0.0's until the tests' timings are restated for the
site's distances.

The criteria that are read from published datasets (the baseline, the rail scenarios, the GDOT comparison) have no
3.0.0 data and were not evaluated on it.

## Terrain

The ground is a 1 m grid over the whole site (640 m square) and a 0.5 m grid over the core, interpolated from the
lidar's ground returns (about 0.7 m apart), with a mask of the nodes that had no return nearby. The density does not
support a finer grid, and kerb faces are not resolved. Roadway surfaces are laid on this ground, so the crossing's
crest and the approach grades are those of the lidar. Vehicles stand on the same surface and pitch with it.

## Train observations

The eight observed trains are in `data/scenarios/train-observations.json`, each kept whole: direction, speed, car count
and length are never separated or altered (`src/simulation/train-observations.ts`). A draw selects a complete
observation, with configurable weights; when a train comes is a separate input, and no timetable is inferred. A
consist is made up with exactly the reported car count and the observed length from typical equipment lengths, and
the reported count is kept apart from the physical platforms: two trains (41 cars in 7,194 ft and 52 cars in 7,399 ft)
average 170 ft and 138 ft per reported car, which is what articulated intermodal equipment gives when each
articulated car is reported as one (a five-unit well car is about 265 ft). They are made up with such cars. The actual
composition of every observed train, the locomotive count included, is unknown and is not presented as known.
The renderer groups similar equipment into blocks using a local seed from the train ID and arrival time. The two
long-average observations use intermodal platforms. For three locomotives the scene places one remote near 60%
of the footage. Road numbers, markings, loads and power placement are illustrative. These choices do not certify
a consist against operating rules or change the engine.
Occupancy of the crossing is length plus crossing width over speed: about 1 minute for the fastest, over 5 minutes
for the slowest.

**The engine draws its trains from them** in 3.0.0 (known issue KI-35, a switch of its own): every train is one
complete observation, drawn with equal weight from a seeded stream of its own, so the draw is reproducible and does
not disturb vehicle arrivals. A train asked for in a direction is drawn from the observations of that direction. The
engine uses the observation's length and speed; the reported car count plays no part in how long the crossing is
held. Eight observations with no dates or times say nothing about how often long or slow trains come, and the draw
does not pretend to: when a train comes is still chosen by the scenario or by the person at the page. The scene draws
the made-up consist described above, and where no model of a car type exists it draws a stand-in.

## The flashing yellow arrow

The field observation: the eastbound US 78 left-turn face, toward northbound Sweetwater, flashing yellow while a train
occupied the crossing.

- **What the simulation displays** matches it. The left-turn faces show a flashing yellow arrow whenever the US 78
  through ball is green and the arrow is red, which includes railroad preemption (`mlFace`, `src/signals/display.ts`).
- **What the simulation's drivers do** does not. The engine locks the eastbound left for as long as preemption lasts
  (`turnLocked`, `src/signals/permissions.ts`): the indication invites a turn the simulated driver never makes. This
  mismatch is known issue KI-01, kept until now as a defect of the display.
- **What is documented** about the real controller: nothing. The GDOT report has no phasing, timing or preemption
  sequence; it refers to as-built plans of a 2025 signal upgrade that are not in hand.

So the observation suggests KI-01's display may be what the field controller does, and that the engine's lock is the
assumption. Without controller records neither can be called the existing operation, so the lock stays the default
and the other reading is a scenario.

**Scenario: turns toward the crossing follow their faces during preemption** (`K.preemptPermissive`, off unless set;
a check box on the 3.0.0 page). At stages 1 to 3 the engine then does not hold the eastbound left or the westbound
right while a train is called. Each follows what its face displays: the left turns on the flashing yellow arrow when
there is a gap in westbound traffic, the right on its green ball, and both only when there is room beyond. With the
gates down there is none: the northbound bar before the track is 1.5 m past the intersection, so a turning vehicle
cannot clear US 78 and is held for want of room, and counted as held, in place of being locked. Before the gates are
down a turning vehicle can still enter and cross. The unified signal's own lock (stage 4) is part of the proposal and
is not changed, and the zone hold is not changed. `tests/unit/site-scenarios.test.ts` shows the default unchanged to
the bit, neither turn prohibited with the scenario on, and no vehicle struck or left on the track. Its effect on
delay has not been measured.

## Two abreast in the southbound flare

South of the track the one southbound lane flares: the pavement beyond the edge a single file keeps to is 2.85 m wide
where the track clearance zone ends and 3.7 m at the stop bar, 5.9 m further on (`flareFrom`, `flareWidth` in
`data/geometry/site-geometry.json`; the far edge is a kerb line read from the orthoimage, the near edge the
continuation of the box line north of the track, and the widening across the crossing surface is interpolated). No
line, arrow or second stop bar makes it a lane, and the simulation does not treat it as one. The requester reports
having seen drivers stand side by side there; that is a report of behaviour, not a measurement of how often.

**Scenario** (`K.abreast`, off unless set; a check box on the 3.0.0 page): a right-turning vehicle narrow enough for
the flare keeps to its right-hand side from the track to the stop bar, beside the file of through and left-turning
vehicles, and neither file holds the other there. Narrow enough means its width plus an assumed 0.6 m of side
clearance within the 2.85 m: a car or a motorcycle, not a bus or a truck. The stretch starts where the track
clearance zone ends, so a vehicle beside another always stands clear of the track, and it is one car long. Everything
else is unchanged: both files obey the same signal at the same bar (the right turn still does not turn on red), the
track rules and the detection see both, and a vehicle that does not fit waits north of the track as before. The
engine stays one-dimensional: both files are on the southbound path, and the scene draws the right-hand one beside
the other, midway between the single file's edge and the kerb line.

`tests/unit/site-scenarios.test.ts` shows: with the scenario off a right turn waits north of the track behind a
vehicle held at the bar; with it on, a car passes beside that vehicle on the green, or stands beside it at the bar on
red, and never stops on the track; a bus keeps to the file; on the model geometry, which has no flare, the option
changes nothing, to the bit.

![Scenario on: a right-turning car stands in the flare beside the vehicle at the stop bar](img/site-flare-on.jpg)

![Scenario off, the same moment: the right-turning car waits north of the track](img/site-flare-off.jpg)

Staged for the picture, looking south over the crossing toward US 78: a left-turning car held at the stop bar and a
right-turning car sent after it, with no other traffic. Simulated.

Measured effect, scenario off against on, on 3.0.0: the 2023 PM hour, the placeholder timing, one hour after a
5-minute warm-up, seeds 20261212 and 71, means of the two. This is a check that the switch does something of a
plausible size and direction, not a study: two seeds do not separate an effect of a few seconds from the variation
between runs (single runs of the same case differ by 35 s or more in southbound delay), the behaviour's real frequency is
unknown, and nothing of it is published.

| Stage | Trains       | Southbound delay | Temple Street delay | All signal traffic | Southbound served | Vehicles stopped on the track |
| ----- | ------------ | ---------------- | ------------------- | ------------------ | ----------------- | ----------------------------- |
| 1     | none         | 76.6 to 53.1 s   | 155.6 to 73.7 s     | 46.9 to 37.9 s     | 166 to 168        | 0.5 to 1.5                    |
| 1     | every 20 min | 89.0 to 79.5 s   | 220.0 to 182.2 s    | 112.7 to 109.2 s   | 166 to 166        | 0.5 to 0.5                    |
| 2     | none         | 59.2 to 44.8 s   | 114.3 to 74.2 s     | 44.6 to 36.3 s     | 169 to 172        | 1.0 to 0.5                    |
| 2     | every 20 min | 100.9 to 77.8 s  | 254.4 to 154.1 s    | 99.6 to 107.4 s    | 168 to 172        | 0.5 to 1.0                    |
| 3     | none         | 38.6 to 34.2 s   | 53.0 to 59.3 s      | 48.2 to 38.8 s     | 172 to 169        | 0.5 to 0.0                    |
| 3     | every 20 min | 133.9 to 76.1 s  | 152.3 to 115.4 s    | 146.6 to 116.8 s   | 171 to 169        | 0.5 to 0.5                    |

Each cell is the mean without the scenario, then with it. Delay is the engine's per-vehicle delay on the approach;
the last column is the count of vehicles that stood on the track for 2 s or more in the hour (the engine's
`blockages`), which no run's train struck. Southbound delay falls in every row, and Temple Street delay with it in
five of six, because the Temple Street turns wait on the southbound queue. The count of vehicles stopped on the track
is zero to two a run either way: these runs show no effect of the scenario on it, in either direction, and are too
few to show a small one. The number served hardly moves: the scenario changes how long vehicles wait, not how many
arrive.

## What is not done, and known faults

- The roadway is drawn in detail only within about 160 m of the intersection.
- Unresolved in the image: the eastbound right-turn stop line, the south-east corner return, and several edges under
  tree canopy.
- The outer southbound lane north of Temple Street is a right-turn lane into a private parking-lot driveway on the
  west side, about 45 to 65 m north of the track (its arrows are right-turn arrows; the lidar and OpenStreetMap show
  the driveway). It starts at Ben Hill Road, does not continue south, and carries no movement of the simulation.
- The lidar is from January 2020 and the image from October 2025; the west leg was restriped in between.
- Buildings are flat-roofed masses and trees are generic crowns sized from the lidar. The orthoimage shows through
  outside the roadway, with its own shadows and parked vehicles.
- Signal heads, their supports and the Temple Street stop sign stand at estimated positions; the imagery does not
  show a stop sign there at all. The existing signal is drawn on span wire, as the requester reports it; no public
  source shows the wires, so which poles they run between is a fit to the poles and the hanging objects the lidar and
  the image do show. The proposed Temple Street signal drawn at stage 4 is a conceptual design assumption. The gate
  masts, the railroad cabinet and the poles stand where the lidar and the image show them. See
  [the signal equipment of the 3.0.1 scene](site-3.0.1-signals.md).
- The models are generic: each road vehicle model is deformed to the simulated length and width (KI-45; until 3.0.1
  the tractor-trailer and the two single-unit stand-ins were drawn 0.6 to 1.25 m wider than the simulated vehicles),
  the single-unit truck is a lengthened van, the boxcar and tank car are European in outline, and hoppers, gondolas,
  well cars and autoracks are drawn as one covered wagon. What each simulated type is drawn as, and what the fit does
  to it, is in `src/site/actors/fleet.ts`.
- The page of 3.0.0 runs no acceptance tests (their scripts are timed for the model's approach lengths) and shows no
  study findings (none exist for it).
- No study has been run on 3.0.0, and the structural limits listed under "The engine on the site" apply.

## The page

The page (with no version in its address, or `?simulation=3.0.0`) runs the 3.0.0 engine with the controls,
dashboard, event log and performance table of the earlier page, and draws it in the reconstructed scene (`src/site/app.ts`). The scene reads the engine through one
module (`src/site/live.ts`) and writes nothing: a vehicle is drawn where the engine has it along its path, by the
middle of its length; signal faces are `displayedIndications`, the gates the crossing sequence
(`crossingSequence`, [the crossing in 3.0.1](site-3.0.1-crossing.md)), a function of simulated time alone. The
start-up is the earlier page's (the 2023 PM hour) with a 120 s warm-up, because the approaches are 300 to 435 m long.
Six cameras: overhead, oblique, crossing, free, driver (from a selected vehicle, or riding a lane when none is
selected) and follow. `?simulation=3.0.0&site=only` shows the place alone and starts no simulation.

It draws in Safari, on the Mac and on iPhone, as in Chromium. The pavement's mottling, one shade every half metre, is
painted from one small image per roadway tile: painted as one rectangle per cell (about 100,000 a tile inside the
pavement's outline), WebKit, which replays canvas drawing when the canvas is first read, spent minutes on the first
frame. On a touch-only device the roadway around the intersection is painted at 10 pixels a metre instead of 20, to
stay within mobile Safari's canvas memory. `tests/browser/default-page.spec.ts` runs in WebKit (desktop and iPhone)
with `PW_WEBKIT=1` where Playwright's WebKit is installed.

Vehicle and rail models load progressively: the low-detail set first, the detailed model of a vehicle close to the
camera on demand, a plain box far away. Frame times were measured on software rendering only (about 0.4 to 0.7 s a
frame there); no hardware GPU, other browser or phone has been tried.

## Views

![A train on the crossing, looking south from Sweetwater Road north of Temple Street](img/site-live-train.jpg)

Simulated: an observed train (93 reported cars, 7,103 ft, 28 mph) holding the crossing, gates down, queues on
Sweetwater Road and Temple Street. The cars drawn are a made-up consist of the observed count and length.

![The same train from the south-east](img/site-live-train-oblique.jpg)

The place alone, before any traffic:

![Overhead](img/site-overhead.jpg)

![Looking south over the crossing toward US 78](img/site-crossing.jpg)

![Oblique](img/site-oblique.jpg)

The ground image is USDA NAIP (public domain); the roadway, track, buildings and trees are drawn from the data
described above.
