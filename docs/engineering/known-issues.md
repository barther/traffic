# Known issues

This list records what is wrong with, missing from, or unverified in the model. The migration to this repository
**resolved none of them on purpose**: it is a behaviour-preserving refactor, and the regression suite proves the
migrated engine reproduces the original one exactly (see [regression parity](../architecture/regression-parity.md)).
Each fix belongs in its own reviewable change that updates this file, the affected tests and the simulation version
(`src/simulation/version.ts`).

The engine runs one of several behaviour versions, chosen when it is created (`createSim({ version })`, the study
runner's `--simulation`, the page's `?simulation=`):

- **1.0.0** is the migrated legacy engine, defects included. It stays selectable for good: it reproduces the legacy
  engine and every result published under it, and the regression suite runs on it whatever the default is.
- **2.0.0** is the correctness release and the default of the study runner, the API and the scorecard (the page opens
  3.1.8 when its address names no version): 1.0.0 plus a correction for each issue it lists in the
  [change log](#change-log) (KI-19, KI-27 to KI-33). Each correction is a separate switch (`CORRECTIONS` in
  `src/simulation/version.ts`), so its effect can be measured on its own, and the issue's entry says what changed.
- **3.0.0** is in development and is not released: 2.0.0's rules on the geometry of the reconstructed site
  ([site reconstruction](site-reconstruction.md)) instead of the schematic model geometry, plus KI-34 and KI-35. A version names
  the geometry set it runs on (`VERSION_GEOMETRY`); 1.0.0 and 2.0.0 keep the model set. It has no baselines, no study
  has been run on it, and nothing run on it can be published.
- **3.0.1** is in development and is not released: 3.0.0 plus the corrections of the physical-correctness review
  (the corrections through KI-83), each a switch of its own. 3.0.0 stays selectable beside it, so that what each correction
  changes can be measured. The same limits apply: no study, nothing published.
- **3.1.5**, **3.1.7** and **3.1.8** are frozen: 3.0.1 plus the lanes, protected lefts and timing of the redesign, at
  stage 4 only (KI-84 to KI-98). The studies run on them are published in `study/results/corrected/`, and short recorded
  runs guard what they compute (`tests/regression/frozen-versions.test.ts`). 3.1.0 to 3.1.4 and 3.1.6 were steps on
  the way to them and stay in development.
- **3.1.9** is in development and is not released: 3.1.8 plus KI-99 to KI-104 and KI-107, which correct ways in which
  traffic got stuck, almost all of them at the existing signal. The published redesign study was run on 3.1.8, which does
  not change.

The results published under 1.0.0 (`study/results/published/`, served by the site) stay as published. The studies
re-run on 2.0.0 are a separate corrected result set (`study/results/corrected/2.0.0/`), and the discrepancy report
(`docs/findings/2.0.0-discrepancy-report.md`) compares every one of their results with the published one.

How the issues are tested:

- **Preserved defects** are demonstrated by regression tests that pass while the defect exists
  (`tests/regression/known-defects.test.ts`). Fixing the defect makes them fail, which is intended. Where the defect is
  that one of the model's own checks does not enforce what it should (KI-30), the check's criterion is written out and
  marked `it.fails` instead (`tests/safety/model-checks.test.ts`).
- **Engineering criteria the design does not meet** are written as the criterion itself and marked `it.fails`
  (`tests/safety`, `tests/validation`). The suite stays green while the failure is known; if the model starts meeting
  the criterion, the test fails and the change has to be reviewed. Never relax a criterion to make a test pass.
- **Corrected issues** keep both: the demonstration of the defect runs on version 1.0.0 and still passes, and the
  criterion runs on the version that corrects it as an ordinary passing test. A criterion becomes an ordinary test only
  when the corrected engine meets it unchanged.
- **The issues of the correctness release** (KI-19, KI-27 to KI-33) each have a criterion that runs on every version
  (`criterion()` in `tests/support/versions.ts`, and `tests/browser/scorecard-queue.spec.ts` for KI-32): `it.fails` (or
  Playwright's `test.fail`) on a version whose list of corrections does not include the issue, an ordinary test on one
  that does. The criteria were written, and shown to fail on their final assertion on both versions, before any
  correction.

| ID     | Issue                                                                                                                                                                              | Kind                   | Tests                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------- |
| KI-01  | Eastbound US 78 left shows a flashing yellow arrow during railroad preemption and during a stage-4 zone hold while the engine prohibits it                                         | Preserved defect       | `tests/regression/known-defects.test.ts`                                     |
| KI-02  | Displayed indications are inconsistent with internal movement permissions during railroad preemption and during a stage-4 zone hold (westbound right held under a green ball)      | Preserved defect       | `tests/regression/known-defects.test.ts`                                     |
| KI-03  | Incomplete stalled-vehicle and blockage recovery                                                                                                                                   | Engineering failure    | `tests/safety/rail-scenarios.test.ts`                                        |
| KI-04  | Detector-failure fallback limitations                                                                                                                                              | Engineering failure    | `tests/safety/rail-scenarios.test.ts`                                        |
| KI-05  | Prohibited movements are removed from demand instead of rerouted                                                                                                                   | Model limitation       | `tests/validation/model-integrity.test.ts`                                   |
| KI-06  | Physical geometry is unverified                                                                                                                                                    | Unverified input       | —                                                                            |
| KI-07  | Westbound left-turn storage length is unverified                                                                                                                                   | Unverified input       | geometry sensitivity study                                                   |
| KI-08  | Railroad timing assumptions are unverified                                                                                                                                         | Unverified input       | —                                                                            |
| KI-09  | Existing-condition results do not match the GDOT capacity table                                                                                                                    | Calibration            | `tests/validation/gdot-comparison.test.ts`                                   |
| KI-10  | The 90-second lead-vehicle waiting criterion is not met                                                                                                                            | Engineering failure    | `tests/safety/*`                                                             |
| KI-11  | Geometry and timing were optimized separately, not jointly                                                                                                                         | Study gap              | —                                                                            |
| KI-12  | Split phasing with longer turn bays has not been evaluated                                                                                                                         | Study gap              | —                                                                            |
| KI-13  | No independent validation against observed traffic                                                                                                                                 | Validation gap         | —                                                                            |
| KI-14  | Pedestrians and accessibility are not modelled                                                                                                                                     | Scope gap              | —                                                                            |
| KI-15  | No independent implementation (for example SUMO) to cross-check the model                                                                                                          | Validation gap         | —                                                                            |
| KI-16  | Geometry options do not move positions the legacy engine wrote as literals                                                                                                         | Preserved quirk        | `tests/regression` (runs with `wlBay`, `trackShift`)                         |
| KI-17  | The page and the study apply timing plans with different `swMax` rules; the page does not reset `nbMax`                                                                            | Preserved quirk        | `tests/unit/page-controls.test.ts`, `tests/regression/traces.test.ts`        |
| KI-18  | The best plans come from a timing search run before later model corrections                                                                                                        | Study gap              | `tests/regression/study-calculations.test.ts`                                |
| KI-19  | A replicated set with scripted events applies the events to its first seed only                                                                                                    | Preserved quirk        | `tests/regression/sets-events.test.ts`, `tests/safety/model-checks.test.ts`  |
| KI-20  | The scorecard and a watched test can disagree after a timing plan is chosen                                                                                                        | Preserved quirk        | `tests/unit/page-controls.test.ts`, `tests/regression/traces.test.ts`        |
| KI-21  | The unified signal as proposed (southbound lefts allowed) does not keep its track clearance zone clear                                                                             | Engineering failure    | `tests/safety/baseline.test.ts`                                              |
| KI-22  | The drawn crossing gate arms come down 2 s after the engine counts the gates as down                                                                                               | Preserved defect       | `tests/regression/known-defects.test.ts`                                     |
| KI-23  | The label column of the "Performance in this run" list collapses, so its labels wrap one word per line                                                                             | Preserved quirk        | `tests/browser/smoke.spec.ts`, `tests/browser/legacy-parity.spec.ts`         |
| KI-24  | Under a lefts-prohibited plan at stage 4 the southbound and northbound left faces show flashing yellow arrows for lefts the engine removes or holds                                | Preserved defect       | `tests/regression/known-defects.test.ts`                                     |
| KI-25  | The overhead map and the 3D view draw the layout at literal coordinates copied from the legacy page, not from the geometry data                                                    | Preserved quirk        | —                                                                            |
| KI-26  | Stops in the track clearance zone are counted only under the unified signal; at stages 1 to 3 the published zone-stop fields are 0 by construction                                 | Model limitation       | `tests/integration/worker.test.ts`                                           |
| KI-27  | The check for a vehicle on the tracks when a train arrives is a single sample, 0.4 s before arrival                                                                                | Model limitation       | `tests/safety/model-checks.test.ts`                                          |
| KI-28  | Under detector failure the unified signal can release Sweetwater straight from US 78, without the timed clearance and without counting it                                          | Engineering failure    | `tests/safety/model-checks.test.ts`                                          |
| KI-29  | The zone alarm does not see a northbound vehicle standing on the tracks                                                                                                            | Engineering failure    | `tests/safety/model-checks.test.ts`                                          |
| KI-30  | The stalled-vehicle scorecard test passes without checking that the waiting Temple Street vehicle was served                                                                       | Preserved defect       | `tests/safety/model-checks.test.ts`                                          |
| KI-31  | When a second train is called before the queue has recovered from the first, the first train's recovery is reported as ending at that call                                         | Study gap              | `tests/safety/model-checks.test.ts`                                          |
| KI-32  | Moving the recall slider while the scorecard is still running leaves the other stages' cells pending                                                                               | Preserved quirk        | `tests/browser/scorecard-queue.spec.ts`                                      |
| KI-33  | The page's controls stay live during a watched test; a vehicle sent meanwhile becomes the one the test judges                                                                      | Preserved quirk        | `tests/unit/page-controls.test.ts`, `tests/browser/watch-controls.spec.ts`   |
| KI-34  | The engine cannot tell where a turn lane opens from where it is full width: a vehicle in the taper does not hold the through lane                                                  | Model limitation       | `tests/safety/model-checks.test.ts`, `tests/unit/taper-rule.test.ts`         |
| KI-35  | The engine runs one made-up train at one speed per direction; the observed trains differ widely in length and speed                                                                | Model limitation       | `tests/unit/train-observations.test.ts`                                      |
| KI-36  | Two paths that are one lane on the ground are two lanes in the engine (eastbound right, northbound left, the Temple Street right turn at stage 4)                                  | Model limitation       | `tests/site/occupancy.test.ts`, `tests/unit/site-shared-lanes.test.ts`       |
| KI-37  | Vehicles on different paths do not see each other on the ground: in a taper, where a turn joins or crosses a lane, where a long vehicle swings                                     | Model limitation       | `tests/site/occupancy.test.ts`, `tests/unit/site-ground.test.ts`             |
| KI-38  | Under synthetic traffic five of the sixteen movements never occur (southbound left, right and into Temple; northbound right and into Temple)                                       | Model limitation       | `tests/site/movements.test.ts`, `tests/unit/site-movements.test.ts`          |
| KI-39  | Demand is not accounted for by movement, and an arrival refused by a prohibited-lefts plan is dropped uncounted (see KI-05)                                                        | Model limitation       | `tests/site/movements.test.ts`, `tests/unit/site-movements.test.ts`          |
| KI-40  | A signal face shows "go" for a movement the engine holds (KI-01, KI-02 and KI-24 on the site engine), and the summary of permissions misreads the southbound turns at stage 4      | Display defect         | `tests/unit/face-permission.test.ts`, `tests/site/signal-compliance.test.ts` |
| KI-41  | A vehicle that must yield does not yield to traffic that is physically in the way: a standing queue released by the same green, a vehicle across its path, a turn it cannot finish | Model limitation       | `tests/unit/yield-rules.test.ts`, `tests/site/signal-compliance.test.ts`     |
| KI-42  | At the existing signal a southbound driver keeping Temple Street clear stops 2.6 m past the bar painted north of it                                                                | Model limitation       | `tests/unit/yield-rules.test.ts`                                             |
| KI-43  | The unified signal as proposed does not keep its own operating principle: paired repeaters show red to vehicles let into the zone, and vehicles stand in the zone                  | Engineering failure    | `tests/site/unified-zone.test.ts`                                            |
| KI-44  | The crossing gates were drawn on real time, not simulated time, and the engine reopened the crossing to vehicles under arms that were still down                                   | Model limitation       | `tests/site/crossing-gates.test.ts`, `tests/unit/crossing-sequence.test.ts`  |
| KI-45  | Vehicle models were drawn wider (trucks by up to 1.25 m) and taller than the simulated vehicles; an articulated vehicle was placed as one rigid body                               | Display defect         | `tests/unit/site-fleet-fit.test.ts`, `tests/browser/site-vehicles.spec.ts`   |
| KI-46  | The site scene drew the existing signal at US 78 on four mast arms of 12 to 19 m; it hangs from span wire                                                                          | Corrected (drawing)    | `tests/site/signal-infrastructure.test.ts`                                   |
| KI-47  | The proposed Temple Street signal was drawn with its southbound head 2 m beyond its stop line and no northbound repeater; stage 4 kept the interior stop bars                      | Corrected (drawing)    | `tests/unit/site-signals.test.ts`, `tests/browser/site-signals.spec.ts`      |
| KI-48  | A turning tractor-trailer with its trailer still on the tracks was not on the tracks for the train-arrival check                                                                   | Engineering failure    | `tests/unit/state-transitions.test.ts`                                       |
| KI-49  | A timing plan chosen on the page applied only to later arrivals: a left made before a lefts-prohibited plan turned on the red arrow                                                | Preserved quirk        | `tests/unit/state-transitions.test.ts`                                       |
| KI-50  | A study lost a train the engine refused, and sampled train calls every 5 s, so two trains close together were taken for one                                                        | Study gap              | `tests/unit/state-transitions.test.ts`                                       |
| KI-51  | A study's cycle count and zone-hold time included the warm-up                                                                                                                      | Study gap              | `tests/unit/state-transitions.test.ts`                                       |
| KI-52  | The site scene removed a departing train while its last cars were still on the drawn track                                                                                         | Preserved quirk        | `tests/unit/site-live.test.ts`                                               |
| KI-53  | After a restart or a change of stage the site scene could draw a vehicle on the path of an earlier vehicle with the same id                                                        | Corrected (drawing)    | `tests/unit/site-live.test.ts`                                               |
| KI-54  | While a run was halted the site scene moved its trains back and forth by up to a step's travel                                                                                     | Corrected (drawing)    | `tests/unit/site-live.test.ts`                                               |
| KI-55  | The zone alarm did not end a Sweetwater or Temple Street green that was running when it was raised                                                                                 | Engineering failure    | `tests/safety/model-checks.test.ts`                                          |
| KI-56  | A left out of Temple Street held at the red southbound signal stopped a northbound right on red (stages 1 to 3)                                                                    | Model limitation       | `tests/unit/yield-rules.test.ts`                                             |
| KI-57  | At the existing signal a southbound driver too late to stop at the bar north of Temple Street stopped in its mouth                                                                 | Model limitation       | `tests/unit/yield-rules.test.ts`                                             |
| KI-58  | With the northbound left protected only, the end of its arrow stopped every northbound left dead at its line                                                                       | Model limitation       | `tests/unit/arrow-end.test.ts`                                               |
| KI-59  | The northbound left arrow went from green straight to flashing yellow when its protected interval ended                                                                            | Display defect         | `tests/unit/arrow-end.test.ts`                                               |
| KI-60  | A driver held for the first vehicle across its path in the list of crossings, not the nearest, and a combination truck saw one beyond the track too late                           | Model limitation       | `tests/unit/across-ahead.test.ts`                                            |
| KI-61  | After a train the unified signal gave Sweetwater or Temple Street its green 3 to 6 s before the gate arms were up                                                                  | Model limitation       | `tests/unit/face-permission.test.ts`                                         |
| KI-62  | On the site geometry a bay-length study option stretched the taper of the turn lane, or turned it inside out                                                                       | Study gap              | `tests/unit/bay-options.test.ts`                                             |
| KI-63  | A congestion episode ended by the run while a later train was at the crossing reported the earlier train's clearing time                                                           | Study gap              | `tests/unit/episode-cleared.test.ts`                                         |
| KI-64  | The face of a held turn went to red with no yellow, showed yellow again whenever US 78 cleared, and a halted frame showed the legacy faces                                         | Display defect         | `tests/unit/face-permission.test.ts`                                         |
| KI-65  | On the site geometry the scorecard's left-turn queue discharge test is never exercised: its staging is timed for the model geometry                                                | Validation gap         | `tests/unit/site-geometry-set.test.ts`                                       |
| KI-66  | A tractor-trailer turning left out of Temple Street lost its claim on its way out at the join, and a car could stand in its trailer's sweep: neither could move again              | Engineering failure    | `tests/unit/junction-claim.test.ts`, `tests/site/standstill.test.ts`         |
| KI-67  | Stale positions hid nearby traffic                                                                                                                                                 | Engineering failure    | `tests/unit/site-ground.test.ts`                                             |
| KI-68  | Temple right was counted as a left                                                                                                                                                 | Engineering failure    | `tests/unit/site-ground.test.ts`                                             |
| KI-69  | Scorecard turns recorded as through traffic                                                                                                                                        | Engineering failure    | `tests/unit/site-ground.test.ts`                                             |
| KI-70  | Turn bay options left vehicles on the old pavement line                                                                                                                            | Engineering failure    | `tests/unit/bay-options.test.ts`                                             |
| KI-71  | An eastbound call could request an unusable arrow                                                                                                                                  | Engineering failure    | `tests/unit/site-ground.test.ts`                                             |
| KI-72  | Projected bodies jumped at path joins                                                                                                                                              | Engineering failure    | `tests/unit/site-ground.test.ts`                                             |
| KI-73  | A northbound right on red can trap a westbound tractor-trailer turning on its protected arrow                                                                                      | Engineering failure    | `tests/unit/yield-rules.test.ts`                                             |
| KI-74  | A moving leader can mask a second obstruction                                                                                                                                      | Engineering failure    | `tests/unit/yield-rules.test.ts`                                             |
| KI-75  | A northbound trailer can still occupy the Temple conflict                                                                                                                          | Engineering failure    | `tests/unit/yield-rules.test.ts`                                             |
| KI-76  | A driver can select an unreachable Temple stop bar                                                                                                                                 | Engineering failure    | `tests/unit/yield-rules.test.ts`                                             |
| KI-77  | Short interactive plans limit the Temple left-turn queue                                                                                                                           | Scenario assumption    | `tests/unit/page-controls.test.ts`                                           |
| KI-78  | Cautious southbound drivers stop behind a moving queue on green                                                                                                                    | Engineering failure    | `tests/unit/yield-rules.test.ts`                                             |
| KI-79  | Use the active southbound signal at Stage 4                                                                                                                                        | Engineering failure    | `tests/unit/yield-rules.test.ts`                                             |
| KI-80  | Hold short of the rails or clear on yellow when committed                                                                                                                          | Engineering failure    | `tests/unit/southbound-clearance.test.ts`                                    |
| KI-81  | Adjust tractor paths on all four US 78 lefts and the northbound right                                                                                                              | Engineering failure    | `tests/unit/semi-left-turns.test.ts`                                         |
| KI-82  | Preserve committed claims inside side clearance, hold Temple stop departures for TE turns, and hold turning semis back for Temple departures                                       | Engineering failure    | `tests/unit/temple-deadlock.test.ts`, `tests/unit/semi-left-turns.test.ts`   |
| KI-83  | Exclude untravelled eastbound pavement behind a northbound right                                                                                                                   | Engineering failure    | `tests/unit/yield-rules.test.ts`                                             |
| KI-84  | Separate southbound and Temple turn lanes under Path A                                                                                                                             | Engineering failure    | `tests/unit/path-a.test.ts`                                                  |
| KI-85  | Interlock protected dual left turns and train clearance                                                                                                                            | Engineering failure    | `tests/unit/path-a.test.ts`                                                  |
| KI-86  | Revisit a protected left when the queue blocks US 78                                                                                                                               | Engineering failure    | `tests/unit/path-a.test.ts`                                                  |
| KI-87  | Test additional US 78 left-turn storage and post-train service                                                                                                                     | Engineering failure    | `tests/unit/path-a.test.ts`                                                  |
| KI-88  | Stagger Temple stop bars and relocate the proposed mast arms                                                                                                                       | Engineering assumption | `tests/unit/temple-stagger.test.ts`                                          |
| KI-89  | Test a protected westbound left during the evening rail hold                                                                                                                       | Engineering assumption | `tests/unit/west-hold.test.ts`                                               |
| KI-94  | Paired US 78 arrows can hold a clear through lane                                                                                                                                  | Engineering assumption | `tests/unit/highway-transition.test.ts`                                      |
| KI-95  | A turning semi can trap the through truck beside it                                                                                                                                | Model defect           | `tests/unit/approach-clearance.test.ts`                                      |
| KI-96  | Northbound right on red can interrupt a protected turn                                                                                                                             | Model defect           | `tests/unit/approach-clearance.test.ts`                                      |
| KI-97  | Calls can leave too little time for clearance and sequential starts                                                                                                                | Engineering assumption | `tests/unit/approach-clearance.test.ts`                                      |
| KI-98  | Northbound queue can block access to the left bay in the evening                                                                                                                   | Engineering assumption | `tests/unit/northbound-queue.test.ts`                                        |
| KI-99  | A truck beside a trailer in the taper of a turn bay, neither able to move                                                                                                          | Model defect           | `tests/unit/existing-layout.test.ts`                                         |
| KI-100 | Heavy vehicles can block the outer Temple bend at the existing signal                                                                                                              | Model defect           | `tests/unit/existing-layout.test.ts`                                         |
| KI-101 | A left from Sweetwater Road is never made as the light changes                                                                                                                     | Engineering assumption | `tests/unit/existing-layout.test.ts`                                         |
| KI-102 | A long southbound vehicle crosses the track before its way through US 78 is free                                                                                                   | Model defect           | `tests/unit/existing-layout.test.ts`                                         |
| KI-103 | A run with a stuck vehicle could be published                                                                                                                                      | Validation gap         | `tests/integration/batch.test.ts`, `tests/site/standstill.test.ts`           |
| KI-104 | A tractor-trailer turning left gets stuck at the railroad stop line                                                                                                                | Engineering assumption | `tests/unit/existing-layout.test.ts`                                         |
| KI-105 | Long vehicles can lock in the mouth of Temple Street at the existing signal                                                                                                        | Model defect           | `tests/unit/existing-layout.test.ts`                                         |
| KI-106 | A bus turning right onto US 78 waits for the front of the westbound left bay to be empty                                                                                           | Model defect           | `tests/unit/existing-layout.test.ts`                                         |
| KI-107 | A vehicle that has rolled a little over its line enters while its way through is taken                                                                                             | Model defect           | `tests/unit/existing-layout.test.ts`                                         |
| KI-93  | Opposing heavy vehicles can block the outer Temple bend                                                                                                                            | Engineering assumption | `tests/unit/path-a.test.ts`                                                  |
| KI-92  | Excess delay and residual queues under short ordinary cycles                                                                                                                       | Engineering assumption | `tests/unit/path-a.test.ts`                                                  |
| KI-91  | Long lead waits and protected-arrow clearance in Path A                                                                                                                            | Engineering assumption | `tests/unit/path-a.test.ts`                                                  |
| KI-90  | Test US 78 turn storage with staggered Temple bars during evening recovery                                                                                                         | Engineering assumption | `tests/unit/path-a.test.ts`                                                  |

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

Simulation 3.0.0 (in development) adds the other reading as a scenario, off unless asked for: the requester reports
having seen this face flash yellow while a train occupied the crossing, which would make the display what the field
controller does and the engine's lock the assumption. With `K.preemptPermissive` set, at stages 1 to 3, the engine
does not hold the eastbound left or the westbound right during preemption; they follow what their faces display, with
a gap and room beyond ([site reconstruction](site-reconstruction.md), "The flashing yellow arrow"). The default is
unchanged, on every version, and the defect stands.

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

The crossing sequence of simulation 3.0.x (KI-44) adds three assumed times to the same file: how long the flashers
run before the arms move (3 s), how long the arms take to come down (12 s) and to go up (8 s). They are of the order
usual for such equipment and are kept within the federal minimums for it (49 CFR 234.223 and 234.225, source
`cfr-49-part-234`), which are limits for any crossing and say nothing about how this one is set.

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

Since the engine's geometry became a property of each simulation, these positions are part of the engine's context
(`sim.G`, built for the geometry set of its version) and no longer a constant shared by every engine; on the model
set they are the same numbers, and the options still do not move them. The site geometry set of 3.0.0 derives each of
them from the feature it belongs to (`scripts/geometry/site-geometry.ts`), so there they follow the lane model; the
study options, which shift numbers in `K` and `SWITCH`, do not move them there either.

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
The criterion, every seed of a set gets the scripted events (a set equals its seeds run one by one, each with its own
copy of the events), is in `tests/safety/model-checks.test.ts`.

**Corrected in 2.0.0** (`runSet` in `study/runner/run.ts`). Each seed of a set runs with its own copy of the scripted
events, so every seed sees them. A set with events still runs as a single batch unit. The criterion passes on 2.0.0
and still fails on 1.0.0; `tests/regression/sets-events.test.ts` still reproduces the legacy behaviour on 1.0.0.

Measured effect: none on any published result. No configuration in `study/configs/` uses events in a set, and the
rail scenarios already gave each run its own copy.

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

On simulation 3.0.x this issue no longer applies: the site scene does not read `gateArmTarget()` at all. It draws the
crossing sequence (KI-44), in which the arms start to come down at the moment `gateOn()` turns true. The earlier
page (1.0.0 and 2.0.0) and its two renderers are unchanged, and so is the demonstration of this issue.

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

## KI-27: the train arrival check is one sample

The engine checks the tracks for a vehicle once per train, 0.4 s before the train arrives (`updatePreempt` in
`src/signals/preemption.ts`, the legacy rule). A vehicle found there stops the run (`S.halt`). Nothing checks the
tracks again while the train is passing, so a vehicle that reached them after that sample would not be reported; and a
vehicle still on the tracks at the sample counts as a train strike even if it would have cleared in the last 0.4 s.
`tests/safety/model-checks.test.ts` places a vehicle on the tracks once the train has reached the crossing and shows
that the run goes on.

In the published rail scenarios nothing was missed: in all 54 runs (18 rows, three seeds each), no vehicle was on the
tracks at any step from a train's arrival until it had cleared, at either stage.

**Corrected in 2.0.0** (`checkTracks` in `src/signals/preemption.ts`). The tracks are checked at every step from 0.4 s
before a train arrives until it has cleared the crossing (`trainClearAt`, its last unit plus 8 m). A vehicle on them
once the train has arrived is a train strike and stops the run, as the single sample did. The 0.4 s before arrival is
kept as an advance margin, separate from occupancy: a vehicle on the tracks then is counted once per train
(`S.counters.trackMargin`, reported by the study as `trackMargin`) and stops the run only if it is still there when the
train arrives. What counts as on the tracks is unchanged: a vehicle on the southbound or northbound path overlapping the
rails (Temple Street turns join Sweetwater beyond them). Both criteria in `tests/safety/model-checks.test.ts` pass on
2.0.0 and still fail on 1.0.0.

Measured effect, 2.0.0 with only this correction against the published 1.0.0 results: the rail study's 18 rows are
identical except the added `trackMargin` (0 in every row; no run stopped), and all 272 cells of the scorecard (every
test at every stage, and stage 2 at every recall setting) are identical. Sets without trains cannot change: the check
runs only while a train is announced; their rows gain `trackMargin: 0`.

## KI-28: an untimed release under detector failure

With the upstream detection failed, the unified signal cannot see vehicles turning out of Temple Street, so a release
through the clearance state waits the fixed `K.faultClear` (16 s) and is counted as unverified (`unverified`, and
`falseClear` if a vehicle was in fact in the path). But when US 78 has finished, the controller goes straight to
Sweetwater if the detection it still has reports the Sweetwater path clear (`MAIN` to `SW` in
`src/signals/controller.ts`, the legacy rule). That release has no timer and is not counted. In the published
scenarios it happened 7, 12 and 11 times in the three hours of "detector failure, whole hour" and 7, 6 and 4 times
with a train, besides the 181 and 178 counted timed clearances. At none of those releases was a vehicle the failed
detection could not see in the Sweetwater path, so the published `falseClear` of 0 stands; the published `unverified`
counts, and the findings' "181 timed clearances", leave these releases out.
`tests/safety/model-checks.test.ts` demonstrates it. Routing every release under detector failure through the timed
clearance would change simulated results and belongs in its own versioned change.

**Corrected in 2.0.0** (`ctl4` in `src/signals/controller.ts`). With the upstream detection failed, a release of
Sweetwater after US 78 always goes through the clearance state: it waits the fixed `K.faultClear` (16 s), is counted
as unverified, and is checked against the true positions (`falseClear`), whatever the remaining detection reports.
Nothing else changes: with the detection working, the controller still goes straight to Sweetwater when the path is
clear. The criterion in `tests/safety/model-checks.test.ts` passes on 2.0.0 (no direct release) and still fails on
1.0.0.

Measured effect, 2.0.0 with KI-27 and this correction against 2.0.0 with KI-27 alone (which matches the published
results), three seeds each:

| Rail scenario, unified signal (stage 4) | `unverified` | `falseClear` | Mean delay, s (95 % half-width) | Mean unserved at the end | `hard` | `lead`, s |
| --------------------------------------- | ------------ | ------------ | ------------------------------- | ------------------------ | ------ | --------- |
| Detector failure, whole hour            | 181 → 209    | 0 → 0        | 193.1 (85.2) → 225.3 (63.5)     | 201 → 251                | 8 → 9  | 193 → 195 |
| Detector failure with a train           | 178 → 193    | 0 → 0        | 214.4 (96.1) → 212.2 (85.3)     | 229.7 → 214              | 8 → 12 | 217 → 194 |

In the second scenario the first seed's recovery after the train changes from "not recovered within the run" (-1) to
380 s. The other 16 rail rows are identical. In the scorecard, the stage 4 detector-failure test still passes; its
vehicle is served after 32 s stopped instead of 21 s. The other 271 cells are identical. No study configuration other
than the rail study sets the detector-failure flag.

## KI-29: the zone alarm misses a northbound vehicle on the tracks

The unified signal's standing-vehicle alarm (`S.zoneAlarm`, which locks out Sweetwater and Temple) is evaluated only
in the clearance state, and only when the next movement's own path is not clear (`CLR` in
`src/signals/controller.ts`). A northbound vehicle standing on the tracks does not block US 78 or Sweetwater, so the
controller moves on and never raises the alarm. In a 2023 PM run on the rail study's unified plan, a northbound
vehicle held on the tracks stood there for 54 s and, in another seed, 88 s, while the controller cycled through its
states with no alarm. `tests/safety/model-checks.test.ts` demonstrates it. The published stalled-vehicle scenario
stalls a southbound vehicle (KI-03), so no published figure is affected; but the design as modelled has no response
to a northbound vehicle stopped on the tracks.

