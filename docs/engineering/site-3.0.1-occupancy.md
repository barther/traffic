# Simulation 3.0.1: physical occupancy, movements and demand

A section of the [site reconstruction note](site-reconstruction.md), kept as a file of its own. It covers the part of
simulation 3.0.1 that answers two findings on 3.0.0: vehicles passed through one another, and some movements never
occurred. Everything here is model output on the reconstructed geometry. Nothing is an observation of traffic, and
3.0.1 is in development: nothing run on it is published.

The corrections are four switches of 3.0.1 ([known issues](known-issues.md), KI-36 to KI-39). 3.0.0 is unchanged and
stays selectable, so every "before" below can be run again.

## How overlaps are found

`src/site/footprints.ts` is a detector that stands outside the engine. Every vehicle is one or two rectangles on the
ground, laid from the poses the scene draws (`src/site/live.ts`) and the simulated length and width, never the size
of a 3D model. Two vehicles overlap when a rectangle of one intersects a rectangle of the other by more than a
centimetre. Each pair is reported with ids, types, path and intended turn, positions, headings, dimensions, speeds,
time and depth, and reduced to distinct pairs and to episodes. The code has no category of explained overlap.

```bash
node scripts/site/footprint-audit.ts --simulation 3.0.0 --stage 1 --profile 2023AM   # the before
node scripts/site/footprint-audit.ts --simulation 3.0.1 --stage 1 --profile 2023AM --without KI-37
node scripts/site/swept-path-audit.ts --stage 4
```

**How a vehicle is laid on the ground** (`src/simulation/bodies.ts`, `data/traffic/vehicle-bodies.json`,
assumptions). 3.0.0 laid every vehicle by the middle of its length with the heading of its line there, whatever its
length. 3.0.1 lays a rigid vehicle as the chord of its line through two axle points (20% and 80% of its length) and a
tractor and semitrailer as two bodies, with the figures of the model the scene draws: the tractor 8.73 m long with
its steering axle (1.35 m behind the bumper) and its driving axles (7.31 m) on the line; the kingpin at 7.41 m; the
trailer 16.48 m long, from 5.92 m to the rear, pulled by the kingpin with its axles (19.11 m) never sliding
sideways, so that in a turn it tracks inside the tractor. The scene draws those two bodies
(`articulatedBodies`, `src/site/actors/articulation.ts`), the detector tests them, and the engine reserves them.

## Before and after

Distinct overlapping pairs of vehicles, 30 simulated minutes from t = 0, seed 20261212, sampled every 0.05 s.

| Run                                               | Requester's review of 3.0.0 | This detector, 3.0.0 | 3.0.1 |
| ------------------------------------------------- | --------------------------- | -------------------- | ----- |
| Existing signal, 2023 PM                          | 33                          | 41                   | 0     |
| Unified signal, 2023 PM                           | 46                          | 63                   | 0     |
| Existing signal, 2023 AM                          | 257                         | 226                  | 0     |
| Vehicles entering inside another, same three runs | not reported                | 13, 13, 26           | 0     |

The review's detector is not in hand, so its counts are not reproduced to the pair; the two agree on the size and
order of the three runs and on what dominates. Of the 226 AM pairs 189 are an eastbound through vehicle with an
eastbound right (the review: 229). The two northbound vehicles the review saw at identical coordinates at 158.05 s
are reproduced exactly: vehicles 69 and 70, one from each of two arrival streams, entering one lane at one place.

By pair of paths, 3.0.0, the AM run: EB0 with ER 189; SB with TE 5; EB0 with WL 4; TE with TL 4; WB0 with WL 4; EB0
with EL 3; NB with NL 3; NB with SB 3; EB0 with EB0 2; EB0 with SB 2; SB with TR 2; and one each of EB0 with NL, EB0
with WB0, ER with WB0, SB with TW, TL with TR. With KI-36 alone 13 pairs are left, in the tapers and the junctions.

What the corrections cost in delay, the same three runs (mean delay by approach, one seed: a check that each switch
does something of a plausible size, not a study):

