# Known issues

This list records what is wrong with, missing from, or unverified in the model. The migration to this repository
**resolved none of them on purpose**: it is a behaviour-preserving refactor, and the regression suite proves the
migrated engine reproduces the original one exactly (see [regression parity](../architecture/regression-parity.md)).
Each fix belongs in its own reviewable change that updates this file, the affected tests and the simulation version
(`src/simulation/version.ts`).

How the issues are tested:

- **Preserved defects** are demonstrated by regression tests that pass while the defect exists
  (`tests/regression/known-defects.test.ts`). Fixing the defect makes them fail, which is intended.
- **Engineering criteria the design does not meet** are written as the criterion itself and marked `it.fails`
  (`tests/safety`, `tests/validation`). The suite stays green while the failure is known; if the model starts meeting
  the criterion, the test fails and the change has to be reviewed. Never relax a criterion to make a test pass.

| ID    | Issue                                                                                                                                                                         | Kind                | Tests                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------- |
| KI-01 | Eastbound US 78 left shows a flashing yellow arrow during railroad preemption and during a stage-4 zone hold while the engine prohibits it                                    | Preserved defect    | `tests/regression/known-defects.test.ts`                              |
| KI-02 | Displayed indications are inconsistent with internal movement permissions during railroad preemption and during a stage-4 zone hold (westbound right held under a green ball) | Preserved defect    | `tests/regression/known-defects.test.ts`                              |
| KI-03 | Incomplete stalled-vehicle and blockage recovery                                                                                                                              | Engineering failure | `tests/safety/rail-scenarios.test.ts`                                 |
| KI-04 | Detector-failure fallback limitations                                                                                                                                         | Engineering failure | `tests/safety/rail-scenarios.test.ts`                                 |
| KI-05 | Prohibited movements are removed from demand instead of rerouted                                                                                                              | Model limitation    | `tests/validation/model-integrity.test.ts`                            |
| KI-06 | Physical geometry is unverified                                                                                                                                               | Unverified input    | —                                                                     |
| KI-07 | Westbound left-turn storage length is unverified                                                                                                                              | Unverified input    | geometry sensitivity study                                            |
| KI-08 | Railroad timing assumptions are unverified                                                                                                                                    | Unverified input    | —                                                                     |
| KI-09 | Existing-condition results do not match the GDOT capacity table                                                                                                               | Calibration         | `tests/validation/gdot-comparison.test.ts`                            |
| KI-10 | The 90-second lead-vehicle waiting criterion is not met                                                                                                                       | Engineering failure | `tests/safety/*`                                                      |
| KI-11 | Geometry and timing were optimized separately, not jointly                                                                                                                    | Study gap           | —                                                                     |
| KI-12 | Split phasing with longer turn bays has not been evaluated                                                                                                                    | Study gap           | —                                                                     |
| KI-13 | No independent validation against observed traffic                                                                                                                            | Validation gap      | —                                                                     |
| KI-14 | Pedestrians and accessibility are not modelled                                                                                                                                | Scope gap           | —                                                                     |
| KI-15 | No independent implementation (for example SUMO) to cross-check the model                                                                                                     | Validation gap      | —                                                                     |
| KI-16 | Geometry options do not move positions the legacy engine wrote as literals                                                                                                    | Preserved quirk     | `tests/regression` (runs with `wlBay`, `trackShift`)                  |
| KI-17 | The page and the study apply timing plans with different `swMax` rules; the page does not reset `nbMax`                                                                       | Preserved quirk     | `tests/unit/page-controls.test.ts`, `tests/regression/traces.test.ts` |
| KI-18 | The best plans come from a timing search run before later model corrections                                                                                                   | Study gap           | `tests/regression/study-calculations.test.ts`                         |
| KI-19 | A replicated set with scripted events applies the events to its first seed only                                                                                               | Preserved quirk     | `tests/regression/sets-events.test.ts`                                |
| KI-20 | The scorecard and a watched test can disagree after a timing plan is chosen                                                                                                   | Preserved quirk     | `tests/unit/page-controls.test.ts`, `tests/regression/traces.test.ts` |
| KI-21 | The unified signal as proposed (southbound lefts allowed) does not keep its track clearance zone clear                                                                        | Engineering failure | `tests/safety/baseline.test.ts`                                       |
| KI-22 | The drawn crossing gate arms come down 2 s after the engine counts the gates as down                                                                                          | Preserved defect    | `tests/regression/known-defects.test.ts`                              |
| KI-23 | The label column of the "Performance in this run" list collapses, so its labels wrap one word per line                                                                        | Preserved quirk     | `tests/browser/smoke.spec.ts`, `tests/browser/legacy-parity.spec.ts`  |
| KI-24 | Under a lefts-prohibited plan at stage 4 the southbound and northbound left faces show flashing yellow arrows for lefts the engine removes or holds                           | Preserved defect    | `tests/regression/known-defects.test.ts`                              |
| KI-25 | The overhead map and the 3D view draw the layout at literal coordinates copied from the legacy page, not from the geometry data                                               | Preserved quirk     | —                                                                     |
| KI-26 | Stops in the track clearance zone are counted only under the unified signal; at stages 1 to 3 the published zone-stop fields are 0 by construction                            | Model limitation    | `tests/integration/worker.test.ts`                                    |

