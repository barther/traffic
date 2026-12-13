# Legacy inventory (migration phase 1)

This is the inventory of the application as it existed before the migration, taken from the files now preserved in
[`legacy/`](../../legacy/README.md). Line numbers refer to `legacy/sweetwater-signal-demo.html`.

## Artifacts

| File                                                     | Size                | What it is                                                                                                                                                                                                            |
| -------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sweetwater-signal-demo.html`                            | 242 KB, 1,791 lines | The whole application: styles, markup, the simulation core, the 2D and 3D renderers, the UI, the study findings and the CSV of final results, in one page.                                                            |
| `Sweetwater Road signal demo (3).html`                   | 242 KB              | The same page wrapped in a hosting shell (an extra `<html><head><style>` prefix and `</body></html>` suffix). The body is byte-identical to `sweetwater-signal-demo.html` from line 2 on.                             |
| `sweetwater-study.js`                                    | 19 KB               | Headless batch runner. Reads the page, slices the text between `/*CORE-START*/` and `/*CORE-END*/` and evaluates it with `new Function`. Commands: `validate`, `plans`, `capacity`, `rail`, `grid`, `webster`, `run`. |
| `sweetwater-geometry.json`                               | 6 KB                | Geometry check of the model against GDOT drawing 13-0007 (scale, reference lines in PDF points, derived distances, the 33 ft sign check).                                                                             |
| `sweetwater-study-results.zip`                           | 97 KB               | The December 2026 study outputs: `final.jsonl`, `capacity.jsonl`, `rail.json`, `grid.jsonl`, `grid_no_ntor.jsonl`, `left.jsonl`, `tw.jsonl`, `x.jsonl`, `best.json`, `webster.json`.                                  |
| `Sweetwater Road signal demo.md`                         | 43 KB               | A text rendering of the page, including the study tables and the assumption list.                                                                                                                                     |
| `Sweetwater Road unified signal feasibility findings.md` | 34 KB               | The feasibility findings report.                                                                                                                                                                                      |

## External dependencies

| Dependency              | How it was loaded                                                                  | Migration                                                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Three.js r128           | `<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js">` | npm `three@0.128.0`, pinned to the same release so the scene renders identically (later releases changed color management and light units). |
| Overpass, Overpass Mono | Google Fonts stylesheet                                                            | npm `@fontsource/overpass`, `@fontsource/overpass-mono`, self-hosted. No third-party requests remain.                                       |
| Browser Web Worker      | `new Worker(URL.createObjectURL(new Blob([script.textContent + onmessage])))`      | A real module worker, `src/workers/simulation.worker.ts`, built by Vite.                                                                    |

## The simulation core (lines 384 to 1170)

One closure, `createSim()`, holding all state in `S` (mutable state), `K` (constants and plan parameters, also
mutated by plans and study options) and lookup tables. About 90 inner functions. Grouped by responsibility, with the
module each one moved to:

| Responsibility                     | Legacy functions                                                                                                                                                                                                                                              | New module                                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Constants, geometry, vehicle types | `K`, `TYPES`, `TURN`, `SWITCH`, `SERVED`                                                                                                                                                                                                                      | `data/geometry/model-existing.json`, `data/timing/*.json`, `data/traffic/vehicle-types.json`, `src/simulation/constants.ts`, `src/geometry/` |
| Conflict tables                    | `CONF`, `CONF4`                                                                                                                                                                                                                                               | `src/signals/phases.ts`                                                                                                                      |
| Routing and labels                 | `GRP`, `APP`, `LEG`, `PHASE_OF`                                                                                                                                                                                                                               | `src/simulation/routing.ts`                                                                                                                  |
| Random numbers                     | `SID`, `RS`, `STREAMS`, `rgen`                                                                                                                                                                                                                                | `src/simulation/random.ts`                                                                                                                   |
| Demand                             | `PROFILES`, `TRUCK`, `gapOf`, `spawnProfile`, `spawnAuto`, `enter`                                                                                                                                                                                            | `data/traffic/*.json`, `src/simulation/demand.ts`                                                                                            |
| State                              | `S`, `reset`, `setStage`, `log`                                                                                                                                                                                                                               | `src/simulation/state.ts`                                                                                                                    |
| Vehicles                           | `add`, `leaderOf`, `nearest`, `occ`                                                                                                                                                                                                                           | `src/simulation/vehicles.ts`                                                                                                                 |
| Occupancy                          | `inBox`, `sbDir`, `nbDir`, `inZone`, `zoneOcc`, `sbDirAny`, `sbWaiting`, `zoneMoving`, `zoneSouthBusy`, `standing`, `whereOf`, `boxBusy`, `crossing`, `mainBusy`, `oppInBox`, `turnBusy`, `exitRoom`                                                          | `src/simulation/occupancy.ts`                                                                                                                |
| Detection                          | `seen`, `readCalls`                                                                                                                                                                                                                                           | `src/simulation/detection.ts`                                                                                                                |
| Controller                         | `mainDone`, `setPh`, `ctl13`, `go`, `leaveMain`, `ctl4`                                                                                                                                                                                                       | `src/signals/controller.ts`                                                                                                                  |
| Clearance                          | `clearFor`                                                                                                                                                                                                                                                    | `src/signals/clearance.ts`                                                                                                                   |
| Railroad preemption                | `addTrain`, `trainClearAt`, `gateOn`, `wantPreempt`, `updatePreempt`                                                                                                                                                                                          | `src/signals/preemption.ts`                                                                                                                  |
| Zone-hold recovery                 | parts of `ctl4` (`zoneHold` release and creation)                                                                                                                                                                                                             | `src/signals/recovery.ts`                                                                                                                    |
| Indications                        | `updateHeads`, `updateArrows`, `sbConflict`                                                                                                                                                                                                                   | `src/signals/indications.ts`                                                                                                                 |
| Vehicle behavior                   | `sigStop`, `hold`, `limitFor`, `safeV`, `moveVehicles`, `turnStep`, gap acceptance (`sbOncoming`, `oppBusy`, `nbOncoming`, `nbNearTemple`, `nrOK`, `fullStop`, `rtorOK`, `rtorTemple`), stop control (`turningLeft`, `templeBlocked`, `stopHold`, `courtesy`) | `src/simulation/behavior.ts`                                                                                                                 |
| Conflict checks                    | `arrowFoul`                                                                                                                                                                                                                                                   | `src/simulation/conflicts.ts`                                                                                                                |
| Metrics                            | `stoodInZone`, `lineOf`, `served`, `perfStep`, `headMax`, `waitMax`                                                                                                                                                                                           | `src/simulation/metrics.ts`                                                                                                                  |
| Acceptance tests                   | `TESTS`, `testApplies`, `at`, `startTest`, `finish`, `checkTest`, `runOne`, `runMatrix`                                                                                                                                                                       | `src/simulation/scorecard.ts`                                                                                                                |
| Orchestration                      | `step`, `advance`                                                                                                                                                                                                                                             | `src/simulation/engine.ts`                                                                                                                   |
| Controller narrative               | `reason`                                                                                                                                                                                                                                                      | `src/signals/status.ts`                                                                                                                      |

The step order is fixed and is part of the behavior: advance the clock, spawn arrivals, run scheduled test steps,
update preemption, read detector calls, run the controller (or preemption), update heads, update the northbound
arrow, move vehicles, take measurements, check the running test.

## The page script (lines 1172 to 1790)

| Part                           | Legacy code                                                                                          | New module                                                  |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Path geometry for drawing      | `geom`, `lerpY`                                                                                      | `src/geometry/paths.ts`                                     |
| Leg-angle skew of the 3D scene | `SK`, `warp`                                                                                         | `src/geometry/coordinates.ts`                               |
| 2D canvas map                  | `paintStatic`, `draw`, `zone`, `lamp`, `turnArrow`, `hatch`, `text`, `line`, `rr`                    | `src/rendering/overhead/`                                   |
| 3D scene                       | `initGL`, `applyScene`, `paintGround`, `render3d`, `place`, `placeRaw`, camera views                 | `src/rendering/three/`                                      |
| 3D vehicles                    | `VG`, `mkVehicle`, `lamps2`, `wheels`, `prof`                                                        | `src/rendering/vehicles/`                                   |
| 3D railroad                    | `mkTrain`, `mkGate`, track extrusions                                                                | `src/rendering/railroad/`                                   |
| 3D signals                     | `mkHead`, `mkFya`, `mkMast`, span wires, sign boards                                                 | `src/rendering/signals/`                                    |
| Displayed indications          | `nlaState`, `mlState`, `sbArrowState`                                                                | `src/signals/indications.ts` (`displayedIndications`)       |
| DOM readout                    | `renderDom`, `renderPerf`, `setHead`, `chip`                                                         | `src/ui/dashboard/`                                         |
| Scorecard                      | `blank`, `startWorker`, `done`, `pump`, `schedule`, `renderScore`                                    | `src/ui/scorecard/`, `src/workers/simulation.worker.ts`     |
| Controls                       | stage buttons, transport, send buttons, selects, checkboxes, recall slider, `applyPlan`, `PLAN_LIST` | `src/ui/controls/`, `data/timing/page-plans.json`           |
| Frame loop                     | `frame`                                                                                              | `src/simulation/clock.ts` (`FixedStepDriver`), `src/app.ts` |
| Study panels and CSV           | lines 294 to 350 (static HTML)                                                                       | `src/ui/study/findings.html` (verbatim), `src/ui/study/`    |
| Assumptions list               | lines 352 to 381 (static HTML)                                                                       | `src/ui/study/assumptions.html` (verbatim)                  |

## Embedded data

