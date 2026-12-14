# Simulation 3.0.0: the geographic reconstruction of the site

Simulation 3.0.0 replaces the schematic intersection with the real one: US 78 (Veterans Memorial Highway), Sweetwater
Road, Temple Street and Norfolk Southern crossing 726570V in Lithia Springs, rebuilt from public data in one
coordinate frame at true scale. This note records what has been built, what it rests on, what has been measured from
it, and what is still to do. It is a status, kept current as the work proceeds.

**3.0.0 is in development.** So far it changes what the page shows, not what the engine computes: open the page with
`?simulation=3.0.0` and it shows the reconstructed place and starts no simulation, so nothing drawn there can be taken
for a result. Simulations 1.0.0 and 2.0.0, their baselines and every published result are untouched, and 2.0.0 remains
the default. Nothing run on 3.0.0 can be published (`IN_DEVELOPMENT`, `src/simulation/version.ts`).

![The reconstructed intersection, looking north-west](img/site-zoomed.jpg)

## Status

| Priority | Deliverable                            | State                                                                                            |
| -------- | -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1        | Roadway and terrain reconstruction     | **First version built** and shown below, for review of its geography                             |
| 2        | Surrounding environment                | Buildings and trees from lidar as plain masses; no poles, signals, gates, signs or driveways yet |
| 3        | Vehicle and railroad models            | Conversion pipeline done ([model assets](model-assets.md)); not yet in this scene                |
| 4        | Travel paths and vehicle movement      | Lanes exist; the sixteen movement paths through the junctions are not yet derived from them      |
| 5        | Existing signal and railroad operation | Not started on this geometry. Train observations and their sampling are in place (below)         |
| 6        | Proposed unified configuration         | Not started on this geometry                                                                     |
| 7        | Validation and regression studies      | First measurements below; no 3.0.0 run, baseline or study exists                                 |
| 8        | Performance and deployment readiness   | Not started. The scene is heavy for software rendering; no level of detail yet                   |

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
lines and stop bars to paint, the lane centrelines, and the figures below. The renderer takes its roadway from it
today; the movement paths, detector and clearance zones and the engine's positions are to be derived from the same
description, so that moving a stop bar in the data moves it everywhere.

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

| Reading                                                                         | Distance      |
| ------------------------------------------------------------------------------- | ------------- |
| Nearest rail to the edge of the US 78 pavement (about 1 m beyond the edge line) | about 33 ft   |
| Nearest rail to the US 78 edge line                                             | 36.5 ft       |
| The same on the GDOT drawing (east side, centre, west side)                     | 36, 37, 39 ft |
| Six feet clear of the nearest rail to the US 78 edge line                       | 30.5 ft       |
| Nearest rail to the southbound stop bar                                         | 26.5 ft       |
| Six feet clear of the nearest rail to the southbound stop bar                   | 20.5 ft       |

The likely reading is the first: from the nearest rail to the edge of the highway's pavement. The pavement runs about
a metre beyond the painted edge line, which puts its edge about 33 ft from the rail; that metre is an estimate, not
yet digitized, so this is a likely reading and not an established one. Whatever the sign measures, the distance that
decides whether a stopped vehicle is clear of the track is the one to the stop bar. That is 26.5 ft from the rail, and
20.5 ft from a point six feet clear of it: room for one passenger car and nothing longer.

## Terrain

The ground is a 1 m grid over the whole site (640 m square) and a 0.5 m grid over the core, interpolated from the
lidar's ground returns (about 0.7 m apart), with a mask of the nodes that had no return nearby. The density does not
support a finer grid, and kerb faces are not resolved. Roadway surfaces are laid on this ground, so the crossing's
crest and the approach grades are those of the lidar. Vehicles do not yet exist in this scene; when they do they stand
on the same surface.

## Train observations

The eight observed trains are in `data/scenarios/train-observations.json`, each kept whole: direction, speed, car count
and length are never separated or altered (`src/simulation/train-observations.ts`). A draw selects a complete
observation, with configurable weights; when a train comes is a separate input, and no timetable is inferred. A
consist is made up with exactly the reported car count and the observed length from typical equipment lengths, and
the reported count is kept apart from the physical platforms: two trains (41 cars in 7,194 ft and 52 cars in 7,399 ft)
average 170 ft and 138 ft per reported car, which is what articulated intermodal equipment gives when each
articulated car is reported as one (a five-unit well car is about 265 ft). They are made up with such cars. The actual
composition of every observed train, the locomotive count included, is unknown and is not presented as known.
Occupancy of the crossing is length
plus crossing width over speed: about 1 minute for the fastest, over 5 minutes for the slowest. The engine does not
draw from the observations yet.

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
assumption. A scenario that lets eastbound left turns proceed permissively during preemption, with the turn's
receiving space toward the closed crossing checked, is to be added as a switch of 3.0.0, off by default and labelled
as an observation awaiting controller records. It is not implemented yet.

## What is not done, and known faults

- The roadway is drawn in detail only within about 160 m of the intersection.
- Unresolved in the image: the eastbound right-turn stop line, the south-east corner return, where the outer
  southbound right-turn lane north of Temple Street leads, and several edges under tree canopy.
- The lidar is from January 2020 and the image from October 2025; the west leg was restriped in between.
- Buildings are flat-roofed masses and trees are generic crowns sized from the lidar. The orthoimage shows through
  outside the roadway, with its own shadows and parked vehicles.
- No signals, gates, flashers, poles, signs, vehicles or trains in the scene. No driver-level or follow camera.
- No part of the engine reads this geometry yet.

## Views

![Overhead](img/site-overhead.jpg)

![Looking south over the crossing toward US 78](img/site-crossing.jpg)

![Oblique](img/site-oblique.jpg)

The ground image is USDA NAIP (public domain); the roadway, track, buildings and trees are drawn from the data
described above.