| Run                      | Version | Eastbound | Westbound | Northbound | Southbound | Temple Street |
| ------------------------ | ------- | --------- | --------- | ---------- | ---------- | ------------- |
| Existing signal, 2023 AM | 3.0.0   | 34.9 s    | 25.3 s    | 19.5 s     | 196.8 s    | 118.8 s       |
|                          | KI-36   | 46.5 s    | 26.0 s    | 20.5 s     | 184.9 s    | 106.5 s       |
|                          | 3.0.1   | 165.6 s   | 22.0 s    | 28.0 s     | 433.3 s    | 179.8 s       |
| Existing signal, 2023 PM | 3.0.0   | 23.8 s    | 50.9 s    | 24.9 s     | 120.3 s    | 184.3 s       |
|                          | 3.0.1   | 27.2 s    | 70.2 s    | 25.6 s     | 114.1 s    | 206.6 s       |
| Unified signal, 2023 PM  | 3.0.0   | 32.8 s    | 119.2 s   | 33.8 s     | 36.2 s     | 41.5 s        |
|                          | 3.0.1   | 39.7 s    | 198.9 s   | 33.3 s     | 96.7 s     | 42.6 s        |

On 3.0.0 every arrival entered within the 30 minutes. On 3.0.1, 14 arrivals were still waiting at the edge of the
model at the end of the AM run and 33 at the end of the unified-signal run. The rise in eastbound delay under KI-36
is right turns waiting in the through queue for the 237 m they share with it. Most of the rest of the AM rise is
tractor-trailers: the 2023 AM hour has 2 to 3% of them on every leg, the trailer tracks inside its tractor, and a
combination waits at its stop line while a vehicle stands where its trailer would sweep, holding its lane (below).
With the trailer laid as a plain chord of the line the same run had an eastbound delay of 61 s. The remainder is
vehicles waiting for each other where 3.0.0 let them drive through each other.

## What the engine now does

- **KI-36, one lane is one lane.** The eastbound right and the northbound left enter on their through path and leave
  it where their lane opens, 237 m from the edge of the lane model. Under the unified signal a Temple Street right
  turn shares the one Temple Street lane until the proposed right-turn lane opens. Two arrival streams that enter one
  lane wait in one line for it. The demand is unchanged, arrival for arrival.
- **KI-37, bodies on the ground.** The engine reads the line of every path
  (`data/geometry/site-ground.json`, generated with the site geometry from the same paths the scene draws) and lays
  each body on it. A vehicle looks along its own route for the first place its body would touch the body of a vehicle
  of another path, or the space a moving one needs to stop in, and follows it or stops short of it. A vehicle past
  its stop line holds its way through the junction until its rear has left it; a vehicle at its stop line does not
  enter while the way through is not free. The vehicle ahead on a vehicle's own path is the one whose rear is
  nearest. This is what covers tapers (a turn lane is entered only where there is width beside the through file),
  merges and crossings, vehicles still clearing a junction, and long vehicles.
- **The side-by-side scenario** is kept. The two files of the flare are kept apart on the ground like two paths, so
  vehicles stand abreast only where both bodies fit with the side clearance; with the scenario on, the 2023 PM run at
  the existing signal has 0 overlapping pairs (55 on 3.0.0, against 41 with it off).
- **Drawn transitions.** Through every change of path no body moves more than 0.25 m beyond its own travel in a
  step, none turns more than 6 degrees in a step, and none turns while standing (`tests/unit/site-live.test.ts`). On
  3.0.0 a vehicle turned up to 11 degrees in one step.

## What a one-dimensional engine cannot do

The engine does not steer. Each path has one line, the same for a motorcycle and a tractor-trailer, and three turns
of the site are tighter than a bus or a truck can drive. So:

- A long vehicle sweeps wherever its line takes it. A real driver would take a wider line, start the turn from
  further out, or use the next lane; none of that can be said in one dimension.
- Where a long vehicle's body on its line meets the place another vehicle stands at its own stop line, 3.0.1 holds
  the long vehicle at its stop line until the place is free. `scripts/site/swept-path-audit.ts` lists those places:
  a bus turning right from northbound Sweetwater (the westbound left-turn stop line); a tractor-trailer turning left
  from eastbound US 78 (the southbound stop bar), left from westbound US 78 or from northbound Sweetwater (the
  opposite left-turn stop line), left from southbound Sweetwater (the westbound left-turn stop line), left into
  Temple Street (the Temple Street stop line); under the unified signal a bus or a tractor-trailer turning right out
  of Temple Street (the proposed southbound stop line). A car or a motorcycle meets none.