**Corrected in 2.0.0** (`ctl4` in `src/signals/controller.ts`, `standingNorthbound` in `src/simulation/occupancy.ts`).
At every step the unified signal looks for a northbound-direction vehicle standing in the zone (`nbDir`, seen by the
detection, stopped for at least `K.zoneStill`) and raises the alarm for it, with the same response as before: Sweetwater
and Temple are locked out until the zone is empty, and US 78 runs as the alarm already allowed. "Locked out" holds only
from the next clearance: a green of Sweetwater or Temple that was running when the alarm was raised ran its course,
because the states that serve them never read the alarm. Before this correction the alarm could only be raised in the
clearance state, where no such green runs; raised at any step, it can come during one. That is KI-55, corrected in 3.0.1
only; 2.0.0 keeps it. The check is limited to northbound vehicles on purpose. A southbound vehicle in the zone blocks US
78's clearance, and US 78's green ends when one waits, so the legacy clearance-state check already reaches it; a
northbound vehicle there has passed its last signal, so standing is never waiting for a green. A first version that
looked for any standing vehicle at every step also raised the alarm for southbound left turns waiting for a gap during
their own green: in five 2023 AM hours on the unified signal's plan C the alarms rose from 16 to 60 and the time under
alarm from 164 s to 960 s. That changes how the design operates in ordinary traffic, not only the defect, so it was not
adopted. The criterion in `tests/safety/model-checks.test.ts` passes on 2.0.0 and still fails on 1.0.0.

Measured effect, 2.0.0 with KI-27, KI-28 and this correction against 2.0.0 with KI-27 and KI-28: the 18 rail rows
and the 272 scorecard cells are identical, and in five 2023 AM and five 2053 AM hours on each of the unified signal's
three plans the alarms and the time under them are the same as on 1.0.0 (16 and 164 s, 87 and 1,184 s on plan C;
none on plans S and P). No published scenario leaves a northbound vehicle standing in the zone long enough to be
reported. In the studies re-run on 2.0.0 for the release it changed none of the 178 rows
([discrepancy report](../findings/2.0.0-discrepancy-report.md)).

## KI-30: the stalled-vehicle test checks one of its two waiting vehicles

The scorecard's "vehicle stalled in the zone" test (`zone-stall`, `src/simulation/scorecard.ts`) stalls a southbound
vehicle, then sends a southbound vehicle (`vA`) and a Temple Street left turn (`vT`) to wait behind it. It passes once
the stall has cleared and `vA` has been served, and its note says "the waiting traffic was served afterwards". It does
not check `vT`: at stage 4 the test passes at 161.8 s with `vT` still waiting. `tests/safety/model-checks.test.ts`
demonstrates it. Requiring both vehicles would change a scorecard verdict and belongs in its own reviewed change.

**Corrected in 2.0.0** (`zone-stall` in `src/simulation/scorecard.ts`). The test passes only once the stall has
cleared and both waiting vehicles, `vA` and `vT`, have been served; otherwise it fails as before after 150 s. The
criterion in `tests/safety/model-checks.test.ts` passes on 2.0.0 and still fails on 1.0.0.

Measured effect, against 2.0.0 with KI-27 to KI-29: at stage 4 the test still passes with the same note, at 172.6 s
with both vehicles served instead of at 161.8 s with `vT` still waiting. The test applies only at stage 4, so the
other 271 scorecard cells are identical. No study uses the scorecard, so no study result changes.

## KI-31: recovery after a train that is followed by another