## KI-01: flashing yellow arrow while the eastbound left is prohibited

US 78 can hold its green in two situations: during railroad preemption (every stage), and at stage 4 (unified
signal) during a zone hold, when a vehicle standing in the track clearance zone locks out Sweetwater and Temple Street
and US 78 keeps running (it does so only while that vehicle is clear of the tracks, the storage past them and the
intersection). The US 78 left-turn faces derive their flashing yellow arrow from the through ball (`mlFace` in
`src/signals/display.ts`, the legacy page's `mlState`): green ball and red arrow means flashing yellow arrow. The
engine meanwhile locks the eastbound left, which turns toward the tracks, for as long as preemption or a zone hold
lasts (`turnLocked` in `src/signals/permissions.ts`). The driver is shown "turn left after yielding" while the
simulated driver is held. In the field this indication would invite a turn onto a crossing that is being cleared, or
toward a zone that holds a stalled vehicle.

The migration keeps the defect so the baseline stays exact. It now sits in one visible place: the display layer is
separate from the permission layer, and every renderer reads `displayedIndications()`. The regression tests show the
defect during preemption at all four stages, for trains in both directions, and during a stage-4 zone hold (the
scorecard's zone-stall test), on both the legacy and the migrated engine.

The correction (for example, showing a steady red arrow or a blank-out sign for the eastbound left while
`turnLocked` holds, in both situations) is a separate change: it alters what the page shows, so it needs its own
review, a new simulation version only if vehicle behaviour changes (it should not), and updated expectations in
`known-defects.test.ts`.

## KI-02: displayed indications inconsistent with permissions

The inventory test in `known-defects.test.ts` scans, step by step, trains at every stage in both directions with two
traffic levels, and a stage-4 zone hold (the scorecard's zone-stall test). It compares each movement's permission
with the face its driver reads. It finds exactly two inconsistencies, each during preemption (at every stage) and
during the stage-4 zone hold: KI-01, and the westbound right turn onto Sweetwater (also toward the tracks), which is
held while its controlling US 78 ball is green. The model draws no blank-out NO RIGHT TURN sign. Engineering note of
this repository (not a statement of the findings report): a field design that holds this turn while US 78 shows a
green ball would need a blank-out NO RIGHT TURN sign or an equivalent indication for as long as the turn is held.
Any new inconsistency, or the disappearance of one of these, fails the test.

## KI-03: incomplete stalled-vehicle and blockage recovery

From the published rail scenarios (unified signal, 2023 PM, three one-hour runs each):

- **Stalled vehicle.** A southbound vehicle stopped between Temple Street and the tracks for 60 s. The controller
  locks out Sweetwater and Temple and keeps US 78 running. When the vehicle restarts, US 78 has the green, so it
  drives to the US 78 line and stops, and the follower stands on the tracks for 3 to 4 s. This happened in all three
  runs (3 track stops, 6 zone stops). The design has no clearance phase to flush the zone after a stall and nothing
  that holds followers north of the tracks.
- **Repeated exit blockage** (45 s of every 150 s): one zone stop and one intersection stop in three hours.
- **Exit blocked during a train:** in one of three runs the queue did not recover within the hour.

## KI-04: detector-failure fallback limitations

With upstream detection failed, the unified signal cannot see the north end of its zone and falls back to a fixed
16 s clearance (`K.faultClear`). In three hours it made 181 timed clearances; none happened to have a vehicle in the
path (`falseClear` = 0), but none was verified (`unverified` = 181). Average delay rose to about 193 s, and after a
train the queue never recovered within the hour. The design needs redundant detection or a fallback that is both safe
and able to carry the peak. The model has neither.

## KI-05: prohibited movements are removed from demand

With southbound lefts prohibited (`noSBL`, `noTW`, `noSL`), an arrival that would have made the prohibited turn is
drawn from its random stream and then never queued (`spawnProfile` in `src/simulation/demand.ts`). Those drivers do
not appear elsewhere in the network, so delay and unserved counts for the lefts-prohibited plans leave out real
traffic that would have to reroute (likely through Temple Street or other approaches). The random draws are still
consumed, so the rest of the demand is unchanged. Rerouting is a modelling change for a later study.

## KI-06: physical geometry is unverified

Lane positions, stop lines, the track positions and the cross-section in `data/geometry/model-geometry.json` come from
a GDOT drawing, an aerial image and estimates. Every parameter, turn, switch point and fixed point there records its
condition, basis, confidence and sources (see the [assumption register](../assumptions/register.md)). The US 78
crossing width is 57 ft in the model; the GDOT drawing suggests 63 to 74 ft, which affects clearance times. Driveways,
the Houston Street intersection south of US 78 and coordination with adjacent signals are not modelled.

## KI-07: westbound left-turn storage length is unverified

The model's westbound US 78 left-turn bay is 31.5 m (about 103 ft, four cars), traced from an aerial image and not on
the GDOT drawing. With 185 westbound lefts an hour in the 2023 PM peak the bay overflows and blocks the single through
lane, which drives westbound delay. The geometry study (`npm run study:geometry`) shows PM results depend heavily on
this length; capacity results all use the 103 ft bay.

## KI-08: railroad timing assumptions are unverified

Warning time (28 s at the existing signal, 34 s under the unified signal), gate timing (gates taken as down 3 s after
preemption starts at the existing signal and 12 s after under the unified signal, which amounts to advance
preemption) and the number of locomotives are model assumptions; the train length and speeds (115 cars, 25 mph
westbound, 42 mph eastbound) are as reported by the requester (`data/timing/railroad.json`, basis `reported`). None
has been checked against crossing-equipment settings or railroad records. Train frequency is unknown.

## KI-09: existing-condition calibration discrepancies

The model does not reproduce the concept report's no-build capacity table: in the published baseline (detection
pilot, Webster maxima, five one-hour runs) only 3 of the 24 approach-hours fall in GDOT's level-of-service band.
Northbound Sweetwater is the only approach roughly in line in every hour (within 18 s and one band of GDOT).
Eastbound US 78 is close in 2023 (27 and 26 s against 20.0 and 18.9) but not in 2053 (65 s, E, against 34.8, C, in
the AM; 92 s, F, against 22.2, C, in the PM). Westbound US 78 is worse in every hour, from 42 s (D) against 15.3 (B)
in 2023 AM to 457 s and 767 s (F) against 18.5 (B) and 37.0 (D) in 2053. Southbound Sweetwater is far worse in the AM
(109 s against 19.0 in 2023, 1134 s against 91.6 in 2053), and Temple Street at all times (55 to 603 s against 10.7
to 12.4). The likely reasons (queue interaction between the two intersections, westbound left-turn storage,
unknown signal timings) are discussed in the findings. Nothing was tuned to close the gap.
`tests/validation/gdot-comparison.test.ts` shows the published model values reproduce the findings table and states
the calibration criterion as a known failure. The criterion is this repository's, not an agency's: for every approach
and hour of the GDOT table, the model's existing-condition delay (stage 3, Webster maxima) falls in the same
level-of-service band as GDOT's. A different calibration standard can replace it in its own reviewed change, but it
must not be loosened to make the test pass.

## KI-10: the 90-second lead-vehicle criterion fails

The first vehicle in line on any approach should not wait more than 90 s. No plan that carries the peak meets it.
None of the 336 plan-hours of the timing search (84 plans in each of four hours) met it; the findings report gives
107 s as the best. None of the published final runs meets it (the unified-signal rows of the baseline run to 117 to
349 s), nor does the existing signal or the detection pilot (114 to 749 s), and the page's "Sustained heavy traffic"
and "Heavy traffic with trains" acceptance tests fail on it. Of the shorter maximum greens tried in the follow-up
(`short` runs, lefts prohibited, 2023), one plan, 24/16/6/6/8, met it (85 s in the AM, 84 s in the PM), but it left
about 61 vehicles unserved at the end of the AM hour and 193 at the end of the PM hour, against 19 to 36 and 132 to
157 for the other short plans and 22 and 52 for the preferred plans. It was not run for 2053.

## KI-11: geometry and timing need joint optimization

The timing search held geometry fixed (103 ft westbound bay), and the geometry sensitivity reused the timing found for
the fixed geometry. Because the PM results depend strongly on bay length, the best timing for a longer bay may differ.
A joint search over bay length and maximum greens has not been run.

## KI-12: split phasing with longer turn bays

Split phasing ran clean (no zone stops) but at level of service E in the 2023 AM peak and cannot serve the 2023 PM
peak with the modelled bays. It has not been evaluated with longer US 78 left-turn bays, which might change that.

## KI-13: no independent validation against observed traffic

No field counts, queue observations, travel times or signal logs have been compared with the model. All results are
simulated. The records listed in the findings report (2025 signal upgrade as-builts, controller timing sheets,
preemption settings, detector logs) would settle most of the inputs.

## KI-14: pedestrians and accessibility

Pedestrians, pedestrian phases, crosswalk clearance times and accessible pedestrian signals are not modelled. Any
real signal design must include them, and they would lengthen cycles and clearance intervals.

## KI-15: independent implementation

The model is a single custom simulation. An independent implementation of the same scenarios, for example in SUMO,
would cross-check its results. The geometry and demand data under `data/` are kept independent of the code to make
that possible.

## KI-16: geometry options do not move every position

Study options `wlBay`, `elBay` and `trackShift` move the switch points and six track entries of `K`
(`study/runner/run.ts`), as the legacy study did. Positions the legacy engine wrote as literals, now named in
`FIXED` (`src/simulation/parameters.ts`, `fixedPoints` in the geometry data), do not move with them (for example
the stall position at 78 m and the Temple left-turn wait point at 65.3 m). Geometry sensitivity results are
approximate for that reason.

## KI-17: two ways of applying a timing plan

The page's plan menu sets `K.swMax = max(28, plan Sweetwater max)`; the study runner sets
`K.swMax = max(K.swMax, plan Sweetwater max)`. They agree on a fresh engine and diverge only when plans are applied
repeatedly to one engine. The page's menu also leaves `K.nbMax` from a previously chosen split plan when a non-split
plan is chosen. Both behaviours are kept where they were; `tests/unit/page-controls.test.ts` demonstrates them with
the page's own `applyPlan` and the study runner.

## KI-18: best plans predate later corrections

`data/timing/best-plans.json` comes from the December 2026 timing search (`best.json` in the archive). That grid was
run before the second-review corrections and the Temple Street no-turn-on-red rule; re-running its rows on the
current engine does not reproduce them (`tests/regression/baselines/legacy/archive-reproduction.json`, which is
expected). Ranking the archived grid reproduces `best.json` exactly, but the ranking itself has not been re-run on
the corrected model. `npm run study:grid` does that and writes a fresh `ranking.json`; adopting it would change the
plans every other study uses, so it is a separate, reviewed change.

## KI-19: scripted events in a replicated set

The legacy `runSet` passed the same event objects to every seed, and `runOne` marks events done on those objects, so
only the first seed of a set saw its events. The study runner keeps this for exact reproduction: a set with events
runs as a single unit (`study/runner/config.ts`). The rail scenarios are unaffected (each run gets its own copy), and
no configuration in `study/configs/` uses events in a set. `tests/regression/sets-events.test.ts` runs sets with
events on the migrated runner and the legacy study script, requires identical results, and demonstrates the quirk.

## KI-20: scorecard and watched test can disagree

The scorecard runs each acceptance test in a fresh engine with default timing and demand. Selecting a cell runs the
test on the page's own simulation, which keeps any timing plan chosen in the menu and the demand multiplier
(`S.load`, set by the traffic menu's custom multiplier and kept by `reset()`), so the watched run can end differently
from its cell. At stage 4 the "Sustained heavy traffic" test fails in a fresh engine (the first vehicle in line waits
109 s) and passes when the multiplier is 0.5; a watched run can therefore show a pass for a cell the scorecard marks
as a failure. `tests/unit/page-controls.test.ts` demonstrates it.

## KI-21: the unified signal as proposed does not keep its zone clear

As drawn in the four-page plan (arrangement C: southbound lefts allowed), the unified signal lets vehicles stand in the
track clearance zone on GDOT's design-hour traffic. In the published baseline (five one-hour runs per hour) vehicles
stopped in the zone 230 times, on the tracks 52 times and in the intersection 7 times in the 2023 AM peak, and in the
zone in every hour tested with this arrangement (intersection stops also in the 2053 AM and PM peaks). In the December
2026 timing search a vehicle stood in the zone in every one of the 48 plan-hours tried with southbound lefts allowed
(12 plans in each of four hours). The modified arrangements (P: southbound lefts prohibited; S: Sweetwater split) had
no such stop in any baseline run. This is the first finding of the feasibility report, not a software defect;
`tests/safety/baseline.test.ts` states the criterion for every arrangement and marks C as a known failure.

## KI-22: the drawn gate arms trail the engine's gate state

The engine counts the crossing gates as down 3 s after preemption starts at the existing signal and 12 s after under
the unified signal (`gateOn()` in `src/signals/crossing.ts`, from `data/timing/railroad.json`), and the preemption
sequence acts on that. The page lowers the drawn gate arms 2 s later, at 5 s and 14 s, the legacy page's literals
(`gateArmTarget()` in `src/signals/display.ts`, read by the overhead map and the 3D view), and the arms then ease down
over a fraction of a second. For about two seconds of every preemption the picture shows the arms up while the model
treats them as down. The drawn timing is also fixed in code: changing the gate delays in `data/timing/railroad.json`
moves the engine's gates and not the drawing. It affects only what the page shows, never a simulated result.
`tests/regression/known-defects.test.ts` demonstrates it at every stage and checks that the legacy page carries both
rules. Making the drawing follow `gateOn()` is a display change for its own reviewed commit.

## KI-23: the performance list's labels wrap one word per line

The "Performance in this run" panel lays out its list as two grid columns, `minmax(0,1fr) auto`
(`src/styles/app.css`, from the legacy page). The first value, the delay and level of service of every approach, is
one long line that does not wrap, so the `auto` column takes nearly the whole width and the label column collapses to a
few pixels at most (0 px in this repository's container Chromium, 4.8 px in the CI runner's, whose text metrics
differ): the labels overflow and wrap one word per line, the first one over that value. The hosted legacy page renders it this way
at every width tested (390, 1024, 1280, 1400 and 1920 px; at 768 px the panel is wide enough), and so did the
standalone legacy file when it was checked during the migration. The values are correct; only the layout is hard to
read. The migration keeps it for visual parity; `tests/browser/smoke.spec.ts` demonstrates it and
`tests/browser/legacy-parity.spec.ts` compares it with the hosted legacy page at each of those widths. Both tests check
where each label's words land (every label of more than one word on as many lines as it has words), not the column's
exact width, which depends on the browser build. Fixing the
layout is a separate change.

## KI-24: left faces flash for lefts a prohibited-lefts plan holds

The unified-signal plans that prohibit lefts (the page's "lefts prohibited" and "US 78 left prohibited, Temple left
waits" plans, and the study plans and options with `noSBL`, `noSL` or `nlProt`) change what the engine lets drivers do,
not what the faces show. With `K.noSBL` or `K.noSL` the southbound left onto US 78 is removed from demand (KI-05), yet
the southbound left arrow face (`sbArrowFace` in `src/signals/display.ts`, the legacy `sbArrowState`) still shows a
flashing yellow arrow whenever the southbound ball is green. With `K.nlProt` (which `noSBL` also sets) the northbound
left may turn only on its green arrow (`src/simulation/behavior.ts`), yet its face (`updateArrows` in
`src/signals/indications.ts`) still shows a flashing yellow arrow whenever the northbound ball is green outside the
protected interval. A driver would be shown "turn left after yielding" for a turn the plan forbids; the simulated
drivers do not take it. In one 2023 AM hour (seed 71, documented traffic) the southbound face flashes and 25 southbound
lefts and 49 northbound lefts on the flashing arrow are served without the options; with `noSBL` the faces still flash,
and 0 southbound lefts and 0 northbound lefts on the flashing arrow are served (62 northbound lefts turn on the green
arrow). The legacy and migrated engines give the same counts. `movementPermission()` reports these lefts as prohibited
(`heldByPlan` in `src/signals/permissions.ts`) so that tests and reports can see the discrepancy; the engine and the
page do not read it. `tests/regression/known-defects.test.ts` demonstrates the defect. Correcting the faces (for example
a steady red arrow, or no left arrow, under such a plan) is a display change for its own reviewed commit, together with
the signing a prohibited turn would need.

## KI-25: the renderers draw the layout at literal coordinates

The overhead map and the 3D view draw pavement, lane lines, rails, stop bars and detection-zone outlines, and bend the
legs, at numbers copied from the legacy page: for example the rails at 87.38 and 88.82 m and the stop bars at 61.5,
82.8 and 93.4 m in `src/rendering/overhead.ts`, the detection zones (`ZONES`) in `src/rendering/three/scene.ts`, and
the leg boundaries of `warp()` in `src/geometry/coordinates.ts`. Several of these numbers are also engine parameters
in `data/geometry/model-geometry.json` (`tLine` 61.5, `rrLine` 82.8, `cN` 92.5, `bN` 76.3, `boxN` 101.2, `boxS`
118.6), but the drawing does not read them. Changing a position in the data, or the study's `wlBay`, `elBay` and
`trackShift` options, changes what the engine simulates and not the picture. The page runs on the default
data, where the two agree, so nothing it shows is affected today, and no simulated result depends on the drawing.
Nothing tests the agreement. Drawing the layout from the data is a rendering change for its own commit.

## KI-26: zone stops are counted only under the unified signal

The engine counts a vehicle as standing in the clear zone (the unified signal's track clearance zone, from the Temple
Street stop line to the far side of US 78) when it has stood still there for at least 1 s, and adds up the seconds,
only at stage 4 (`moveVehicles` in `src/simulation/vehicles.ts`, the legacy rule). A stalled vehicle placed by a
scenario is not counted. At stages 1 to 3 the published `zoneStops` and `zoneSec` are therefore 0 whatever happened:
they are not evidence that the existing signal or the detection pilot keeps that area clear. The existing
arrangements are judged on stops on the tracks (`trackStops`) and in the intersection (`boxStops`), which are counted
at every stage. The findings reports show "n/a" for these cells; the API returns `stopsInZone: null` for stages 1 to 3
in `/api/study/summary`, and the notice of every dataset whose rows carry the fields says so
(`tests/integration/worker.test.ts`). The published rows are left as the runner wrote them. Counting zone stops at
every stage would change simulated results and belongs in its own versioned change.

## Change log

Changes that can alter a simulated result, with the simulation version (`src/simulation/version.ts`) that carries
them. A fix to an issue above goes here too, with the issue's ID, and the issue's entry says what changed. Changes that
only add an entry to this list, or correct its text, do not appear here.

| Simulation version | Change                                                                                                                                                                                | Issues |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1.0.0              | Behaviour-preserving TypeScript migration of the legacy engine (legacy core SHA-256 `bf0256c6...`). No simulated result changed; `tests/regression` proves it. No issue was resolved. | —      |