- The same audit lists where a body passes over a located object of the site (`data/site/equipment.json`): the
  tractor-trailer turning right from northbound Sweetwater passes over the pole on the south-east corner (0.4 m
  inside its outline), and under the unified signal the one turning right out of Temple Street over the pole on the
  north-east corner there (0.3 m). Turning right from westbound US 78, on a turn of 4.5 m radius, the combination
  folds through about 70 degrees and its outline passes 0.2 m from the gate mast south-east of the crossing. The
  engine does not know these objects and does not stop for them; they are reported, not hidden.
- Those waits and sweeps are an outcome of one line per path on this geometry. They are not a finding about the
  intersection and not a swept-path analysis of it, and the delay they cost (the AM table above) is not a forecast.
- Who goes first is still decided by the signals and the gap rules. The ground rule keeps whoever goes out of
  whoever is in the way; it does not give way to the right vehicle by itself.

## Movements and demand

**The southbound left onto US 78.** The data is as the request reads it, and the GDOT volumes are kept exactly:

| Profile         | Southbound left onto US 78                                             |
| --------------- | ---------------------------------------------------------------------- |
| 2023 AM         | 20 vehicles an hour (GDOT design hour)                                 |
| 2023 PM         | 0 (GDOT design hour; every PM hour of the report to 2053 has 0)        |
| Synthetic Light | 0 on 3.0.0; about 14 an hour on 3.0.1, an assumed share of 10% (KI-38) |
| Synthetic Heavy | 0 on 3.0.0; about 55 an hour on 3.0.1, the same assumed share          |

Under synthetic traffic, five of the sixteen movements never occurred on 3.0.0: the southbound left and right at US
78, the southbound left into Temple Street, the northbound right at US 78 and the northbound right into Temple
Street. In 3.0.1 each synthetic arrival may take one of them by an assumed share
(`data/traffic/synthetic-movements.json`); the arrival times, headways and vehicle types are the legacy streams',
draw for draw. The shares are assumptions made so that the movements occur. Synthetic traffic is not the traffic of
this intersection; the design hours are.

**The account** (KI-39, `src/simulation/movements.ts`). Every arrival carries its route, and for each of the sixteen
movements the engine counts requested, restricted (refused by a prohibited-lefts plan: still not rerouted, KI-05, but
now counted), waiting at the edge, admitted, diverted, completed and in progress, with requested = restricted +
waiting + admitted and admitted = completed + diverted + in progress. The 3.0.1 page shows it, and sends one vehicle
of any type on any of the twenty routes the geometry permits, saying why when the present stage and plan prohibit
one.

**Coverage** (`tests/site/movements.test.ts`). A lone vehicle of each of the five types completes each of the twenty
routes at stages 2, 3 and 4. At stage 1 a lone bus or truck southbound over the track is never served: the existing
signal sees a southbound vehicle only at the stop bar past the track, and a vehicle too long to wait there does not
cross on red. 3.0.0 and the legacy engine behave the same; it is the existing condition the staged plan starts from,
and the test states it. Under an hour of synthetic Light every movement is completed at every stage. Under synthetic
Heavy at the existing signal the southbound left is asked for and admitted but not completed in 30 minutes: the
approach is one lane, the left is permissive only, and the northbound flow it has to cross does not let up. That is
kept as a failing criterion (`it.fails`), not adjusted.

## Assumptions made for this, each recorded where it is used

- The proposed Temple Street right-turn lane: its length (the model's 97.5 m) and its 20 m taper.
- Side clearances: 0.3 m in all from a moving vehicle or its way, 0.05 m from a standing one.
- The bodies: axle points of a rigid vehicle; the axles, kingpin and lengths of the combination (the drawn model's).
- The synthetic turn shares.

## Tests

- `tests/site/occupancy.test.ts`: the before numbers on 3.0.0 as measurements; each correction on its own; on 3.0.1
  zero overlapping pairs, zero vehicles entering inside another and zero vehicles vanishing, at all four stages under
  the 2023 AM and PM hours and synthetic Light and Heavy with a train, on several seeds, on whole-hour runs, and
  with the side-by-side scenario on.
- `tests/site/movements.test.ts`: coverage and the account, as above.
- `tests/unit/site-footprints.test.ts`, `site-shared-lanes.test.ts`, `site-ground.test.ts`, `site-movements.test.ts`,
  `site-live.test.ts`: the pieces.
- `tests/browser/site-movements.spec.ts`: the page's movement diagnostics.