The study measures recovery as the time from the gates rising until the number of vehicles waiting is back to what it
was when the train was called (`runOne` in `study/runner/run.ts`, the legacy script's rule). It keeps one baseline. When
the next train is called before the queue has recovered, the baseline is replaced by the (larger) queue at that call,
and the earlier train is reported as recovered at that moment. In the published rail data this affects "two trains,
5 min apart": with the existing signal and the first seed the first train's recovery is reported as 165 s, the time
from the gates rising to the second train's call, where the same train alone took 495 s; with the unified signal and
the third seed, 160 s where the train alone took 730 s. The second train's recovery is then measured against the queue
at its own call, not against the queue before the first train. The published ranges for that scenario ("90 to 365 s"
and "100 to 390 s" in the findings) understate it. The other scenarios' trains are far enough apart that no recovery
was cut short. `tests/safety/model-checks.test.ts` demonstrates it with two criteria. First, a train's recovery is the
same whether or not another train follows, or, where the next train is called before it is complete, it is reported
as interrupted: a censored observation that took at least the time until that call (no longer than the same train's
recovery alone), and no more is known about it. The criterion first stated only the equality; a recovery that the
next train cuts short cannot be observed, so the honest report of it is a censored one, and that is the only
alternative the criterion admits. Second, trains whose recoveries overlap form one congestion episode, measured from
the first train's call back to the queue before it. Measuring each train's recovery separately, or marking an
interrupted one as such, changes published results and belongs in its own versioned change.

**Corrected in 2.0.0** (`runOne` in `study/runner/run.ts`). A run reports `trains`, a record per train, and
`episodes`, the congestion episodes of two or more trains, instead of the legacy `recovery` list; set and rail rows
carry them per run (`TrainRecovery` and `CongestionEpisode` in `study/runner/types.ts`). The measurement keeps the
legacy samples (every 5 s) and baseline rule (the waiting count at the first sample showing the train), so a train
that no other train follows reports the legacy value. Each train's record has its call, the gates rising, the waiting
count at the call and one of three outcomes:

- **recovered**: `recovery`, seconds from the gates rising until the waiting count was back within 2 of the count at
  its call;
- **interrupted** (`censored: 'next-train'`): the next train was called first; the recovery took at least `atLeast`
  seconds, the time from the gates rising to that call, and nothing more about it is observed;
- **not recovered within the run** (`censored: 'end'`, the legacy -1): at least `atLeast` seconds. A train whose gates
  had not risen when the run ended is reported this way with `atLeast` 0; the legacy list left it out.

A recovery is checked before the next train's call at the same sample, so a train that is back to its baseline at that
sample counts as recovered. An episode starts at the first train's call and ends when, with none of its trains at the
crossing, the waiting count is back within 2 of the count at that first call; its `recovery` runs from the last
train's gates rising and its `duration` from the first call. The study's report table shows the recovered,
interrupted and unrecovered trains and the episodes in separate columns. Both criteria pass on 2.0.0 and still fail on
1.0.0.

Measured effect, rail study on 2.0.0 (KI-27 to KI-29 and this correction) against the same without it: in all 18 rows
only the recovery fields change, and every train that no other train cut short reports the legacy value. Two trains
are interrupted, both in "two trains, 5 min apart": with the existing signal, the first seed's first train (reported
as 165 s; at least 165 s, and 495 s when the same train runs alone), in an episode of 1,185 s from the first call
(680 s after the second train's gates rose); with the unified signal, the third seed's first train (reported as 160 s;
at least 160 s, 730 s alone), in an episode of 1,155 s (645 s after the second train). In the unified signal's second
seed the first train recovered at the sample where the second was called, 160 s as before, and no episode forms. The
rows that ended without recovery (-1) report at least 760 s, 2,785 s, 2,785 s and 2,785 s. The other trains,
including "train every 20 min", recovered before the next call.

## KI-32: the recall slider and a running scorecard

The page runs the scorecard's tests one after another in a Web Worker. Moving the stage 2 recall slider re-runs the
stage 2 column: `schedule([2])` starts a new generation and empties the queue (`src/ui/scorecard.ts`, the legacy
`schedule`, identical in both legacy pages). If the first full scorecard is still running, the queued tests of stages
1, 3 and 4 are dropped, and the result of the test in progress is discarded; their cells stay "still running" until the
page is reloaded or the stage is changed. It affects only the page's display, never a simulated result.
`tests/browser/scorecard-queue.spec.ts` moves the slider while the first scorecard runs and waits until the worker is
idle: 32 cells are still "still running". Keeping the other stages' queued tests is a page change for its own
reviewed commit.

**Corrected in 2.0.0** (`schedule` and `done` in `src/ui/scorecard.ts`). The scorecard keeps a generation per stage.
Re-running a stage's column starts a new generation for that stage only and removes only that stage's queued tests;
the other stages' queued tests stay queued, and a result is kept if its stage's generation is still current, so the
test in progress is no longer discarded unless it belongs to the stage being re-run. The browser criterion passes on
2.0.0 (no cell is left pending once the worker is idle) and still fails on 1.0.0.

Measured effect: none on any simulated result. Each cell's result is the same fresh-engine run as before; only which
results reach the table changes. No study uses the page's scorecard.

## KI-33: the controls stay live during a watched test

Selecting a scorecard cell runs that test on the page's own simulation (KI-20), and the page's controls stay live
while it runs. The single-vehicle and detector-failure tests judge `S.tracked`, the most recently sent tracked
vehicle; sending a car, motorcycle or bus meanwhile replaces it, and the test then judges the new vehicle. Trains,
the exit blockage and the detector-failure switch can be changed during a test in the same way. When the test ends,
its verdict is written into the cell, so the cell can show the result of a different scenario from the one the
scorecard ran. `tests/unit/page-controls.test.ts` demonstrates it on the engine: a car sent 10 s into the lone-car
test, which then breaks down, becomes the vehicle the test judges, and the test fails although its own vehicle was
served. `tests/browser/watch-controls.spec.ts` states the page's criterion: while a watched test runs, the controls
that change its scenario (sending vehicles and trains, traffic, demand, plan, exit blockage, detector failure, recall)
are disabled, and they are enabled again when it ends. Disabling the scenario controls during a watched test is a
page change for its own reviewed commit.

**Corrected in 2.0.0**, in two parts. In the engine (`startTest` and `checkTest` in `src/simulation/scorecard.ts`)
the single-vehicle, train and detector-failure tests keep the vehicle they sent (`T.v`) and judge that one, whatever
`S.tracked` becomes. On the page (`scenarioLocked` in `src/ui/controls.ts`), while a test runs on the map, the
controls that change its scenario are disabled: the vehicle and train buttons, traffic, demand, timing plan, exit
blockage, detector failure and the recall slider. The dashboard's rule that disables the train buttons while a train
is at the crossing keeps them disabled by the same lock. The view, speed, pause, stage and restart controls stay
live; a stage change or restart ends the test, as before. Both criteria pass on 2.0.0 and still fail on 1.0.0.

Measured effect: none on any result the scorecard or the studies produce. The 272 scorecard cells are identical to
2.0.0 with KI-27 to KI-30 (in the scorecard's own runs nothing else is sent, so the vehicle a test sent is always the
tracked one), and no study uses the scorecard or the page.

## KI-34: a turn lane's opening and its full width are one number

The model geometry gives a turn bay one position: where a turning vehicle leaves the through path. The engine takes
the vehicle to be clear of the through lane once its rear has passed that position, so the whole distance from the
opening to the stop line counts as storage beside the through lane. A real bay opens with a taper, in which a stopped
vehicle still stands partly in the through lane. The lane model of the reconstructed site states the two separately:
where a lane opens (its width leaves zero) and where it is full width (3.0 m, or 95% of its width at the stop line
where it is narrower). On the site the westbound right lane opens 41 m before its stop line and is full width for the
last 16 m; the eastbound left bay 33 m and 12 m; the westbound left bay 44 m and 34 m.

**Corrected in 3.0.0** (in development), as a switch of its own (`leaderOf`, `src/simulation/routing.ts`): a vehicle
that has moved into a turn lane keeps counting as a vehicle ahead for through traffic until its rear has passed the
point where the lane is full width (`SWITCH[...].full`), not the point where it opens (`at`). A vehicle bound for a
bay already lines up behind the last vehicle in it, so a full bay now queues back through its taper, where each
vehicle holds the through lane, and then in the through lane. A geometry set that does not state the full-width point
(the model set) takes it to be the opening, and the rule changes nothing: `tests/unit/taper-rule.test.ts` shows the
state bit-identical with the rule on and off when the two points coincide, and the through vehicle held behind a
vehicle standing in the taper and not behind one standing beyond the full-width point. The criterion
(`tests/safety/model-checks.test.ts`, on a bay given a 10 m taper whatever the geometry) fails on 1.0.0 and 2.0.0 and
passes on 3.0.0.

Not covered: the eastbound right and the northbound left, which the engine carries on paths of their own from the
edge of the model and which therefore never hold through traffic at all; and the reverse case, a through queue
standing across the mouth of a taper, which holds a turning vehicle only up to the opening, as before.

Measured effect, on 3.0.0 with the rule on against the same engine and geometry with it off: the 2023 PM hour, the
placeholder plan, one hour after a 5-minute warm-up, seeds 20261212 and 71, means of the two. This is a check that the
switch does something of a plausible size, not a study, and nothing of it is published.

| Stage               | Mean delay eastbound | Westbound        | All US 78 signal traffic | Served eastbound, westbound    |
| ------------------- | -------------------- | ---------------- | ------------------------ | ------------------------------ |
| 1 (existing signal) | 23.4 to 25.0 s       | 48.1 to 54.3 s   | 37.4 to 41.6 s           | 573.5 to 571.0, 725.5 to 720.5 |
| 4 (unified signal)  | 33.3 to 34.5 s       | 216.3 to 216.6 s | 104.1 to 104.3 s         | 568.5 to 568.0, 676.5 to 672.0 |

At stage 1 the southbound and Temple Street delays also changed (60.3 to 76.6 s and 113.2 to 155.6 s). No taper
holds those approaches: the change comes through the signal's timing, and two seeds do not separate it from the
variation between runs. A comparison at the 2053 PM hour was started and not completed.

## KI-35: every train is the same train

The legacy engine has one consist (`K.train`: locomotives and cars of fixed lengths) and one speed for each direction,
so every train holds the crossing for the same time. The eight trains observed at the crossing
(`data/scenarios/train-observations.json`) run from 16 to 41 mph and from 3,809 to 8,304 ft: the time one occupies the
crossing ranges from about a minute to more than five.

**Corrected in 3.0.0** (in development), as a switch of its own (`addTrain`, `src/signals/preemption.ts`): every train
is one of the observed trains, drawn with equal weight from a seeded stream of its own (`T`), so that which train
comes does not disturb the arrivals of vehicles and is the same for the same seed. An observation is used whole: its
direction, speed and length stay together, and its id is kept on the train (`Train.obs`). A train asked for in a
direction (the page's two buttons, a scripted study event) is drawn from the observations of that direction; one asked
for without a direction takes the direction of the observation drawn, in place of the legacy alternation. When a train
comes is not changed by this: the observations carry no times, and scheduling stays a separate input. The warning time
before arrival (`K.warn`, `RAIL.unifiedWarn`) is unchanged and does not depend on the train's speed.

The reported car count is not used by the engine: only length and speed decide how long the crossing is held. What the
cars were is unknown; the scene draws a consist made up to the observed count and length
(`buildConsist`, `src/simulation/train-observations.ts`), which keeps reported cars apart from physical platforms.

Not covered: eight observations are a small sample with no dates or times, so the draw says nothing about how often
long or slow trains come; trains that stop, switch or change speed at the crossing; and a second train on the
adjacent track (the site has one track).

## KI-36: one lane on the ground, two lanes in the engine

The legacy engine gives the eastbound right and the northbound left a path of their own from the edge of the model,
and under the unified signal the Temple Street right turn too. In the schematic model those were separate lanes of 54
and 80 m. On the reconstructed site the eastbound right-turn lane and the northbound left-turn lane each open 237 m
from the edge of the lane model, and Temple Street has one lane: for that distance the two paths are the same lane,
and their vehicles drove through each other. Two arrival streams entered that one lane at the same place, so a vehicle
could enter inside another. In 30 simulated minutes of the 2023 AM hour at the existing signal (seed 20261212) the
footprint detector found 226 pairs of overlapping vehicles on 3.0.0, 189 of them an eastbound through vehicle with an
eastbound right, and 26 vehicles that entered inside another; among them the two northbound vehicles at one place at
158.05 s that the requester's review reported.

**Corrected in 3.0.1** (in development), as a switch of its own:

- The eastbound right and the northbound left enter on their through path (`EB0`, `NB`) carrying their turn, and
  leave it where their turn lane opens (`SWITCH.ER`, `SWITCH.NL`), as the other US 78 turns always have. Before the
  opening they are vehicles of the through lane: they follow and are followed, and a queue for either holds the
  other. KI-34 then applies to their tapers too.
- Under the unified signal a Temple Street right turn enters on the one Temple Street lane and leaves it where the
  proposed right-turn lane opens (`SWITCH.TR`). The proposal states neither the lane's length nor its taper. The
  length is the model's own (there the right turn has a lane for the whole modelled approach, 97.5 m to the stop
  line); the 20 m taper is an assumption of 3.0.1 (`proposed` in `data/geometry/site-geometry.json`). The scene draws
  the vehicle in the proposed lane, displaced from the existing one as the engine's joining point already was.
- The arrival streams are unchanged: the same vehicles arrive at the same times from the same draws. Arrivals of two
  streams that enter one lane wait in one line for it, the longest-waiting first (`spawnAuto`), and a vehicle keeps the
  stream it came from (`Vehicle.stream`). A vehicle added to a path by name (the page's buttons, a scorecard test) is
  placed the same way (`sharedEntry`, `src/simulation/routing.ts`).

Measured effect, the same run on 3.0.1 with this correction alone: 13 overlapping pairs in place of 226, none entered
inside another, and the eastbound mean delay rose from 34.9 s to 46.5 s, because right turns now wait in the through
queue until their lane opens. One seed; a check that the switch does what it says, not a study.

Not covered: the length of the proposed Temple Street right-turn lane is an assumption until the proposal states
one.

## KI-37: vehicles of different paths do not see each other on the ground

The engine is one-dimensional. A vehicle is a distance along a path and sees the vehicle ahead on that path, and a
vehicle of another path only where a rule names both paths. Nothing told it where anyone was on the ground. On the
site geometry that left, after KI-36:

- a vehicle in the taper of a turn lane driving through the corner of a through vehicle standing beside the taper
  (KI-34 covers only the other direction);
- a turning vehicle and the vehicles of the lane it joins or crosses kept apart only by the signal phases and by gap
  rules whose distances are the model's (a westbound left and an eastbound through vehicle released by the same green
  met in the middle of the intersection, which is 24.5 m long on the site and was 14.5 m in the model);
- a vehicle entering a junction while one of another phase was still clearing it;
- the body of a long vehicle on a turn sweeping through vehicles standing at the stop lines beside it;
- the vehicle ahead on a vehicle's own path chosen by its front, so that a car in a bay hid a longer vehicle beyond
  it whose rear was nearer, and the vehicle behind stopped inside that one.

**Corrected in 3.0.1** (in development), as a switch of its own (`src/simulation/ground.ts`):

- The engine reads the line of every path on the ground (`data/geometry/site-ground.json`, generated from the same
  paths the scene draws) and lays each vehicle's body on it (`src/simulation/bodies.ts`,
  `data/traffic/vehicle-bodies.json`): a rigid vehicle as the chord of its line through two axle points, a tractor
  and semitrailer as two bodies, the trailer pulled by its kingpin.
- Every vehicle looks along its own route, its body laid at each half metre it would come to, for the first place
  where it would touch the body of a vehicle of another path or the space a moving one needs to stop in at the
  hardest braking the model allows. A body met heading the same way is followed, at its speed along this line;
  anything else is not entered: the vehicle slows so as to stop short of it. This is car following with the leader
  found on the ground, and it feeds every rule that asks for room ahead (the room beyond the track, beyond Temple
  Street, beyond US 78).
- A vehicle that has crossed its stop line into a junction holds its whole way through it, until its rear has left,
  against every vehicle not committed before it. A vehicle at its stop line does not enter while anything stands in,
  or is committed to pass through, the way it would take as far as its rear leaving the junction; it waits at the
  line. Northbound, the bar before the track is 1.5 m beyond the US 78 intersection, so for a vehicle heading north
  out of US 78 the junction ends where its rear is clear of the track.
- A vehicle held at its stop line this way is not waited for by a driver judging a gap (`heldBack`,
  `src/simulation/conflicts.ts`); otherwise the two wait for each other.
- The vehicle ahead on a vehicle's own path is the one whose rear is nearest (`leaderOf`).
- The side-by-side scenario (`K.abreast`) keeps its rule for who may use the flare; the two files are then kept
  apart on the ground like vehicles of two paths, so two vehicles stand abreast only where both bodies fit with the
  side clearance.

Side clearances are assumptions (`occupancy` in `data/geometry/site-geometry.json`): 0.3 m in all from a moving
vehicle or from the way one will take, 0.05 m from a standing one.

Who goes first is not decided by this rule. The signals and the gap rules decide that as before; this keeps whoever
goes out of whoever is in the way. A model geometry has no ground, and there the switch does nothing.

**What it cannot do.** The engine does not steer. Every vehicle stays on the one line of its path, which is the same
for a motorcycle and a tractor-trailer, so a vehicle too long for a turn sweeps wherever that line takes it: it
cannot take the wider line a driver would. A trailer is pulled by its kingpin and tracks inside its tractor (the same
placement the scene draws, `src/site/actors/articulation.ts`); the rear axle of a rigid vehicle is kept on the line.
Where a long vehicle's body on its line meets a place another vehicle stands at its own stop line, the long vehicle
waits at its stop line until that place is free. `node scripts/site/swept-path-audit.ts` lists those places: a bus
turning right from northbound Sweetwater against the westbound left-turn stop line; a tractor-trailer turning left
from eastbound US 78 against the southbound stop bar, left from westbound US 78 or from northbound Sweetwater against
the opposite left-turn stop line, left from southbound Sweetwater against the westbound left-turn stop line, and left
into Temple Street against the Temple Street stop line; under the unified signal a bus or a tractor-trailer turning
right out of Temple Street against the proposed southbound stop line. It also lists where a body passes over a
located object of the site: the tractor-trailer turning right from northbound Sweetwater passes over the pole on the
south-east corner, and under the unified signal the one turning right out of Temple Street over the pole on the
north-east corner there; turning right from westbound US 78 it folds through about 70 degrees and its outline passes
0.2 m from the gate mast south-east of the crossing. Those waits and sweeps are an outcome of one line per path on
this geometry. They are not a finding about the intersection, and they cost delay: with tractor-trailers held this
way the eastbound mean delay of the 2023 AM run at the existing signal is 166 s, against 35 s on 3.0.0.

## KI-38: synthetic traffic leaves five movements out

The two synthetic settings, Light and Heavy, are the legacy engine's stress tests
(`data/traffic/synthetic-streams.json`, `data/traffic/demand-mix.json`). Their southbound stream goes straight
through US 78 and nowhere else, their northbound stream likewise, and a Temple Street left turn always goes through.
So under synthetic traffic no vehicle ever turns left or right from southbound Sweetwater at US 78 (`SL`, `SR`),
left from it into Temple Street (`TW`), right from northbound Sweetwater at US 78 (`NR`) or right from it into Temple
Street (`TE`): five of the sixteen movements. The documented demand is a different matter and is not changed: the
GDOT design hours give the southbound left onto US 78 20 vehicles an hour in the 2023 AM hour and none in the 2023 PM
hour, and the simulation sends exactly that (`data/traffic/gdot-design-hour-volumes.json`, position 10 of each
profile; every PM profile to 2053 has 0, every AM profile 20 to 30).

| Profile         | Southbound left onto US 78, as the data has it                     |
| --------------- | ------------------------------------------------------------------ |
| 2023 AM         | 20 vehicles an hour (GDOT design hour, kept exactly)               |
| 2023 PM         | 0 (GDOT design hour, kept exactly: the movement does not occur)    |
| Synthetic Light | 0 before 3.0.1; about 14 an hour in 3.0.1, an assumed share of 10% |
| Synthetic Heavy | 0 before 3.0.1; about 55 an hour in 3.0.1, the same assumed share  |

**Corrected in 3.0.1** (in development), as a switch of its own (`spawnAuto`, `src/simulation/demand.ts`): each
synthetic arrival takes one more draw, from a stream of its own (`M`), and by assumed shares
(`data/traffic/synthetic-movements.json`) may take one of the turns the legacy streams never make: southbound 15%
right and 10% left at US 78 and 5% left into Temple Street; northbound 20% right at US 78 and 10% right into Temple
Street; 20% of the turns from US 78 onto northbound Sweetwater go on into Temple Street; of Temple Street lefts 20%
turn right and 15% left at US 78. The arrival times, headways, vehicle types and legacy turns are the legacy
streams' own, draw for draw. A plan that prohibits southbound lefts now applies to synthetic traffic as it does to
the documented demand. Every share is an assumption made so that the movement occurs at all: none is a count, and
synthetic traffic is not the traffic of this intersection. 1.0.0, 2.0.0 and 3.0.0 keep the legacy streams exactly.

Not covered: the synthetic streams still carry no trucks (cars, 5 to 6% buses, 6% motorcycles southbound), as in the
legacy engine.

## KI-39: demand is not accounted for by movement

The engine counts vehicles served by approach and arrivals waiting at the edge. It keeps no account by movement, so
nothing says how many vehicles asked for, say, the southbound left and what became of each. And an arrival that a
prohibited-lefts plan refuses is drawn and then dropped with no count kept (KI-05): it is in neither the served nor
the unserved figures.

**Corrected in 3.0.1** (in development), as a switch of its own (`src/simulation/movements.ts`): every arrival is
given its route, the movements it will make, when it is generated, and is counted for each of them as requested; and
then as restricted (refused by a configured prohibition), waiting at the edge of the model, admitted, diverted (a
Temple Street left that gave up at the stop sign and turned right), completed or in progress, so that for every
movement requested = restricted + waiting + admitted and admitted = completed + diverted + in progress, and unserved
is waiting plus in progress. A vehicle sent by hand is counted the same way. A vehicle that left the simulation with
a movement unfinished would be listed, and none is (`unaccounted`). The account only reads the simulation: no vehicle
moves differently, and a restricted arrival is still not rerouted (KI-05 stands; what changes is that it is counted).
The 3.0.1 page shows the account and sends single vehicles on any route (`src/site/movement-panel.ts`).

## KI-40: a face shows "go" for a movement the engine holds

KI-01, KI-02 and KI-24 are one defect seen in three places: the displayed indications are derived from the head
states alone, while the engine also holds movements by rules the heads do not carry (the turn lock of railroad
preemption and of a zone hold; a plan's prohibited or protected lefts). On the site engine a fourth case was found
with the same instrument: `movementPermission()` read the southbound turns' permission from the head the turn table
names (`XS`), which stays red under the unified signal, so it called the southbound right and left stopped for as long
as their real head (`TS`) was green.

Measured on 3.0.0 (the compliance observer, `src/site/compliance.ts`; 24 runs of 62 minutes: four stages, the 2023 AM
and PM hours, seeds 20261212, 71 and 72, a train every 15 minutes; 24.8 simulated hours in all), seconds during which
a face showed a green or flashing indication for a movement the engine did not allow:

| Stage | Eastbound left flashing while held (preemption) | Westbound right under a green ball while held (preemption) | Both, during a zone hold | Southbound right and left called stopped while running |
| ----- | ----------------------------------------------- | ---------------------------------------------------------- | ------------------------ | ------------------------------------------------------ |
| 1     | 5,038 s                                         | 5,038 s                                                    |                          |                                                        |
| 2     | 4,559 s                                         | 4,559 s                                                    |                          |                                                        |
| 3     | 4,177 s                                         | 4,177 s                                                    |                          |                                                        |
| 4     | 5,642 s                                         | 5,642 s                                                    | 52 s                     | 3,866 s                                                |

No vehicle turned on those indications: the engine held every one of them (0 unauthorized entries in 53,550
crossings). What a viewer saw was a flashing yellow arrow, or a green ball over the right-turn lane, with a queue
standing under it for the length of a train.

**Corrected in 3.0.1** (in development), as a switch of its own that changes no vehicle. Each step the engine writes
the movements it holds beside the head states (`S.held`, from `heldMovements()` in `src/signals/permissions.ts`), and
`displayedIndications()` shows them:

- `EBL`, the face over the eastbound left lane, shows red while the turn lock holds that turn (yellow while its
  clearance runs). `WBL`, the face over the westbound left lane, which turns away from the railroad and is never
  locked, is unchanged.
- `WBR`, the face over the westbound right-turn lane, shows red while the turn lock holds that turn. This is the
  model's way of displaying the hold. It stands for whatever a field design would use (a red right-turn face, a
  blank-out NO RIGHT TURN sign): assumed equipment, not an observed one.
- `SBL` stays red under a plan that prohibits the southbound left (`K.noSBL`, `K.noSL`), and `NLA` shows red in place
  of its flashing arrow under a plan that lets the northbound left turn only on its green arrow (`K.nlProt`).
- `movementPermission()` reads the southbound turns from the head that serves them at the stage, and calls the
  southbound left permissive on its green ball, as its flashing yellow arrow face says.

`ML` and `M`, the two faces of the earlier page, are not changed, and in every other version `EBL`, `WBL` and `WBR`
are `ML`, `ML` and `M`: 1.0.0, 2.0.0 and 3.0.0 keep the defects, and `tests/regression/known-defects.test.ts` still
demonstrates them there. `tests/unit/face-permission.test.ts` shows the switch changing no vehicle (3.0.0 with and
without it, to the bit), each discrepancy on 3.0.0, and none on 3.0.1 during preemption at every stage, during a zone
hold, and under the plans.

**Observed indication and assumed permission.** The requester reports having seen the eastbound left's face flash
yellow while a train occupied the crossing (a report, not a measurement; see
[site reconstruction](site-reconstruction.md), "The flashing yellow arrow"). No controller record is in hand. Two
readings are possible and the model keeps both, each consistent in itself on 3.0.1:

| Reading                                                             | What is displayed during preemption                                                           | What drivers are taken to do                                                                                       | Status                                                                                           |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| The turn lock (default, every stage; the unified signal's own lock) | Red on the eastbound left's face and over the westbound right-turn lane                       | Held for as long as the train is called                                                                            | An assumed controller behaviour and an assumed display. It contradicts the reported observation. |
| `K.preemptPermissive` (scenario, stages 1 to 3)                     | The flashing yellow arrow and the green ball, as reported for the eastbound left by requester | Turn after yielding when there is a gap and room beyond; with the gates down there is no room, so they are held up | The indication is the reported one; that drivers may turn on it is an assumed driver permission. |

Which reading is the default for the existing signal is the owner's decision; the default was not changed here.

Not corrected: the earlier page's signal panel has one lamp for both US 78 left faces (`ML`) and still shows it
flashing during preemption, which is right for the westbound face and wrong for the eastbound one; and the site scene
shows the corrected faces only once its heads read `EBL`, `WBL` and `WBR` (the table of faces is in
[the compliance note](site-3.0.1-compliance.md)).

## KI-41: a vehicle that must yield does not yield to traffic that is physically in the way

The engine's gap rules (`src/simulation/conflicts.ts`, `templeBlocked` in `src/simulation/behavior.ts`) read a
conflicting vehicle's present speed and one path, and its interlocks read the junction outline. Four consequences,
each reproduced before it was corrected (`tests/unit/yield-rules.test.ts`):

- **A standing vehicle is taken to be going nowhere.** A permissive left looked at opposing vehicles that were moving,
  or stopped within 10 m of the conflict point. The first vehicle of the opposing queue stands 12 to 17 m from it, so
  when US 78 turned green the left and the queue started together and met in the intersection.
- **A vehicle on a turn is on no path the rule reads.** A driver leaving Temple Street looked at the northbound path
  and did not see a vehicle still turning onto it from US 78, nor a vehicle turning into Temple Street across the
  left turn.
- **Nothing stops for a vehicle across its path.** A vehicle stopped in the middle of its turn, or a combination truck
  from Temple Street standing at the bar at the track with its trailer across the northbound lane (the turn joins the
  southbound lane 8 m before that bar), was driven through. Every vehicle was also given the same gap, 4.5 s: a
  combination truck needs more than twice that to clear the lane it crosses.
- **The junction outline is taken for the conflict area.** On the site the northbound bar before the track is 1.5 m
  past the US 78 intersection, so a northbound car waiting there for the gates stands with its rear 3 m inside the
  junction outline, and 5 m past the last lane that crosses its path. The engine took it to be crossing US 78 for as
  long as it stood there: US 78's heads would not turn green, US 78 traffic held at its stop line on a green, and a
  southbound left took it for oncoming traffic and never turned, track-clearance green included. The vehicle behind
  that left then stood on the track.

Measured on 3.0.0 (the 24 runs described under KI-40), by the observer's footprint check (discs of each vehicle's
width along its path, bumper to bumper; an overlap of more than 5 cm between vehicles on movements that cross or
merge inside a junction): **102 overlaps in 24.8 simulated hours**. 71 were a permissive US 78 left with opposing
through traffic; 25 involved a vehicle leaving Temple Street under stop control; the other six were a left into
Temple Street, a right on red, and lefts and rights at US 78 under the unified signal. The fourth consequence does
not show as an overlap: in the unit test, on 3.0.0, the left never
turns and US 78 never gets its green back for as long as a car stands at the northbound bar. In a run it ended with a
train: 3.0.0 with KI-42 alone, the 2023 AM hour, seed 71. A train was called at 1,470 s while Sweetwater had its green.
A southbound left had been at the stop bar for 529 s, finding no gap, with a car behind it on the track. A northbound
car that had entered on yellow stopped at its bar 6 s into the 8 s track-clearance green and counted as oncoming, so
the left did not move; US 78 then stayed red for the car's rear in the outline; the train arrived at 1,498 s with the
second car still on the track, which stops the run.

**Corrected in 3.0.1** (in development), as a switch of its own:

- A vehicle is in the way if it could reach the conflict point within the gap, accelerating as hard as its type can
  from its present speed (`reach`), or if any part of it is still on the point. This is added to each gap rule
  (`oppBusy`, `sbOncoming`, `nbOncoming`, `nbNearTemple`) and to the Temple Street stop control (`templeInTheWay`).
- Northbound traffic north of US 78 includes the eastbound left and the westbound right once they are past their
  stop lines (`northboundInTheWay`). A turn in progress into the lane a vehicle wants to join counts (the northbound
  right for the southbound left and the reverse; a turn into Temple Street for the left out of it).
- The gap a turning vehicle needs is the driver's gap or the time its own vehicle takes to clear what it crosses,
  whichever is longer (`gapNeeded`, `toClear`). For a car that is the gap the rules always used. The southbound left
  at US 78 keeps the driver's gap whatever the vehicle: it has no protected interval to fall back on, and a truck
  made to find its own clearing time in northbound traffic waited at the bar at the track for good (seen in one run
  and taken out).
- Nobody drives into a vehicle that is across its path (`acrossAhead`): at every point where two paths cross, a
  vehicle that can still stop holds short of a vehicle whose body is on the crossing, whatever the signal shows and
  whoever had the right of way. A vehicle too long to hold there clear of the track holds at the bar before the
  track. The crossings are data: `crossings` in `data/geometry/site-geometry.json` (version 1.2.0), generated from
  the paths. Each gives the distance along both paths and how far short of the crossing a vehicle on each stands
  clear of the other, which is 1.55 m where the paths are square to each other and up to 4.65 m where a turn sweeps
  along the lane it crosses (measured on the paths for the widest vehicle type on both, 0.2 m between them; a
  first version that held 2.3 m short everywhere left two combination trucks 7 cm into each other). The model
  geometry states no crossings, and the rule does nothing there.
- A Sweetwater vehicle that has passed every crossing of its path inside the US 78 intersection is in nobody's way,
  wherever it then stands: US 78's heads wait for Sweetwater traffic still short of its last crossing
  (`sweetwaterInTheWay`, in place of the outline in `updateHeads`), US 78 traffic holds only for such traffic
  (`stillCrossing`), and a northbound vehicle past the point where the southbound left crosses its path is no longer
  oncoming for it. This is the one place where 3.0.1 allows what the legacy rules refused.
- Under stop control a vehicle too long to stand between the northbound lane and the bar at the track (a combination
  truck; a bus and a single-unit truck fit) starts the left out of Temple Street only when it will not have to stop
  at that bar: the southbound signal green, no train called, nothing standing ahead as far as the far side of US 78.
  Otherwise it waits, and after a minute turns right, as any blocked driver there does in this model (logged).

Measured on 3.0.1 (the acceptance suite, `tests/site/signal-compliance.test.ts`: the four stages, the 2023 AM and PM
hours, the same three seeds, 20 minutes after a 2-minute warm-up, a train every 10 minutes; 24 runs, 8.8 simulated
hours): **no overlap**, in 16,849 crossings, and none in the scenario and unified-zone runs of the same suite. What it
costs, on one seed (71; 62 minutes, a train every 15 minutes; mean delay per vehicle; KI-41 alone added to 3.0.0):
at stage 1 in the PM hour Temple Street goes from 98 to 140 s, its drivers no longer pulling out in front of traffic
that is 4 to 6 s away, and the other approaches move by 7 s or less except southbound (139 to 111 s); in the AM
hour, where US 78 had stayed red through a whole train on 3.0.0 (207 s) behind a vehicle standing at the northbound bar, eastbound goes from 274 to 103 s. At stage 4 in the AM hour westbound goes from 39 to 59 s and Temple Street from 131 to 148 s, and
vehicles stopped on the track fall from 14 to 8. One seed does not separate these from the variation between runs.

It also exposes more of what the site's geometry does at the existing signal: a left that waits for a real gap
stands longer at the US 78 stop bar, where one car fits between it and the track, so the vehicle behind it stands on
the track longer. In one of the 24 sixty-minute runs made on an earlier state of this correction (stage 3, 2023 AM,
seed 72) a train met a single-unit truck that had followed a left over the track on the green and then stopped for
the yellow at the stop bar with its rear on the track. The truck's stop for that yellow is the engine's ordinary
rule and is not changed here.

Not covered: merges where the vehicle joining is not required to yield (the lane a turn joins is checked by the
turning vehicle, as before); and the engine's clamp, which brings a vehicle to rest in one step when its limit closes
in front of it (60 times in the 24 runs on 3.0.0, almost all permissive US 78 lefts arriving at their stop line as
the gap closed): physically impossible, rare, and not a signal matter.

## KI-42: a driver keeping Temple Street clear stops past the painted bar

North of Temple Street the southbound lane is boxed: a transverse bar north of the street (`K.tLine`, read from the
orthoimage), a solid line on each side, and the bar at the track. At stages 1 to 3 the engine has a southbound
driver leave the mouth of Temple Street clear, or wave a waiting driver out, by stopping at the point where a left
into Temple Street begins (`G.twWaitPoint`), which on the site is 2.6 m past the first bar. The engine's stop lines
all lie on their painted bars (`node scripts/site/compliance-audit.ts --lines`: 0.00 m at every bar); this was the
one place where vehicles stood over a bar.

Measured at stage 1 over 62 minutes of the 2023 AM hour and of the 2023 PM hour (seed 71, no trains), vehicles not
turning into Temple Street that stood first in line there: on 3.0.0, 45 and 47, every one 2.6 m past the bar. On
3.0.1, 25 and 40 stood at the bar, and 27 and 6 stood 2.6 m past it, having passed the bar before the reason to stop
arose.

**Corrected in 3.0.1** (in development), as a switch of its own (`limitFor`, `src/simulation/behavior.ts`): a driver
not turning into Temple Street stops for those reasons at the bar. A driver turning left there still pulls up to the
turn, and one already past the bar when the reason arises stops where the rule always stopped it.
`tests/unit/yield-rules.test.ts` shows all three.

## KI-43: the unified signal as proposed does not keep its own operating principle

The proposal's operating principle (the request's section 7): from the bar north of Temple Street to the far side of
US 78, the railroad crossing included, is one intersection with no intended storage; a vehicle let in has a receiving
path to complete its movement; and the southbound head at US 78 and the northbound head at Temple Street are paired
repeaters of the two entry signals, not controls of their own. KI-21 records that the arrangement as drawn does not
keep the zone clear on the model geometry. On the reconstructed site, with every crossing observed
(`src/site/compliance.ts`), the simulation of the proposal shows the following. None of it is corrected: the engine
does what the arrangement says, and the arrangement does not keep the principle. The criteria are written out in
`tests/site/unified-zone.test.ts` and marked `it.fails`; the figures are in
[the compliance note](site-3.0.1-compliance.md).

- **A paired repeater shows red to vehicles the signal has let in.** A repeater copies its entry signal. A vehicle
  that entered by another signal passes it red every time: every left out of Temple Street passes the southbound head
  at US 78 while it is red (the Temple Street phase and the southbound phase conflict), and every left and right from
  US 78 passes the northbound head at Temple Street while it is red. So does a vehicle still in the zone when its own
  entry signal ends. In the simulation the repeater locations are not stop lines and no vehicle stops for one, which
  is what the principle requires of drivers; a driver who obeyed the red would stop inside the zone. Either the
  repeaters have to show something else to those vehicles, which is a change to the proposed design, or drivers have
  to be taken to disregard a red signal ahead of them. That is a decision about the proposal, not about the model.
- **Vehicles stand in the zone waiting to turn left** (KI-21): the southbound left at US 78, at the southbound
  repeater location, with the queue behind it back over the track; and the southbound left into Temple Street. Under
  the plans that prohibit those lefts (whose arrivals then leave the demand, KI-05) or split Sweetwater's two
  directions, none does.
- **A stalled vehicle is stored in the zone, with the vehicles behind it,** and after a stall north of the track a
  vehicle then stops at the southbound repeater location because US 78, which runs while a stalled vehicle keeps
  clear of it, is still green: the one case found of a stop there for a signal. Behind a vehicle stalled between the
  track and US 78, vehicles stand on the track.

## KI-44: the crossing gates ran on real time, and the engine reopened the crossing under lowered arms

Simulation 3.0.0 had three unconnected timings for the crossing gates. The engine's `gateOn()`
(`src/signals/crossing.ts`) closes the crossing to road vehicles 3 s after a train is called (12 s under the unified
signal). `gateArmTarget()` (`src/signals/display.ts`) flipped the drawn arms' target 2 s later (KI-22). The site
scene (`src/site/actors/equipment.ts`) then moved the arms toward that target at one ninth of their travel per second
of real time, capped at a quarter of a second per frame, from the frame times `src/site/viewer.ts` gave it. So the
arms' position depended on the playback speed and the frame rate, kept moving while the simulation was paused, and
at 12x a train reached the crossing with the arms half way down. Measured on the 3.0.0 page (stage 1, an eastbound
train, headless Chromium drawing 3 to 4 frames a second): at 1x the arms were down 8.7 simulated seconds after the
call, at 4x 19.6 s after it, and at 12x they were 53 % down when the train arrived, 28 s after it
([the crossing in 3.0.1](site-3.0.1-crossing.md) has the table, and what the same rule gives at 60 frames a second).

**Corrected in 3.0.1 (in development), the picture.** One function of the simulation state gives the whole sequence
(`crossingSequence(S)`, `src/signals/crossing-sequence.ts`): its phase, whether the flashers run and which is lit,
and where the arms are from 0 (up) to 1 (down). It is derived from `S.pre`, `S.preEndT`, `S.trains`, `S.stage` and
the times of `data/timing/railroad.json`, holds no state and reads no clock. The site scene draws exactly that
(`GateView` in `src/site/actors/types.ts`, filled by `src/site/live.ts`): the arms are put where the sequence has them
at the engine's time, with no easing. Pausing therefore freezes them, a restart puts them up, and 1x, 4x and 12x
show the same arm position at the same simulated time. This applies to the page of 3.0.0 as well as 3.0.1: it is
what the page draws, not a rule of the engine. The trains were already drawn by simulated time alone.

What `gateOn()` means was settled first. The legacy engine calls it "gates down", but uses it for one thing: from
that moment a vehicle that can still stop does not pass the gate line. At stages 1 to 3 it comes 3 s after the call,
when no gate can be down (the flashers must run at least 3 s before an arm moves), and under the unified signal the
engine lets vehicles between Temple Street and the track go on until then. Drawn as "arms down at `gateOn()`", the
arms would come down in under 3 s at stages 1 to 3, and vehicles would drive under moving arms at stage 4. The
sequence therefore takes `gateOn()` for what the engine uses it as: the crossing closes to road vehicles, which is
the moment the arms **start** down. The flashers start `lightsLead` (3 s) before, the arms take `gateDescent` (12 s)
to come down, and are down 13 s (stages 1 to 3) or 10 s (unified signal) before the train arrives. No engine rule
changed for this: on 3.0.0, in the 64 train passages of the runs below, no vehicle's front passed a gate line later
than 0.95 s after `gateOn()`, when an arm that takes 12 s has moved 8 % of its travel.

**Corrected in 3.0.1, the engine (the switch `KI-44`).** The legacy engine reopens the crossing the moment
preemption is released, 3 s after the last car has cleared: a driver standing at the gate line starts at once. With
arms that need `gateRise` (8 s) to go up, vehicles drove under arms that had barely moved. In 3.0.1 `gateOn()` stays
true until the arms are up, and a train called while they are still going up closes the crossing again at once (the
arms turn back from where they are; the flashers never stopped). Sustained runs at the 2023 PM hour, the eight
observed trains in turn, seeds 11 and 23 (`tests/site/crossing-gates.test.ts`; fronts passing a gate line with the
arms more than a quarter down, of all vehicles that passed one):

| Stage | 3.0.0                                              | 3.0.1                                        |
| ----- | -------------------------------------------------- | -------------------------------------------- |
| 1     | 13 of 579, the lowest arm 74 % down                | 0 of 518; the lowest arm at a front 9 % down |
| 2     | 15 of 579, 75 % down                               | 0 of 538; 6 % down                           |
| 3     | 13 of 568, 74 % down                               | 0 of 541; 15 % down                          |
| 4     | 0 of 613; one truck under an arm 17 % down, rising | 0 of 620; the same truck, 17 % down          |

On 3.0.0 every one of those passed while the arms were going up, the earliest 2.0 s after the release. On 3.0.1 what
still passes with the arms not up does so in the first 1.9 s of the descent (a driver too close to the stop line to
stop when the crossing closes), and the lowest an arm came over a vehicle's body was 19 % down, over a car. At stage
4 nobody stands at the gates when they go up (the unified signal holds southbound traffic north of Temple Street),
so the correction changes little there; the one vehicle in the table turned in from US 78 6.6 s after the release,
a movement the engine holds during preemption and not during the rise.

It changes simulated results on 3.0.1 only (1.0.0, 2.0.0 and 3.0.0 keep the legacy rule; `tests/regression` is
unchanged): vehicles at the gates start up to 8 s later after every train. One hour at 2023 PM with a train every
12 minutes, 3.0.0 to 3.0.1, same seeds:

| Stage | Seeds                  | What moved                                                                                                                        |
| ----- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1     | 11, 23, 101 to 106 (8) | Northbound mean delay 96.4 to 103.8 s, higher in 7 of the 8 seeds (mean difference 7.4 s, standard deviation 8.1 s)               |
| 1     | the same               | Southbound mean delay higher in 7 of the 8 (by 1 to 42 s), lower by 126 s in the eighth: mean 220.6 to 224.8 s                    |
| 1     | the same               | All traffic 192.3 to 189.9 s (higher in 4 of 8); served 1735 to 1740 a run; vehicles stopped on the tracks 5 in both sets of runs |
| 3     | 11, 23                 | All traffic 263.6 to 227.0 s and 234.4 to 252.8 s; stopped on the tracks 0 and 1 to 0 and 2                                       |
| 4     | 11, 23                 | All traffic 298.4 to 298.5 s and 330.8 to 330.8 s, the same 1668 and 1639 served                                                  |

At the existing signal the approaches that cross the track wait a little longer after each train (the northbound
figure is consistent across seeds; the southbound one is not separated from the variation between runs), and the
whole-intersection figures move both ways by amounts of the size of the difference between seeds. Stage 3 has two
seeds only: they show a change, not its direction. Under the unified signal nothing stands at the gates when they
go up, and the hour is unchanged to a tenth of a second.