| Data                                              | Where                                           | Moved to                                     |
| ------------------------------------------------- | ----------------------------------------------- | -------------------------------------------- |
| Ten GDOT design-hour profiles (17 movements each) | `PROFILES` in the core                          | `data/traffic/gdot-design-hour-volumes.json` |
| Truck percentages by leg, AM and PM               | `TRUCK` in the core                             | `data/traffic/gdot-truck-percentages.json`   |
| Synthetic Light and Heavy streams                 | `gapOf` in the core                             | `data/traffic/synthetic-streams.json`        |
| Vehicle types and driver parameters               | `TYPES` in the core                             | `data/traffic/vehicle-types.json`            |
| Timing constants and defaults                     | `K` in the core                                 | `data/timing/controller-defaults.json`       |
| Train consist and speeds                          | `K.train` in the core                           | `data/timing/railroad.json`                  |
| Model coordinates of every line, zone and turn    | `K`, `TURN`, `SWITCH` and literals in functions | `data/geometry/model-existing.json`          |
| Timing plans in the menu                          | `PLAN_LIST` in the page script                  | `data/timing/page-plans.json`                |
| Study plans and Webster maxima                    | `PLANS` and comments in the study script        | `data/timing/study-plans.json`               |
| Railroad and failure scenarios                    | `rail` command in the study script              | `data/scenarios/rail-scenarios.json`         |
| Drawing 13-0007 check                             | `sweetwater-geometry.json`                      | `data/reference/drawing-13-0007-check.json`  |
| GDOT capacity table (no-build)                    | Study panel HTML                                | `data/reference/gdot-capacity-no-build.json` |

## Behaviors found during inventory that the migration must preserve

These are reproduced exactly by the migrated code and documented in
[`docs/engineering/known-issues.md`](../engineering/known-issues.md) where they matter to engineering.

1. **Flashing yellow arrow during preemption.** `mlState()` shows a flashing yellow arrow for both US 78 left
   faces whenever US 78 has a green ball and the left arrow is red. During railroad preemption (and during a
   zone hold) `limitFor` locks the eastbound left (`TURN.EL.rr`) with `locked=tc.rr&&(S.pre||S.zoneHold)`. The
   display therefore permits a movement the simulation prohibits.
2. **Scorecard and watched test can disagree.** The scorecard runs each test in a fresh engine with default
   timing (`runOne` in the worker), but selecting a cell runs the test on the page's own engine, whose `K` keeps
   any timing plan chosen in the menu. With a non-default plan the watched run can end differently from its cell.
3. **Two different `swMax` rules.** The page's `applyPlan` sets `K.swMax=Math.max(28,max[1])`; the study script
   sets `K.swMax=Math.max(K.swMax,max[1])`. They agree on a fresh engine and diverge only if plans are applied
   repeatedly to one engine. Both are kept where they were.
4. **The page's plan menu does not reset `nbMax`.** A non-split plan sets `K.nlMax` and leaves `K.nbMax` from a
   previously selected split plan.
5. **`K.ntor` starts undefined.** Every no-turn-on-red rule tests `K.ntor!==false`, so the rules are on unless a
   study plan sets `ntor:false`.
6. **3D placement during scene construction is unskewed.** `warp()` returns its input unchanged while the global
   `GL` is still null, which is the case for every `at()` call inside `initGL`. Signal poles, span wires, zone
   overlays, masts and the blocked-exit queue are therefore placed in straight coordinates, while the ground
   texture, vehicles, trains and labels are skewed. Near the intersection the two agree.
7. **Rendering wrote into simulation objects.** `snapshot()` stored each vehicle's previous pose on the vehicle
   (`v._p`). Nothing in the core read it. The migrated renderer keeps poses in its own `WeakMap` instead.
8. **Study runs mutate shared tables.** `wlBay`/`elBay` options rewrite `SWITCH.WL.at`/`SWITCH.EL.at` and
   `trackShift` moves six entries of `K` (`trkN`, `trkS`, `rrLine`, `nbTrkA`, `nbTrkB`, `nbRR`). Literals elsewhere in the core (for example the stall position at
   78 m and the Temple left-turn wait point at 65.4 m) do not move with them.
9. **Prohibited movements are deleted, not rerouted.** With `noSBL`, `noTW` or `noSL` the arrival is drawn and
   then never queued (`S.pend.push` is skipped).
10. **The scorecard's grouping rows are positional.** `renderScore` inserts "From page 4 of the plan" before test
    0 and "Added after the independent review" before test 7.

## The headless study script

`sweetwater-study.js` exports `load`, `runOne`, `runSet`, `webster`, `gridPlans`, `PLANS`, `SEEDS`, `LOS_SIG`,
`LOS_STOP`, `APPS`, `stat`. Its `runOne(mod, options)` drives one engine: plan application, sensitivity options,
scheduled events (train, block, fault, stall), warm-up, queue sampling every 100 steps, recovery after trains, and
the output record. `runSet` aggregates seeds with a t-based 95% interval. The rail scenarios and the command line
live in the `require.main` block. The ranking that produced `best.json` from the grid is described in the findings
but is not in the script.