Not covered, and stated: every time of the sequence is an assumption until the railroad's or the signal agency's
records are available (KI-08). The quarter-of-travel criterion is not a clearance for a 4.1 m trailer, which an arm
would reach from about a tenth of its travel: a long vehicle that cannot stop when the crossing closes is under the
arm as it comes down, as on a real crossing; none was in these runs. The turns from US 78 toward the crossing at stage 4 were not held during the rise when this was written; they are now (`turnLocked` in `src/signals/permissions.ts`, under this issue's switch: a left released with the preemption crossed its stop line 6.9 s later, before the arms were up; `tests/unit/face-permission.test.ts`). The 3 s between the last car clearing and the release is a literal of the
legacy engine (`updatePreempt`). A train is not accepted while another is being served (`addTrain`), which on this
single track is right; a second track is not modelled (KI-35). Trains keep one speed.

## KI-45: drawn vehicles were wider and taller than the simulated vehicles

The site scene scaled each vehicle model evenly so that its length was the simulated length, and its width and
height were whatever the model's proportions gave. The tractor and trailer was drawn 3.66 m wide and 4.69 m tall for
a simulated 2.6 m wide vehicle; the delivery van standing for the 9.1 m single-unit truck 3.75 m wide and 3.90 m
tall for 2.5 m; the other half of the single-unit trucks was an articulated off-road dump truck, 3.15 m wide; the
hatchback 0.28 m too wide; the pickup 0.08 m too narrow. Spacing and footprint checks use the simulated length and
width, so a drawn truck overlapped a lane it was not simulated to be in. An articulated vehicle was placed as one
rigid body by the middle of its 22.4 m, so in a turn the tractor stood metres off its path.

**Corrected in 3.0.1 (in development).** Display only: no simulated result changes, and it applies to the page of
3.0.0 as well. Each model is made to fit the simulated footprint once, when it is loaded
(`src/site/actors/fit.ts`, `template.ts`): its body is scaled to the simulated width and by the same factor in
height; its length is made the simulated length, with named stretches (a cab, a wheel arch) kept in proportion and
the rest taking up the difference; wheels are moved with the body and stay round. Mirrors that stand out beyond a
truck's or a bus's body are folded in to a stub 5 cm wide, so nothing is drawn further than 5 cm outside the
simulated width. `fleetTable()` (`src/site/actors/fleet.ts`, and `sweetwaterSite.debug.fleetTable()` on the page) says
what each model takes:

| Type (simulated)        | Model               | Across and up | Along                                 | Drawn height | What that does to it                                           |
| ----------------------- | ------------------- | ------------- | ------------------------------------- | ------------ | -------------------------------------------------------------- |
| car (4.6 × 2.0 m)       | sedan               | × 0.95        | × 0.94                                | 1.38 m       | within 2 % of its own proportions                              |
| car                     | SUV                 | × 0.93        | × 0.99                                | 1.59 m       | 6 % longer for its width                                       |
| car                     | pickup              | × 0.90        | × 0.87                                | 1.64 m       | 4 % shorter for its width                                      |
| car                     | hatchback           | × 0.99        | wheel arches × 0.99, the rest × 1.22  | 1.44 m       | a 4.1 m car drawn 4.6 m long: doors and overhangs 24 % longer  |
| motorcycle (2.2 × 0.9)  | cruiser             | × 1.00 across | × 0.91, and up                        | 1.18 m       | side view kept; handlebars 10 % wide for it                    |
| bus (12 × 2.5 m)        | city bus            | × 0.96        | × 0.97                                | 2.98 m       | its own proportions; mirrors folded                            |
| bus                     | school bus          | × 1.00        | axles × 1.00, the rest × 1.09         | 3.10 m       | an 11.2 m bus drawn 12 m long                                  |
| single unit (9.1 × 2.5) | delivery van        | × 1.23        | cab and rear arch × 1.23, load × 1.92 | 3.14 m       | a 6 m van enlarged, its load space 56 % longer; mirrors folded |
| semi (22.4 × 2.6 m)     | tractor and trailer | × 0.98        | tractor × 0.98, trailer × 1.21        | 4.10 m       | the 13.7 m trailer lengthened to 16.5 m; mirrors folded        |

There is still no model of a box truck: the single-unit truck is a lengthened van, and the table says so. The
articulated dump truck is no longer drawn: it is not a road truck, and it steers by bending in the middle, which no
rigid footprint contains.

The tractor and trailer is two bodies. `articulationOf('semi')` gives them as the scene draws them, by distance
behind the front bumper: tractor 0 to 8.73 m, trailer 5.92 to 22.4 m, kingpin at 7.41 m, trailer axles at 19.11 m,
each 2.6 m wide. `articulatedBodies()` (`src/site/actors/articulation.ts`) places them on a line as a function of
the front bumper's distance along it alone: the tractor's axles on the line, the trailer pulled by its kingpin with
axles that do not slide sideways, so that it tracks inside in a turn (its axles 3.6 m inside the line through a
quarter turn of 18 m radius, 2.4 m on 30 m). A view that gives
a vehicle's `bodies` (`VehicleView`) has it drawn as them, each body in its rectangle. A view that gives only the one
pose gets the earlier picture: the model placed whole, its trailer following its kingpin from frame to frame, which
is right only on a straight. Giving the bodies is the business of whoever builds the view from the engine's paths
(`src/site/live.ts`).

`tests/unit/site-fleet-fit.test.ts` prepares every model as the page does and measures one instance vertex by
vertex: length within 1 cm of the simulated length, each side of the body within 2.5 cm of the footprint's side and
never beyond it, mirror stubs no more than 5 cm out, wheels round and on the ground, heights no more than 1.9 m
(car), 1.4 m (motorcycle), 3.4 m (bus), 3.6 m (single unit) and 4.15 m (tractor and trailer); the two bodies of the
tractor and trailer drawn through a turn stay within their rectangles. `tests/browser/site-vehicles.spec.ts` reads
the drawn sizes back from the running page.

Drawn so along the engine's own path for the westbound right turn onto Sweetwater Road, the combination folds
through 68 degrees and its trailer sweeps over the corner between US 78 and the track, where a gate mast stands: the
line of that path is one a car follows. That is a finding about the path and about what the engine lets a 22.4 m
vehicle do there, shown by the drawing, not something the drawing can put right.

Not covered: the models remain generic proxies of other vehicles' proportions, and what the fit does to each is in
the table. Lamps and indicators of a bent tractor and trailer are placed for the straight vehicle. The simulation
itself moves every vehicle as one length along one path: that a long vehicle sweeps a wider path in a turn is drawn
(given the bodies) and can be checked by a footprint detector, but it is not a rule of the engine.

## KI-46: the existing signal was drawn on mast arms

The equipment of the site scene (`src/site/actors/placements.ts`) drew the existing traffic signal at US 78 and
Sweetwater Road on mast arms. The equipment file (`data/site/equipment.json` 1.0.0) recorded the support as unresolved,
which was true of the public sources: no wire or arm gives a lidar return or a recognisable shadow. The rule then
assumed an arm from the nearest pole for each approach. As placed on the base commit of 3.0.1 that was four arms of
18.2, 11.9, 19.1 and 13.4 m, two of them from a pole whose recorded height is 7.3 m, with every head on a hanger at one
fixed height. No cantilever of that length stands there, and the requester reports from local observation that the
signal is wire-hung between roadside poles.

**Corrected in the 3.0.1 scene.** A drawing correction: no engine rule changes, there is no switch, and no simulated
result of any version can change.

- The file (2.0.0) records the support type as span wire, basis `reported`, source `requester-site-observation`.
- It records the arrangement drawn (`installations`), which is **estimated**, not reported and not measured: two wires
  on the diagonals of the intersection, between the three poles the public sources show (north-west and north-east by
  their shadows, south-east in the lidar) and one pole added on the south-west corner, where no source shows one. This
  is the simplest arrangement of wires between roadside poles that passes over both groups of objects the lidar shows
  hanging above the pavement (0.3 m and 0.0 m from the two wires). A box span or another pair of poles cannot be
  excluded.
- Each head hangs from a messenger wire that sags 5 % of its span, over the continuation of the lane it controls, with
  its lowest part at least 5.2 m above the lidar ground under it; a tether wire runs below. Sag, clearance and tether
  are assumptions recorded in the file (`spanWire`). The two poles located by their shadows are recorded as 7.3 and
  7.1 m tall (within 15 %), too low to carry such a wire: they are drawn 8.9 and 9.4 m tall and their placements say so.
  That conflict is unresolved.

`tests/unit/site-signals.test.ts` holds the placements to this (support type, every head on its wire, facing,
clearance, distance from the railroad's equipment), `tests/site/signal-infrastructure.test.ts` states the acceptance
criterion "existing signal support type: span wire", and `tests/browser/site-signals.spec.ts` checks the scene the
page builds. What is established, reported and assumed is set out in
[the signal equipment of the 3.0.1 scene](site-3.0.1-signals.md).

## KI-47: the proposed Temple Street signal was misplaced and incomplete

At stage 4 the scene drew the proposed unified signal's Temple Street equipment as two mast arms placed by extending a
lane's centre line to the far side of the Temple Street junction outline and 2 m beyond it. For the southbound entry
control that outline ends at the stop line, so its one head hung 2.0 m beyond the stop line and 5.75 m up: a driver
stopped at the line would have had to look 66 degrees up to see it. The northbound repeater at Temple Street was not
drawn at all. The scene decided that stage 4 was on by finding Temple Street indications in the view, not from the
stage, and the stop bars inside the unified intersection stayed painted at stage 4.

**Corrected in the 3.0.1 scene.** A drawing correction: no engine rule changes, there is no switch, and no simulated
result of any version can change.

- The proposed equipment is one span of wire across Sweetwater Road south of Temple Street, between two proposed
  poles, carrying the southbound entry control (two faces, 14.3 and 15.6 m beyond the stop line north of Temple
  Street), the northbound repeater and the two Temple Street faces (15.3 and 18.7 m beyond that stop line). Its
  positions are **conceptual design assumptions**, recorded as such in the equipment file (condition `proposed`, basis
  `assumed`) and said to be on the page. No design of this signal exists in the sources.
- Which head shows which face is one table for every stage (`SIGNAL_HEADS`). A repeater has the same key of
  `displayedIndications` as the entry control it repeats, so a pair cannot show different indications; the southbound
  faces at US 78 are the southbound repeater at stage 4 and the southbound control at stages 1 to 3.
- What stands follows the view's plan stage (`src/site/stage.ts`): at stage 4 the proposed signal, no Temple Street
  stop sign, and no stop bar inside the unified intersection (the southbound bars at the track and at US 78, the
  northbound bar before the track). The Temple Street bar stays, as that approach's signal stop line: the engine stops
  Temple Street traffic at the same line at every stage. Pressing a stage button changes the scene without a reload.

Not covered: the engine still holds vehicles before the track when the gates are down at stage 4, at the place where
the bar at the track is no longer drawn; whether a stop line is required ahead of the gates under the proposal is a
design question for the owner and the railroad. The stop sign drawn at stages 1 to 3 is not visible in the public
imagery; its position is estimated and the page says so.

## KI-48: a turning tractor-trailer's trailer on the tracks was not seen

The train-arrival check (`onTracks`, `src/signals/preemption.ts`) and the count of vehicles stopped on the tracks read
the southbound and northbound paths only. A vehicle moves onto its turning path at the US 78 stop line (the southbound
right and left) or where it turns into Temple Street; a 22.4 m tractor-trailer that has done so still has its trailer
across the tracks for a few seconds, and was on none of the paths read. Reproduced on 3.0.0
(`tests/unit/state-transitions.test.ts`): a lone southbound semi turning right at stage 2 has its trailer on the tracks
for more than a second after leaving the southbound path, unseen; stalled there, a train passes through it without
stopping the run.

**Corrected in 3.0.1** (switch KI-48): a vehicle is on the tracks if any part of it is, on whatever path it now is
(`onTrackZone`, `src/simulation/occupancy.ts`: the part of the vehicle still on Sweetwater Road, behind the point where its turn left it, `onSweetwater`). The
stalled semi stops the run as a train strike, and a turning vehicle standing with its rear on the tracks is counted as
stopped on the tracks. The detection loops and the unified signal's zone already read the turning paths.

## KI-49: a timing plan chosen with vehicles on the road

The page applies a timing plan the moment it is chosen (`applyPlan`, `src/ui/controls.ts`), but a plan's movement
prohibitions act on demand: a lefts-prohibited plan removes new southbound lefts (KI-05) and leaves the lefts already
on the road. Reproduced on 3.0.1 without the switch: a southbound left generated before the plan was chosen went on to
turn on the red arrow, and the compliance observer, which read the face's head and not the controller's permission,
classified it as permissive.

**Corrected in 3.0.1** (switch KI-49): choosing a plan on the page restarts the stage under it, as choosing a stage
does, so a plan's prohibitions apply to every vehicle. The compliance observer (`src/site/compliance.ts`) now records
an entry into a movement the controller prohibits as unauthorized, whatever the face shows. The pages of 1.0.0 to
3.0.0 change the plan under the running engine as before. The study runner sets a plan before a run starts and is not
affected.

## KI-50: trains lost or merged in a study

The study runner called `addTrain()` for each train event and ignored its answer. The engine refuses a train while
another is being served, so a train due during a long one was silently lost: in a stage-1 run with trains asked for at
60 s and 90 s, 3.0.0 records one train. And train calls and the rising of the gates were looked for only at the
five-second samples, so a train called within five seconds of the previous one's release was taken for the same train.

**Corrected in 3.0.1** (switch KI-50): a refused train waits and is called as soon as the crossing is free, in the order
asked; each run reports how many trains were asked for, called, kept waiting and for how long in all, and how many
were still waiting at the end (`trainCalls`). Each train's call and release are recorded at the step they happen. The
same run on 3.0.1 records two trains, the second called less than five seconds after the first one's gates rose. On a
single track a second train cannot occupy the crossing with the first; when it really arrives behind it is not
observed, and the wait is reported, not hidden.

## KI-51: the warm-up counted in a study

A study run warms up (five minutes by default) before it measures. Most measures start from a baseline taken at the
end of the warm-up, but the count of Sweetwater cycles and the time the zone was held did not: a run measured for one
second after a five-minute warm-up reported the cycles of the warm-up.

**Corrected in 3.0.1** (switch KI-51): both start at the end of the warm-up. The same one-second run reports no cycle.

## KI-52: a departing train vanished on the site

The engine forgets a train once its tail is 130 m past the crossing (`updatePreempt`), and the site scene drew only
the trains the engine kept, so a long train vanished with up to 14 of its cars still on the drawn track.

**Corrected in the 3.0.x scene** (drawing only; no switch, no result changes): the scene keeps drawing a train from
its direction, speed and arrival after the engine has let it go, in simulated time, until its last car has left the
drawn track; a restart or a stage change clears it.

## KI-53: a vehicle drawn on an earlier vehicle's path after a restart

A restart or a change of stage (`reset`) numbers vehicles from 1 again. The site scene's live view kept, by id, the
path each vehicle was last seen on and the changes of path it had made, and forgot them only for ids missing from a
view. When an id came back as another vehicle before the next view (the engine had advanced in between, as the page's
start-up and a stage change do), the new vehicle was taken to have changed path from the old one's and was drawn on
the old one's line: 290 to 440 m from where the engine had it, in the case found. The footprints given to the
intersection detector came from the same poses.

**Corrected in the 3.0.x scene** (drawing only; no switch, no result changes): the live view keeps the engine's
vehicle object for each id, and forgets what it kept for an id when the id comes back on another vehicle. Tested in
`tests/unit/site-live.test.ts` (a view kept across a restart draws every vehicle where a fresh view does).

## KI-54: trains moved back and forth while a run was halted

The site scene places a train between steps by the driver's fraction of a step (simulated time less the part of a
step still to come). A halted engine (`S.halt`, after a strike) takes no more steps, but the driver keeps running and
its fraction keeps cycling, so every train was drawn sliding back and forth by up to its travel in one step, about a
metre, twenty times a second, for as long as the run stood halted.

**Corrected in the 3.0.x scene** (drawing only; no switch, no result changes): while the engine is halted its trains
are drawn at its present time. Tested in `tests/unit/site-live.test.ts`. The earlier page's 3D renderer
(`src/rendering/three/render.ts`) places trains the same way, as the legacy page did, and is left as it is.

## KI-55: the zone alarm did not end a running green

The unified signal's alarm for a vehicle standing in the clear zone (`S.zoneHold`) says "Sweetwater and Temple are
locked out until the zone is empty", and the controller reads it in the clearance state (the next movement is then
US 78) and while US 78 runs (it holds US 78 and keeps Sweetwater and Temple from being called). The states that serve
Sweetwater and Temple (`SW`, `SWN`, `TEMPLE` in `ctl4`, `src/signals/controller.ts`) never read it. In the legacy
controller that did not matter, because the alarm was raised only in the clearance state. Since KI-29 (2.0.0) a
northbound vehicle standing in the zone raises it at any step, so it can come while one of their greens runs, and that
green ran its course: up to the movement's longest green, feeding vehicles into the zone the alarm had just locked out.
Found by an external review of the code after 3.0.1's state-transition corrections.

A northbound car stopped on the tracks during the Sweetwater green with southbound traffic coming: the alarm is raised
4 s later (`K.zoneStill`) and the green ran on another 20 s, 17 s beyond the alarm and the heads' 3 s minimum green;
during the Temple Street green, 7 s beyond. The same on every version from 1.0.0, where the alarm itself comes only at
the next clearance. `tests/safety/model-checks.test.ts` states the criterion for both greens.

In ordinary traffic it does not arise: in three 60-minute 2023 AM and three 2023 PM hours at stage 4 on 2.0.0 and on
3.0.1, every alarm was raised in the clearance state or while US 78 ran, and no Sweetwater or Temple green ran under an
alarm. It needs a northbound vehicle to stop in the zone during their green: a stall, a breakdown, a queue from beyond
Temple Street. Nor does it arise in the published rail study: in each of its 27 stage-4 runs on 2.0.0 (nine railroad and
failure scenarios, among them a vehicle stalled in the zone for 60 s, the exit blocked and detector failure, three
seeds each; `study/configs/rail.json`), the alarm never stood while Sweetwater or Temple Street had the green, so those
runs are the same with the correction.

**Corrected in 3.0.1** (switch KI-55): when the alarm stands while Sweetwater or Temple Street has the green, the
controller goes at once to the clearance, and from it to US 78. The green ends through the ordinary yellow and all-red;
the heads' 3 s minimum green still applies, so a green that has only just come up runs 3 s. Ending a green before its
own minimum on an alarm is a choice of this model, like a preemption, not a documented feature of the proposed
controller. 2.0.0, whose corrected results are published, keeps the defect: correcting it there needs a new version and
its studies re-run.

## KI-56: a Temple Street left at the red signal stopped a northbound right on red

KI-41 has a northbound driver turning right on red at US 78 wait for a southbound left that is about to turn into
the same eastbound lane (`southboundLeftComing`, `src/simulation/conflicts.ts`). A left standing at its own red signal
is not about to turn, and the rule skips it, but only if it came down Sweetwater Road (`origin === 'SB'`). At stage 4
that makes no difference: the southbound head there stands north of Temple Street, and a left out of Temple Street
joins the path beyond it. At stages 1 to 3 the head is the southbound signal at US 78, which holds a left out of Temple
Street like any other; the rule took such a left, standing at that red signal, for one about to turn, and the
northbound right waited for as long as it stood there. Found by an external review of the code after 3.0.1.

**Corrected in 3.0.1** (switch KI-56): at stages 1 to 3 a southbound left standing at the red southbound signal is
held whatever its origin. Stage 4 is unchanged. Tested in `tests/unit/yield-rules.test.ts`: with KI-41 alone a right
on red waits the whole minute behind a Temple Street left at the red signal and turns behind a Sweetwater left; with
KI-56 it turns as soon behind either. In the 2023 AM and PM hours at each of stages 1 to 3 (seed 71) it never acts: a
northbound right waited on red at 678 to 8,366 steps an hour, and never behind a Temple Street left at the red signal.

It does act in the sustained 2023 AM hour at the existing signal of `tests/site/occupancy.test.ts` (trains at 10 and
40 minutes), and the change of timing that follows brings out a footprint overlap of the eastbound through and right
paths there (`EB0×ER`, 1.9 m, at 3088 s): that test passes without KI-56 and fails with it. The overlap is not KI-56's:
`tests/site/occupancy.test.ts` already finds the same kind (`EB0×ER`, 1.0 to 1.8 m) in other runs of 3.0.1 without
it, at the commit before the review (5612d37), and those runs fail there too. It is open and not yet explained.

## KI-57: a driver too late for the bar north of Temple Street stopped in its mouth

KI-42 moved the stop of a southbound driver who leaves the mouth of Temple Street clear (stages 1 to 3) from the point
where a left into Temple Street begins (`G.twWaitPoint`, 2.6 m past the bar on the site) back to the bar painted north
of it (`K.tLine`). It chose the bar for every driver not yet past it, whether or not the driver could still stop
there, and the stop is made only if it can be (`hold`). A driver who could no longer stop at the bar but could still
stop at the earlier point therefore stopped at neither: 0.5 to 3 m short of the bar at 5 to 7 m/s, the driver ran
on and came to rest 4.6 m past the bar, in the mouth of Temple Street, which the rule is there to keep clear. Found by
an external review of the code after 3.0.1.

**Corrected in 3.0.1** (switch KI-57): the bar applies to a driver who can still stop at it; one who cannot stops at
the earlier point if it still can. Tested in `tests/unit/yield-rules.test.ts`: with KI-42 alone the late driver stops
more than a metre past the earlier point; with KI-57 at it, with no hard stop, and a driver with room still stops at
the bar. In the 2023 AM and PM hours at each of stages 1 to 3 (seed 71): without KI-57 one southbound vehicle came to
rest in the mouth (stage 1, AM), with it none; the vehicles that came to rest at the earlier point rather than at the
bar went from 0 to 3 an hour more, each one too late for the bar or queued behind one that was; a run's counters
differ in three of the six hours.

## KI-58: the end of a protected-only left arrow stopped drivers dead

Under the unified signal the northbound left can be set to move on its green arrow only (`K.nlProt`, the option of
arrangement P). The rule that does it (`src/simulation/behavior.ts`) made every northbound left yield the moment the
arrow was no longer protected, with no check that the driver could still stop, unlike every other reason to stop at
that line; a driver in the last metres was brought to rest at the line in one step (the engine counts these as `hard`
stops). With northbound lefts every 2.5 s and southbound cars every 6 s, ten minutes at stage 4 gave 3 such stops on
3.0.1 and 2 on 2.0.0, each just after the arrow ended. The rule is the legacy engine's, so every version has it.
Found by an external review of the code after 3.0.1.

**Corrected in 3.0.1** (switch KI-58): a driver who can no longer stop when the arrow ends goes on, as at the end of
any green; one who can stop does. In the same ten minutes no driver is stopped dead, and the four who go on enter
under the yellow arrow, 0.3 to 0.7 s after it came up. Tested in `tests/unit/arrow-end.test.ts`. The option is set by
every timing plan that prohibits southbound lefts or protects the northbound one (`study/runner/run.ts`, and the page's
plan selector), so it is in plans of the published studies; 1.0.0 and 2.0.0 keep the defect.

## KI-59: the protected northbound left arrow skipped its yellow

The northbound left arrow (`updateArrows`, `src/signals/indications.ts`) shows a green arrow while the left is
protected and a flashing yellow arrow while it is permissive. When the protected interval ended with the through green
still up beside it, which is every time the controller leaves the protected phase for the next (at the existing signal
and at stage 4 alike), the arrow went from green straight to flashing yellow, with no steady yellow. In 30 minutes of
the 2023 PM hour on 3.0.1 the arrow went from green to flashing yellow 14 times at stage 1 and 6 times at stage 4, and
never from green to yellow. The rule is the legacy engine's, so every version has it. Found by an external review of
the code after 3.0.1.

**Corrected in 3.0.1** (switch KI-59): a protected arrow that ends shows its yellow for the yellow interval and only
then flashes. In the same 30 minutes every one of those ends goes from green to yellow. Vehicles do not read the arrow
(the rule that makes northbound lefts yield is in `src/simulation/behavior.ts`, and with the left protected only,
KI-58), so no vehicle moves differently: 15 minutes at stages 1 and 4 give the same vehicles at every step and the
same counters with and without the switch. Tested in `tests/unit/arrow-end.test.ts`. 1.0.0 and 2.0.0 keep the defect.

Under a plan that protects the northbound left (`K.nlProt`), the driver KI-58 lets go on when the arrow ends now enters
under its yellow, not under a flashing arrow the face shows as red. The summary of permissions
(`movementPermission`, `src/signals/permissions.ts`) and the compliance observer (`src/site/compliance.ts`) read that
yellow as the yellow rule's, as at any other line, rather than as a left the plan prohibits: such an entry is
`committed` when the driver could not stop as the yellow began. Without this, `tests/unit/face-permission.test.ts`
(every left under the plan turns on its arrow) failed from the KI-58 change on; the test now also accepts a left
committed under the arrow's yellow. Neither is read by the engine.

## KI-60: the point held at for a vehicle across the path

With KI-41 nobody drives into a vehicle that is across its path: `acrossAhead` (`src/simulation/conflicts.ts`) gives
the point where the driver holds, short of the crossing by that crossing's own clearance (or, for a vehicle too long
to stand there without standing on the track, the bar before the track), and the driver holds there if it can still
stop. The crossings of each path are listed by where the paths meet, but the hold points are not in the same order:
on the site geometry set they are out of order on the eastbound left, the northbound left, the westbound left, the
southbound lane and the eastbound lanes, by up to 1.6 m. The rule took the first occupied crossing of the list, so:

- with vehicles across two paths, a driver could be sent to the farther point and stop past the nearer one: an
  eastbound left at 5 m/s, with cars across the southbound and the westbound lanes, stopped 1.6 m past the point
  where it is clear of the westbound lanes; on 3.0.1, KI-37 catches it 0.3 m past that point;
- where the nearer point was too close to stop for, the caller dropped it, and a farther point the driver could
  still stop for was never looked at;
- it stopped looking at the first crossing more than 30 m beyond the vehicle, measured to the crossing's own hold
  point, not to the bar where a long vehicle holds; a combination truck southbound at 9 m/s, with a car across its
  path beyond the track, first saw it less than its stopping distance from the bar and stopped on the track. On
  3.0.1 KI-37 stops it at the bar; without KI-37 it stands on the track.

Found by an external review of the code after 3.0.1. The rule is KI-41's, so only 3.0.1 has it.

**Corrected in 3.0.1** (switch KI-60): every crossing ahead gives the point where this vehicle would hold (the bar
for one that would stand on the track), the distance ahead is measured to that point, and the nearest occupied point
the vehicle can still stop for is the one held at. In the staged situations above the eastbound left stops at the
nearer point and the truck at the bar, without KI-37. In the 2023 AM and PM hours at stages 1 and 4 (seed 71) the two
rules gave different points on 223 to 874 vehicle-steps an hour, but in each of them something else held the vehicle
or neither point could be stopped for: every vehicle was at the same place at every step, and the counters were the
same. Tested in `tests/unit/across-ahead.test.ts`.

## KI-61: greens over the track before the arms were up

When preemption ends at stage 4 the controller goes to its clearance state (`CLR`, `ctl4`,
`src/signals/controller.ts`) and, once US 78 has cleared, releases the phase that was next: Sweetwater (`SW`, `SWN`)
or Temple Street (`TEMPLE`). It did not look at the gate arms. With KI-44 the arms take `gateRise` (8 s, an assumed
time) to go up after the release, the flashers run until they are up, and the crossing stays closed to road vehicles
for that time. So after every train the southbound and northbound heads, or the Temple Street left, turned green while
the arms were still rising: in the 2023 AM and PM hours on 3.0.1 (seeds 71, 815 and 20261212, a train each way), 2.9
to 6.0 s before they were up, after each of the twelve trains. No vehicle drove under the arms (KI-44 holds them at
the gate line), but the signal showed green toward a crossing whose flashers were running, and the turns from US 78
toward the crossing are already held for that time (`turnLocked`, KI-44). Found by an external review of the code
after 3.0.1. The arms' rise is KI-44's, so only 3.0.1 has it.

**Corrected in 3.0.1** (switch KI-61): the clearance state releases Sweetwater or Temple Street only once the arms
are up; until then it stays in all-red (US 78 is released at once if it is next, or if the zone is held). In the same
twelve passages no green over the track comes up during the rise. This is an assumption of this model about the
proposed controller, not a documented feature of it: whether the real controller would wait for the arms (a gate-up
input, or a timed hold after the preemption ends) is for the signal agency to say (KI-08). It costs 3 to 6 s of
all-red after each train. In one hour with a train every 12 minutes (2023 AM and PM, seeds 11 and 23, the default
plan) the delay to all traffic went from 323.2 to 331.6 s, 507.5 to 405.4 s, 411.2 to 412.1 s and 399.6 to 409.8 s,
and the vehicles served from 1316 to 1303, 1239 to 1310, 1506 to 1381 and 1458 to 1454: both ways, by amounts of the
size of the difference between seeds, so four pairs do not separate the effect from the variation between runs.
Tested in `tests/unit/face-permission.test.ts`.

## KI-62: bay-length options and the taper of a turn lane

The study options `wlBay` and `elBay` (`study/runner/run.ts`) set the length of the westbound and eastbound US 78
left-turn bays by moving the point where the lane opens (`SWITCH.at`) to that length before the stop line. On the
model geometry set that is the whole lane. The site geometry set also states where each lane is full width
(`SWITCH.full`, read by KI-34): the westbound left opens 44.45 m before its stop line and is full width for the last
34.32 m, a taper of 10.13 m; the eastbound left opens 32.69 m before its line, with a taper of 21 m. The options did
not move that point, so on 3.0.0 and 3.0.1 a longer bay stretched the taper over the added length (91.4 m gives a
taper of 57 m) and a bay shorter than the full-width part put the opening beyond it. Found by an external review of
the code after 3.0.1.

**Corrected in 3.0.1** (switch KI-62): on a geometry set that states the full-width point, the option moves it with
the opening, so the taper keeps its length and the added length is full width; a bay shorter than its taper is
refused with an error. The model set is unchanged. Tested in `tests/unit/bay-options.test.ts`.

Not changed, and stated: the geometry study (`study/configs/geometry.json`) lengthens the westbound bay to 45.7, 61
and 91.4 m against the model's 31.5 m. The site's bay is already 44.45 m to its opening, so on 3.0.x the first of
those is almost the bay as it is. The lengths are the archive's and are kept; a study of the site's bay would choose
its own. No run of 3.0.x is published.

## KI-63: the clearing time of an episode that a later train joins

KI-31 reports trains whose recoveries overlap as one congestion episode (`study/runner/run.ts`). Its `cleared` is
when the last train's gates rose, or null when the run ended first. When a later train joined an episode, the record
kept the earlier train's clearing time until the later one cleared, so a run that ended while the later train was at
the crossing reported the episode as cleared before that train was even called. Its recovery was not affected (no
recovery is counted while a train of the episode is at the crossing, and the clearing time is written again when it
rises). In the rail study's "two trains, 5 min apart" at the existing signal on 2.0.0, ended at 1000 s: cleared at
740 s, for an episode whose second train was called at 905 s and cleared at 1110 s. Found by an external review of
the code after 3.0.1. Every version from 2.0.0 has it; no published result carries episode records.

**Corrected in 3.0.1** (switch KI-63): the episode's clearing time is unset when a train joins it, so a run that ends
during that train reports none. A run that sees the train clear is unchanged. Tested in
`tests/unit/episode-cleared.test.ts`.

## KI-64: the faces of held turns, between red and yellow

With KI-40 a face never shows "go" for a turn the engine holds (`displayedIndications`, `src/signals/display.ts`):
the face over the eastbound left and the one over the westbound right-turn lane show red while the turn lock holds
those turns, and the northbound left arrow shows red in place of its flashing arrow under a plan that protects that
left. The rule had no memory, and showed the yellow of the face's own heads:

- a hold that began under a "go" face went to red at once, with no yellow: when the zone alarm is raised while US 78
  is green, the eastbound left's flashing arrow and the westbound right's green ball went to red for one step, then
  to yellow as US 78 cleared, then to red again;
- for the same reason a held face showed yellow whenever US 78 cleared during the hold (red, yellow, red): twice for
  each face in 25 minutes of the 2023 PM hour at stage 4 with two trains, and once for each with a car stalled in
  the zone; under a plan that protects the northbound left, its arrow went from red to yellow three times in the same
  25 minutes, the yellow that ends the flashing arrow the face does not show;
- on the step a run halts (a vehicle on the track when a train arrives), the engine stops before it writes what it
  holds, so the halted frame showed the legacy faces: the eastbound left flashing and the westbound right green while
  both were held (KI-01, KI-02).

Found by an external review of the code after 3.0.1 (the first two), and in checking it (the third). Only 3.0.1 has
KI-40.

**Corrected in 3.0.1** (switch KI-64): the engine records with what it holds until when each held face shows a
clearance yellow (`S.held.clear`, `src/signals/indications.ts`). A hold that begins under a green or flashing face
shows yellow for the yellow interval (one that begins under a yellow keeps that yellow's time), then red for as long
as the hold lasts; the northbound arrow's yellow is shown under such a plan only when it ends a green arrow; and the
record is restamped on the step a run halts, so the halted frame shows the faces of the step before. In the runs
above every red-to-yellow change of a held face is gone, and the faces are otherwise the same. Display only: no
vehicle reads the faces. Tested in `tests/unit/face-permission.test.ts`.

## KI-65: the left-turn queue discharge test on the site geometry

The scorecard's left-turn queue discharge test (`arrow-queue`, `src/simulation/scorecard.ts`) sends four eastbound
left turns into the bay and fourteen westbound cars against them, at times chosen for the model geometry: there the
westbound cars reach the eastbound left's conflict 41.6 m beyond the left's stop line, hold the lefts on their
permissive indication, and the four are still queued when the green arrow comes up, whose discharge the test then
times. On the original site fixture (3.0.0 and early 3.0.1) that distance is 77.3 m and the approaches are some 300 m longer, so
the opposing cars arrive later: the lefts turn on the permissive indication before the stream reaches them, and the
test ends "Only 1 (or 3) of the four vehicles were still queued when the arrow came up, so the discharge was not
exercised" at every stage. That "fail" is a staging that did not set the scene, not a finding about the discharge.
Delaying the four lefts does not cure it (tried from 2 to 15 s on 3.0.1: one stage passes at one delay, the others
still are not exercised), because the queue has to meet the arrow in the signal cycle as well as the opposing
stream. Nothing published uses the scorecard on 3.0.x, and the site page has no scorecard.

**Corrected on 3.0.1 only (KI-65).** The fixture starts the same four eastbound lefts and fourteen opposing
cars stopped at their respective lines, spaced by vehicle length plus the model standstill gap. The lefts enter
through the usual admission and turn logic. The controller starts normally. No phase is forced. The test measures
discharge of an existing queue, not whether that queue will form in traffic. It still requires four stopped cars
at green, the first starting within 2.5 s, successive starts at most 1.6 s apart and average crossing spacing at
most 2.8 s. The 3.0.0 test retains the original failure and the model versions keep their original scripts.

## KI-66: a deadlock behind a left out of Temple Street

With KI-37 a vehicle that has entered a junction holds its way through it against one that entered after it
(`committed` and `junctionOf`, `src/simulation/ground.ts`): the vehicle behind does not stop in the ground the first
will cover on its way out. Whether a vehicle is committed was judged on its present path only. A left out of Temple
Street at stages 1 to 3 is committed on the turn until its rear has left Temple Street, but its front joins the
southbound lane at `tlMerge` (329.25 m on the site set), short of the bar at US 78 (`xLine`, 352.40 m); from that step
the southbound junction counted it as not committed, and its commitment time was cleared, while a tractor-trailer
still had some 14 m of itself on the turn, its trailer across the northbound lane.

In the rail study's first seed at stage 1, 2023 PM at 0.85 of its demand and with no train, a tractor-trailer turned
left out of Temple Street on the southbound green, which ended 3 s later, and stopped at the track (337.25 m) with
its trailer at 58° to its tractor. An eastbound left turned onto northbound Sweetwater Road on its arrow, stopped
short of the trailer, and stood in the ground the trailer would sweep when the tractor moved: each was then in the
other's way, and neither moved again. The signals went on cycling; Temple Street, Sweetwater Road both ways, the
eastbound left (on its protected arrow too) and, through the left-turn bay that filled behind it, eastbound US 78
stopped for good from about 680 s. The study measured the jam, not the intersection: the queue when the train was
called in the eastbound-train scenario was 95 vehicles at 0.85 of the demand, against 47 at the full demand.

Found while diagnosing the KI-31 criterion on 3.0.1, after an external review of the code after 3.0.1. The rule is
KI-37's, so only 3.0.1 has it.

**Corrected in 3.0.1** (switch KI-66): a vehicle that was committed when it passed onto its present path stays
committed, and keeps its way through, until its rear has passed the join, even where it is short of the next
junction's line. Only a vehicle already committed at the join keeps it: a vehicle moving into a turn lane at a taper
claims nothing new. In the hour above every vehicle that stops moves again (the longest standstill is 188 s); in
the same hour at stages 1 and 4, 2023 AM and PM, at the full and at 0.85 of the demand, no vehicle stood longer than
263 s on 3.0.1 or 283 s on 3.0.0. The criterion that no vehicle stands still for good is in
`tests/site/standstill.test.ts`, and the rule in `tests/unit/junction-claim.test.ts`.

At the KI-66 revision, full 2023 PM demand left the queue above its pre-train level at both 3000 and
5400 seconds. The measurement correctly reported an end-censored observation. That alone does not establish
the cause of non-recovery. To compare a completed recovery with an interrupted one, the 3.0.1 KI-31 measurement
fixture uses 80% of design demand over 3000 seconds. KI-78 lowered the queue at the first call, so recovery can
extend beyond 2000 seconds. The study configuration and assertions are unchanged.

## KI-67: Stale positions hid nearby traffic

Corrected in development on 3.0.1 only. Cross-path distance checks use the current body. A cached position from far upstream could hide an eastbound right turn from through traffic.

## KI-68: Temple right was counted as a left

Corrected in development on 3.0.1 only. A Temple right keeps origin TR while entering on TL, so its completion on NB counts toward the scorecard.

## KI-69: Scorecard turns recorded as through traffic

Corrected in development on 3.0.1 only. Tracked cars declare their turn before admission so requested and completed movements refer to the same route.

## KI-70: Turn bay options left vehicles on the old pavement line

Corrected in development on 3.0.1 only. For study sensitivity only, the ground follows the through line to the selected opening. The site taper offsets are applied there and the full-width offsets are resampled to meet the original stop line. This is hypothetical geometry, not a surveyed design. Default lines are unchanged.

## KI-71: An eastbound call could request an unusable arrow

Corrected in development on 3.0.1 only. The unified controller skips an eastbound left request while the railroad lock holds it, both leaving MAIN and leaving clearance. Westbound calls still receive service.

## KI-72: Projected bodies jumped at path joins

Corrected in development on 3.0.1 only. Projected positions use the same join offset and easing distance as occupied positions, including the Temple right onto northbound Sweetwater.

## KI-73: two tractor-trailers block each other on US 78

At full 2023 PM demand, stage 1, seed 20261212 and an eastbound train at 600 s after warm-up,
the northbound right (#529) started on red while the westbound left (#443) had a green arrow.
The right crossed its line about half a second before the left. Both vehicles could enter before
the ground check saw the other as committed. Their swept paths intersected and both stopped inside
the junction. The all-red could no longer clear. The failed recovery in this run cannot establish
the capacity of the existing signal.

**Corrected on 3.0.1 with KI-73.** A northbound right on red waits for an articulated westbound
left at the left-turn detector or beyond it on a protected green, and for one already turning.
This is a modeled yielding rule. It changes no field timing or geometry. Both drivers still use
the ordinary clearance checks. The two-vehicle regression isolates the conflict at stages 1 and 4.

## KI-74: A moving leader can mask a second obstruction

KI-74 preserves the braking limit for a separate obstruction beyond a nearer moving leader. Following speed still applies to the leader.

## KI-75: A northbound trailer can still occupy the Temple conflict

KI-75 waits for the rear of northbound traffic to clear the relevant Temple conflict. A left crosses at the bar, while a right uses the merge 10.36 m farther downstream on the existing approach. A front bumper passing the conflict does not free it.

## KI-76: A driver can select an unreachable Temple stop bar

KI-76 uses the actual Temple bar in the braking test. The previous 0.2 m tolerance could select a bar the driver could no longer stop at and lose the downstream fallback.

## KI-77: Short interactive plans limit the Temple left-turn queue

KI-77 raises the interactive plan menu's eight-second Temple caps to the existing assumed 14-second controller default. The five-second minimum and detector gap-out still apply. This is a development scenario. The original plan inputs and explicit study plans retain their recorded maxima.

## KI-78: Cautious southbound drivers stop behind a moving queue on green

KI-78 allows a cautious southbound driver on green to count the distance a moving southbound leader would travel while braking immediately at the model's hard braking rate. The projected rear must leave the whole vehicle and gap south of the track, and the downstream exit must have room. Mandatory stops and gate holds take priority.

## KI-79: Stage 4 reads the inactive southbound head for KI-78

Without KI-79 the interior signal is checked even at Stage 4. With KI-79, Stage 4 requires a green Temple southbound head and red US 78 through head. The interior southbound signal is inactive there.

## KI-80: Long southbound vehicles brake to a stop across the tracks on yellow

At the existing signal the storage beyond the tracks is only 5.9 m. In the Stage 1 regression a 12 m bus
stopped at 352.40 m with its rear at 340.40 m. With KI-80 a moving long vehicle past the railroad stop
may continue on yellow with US 78 red, an open crossing and a clear exit. If it can still stop before the
tracks and cannot reach the bar before red under free acceleration, it holds short using the same 0.3 m
margin as the storage check. Red, mandatory stops, yielding and vehicle conflicts still apply.
This is a driver assumption, not a field observation or a guarantee of clearance. A blocked exit or a late
signal change after the point of no return can still strand a vehicle. No detector or timing change is assumed.

## KI-81: Articulated left turns blocked by cars waiting at adjacent red signals

Without KI-81 the trailer swept across the adjacent stop bar on each of WL, EL, NL and SL. A westbound
semi at 382.73 m predicted a block at 419.56 m with a car on the northbound left stop bar.
With KI-81 the tractor swings wider and eases back into the receiving lane. The engine and live view
use the same articulated bodies. Signal, yielding and collision checks remain in effect.

A northbound right can already be moving when the westbound arrow turns green. In the Stage 1
train replay, semi #529 started before the arrow and its tractor swept the stop bar of semi #443.
That prevented the first truck from maintaining a clear claim through the turn. KI-81 eases the
northbound tractor 0.20 m to the right at the join with the eastbound lane, then back to centre.
This lets the first truck finish while the second waits at the bar. KI-73 still applies on red.

The offsets in data/traffic/semi-left-turns.json are fitted model assumptions. The original stations
still govern progression. The projected distance on the wider line can differ. The eastbound left
remains tight near the crossing. A body corner extends about 1.1 m beyond the estimated asphalt
outline at one point. These paths do not establish field clearance or certify a design vehicle.

## KI-82: Permanent semi/bus deadlock at Temple Street and articulated SB-to-TW stop-bar conflict

In the 2023 AM Stage 1 run with seed `20261212`, tracked southbound car and train `T3` called at 360 s,
committed northbound-to-Temple semi #144 switched from `NB` onto `TE` at 365.5 s while bus #104 stood
behind `K.tStop` (`TL@434.56`). Semi #144's future trailer sweep cleared the standing bus by about
0.22 m (clear at zero clearance and `standingClearance = 0.05 m`, but within `sideClearance = 0.30 m`).
Two defects then allowed bus #104 to pull 5.4 m past `K.tStop` into the trailer's path, locking both
vehicles permanently from 372 s onward:

1. In `src/simulation/ground.ts` (`lookAhead`), when a candidate's committed claim intersected `here`
   only inside `c.clear`, the check cleared `c.sweep = false` instead of degrading `c.clear` to `0`
   as the adjacent body check already does. Under KI-82, a claim that is clear at zero clearance keeps
   `c.sweep = true` with `c.clear = 0`; only a genuine zero-clearance overlap drops the claim.
2. In `src/simulation/conflicts.ts` (`templeInTheWay`), stop-control gap acceptance inspected `NB` and
   US 78 turn paths but stopped seeing a turning vehicle once it switched onto `TE`. Under KI-82,
   Temple stop departures hold while any vehicle on `TE` has its rear short of `sim.G.teJunctionEnd`.
3. Separately, a southbound-to-Temple (`SB → TW`) semitrailer's trailer swept directly across a car,
   bus or truck waiting at `TL@K.tStop`, causing permanent deadlock in Stage 1 when a moving semi
   committed into `TW` and multi-cycle starvation (391+ s) of southbound Sweetwater under Stage 4 split
   phasing when a Temple vehicle waited on red. KI-82 checks the full turn one following gap
   upstream of the signal line. If blocked, the truck leaves space for the Temple departure and
   retries after the obstruction clears. The commitment boundary and signal rules stay in place.
   This does not move the stop bar or assume additional pavement. A truck already beyond the
   braking point cannot be guaranteed a way out. The swept path still conflicts with an occupied
   stop bar and needs field review.

## KI-83: Phantom eastbound occupancy after a northbound right

At 1065.65 s in the campaign evening run (seed 20261212, T3 at 360 s), westbound left #465
stood inside the clear zone. Semi #500 joined eastbound US 78 at 341.33 m, but the crossing
check projected its rear back over the crossing at 333.60 m. Limit the eastbound interval to
the part actually travelled. The remaining trailer is still checked on NR and by body geometry.

## KI-84: Separate the Path A queues

Simulation 3.1.0 Stage 4 models a dedicated SL/TW lane and separate Temple approaches.
The overlay is a design assumption. Pole, gate, cabinet and stop-line relocations must
be field checked before using its swept clearances in design.

## KI-85: Protect the southbound left

Simulation 3.1.0 Stage 4 uses a separate protected arrow at Temple for SL and TW.
Interlock each left against opposing through traffic and hold both approaches during
rail preemption. Neither peak plan bans turns.
Path A timing applies only in Stage 4. Each visit saves the selected timing on entry
and restores it on exit. Restarting Stages 1–3 keeps the selected plan.

## KI-86: US 78 left-turn queues can block the through lane

In 3.1.0 a car waiting in the turn taper can hold an entire through approach even on green.
This is especially costly after a train. Simulation 3.1.1 Stage 4 tests revised PM passage
times and a time-limited recovery plan following preemption. If a stopped left occupies
the taper with demand behind it, the controller can request one extra protected left
interval within a US 78 service. The controller reserves time for the return to through
green and keeps the normal clearance checks. Detector coverage and timing are design
assumptions in `data/timing/path-a.json`. Recovery is measured independently of signal
timing, with arrivals continuing. Clearing a run after closing demand is a separate check.

In the revised 2023 PM T3 run (seed 20261212, call at 300 s), right-turning car #293
stopped past the Temple bar beside turning semi #175. A Temple right now yields at
the bar to an articulated left driver ahead within one vehicle length of the bar
or already turning, if still able to stop. Ground conflict checks remain active.

The extended PM run with seed 20261214 exposed a second conflict at 2410.7 s.
The trailer turning into Temple reached the opposing queue after the original
sweep ended. Extend the sweep by the setback approach length. KI-86 assumes
a traversable outer apron and a 1.55 m tractor offset easing back to centre
(`data/traffic/semi-left-turns.json`). Actual pavement, property and railroad
clearance for this movement remain unverified.

## KI-87: Evening queues after a train

With 2023 PM arrivals continuing, four of six 3.1.1 Stage 4 runs did not return to the pre-train
queue within the one-hour run (T3 called at 300 s, seeds 20261212–17). The departure lanes
are too close to extend the existing turn pockets directly into the opposing roadway.
3.1.2 tests a wider alternative in `data/geometry/path-a-storage.json`. The westbound pocket
is 110 m and the eastbound pocket 150 m including their existing tapers. The eastbound
pocket holds traffic unable to turn toward the crossing during preemption. A 95 m westbound
right pocket keeps that same restriction from backing right turns into the through lane.
The opposing
departures shift outward by up to 3.6 m beyond the junction and return to their site alignments.
These are assumed paths at existing model stations. Survey, right-of-way, utility clearance,
tapers and design-speed suitability still require engineering review.

During 2023 PM recovery only, the 3.1.2 maximum greens in `data/timing/path-a.json`
allow 48 s for Sweetwater through, 14 s for each protected Sweetwater arrow and 32 s for US 78
lefts. The longer left maximum is included in the controller's spillback budget.
Passage gaps, gate locks, interlocks, demand and the recovery measurements remain unchanged.
In a widened-layout T3 trial (20261213), northbound left #406 reached the box
beside bus #430 turning right, then stopped there. When able to brake, the left
driver now waits at the bar for a large right turn already sweeping past the bar
or approaching at least as close to its own bar, moving on green within one
vehicle length. This is an assumed driver rule for Stage 4 only.

The separate 20261212 morning drain also exposed Temple car #419 stopping beside
right-turning single-unit truck #379. A non-articulated left now waits at the bar
for a large right starting alongside. The articulated left retains KI-86 priority.

In seed 20261215 AM, northbound truck #91 turned right on red beside protected
westbound left #44, stopping the car inside the box. KI-87 extends the KI-73
yield rule to a large northbound right alongside any conflicting westbound left.
For these yield rules, large means at least the length of a single-unit truck.

Run `node scripts/site/recovery-check.ts storage 3 4 3600` for the six PM T3 diagnostics.

## KI-88: Staggered Temple stop bars and far-side signals

3.1.3 is a Stage 4 alternative. It keeps the large-vehicle yielding rules of 3.1.2 and
returns to 3.1.1 US 78 storage and timing, including the 4 m westbound setback.
The original 18 m Temple setback applied to both lanes. The assumed offsets from
the original bar are now 11 m left and 6 m right. The tractor moves up to 2.2 m
outward on an assumed traversable apron. This displacement is not a curb radius.
Check with `node scripts/site/swept-path-audit.ts --stage 4 --stagger`.

The southeast cantilever has two southbound through faces and one protected
left. The northbound entry at US 78 remains. Temple faces move west of Sweetwater.
The mast bases, lengths, sight distances, support loads, railroad clearance,
roadway envelope and property rights require independent engineering and survey.
An unnumbered parcel does not establish public ownership. The sweep checks mast
points and queued vehicles, not foundations or compliance with design standards.

## KI-89: Limited service during a train hold

Stage 4 already permits a westbound left on a flashing yellow arrow during
through green. The eastbound left and westbound right toward the crossing
remain locked. Both through directions share one head in the model, so the
trial stops both before serving a protected westbound left.

3.1.4 adds one request during a 2023PM design-hour hold with a train on
the crossing. After at least 30 seconds of through green, two vehicles below
0.5 m/s in the left pocket trigger a request. Allow up to 20 seconds for
clearance, then up to 10 seconds of green. Normal conflict, yellow and
all-red checks still apply. Train clearance ends the request. The settings
are assumptions for sensitivity analysis, not a field timing plan.

Run `node scripts/site/hold-audit.ts 3.1.3` and repeat with 3.1.4. Compare
identical seeds with T3 called at 300 seconds, demand continuing to recovery
or 1800 seconds. Recovery is the first study sample after release within
two vehicles of the active plus pending count at the call. A null result
means no recovery observed within the window. This screen does not check
swept footprints or replace engineering acceptance.

## KI-90: Turn queues obstruct through traffic during and after train holds

In Stage 4 the eastbound left and westbound right must stay locked toward
the crossing. In 3.1.4 the eastbound left has about 12 m of full-width
storage. A queue reaching the taper holds eastbound through vehicles even
on green. A westbound protected left alone cannot clear that queue.

3.1.5 combines the KI-87 highway layout and evening recovery caps with
KI-88 Temple geometry and KI-89 limited service. This requires the wider
US 78 footprint described under KI-87. It assumes the same unverified
right-of-way and departure shifts. The narrow alternative remains 3.1.4.
No change to demand, rail locks, clearance times or recovery criteria.

Compare `node scripts/site/hold-audit.ts 3.1.4` with 3.1.5. For a footprint
and drain check on seed 20261213 run
`node scripts/site/path-a-audit.ts combined 7 24 3600`.
The drain after arrivals stop is separate from recovery under demand.

## KI-91: Long lead waits and a protected arrow with opposing traffic

In the 3.1.5 Path A study the worst first-in-line wait reached 140 seconds
in both peaks. PM seed 20261212 also recorded 2.6 seconds of protected-arrow
overlap. The northbound left could start with a southbound car still in the
crossing corridor. The two side phases could trade order across cycles.

In Stage 4, 3.1.6 checks the southbound path from Temple to the far edge
of the highway before releasing the northbound arrow. The compatible
protected left remains available. Highway arrows also check box occupancy.
Ordinary cycles serve Sweetwater before Temple when both call, budgeting
green from the previous departure from the main road. Stopped calls at the
Temple and highway left bars can shorten the preceding phase. A long
northbound left gets room to start before through traffic. Slow starters at the
staggered Temple bars can use the original green maximum. Minimum greens,
physical clearance, train preemption and the recovery plan take precedence.
The assumed cycle target is not a guaranteed maximum wait. KI-10 still
requires checking delays, unserved vehicles and the 90-second limit together.

Run `node scripts/site/peak-audit.ts 3.1.6 2023PM` and repeat with
`2023AM` and with 3.1.5. Check T3 separately with
`node scripts/site/hold-audit.ts 3.1.6`.

## KI-92: Short cycles can leave long queues

On the five design-hour seeds, KI-91 reduced maximum lead waits but raised mean
served delay to 90.5 s in the morning and 72.4 s in the evening. The 3.1.7
experiment retains KI-91 arrow interlocks and Sweetwater-first order. It
replaces the 85 s cycle target with calls from stopped traffic at the bars.
Allow for the extra phase when the southbound left arrow is called. During side
service, an assumed advance detector on Temple reserves time for late calls
before the US 78 lefts. It cannot request green. A slow starter at either
Temple bar can use the remaining green budget. A waiting Sweetwater left
can end a highway arrow extension to leave room for both change intervals,
the highway minimum and starting time. Reserve five extra seconds for a
semi at a highway left or a semi near either staggered Temple bar, since
its turn can delay the adjacent lane too. During Sweetwater service, allow
two starts when a non-semi at the Temple left bar must wait for a stopped
semi at the right bar to clear (KI-87). A large northbound left at the bar
or calls for both Sweetwater arrows can delay both through releases. Either
condition removes the extra main-road extension normally allowed when
Temple has no call. During side service,
at the US 78 left bar, use the longer of the current stop and time stopped
first in line. This assumes individual vehicle tracking through short
creeps. When Temple has a call, check whether a highway left will be due
by the end of the minimum Sweetwater through green. If so, limit a longer
Sweetwater arrow to the normal PM maximum of nine seconds. Keep the check
for a slow vehicle still starting at the bar. No timer, score or clearance
definition changes.

The assumed extension detectors project the front of each vehicle at constant
speed. A departing vehicle's rear no longer extends green for itself.
Normal green maxima apply except for the AM highway left target. Minimum
greens, yellow, all-red, occupancy checks, preemption and the recovery plan
remain in force. Detector failure falls back to the 3.1.6 controller. See `data/timing/path-a.json` for the assumed thresholds.
Recheck the peak and train audits from KI-91 with 3.1.7. A shorter lead wait
alone does not establish capacity, and this timing has no field validation.

## KI-93: Opposing trucks on the outer Temple bend

During the 3.1.7 timing trials (2023AM, seed 815), a semi leaving on TE
at 431.78 m and an inbound single-unit truck on TL at 33.81 m could
neither advance nor pass. The queue reached US 78 even though the controller
had no halt. The same pair stays stopped in isolation on 3.1.6.

Stage 4 in 3.1.7 tests an assumed driver yield before the bend when both
vehicles are at least as long as a single-unit truck and one is articulated.
The inbound truck waits at 18 m if the outbound truck is in the final 130 m.
If the inbound truck has already passed that point, an approaching outbound
truck waits 70 m from the end until the inbound rear passes 65 m. These
stations in `data/timing/path-a.json` bracket the modeled conflict and
leave room for braking. They assume the drivers can see each other.
Sight distance and field behavior have not been verified. The ground
clearance checks and off-network arrival queues still apply.

## KI-94: Paired US 78 arrows can hold a clear through lane

In the initial 3.1.7 experiment, mean PM westbound delay reached 65.0 s
versus 37.2 s in 3.1.5. Both US 78 arrows stayed up as long as either left
called, even after the opposing queue cleared. This used through time on
the busiest approach, 510 vehicles/h westbound in the PM design hour and
505 vehicles/h eastbound in the AM.

In the ordinary Stage 4 design hours, try independent ends to the two
arrows. The same occupancy checks still admit both arrows together. After
the minimum green, the opposing arrow may gap out on its own detector.
Its through conflict waits for yellow, all-red and the last conflicting turn
to clear. The continuing left retains its time limit. A new call on the red
arrow cannot extend the other arrow. The other through lane
and both rights retain their normal signal timing and the railroad locks.
An early through green continues into the shared green or clears through
yellow on preemption. Check the protected arrow against the actual opposing
lane and keep the physical footprint test separate.

The assumed phasing, lanes, minimum and detector settings are in
`data/timing/path-a.json`. This requires independent control of through
and right-turn faces. Cabinet capabilities and timing have no field
verification. No new directional starts during a detector fault, train
hold or recovery. Run the KI-91 audits on 3.1.7 before any release.

## KI-95: A turning semi can trap the through truck beside it

In the 3.1.7 Stage 4 AM simulation with seed 123457, a right-turning semi
pulled alongside a stopped single-unit truck on eastbound US 78. The semi
needed room to finish entering the bay. Once its nose passed the truck,
KI-34 made the truck follow the trailer behind it. Both remained stopped
through successive greens. Of 304 unserved vehicles, 289 were eastbound.

In 3.1.8 the longitudinal rule stops treating that trailer as a leader
once the through front is past the full-width station and ahead of the
trailer rear. Traffic behind the taper still queues. The swept-body
checks remain active for both trucks.

## KI-96: Northbound right on red can interrupt a protected turn

In the 3.1.7 Stage 4 AM simulation with seed 777, two cars stopped inside
US 78. A northbound left had to yield to an adjacent right-turning truck.
Another northbound driver turned right on red into the path reserved for
a southbound left. Each stop counted in both the box and the clear zone.

In 3.1.8 a large right on red yields to the adjacent protected left.
If the truck can no longer stop, the left waits at its bar. Right turns
on red also yield to a southbound left released by the separate arrow
or already committed beyond its bar. A turn into Temple uses a different
exit. The ground checks, signal interlocks and stop counters are unchanged.

## KI-97: Calls can leave too little time for clearance and sequential starts

The 3.1.7 Stage 4 peak screen reached 95.5 seconds for a US 78 left in
AM seed 777 and 91 seconds on Temple in PM seed 90210. In ordinary
operation with healthy detectors, 3.1.8 reserves an additional change
interval and passage when both Temple and a protected southbound turn
are waiting ahead of a highway left. A Temple left beside a stopped
single-unit truck or bus needs time for a second start, as it does beside
a semi. These are uncalibrated assumptions using the existing intervals
in `data/timing/path-a.json`. Minimum greens and clearance still take
precedence. The 90-second target is a screening criterion, not a guarantee.

## KI-98: Northbound queue can block access to the left bay in the evening

In the Stage 4 simulation from #43, 2023 PM seed 123457, northbound
demand built up late in the hour. At about 2,867 s, 15 vehicles were
stopped on the northbound approach. The through movement had about
five seconds of green before Temple was due. The queue extended past
the left bay entrance and left turns could no longer reach the bay
freely. Northbound delay averaged 119.4 s, with 29 unserved at the end.

Simulation 3.1.8 models an advance detector over the 35 m immediately
upstream of the northbound left bay entrance. A vehicle stopped there
for at least three seconds with the northbound bar occupied requests
the normal phase change once US 78 has had its minimum green. This
moves the request earlier in the cycle. The same arrow, clearance and
waiting-time rules decide when each movement can run.

This is an assumed detector for the proposed 2023 PM plan only, with
settings in `data/timing/path-a.json`. It is disabled during detector
failure, preemption and recovery. No field installation is implied.

## KI-99: A truck beside a trailer in the taper of a turn bay

In the 3.1.8 Stage 1 morning with seed 4099, a tractor-trailer entering the westbound left bay stopped with its trailer
still in the taper. A single-unit truck stood beside it in the through lane, its front past the point where the bay is
full width. KI-34 made the truck follow the trailer, and the tractor-trailer had no room to finish entering. They stood
there from 443 s to the end of the hour, and 324 of the 431 vehicles left unserved were westbound.

KI-95 had corrected this for the eastbound right of the proposed layout only. Two long vehicles placed side by side at
the start of each bay locked in all four bays at Stage 1 and in three at Stage 4. In 3.1.9 the KI-95 rule holds for
every turn bay at every stage: a trailer still in the taper is not the vehicle ahead of a through vehicle whose front is
past the full-width point and ahead of the trailer's rear. Traffic behind the taper still queues, and the checks that
keep the two bodies apart are unchanged.

## KI-100: Heavy vehicles on the outer Temple bend at the existing signal

KI-93 lets heavy vehicles that would meet on the outer bend of Temple Street give way before it, at Stage 4 only. The
bend is the same road at the existing signal, and there 3.1.8 still locked: 12 of 216 pairs of starting positions tried
at Stage 1 ended with both vehicles stopped for good. 3.1.9 applies KI-93 at every stage, and none did. It is the same
assumed yield, with the same values (`data/timing/path-a.json`). Sight distance on the bend has not been checked.

## KI-101: A left from Sweetwater Road is never made as the light changes

At the existing signal the southbound left has no arrow, and the northbound left has one only at the start of its green.
The model kept a driver who was waiting for a gap behind the stop bar. In steady oncoming traffic no left was made at
all: the driver waited for the next green, and the next. In the 3.1.8 Stage 1 morning with seed 815 a car waited 333 s at
the southbound bar. Sweetwater Road has one southbound lane there, so everything behind the car waited too.

In 3.1.9 the first driver in line goes into the intersection on the green and waits there, short of the oncoming lane,
for a gap or for the oncoming traffic to stop when its green ends. US 78 stays red until the turn is made, as it does for
any vehicle still turning. The rule is kept narrow:

- One driver at a time in each direction. The next one stays behind the bar until the first has gone, also when there is
  a gap for a moment. Two in a cycle is described as accepted practice (see the source in the
  [repository review](../findings/2026-12-repository-review.md)).
- Only with room in the lane being turned into.
- Never where the rear of the vehicle would stand on the track. Cars, single-unit trucks and buses fit; a
  tractor-trailer does not (KI-104).
- Never a northbound tractor-trailer either. Its way out passes over the front of the eastbound left bay. A truck or bus
  that pulled up there meanwhile could not leave before the intersection was clear, and the tractor-trailer could not
  leave before it did.
- Not at Stage 4, where the lefts are protected.

The driver's delay and wait are counted until the vehicle leaves the place where it waits. While it waits there for its
gap it is not counted as a vehicle stopped in the intersection (`boxStood`). It is counted once its light is red, or when
it has its gap and something else keeps it there, such as a queue in the road it turns into. This is assumed driver
behavior. It has not been observed at this intersection. How far short of the oncoming lane drivers wait is in
`data/traffic/sweetwater-lefts.json`.

The first form of this correction (up to `96f08e4`) let a second driver pass the bar in a gap that closed before the
first was under way: in the 2023 morning with seed 5150 one stood 6.5 m past the northbound bar for 4 s. And it counted
no waiting left as stopped in the intersection, whatever kept it there and whatever its light showed: one stood for 28 s
behind a full road, 24 s of it on red, and neither counter showed it. Both were found in review before anything was
published. It also let a northbound tractor-trailer in. That happened in no hour of the study, and was found by placing
the vehicles by hand.

## KI-102: A long southbound vehicle crosses the track before its way through US 78 is free

There are about 6 m between the track and the US 78 bar. A single-unit truck, a bus or a tractor-trailer stopped at that
bar has its rear on the track. At the existing signal the model let one leave the railroad stop line when there was room
beyond the track, without asking whether it could go on through US 78. In the 3.1.8 Stage 1 evening with seed 777, a bus
turning right crossed and met a tractor-trailer waiting to turn left from US 78. Each was in the other's way. The bus
stood with its rear on the track from 3,125 s to the end of the hour.

In 3.1.9 such a vehicle leaves the railroad stop line only when its way through US 78 is free: for a left, as far as the
place where it waits inside the intersection (KI-101). There must also be room to leave US 78, or a vehicle ahead that
is moving on at more than 3 m/s: what every driver asks at the US 78 bar, asked where this one can still wait. Six
drivers in ten are assumed not to be cautious and to follow a slow vehicle over the track (`cautiousAbove`). Drivers of
these vehicles no longer do. It then holds that way against traffic that arrives later. If its light changes or its way
is taken before it reaches the bar, it holds nothing, and it stops short of the rails for as long as it still can.

The first form of this correction (up to `96f08e4`) did not look at the road beyond US 78. With that road blocked, 24 of
288 single-unit trucks, buses and tractor-trailers tried from different places and speeds came to rest on the track.
Now none does. This was found in review before anything was published.

## KI-103: A run with a stuck vehicle could be published

A vehicle that has not moved for ten minutes while the signals go on is stuck, and the delays of that run describe the
stuck vehicle rather than the layout. `tests/site/standstill.test.ts` checked this on 3.0.1 only. The 3.1.8 study was
published with two such hours among its five Stage 1 mornings (KI-99, KI-104), and nothing reported them.

From 3.1.9 every run reports the longest time a vehicle stood still, when it began, and which vehicle it was
(`study/runner/standstill.ts`). `publish` refuses a batch with a standstill of 600 s or more. `--allow-standstill`
publishes it anyway and lists the runs in its provenance ([running studies](studies.md)). Rows of earlier versions are
unchanged and carry no such figure. No vehicle moves differently.

Up to `96f08e4` the railroad studies dropped the figure when they summed their runs, so `publish` saw nothing in them.
They now carry it. For versions that report standstills, `publish` checks the number of reports against both the row
and the saved job. Missing, extra or malformed reports prevent publication even with `--allow-standstill`.

`node scripts/site/standstill.ts 3.1.8 1 2023AM 4099` measures an hour of any version on the site geometry.

## KI-104: A tractor-trailer turning left gets stuck at the railroad stop line

A tractor-trailer turning left from southbound Sweetwater Road cannot wait inside the intersection, because its trailer
would stand on the track. It waits at the railroad stop line, where the existing signal is assumed to have no detector.
The model let it start only once its whole way was already free of northbound traffic. That was mostly in the last
second of a green that nothing extends for it, so it waited for the next green, and the next. In 3.1.8 Stage 1 mornings
one stood there from 1,866 s to 3,114 s (seed 20261212, vehicle 762) and one from 276 s to 1,942 s (seed 5150,
vehicle 112).

In 3.1.9 the driver gives up the left after three minutes first in line before the track and goes straight ahead on the
next green. A Temple Street driver already gives up the left in the same way, after a minute at the stop sign. The three
minutes are assumed (`data/traffic/sweetwater-lefts.json`) and span about two signal cycles. At `5c3b909` a truck could
give up even while a stalled car occupied the US 78 bar for the entire wait. The timer now pauses for a closed crossing,
a vehicle ahead blocking the approach, a left waiting inside, a full eastbound exit or a stall of the truck itself.
Time already spent first in line carries over. Waiting for green or a gap in oncoming traffic still counts.
The account of movements counts the truck as diverted, and from 3.1.9 every study run reports the drivers who
gave up a turn (`gaveUp`: `TL` out of Temple Street, `SL` for such a truck).

Under these assumptions a tractor-trailer can hardly make this left in a peak hour at the existing signal. What a real
driver does is not known: use another route, turn with the trailer over the track, or find gaps that the model does not
give. Such trucks are rare. In the 20 hours of the study at the existing signal, ten mornings and ten evenings of 2023,
there are three of them, in the mornings with seeds 20261212 and 5150, and all three give up. The rule cannot change the
other 18 hours. With one minute or five instead of three, the average delay of the ten mornings changes by less than two
seconds.

The first form of this correction (up to `96f08e4`) let the truck start behind the last northbound car, judging where
that car would be when the truck got there. It is withdrawn. It rested on three assumed values and on a driver who
starts over the track as the green is about to end, and it did not end the waits: after the changes to KI-101 and KI-102
above, the truck in the morning with seed 20261212 waited 984 s and then stood on the track for 37 s.

## KI-105: Long vehicles can lock in the mouth of Temple Street at the existing signal

Not corrected. A vehicle turning into Temple Street and one waiting at its stop bar to come out can each be in the way of
the other's turn. At Stage 1 this happens with a bus turning right into Temple Street while a single-unit truck, a bus or
a tractor-trailer waits to come out, and with a tractor-trailer turning left into it while a bus or a tractor-trailer
waits. Neither backs up or gives way, so both stay. Every pair of vehicle types was placed at the lines where the model
makes vehicles wait: 7 of 2,209 pairs locked, the same seven on 3.0.1, 3.1.8 and 3.1.9.

The expected failures in `tests/unit/existing-layout.test.ts` record it. A run in which it happens reports a standstill
(KI-103).

## KI-106: A bus turning right onto US 78 waits for the front of the westbound left bay to be empty

Not corrected. At the existing signal, the path the model gives a bus turning right from northbound Sweetwater Road
passes over the place where the first vehicle in the westbound left bay stands: by 0.65 m with a car there, by up to
1.30 m with a longer vehicle. A car, a single-unit truck or a tractor-trailer turning right gets past a car there. The
bus waits at the bar until nothing stands there while it may go, and one car after another can keep it waiting (one a
little over the bar did not wait, and got stuck: KI-107). It is the same on 3.1.8. Whether a real bus has to wait there
has not been checked. In the redesign's lanes the bus fits.

In the 20 Stage 1 hours of the redesign study on 3.1.9 no vehicle stood longer than 248 s, and none longer than 170 s in
the ten evening hours with the signal timing calculated by Webster's method, which gives the westbound left less time.
On the first form of 3.1.9 (up to `96f08e4`) a bus stood at the northbound bar for 294 s and 824 s in two of those ten
hours (seeds 5150 and 123457). The rule that holds it is the same: whether a bus is kept that long depends on which
vehicles happen to meet there.

The expected failure in `tests/unit/existing-layout.test.ts` records it, and a run reports the standstill (KI-103).

## KI-107: A vehicle that has rolled a little over its line enters while its way through is taken

A vehicle does not enter a junction while something stands in its way through it (KI-37). The model counts a vehicle as
standing at its line up to 0.2 m past it, but held it there for this rule only up to 0.05 m past. One that had started
and stopped again between the two was let go, as far as whatever stood in its way.

In the 2023 morning with seed 5150, while the changes to KI-101 to KI-104 above were being tested, a bus turning right
on red onto US 78 stopped again for eastbound traffic, 14 cm past its line. A car then came up to the front of the
westbound left bay, which the path of the bus passes over (KI-106). When its light turned green the bus went on and
stopped against the car. The signal waits for the intersection to be clear before it gives the next green, so from
2,128 s to the end of the hour nothing moved. On 3.1.8 the same happens to a bus with any vehicle first in that bay, and
to a single-unit truck with any but a car. No hour of the published study stopped for this reason.

In 3.1.9 a vehicle up to 0.2 m past its line is held there like any other that stands at it. This applies at every stage.

## Change log

Changes that can alter a simulated result, with the simulation version (`src/simulation/version.ts`) that carries
them. A fix to an issue above goes here too, with the issue's ID, and the issue's entry says what changed. Changes that
only add an entry to this list, or correct its text, do not appear here.

| Simulation version     | Change                                                                                                                                                                                                                                                                                      | Issues              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 1.0.0                  | Behaviour-preserving TypeScript migration of the legacy engine (legacy core SHA-256 `bf0256c6...`). No simulated result changed; `tests/regression` proves it. No issue was resolved.                                                                                                       | —                   |
| 2.0.0                  | The tracks are checked at every step while a train is at the crossing; a vehicle there only in the 0.4 s before arrival is counted (`trackMargin`), not a strike.                                                                                                                           | KI-27               |
| 2.0.0                  | Under detector failure the unified signal releases Sweetwater after US 78 only through the timed, counted clearance.                                                                                                                                                                        | KI-28               |
| 2.0.0                  | The unified signal raises the zone alarm for a northbound vehicle standing in the zone at any time, not only when Temple Street is next.                                                                                                                                                    | KI-29               |
| 2.0.0                  | The scorecard's stalled-vehicle test passes only once both vehicles waiting behind the stall have been served.                                                                                                                                                                              | KI-30               |
| 2.0.0                  | A scorecard test judges the vehicle it sent; the page disables the controls that change a test's scenario while it runs on the map.                                                                                                                                                         | KI-33               |
| 2.0.0                  | Every seed of a replicated study set gets its own copy of the scripted events.                                                                                                                                                                                                              | KI-19               |
| 2.0.0                  | Recovery after a train is reported per train, with recoveries the next train interrupts censored, and successive trains whose recoveries overlap reported as congestion episodes.                                                                                                           | KI-31               |
| 2.0.0                  | Re-running one stage of the page's scorecard (the recall slider) keeps the other stages' queued tests and the test in progress.                                                                                                                                                             | KI-32               |
| 3.0.0 (in development) | The engine's geometry is a property of each simulation, built for the geometry set of its version. No result of 1.0.0 or 2.0.0 changes (`tests/regression`). 3.0.0 runs on the site geometry set (`data/geometry/site-geometry.json`), so every result of 3.0.0 differs from 2.0.0's.       | KI-06, KI-07, KI-16 |
| 3.0.0 (in development) | A vehicle in the taper of a turn lane holds the through lane until its rear has passed the point where the lane is full width.                                                                                                                                                              | KI-34               |
| 3.0.0 (in development) | Every train is one of the observed trains, drawn whole (direction, speed and length together) from a seeded stream of its own.                                                                                                                                                              | KI-35               |
| 3.0.1 (in development) | A path that is one lane on the ground with another is that lane in the engine: the eastbound right, the northbound left and, at stage 4, the Temple Street right turn leave it where their own lane opens.                                                                                  | KI-36               |
| 3.0.1 (in development) | Vehicles keep their bodies apart on the ground whatever path each is on, and a vehicle does not enter a junction while the way through it is not free.                                                                                                                                      | KI-37               |
| 3.0.1 (in development) | Synthetic traffic makes every movement, by assumed shares of turns; arrival times, headways and vehicle types are unchanged.                                                                                                                                                                | KI-38               |
| 3.0.1 (in development) | Demand is accounted for by movement, restricted demand included. No vehicle moves differently.                                                                                                                                                                                              | KI-39               |
| 3.0.1 (in development) | The faces over the eastbound left lane and the westbound right-turn lane show red while the engine holds those turns, and the left faces of the unified signal follow a plan that prohibits or protects a left. No vehicle's behaviour changes.                                             | KI-40               |
| 3.0.1 (in development) | A vehicle that must yield yields to traffic that could reach the conflict point within the gap or is still on it, a turning vehicle takes the gap its own length needs, and nobody drives into a vehicle across its path. The site geometry set states every crossing of two paths (1.2.0). | KI-41               |
| 3.0.1 (in development) | At the existing signal a southbound driver who leaves Temple Street clear stops at the bar painted north of it.                                                                                                                                                                             | KI-42               |
| 3.0.1 (in development) | The crossing stays closed to road vehicles until the gate arms are up again after a train (8 s from the release of preemption, an assumed time), and a train called while they are going up closes it again at once.                                                                        | KI-44               |
| 3.0.1 (in development) | A vehicle with any part on the tracks is on them, whatever path it is on: a turning tractor-trailer with its trailer across is seen by the train-arrival check.                                                                                                                             | KI-48               |
| 3.0.1 (in development) | Choosing a timing plan on the page restarts the stage under it.                                                                                                                                                                                                                             | KI-49               |
| 3.0.1 (in development) | A study loses no train the engine refuses: it waits and is called when the crossing is free; train calls and releases are recorded at the step they happen.                                                                                                                                 | KI-50               |
| 3.0.1 (in development) | A study's cycle count and zone-hold time start at the end of the warm-up.                                                                                                                                                                                                                   | KI-51               |
| 3.0.1 (in development) | The zone alarm ends a Sweetwater or Temple Street green that is running when it is raised; the controller goes to the clearance, and from it to US 78.                                                                                                                                      | KI-55               |
| 3.0.1 (in development) | At stages 1 to 3 a left out of Temple Street held at the red southbound signal no longer stops a northbound right on red.                                                                                                                                                                   | KI-56               |
| 3.0.1 (in development) | A southbound driver too late to stop at the bar north of Temple Street stops where drivers stopped before KI-42, not in the mouth of Temple Street.                                                                                                                                         | KI-57               |
| 3.0.1 (in development) | With the northbound left protected only, a driver who can no longer stop when its arrow ends goes on rather than being stopped dead.                                                                                                                                                        | KI-58               |
| 3.0.1 (in development) | The northbound left arrow clears through its yellow when its protected interval ends. No vehicle's behaviour changes.                                                                                                                                                                       | KI-59               |
| 3.0.1 (in development) | A vehicle that must hold for a vehicle across its path holds at the nearest such point it can still stop for, and a long vehicle looks ahead to the bar before the track.                                                                                                                   | KI-60               |
| 3.0.1 (in development) | After a train, the unified signal releases Sweetwater or Temple Street only once the gate arms are up (an assumption about the proposed controller).                                                                                                                                        | KI-61               |
| 3.0.1 (in development) | A bay-length study option keeps the taper of the turn lane on the site geometry, and a bay shorter than its taper is refused.                                                                                                                                                               | KI-62               |
| 3.0.1 (in development) | A congestion episode that a later train joins has no clearing time until that train's gates rise.                                                                                                                                                                                           | KI-63               |
| 3.0.1 (in development) | The face of a held turn clears through yellow when the hold begins and stays red while it lasts, and a halted frame keeps the faces of the step before. No vehicle's behaviour changes.                                                                                                     | KI-64               |
| 3.0.1 (in development) | Start the discharge scorecard with the queues at the site stop lines. Only the scripted test changes.                                                                                                                                                                                       | KI-65               |
| 3.0.1 (in development) | A vehicle committed to a junction keeps its way through it until its rear has passed onto its next path, so a tractor-trailer turning out of Temple Street cannot be shut in by a car standing in its trailer's sweep.                                                                      | KI-66               |
| 3.0.1 (in development) | Stale positions hid nearby traffic                                                                                                                                                                                                                                                          | KI-67               |
| 3.0.1 (in development) | Temple right was counted as a left                                                                                                                                                                                                                                                          | KI-68               |
| 3.0.1 (in development) | Scorecard turns recorded as through traffic                                                                                                                                                                                                                                                 | KI-69               |
| 3.0.1 (in development) | Turn bay options left vehicles on the old pavement line                                                                                                                                                                                                                                     | KI-70               |
| 3.0.1 (in development) | An eastbound call could request an unusable arrow                                                                                                                                                                                                                                           | KI-71               |
| 3.0.1 (in development) | Projected bodies jumped at path joins                                                                                                                                                                                                                                                       | KI-72               |
| 3.0.1 (in development) | Hold a northbound right on red for a conflicting articulated westbound left.                                                                                                                                                                                                                | KI-73               |
| 3.0.1 (in development) | Preserve the braking limit beyond a moving leader.                                                                                                                                                                                                                                          | KI-74               |
| 3.0.1 (in development) | Wait for the trailer rear to clear the Temple conflict.                                                                                                                                                                                                                                     | KI-75               |
| 3.0.1 (in development) | Check stopping distance at the actual Temple bar.                                                                                                                                                                                                                                           | KI-76               |
| 3.0.1 (in development) | Keep the interactive Temple maximum at least at its controller default.                                                                                                                                                                                                                     | KI-77               |
| 3.0.1 (in development) | Account for moving-leader clearance under immediate braking.                                                                                                                                                                                                                                | KI-78               |
| 3.0.1 (in development) | Use the active southbound signal at Stage 4.                                                                                                                                                                                                                                                | KI-79               |
| 3.0.1 (in development) | Hold short of the rails or clear on yellow when committed.                                                                                                                                                                                                                                  | KI-80               |
| 3.0.1 (in development) | Adjust tractor paths on all four US 78 lefts and the northbound right.                                                                                                                                                                                                                      | KI-81               |
| 3.0.1 (in development) | Preserve committed claims inside side clearance, hold Temple stop departures for TE turns, and hold turning semis back for Temple departures.                                                                                                                                               | KI-82               |
| 3.0.1 (in development) | Limit eastbound occupancy to the actual northbound right join.                                                                                                                                                                                                                              | KI-83               |
| 3.1.0 (in development) | Model Path A turn lanes and protected dual left turns in Stage 4 only.                                                                                                                                                                                                                      | KI-84, KI-85        |
| 3.1.1 (in development) | Revise Stage 4 evening and post-train timing, preserving the original Path A comparison.                                                                                                                                                                                                    | KI-86               |
| 3.1.7 (frozen)         | Freeze the behavior merged in #39 with independent US 78 arrow endings, actuated extensions, stopped calls and yielding on the Temple bend with KI-91 arrow interlocks in Stage 4.                                                                                                          | KI-92, KI-93, KI-94 |
| 3.1.8 (frozen)         | Stage 4 eastbound taper following, northbound right-on-red yielding and ordinary peak service reservations.                                                                                                                                                                                 | KI-95, KI-96, KI-97 |
| 3.1.8 (frozen)         | Stage 4 advance detection for the northbound queue in the 2023 evening plan.                                                                                                                                                                                                                | KI-98               |
| 3.1.9 (in development) | Every turn bay at every stage: a trailer still in the taper is not the vehicle ahead of a through vehicle beside it.                                                                                                                                                                        | KI-99               |
| 3.1.9 (in development) | Heavy vehicles give way before the outer Temple bend at every stage.                                                                                                                                                                                                                        | KI-100              |
| 3.1.9 (in development) | At the existing signal the first driver turning left from Sweetwater Road waits inside the intersection for a gap or for the oncoming traffic to stop.                                                                                                                                      | KI-101              |
| 3.1.9 (in development) | At the existing signal a southbound vehicle too long to stand beyond the track leaves the railroad stop line only when its way through US 78 is free, and holds it.                                                                                                                         | KI-102              |
| 3.1.9 (in development) | At the existing signal a tractor-trailer that finds no gap to turn left gives up after three minutes and goes straight ahead. Every run reports the drivers who gave up a turn.                                                                                                             | KI-104              |
| 3.1.9 (in development) | At every stage a vehicle that has rolled up to 0.2 m over its line does not enter a junction while something is in its way through it.                                                                                                                                                      | KI-107              |
| 3.1.9 (in development) | Every run reports the longest time a vehicle stood still, and publishing refuses a batch with a stuck vehicle. No vehicle moves differently.                                                                                                                                                | KI-103              |
| 3.1.6 (in development) | KI-91 tests cycle timing and protected-arrow occupancy in Stage 4.                                                                                                                                                                                                                          |
| 3.1.5 (frozen)         | Frozen at the behavior merged in #36, including KI-87 storage, KI-88 geometry and KI-89 service. Further behavior changes require a new version.                                                                                                                                            |
| 3.1.4 (in development) | KI-89 tests protected westbound left service during a PM rail hold.                                                                                                                                                                                                                         |
| 3.1.3 (in development) | KI-88 tests staggered Temple bars and a truck apron without the KI-87 highway widening.                                                                                                                                                                                                     |
| 3.1.2 (in development) | KI-87 extends three US 78 turn bays and changes evening recovery caps on Path A only.                                                                                                                                                                                                       |

### Follow-up review of 3.0.1

KI-70 now carries the measured offset in the through lane's tangent and normal frame when a study option moves a bay opening around a curve. This can change hypothetical bay results. The surveyed inputs and default openings stay unchanged.

- KI-73 also covers an articulated westbound left at the detector when the through green permits a left, its turn is unlocked and the opposing gap is clear.

These switches affect development simulation 3.0.1 only. Reset also discards the last run's temporary signal holds. Previous development measurements do not certify the changed behavior.
