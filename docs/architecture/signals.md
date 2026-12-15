# Signals: decisions, permissions, indications, responses and pictures

The legacy page mixed signal logic into its drawing code. The migrated code separates five things, and each has one
owner. Renderers and UI never compute any of them.

| Concern               | Where                                                                                                                       | What it is                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Controller decisions  | `src/signals/controller.ts` (`ctl13` stages 1 to 3, `ctl4` stage 4), `preemption.ts` (`wantPreempt`), `clearance.ts`        | Which phase runs and which heads it wants green this step (`Wants`)                                                                               |
| Signal indications    | `src/signals/indications.ts` (`updateHeads`, `updateArrows`)                                                                | The authoritative state of every head (`S.heads`: G, Y, R, F) with yellow and all-red timing                                                      |
| Movement permissions  | `src/signals/permissions.ts`                                                                                                | What each turning movement may do now: protected, permitted, permissive, stop or prohibited (railroad lock-out, or a left the stage-4 plan holds) |
| Vehicle responses     | `src/simulation/behavior.ts`, `kinematics.ts`, `vehicles.ts`                                                                | Drivers act on heads and permissions: stop, yield, accept gaps, creep, turn on red                                                                |
| Visual representation | `src/signals/display.ts` (`displayedIndications`; `gateArmTarget`, `flasherPhase`) read by `src/rendering/*` and `src/ui/*` | What each face shows the driver, including derived faces such as the flashing yellow arrows; the drawn crossing gate arms and flashers (KI-22)    |
| Crossing sequence     | `src/signals/crossing-sequence.ts` (`crossingSequence`), read by the site scene of 3.0.x through `src/site/live.ts`         | The phase of the crossing, its flashers and the position of its gate arms as a function of the simulation state: no clock, no state (KI-44)       |

## Heads

`M` US 78 through, `ML` US 78 left arrows, `XS`/`XN` Sweetwater at US 78, `TS` southbound Sweetwater north of Temple
(unified signal), `TL`/`TR` Temple Street, `NLA` northbound left arrow, `TN` a legacy northbound head that is always
green. Stages: 1 existing signal, 2 existing signal with a recall setting, 3 detection pilot, 4 unified signal.

## Permissions

`arrowProtected`, `turnLocked` and `permissiveOnThroughGreen` are the exact expressions the legacy engine used inline;
`behavior.ts` calls them, so a movement's permission is defined once. `movementPermission(sim, key)` summarizes them
for displays, reports and tests and is not read by the engine.

## Displayed indications

`displayedIndications(S)` maps heads to faces exactly as the legacy page's `mlState`, `sbArrowState` and `nlaState`
did. The US 78 left faces show a flashing yellow arrow whenever the through ball is green and the arrow is red, and
the southbound left face shows one whenever the southbound ball is green.

## Preserved discrepancies

Because display and permission are now separate, their disagreements are visible and tested
(`tests/regression/known-defects.test.ts`):

- **KI-01**: during railroad preemption (every stage) and during a stage-4 zone hold, the eastbound left face shows a
  flashing yellow arrow while `turnLocked` prohibits the movement.
- **KI-02**: in the same two situations the westbound right is held while its US 78 ball is green; no blank-out sign
  is shown.

Both follow from one rule: `turnLocked` holds the turns toward the railroad while `S.pre` or `S.zoneHold` is set, and
US 78 can keep its green in both cases. A correction keyed only on preemption would leave the zone-hold case; the
inventory test covers both.

- **KI-24**: under a unified-signal plan that prohibits lefts, the southbound left face flashes yellow for the left
  onto US 78 that `K.noSBL` or `K.noSL` removes from demand, and the northbound left face flashes yellow while
  `K.nlProt` lets that left turn only on its green arrow. `movementPermission` reports both as prohibited
  (`heldByPlan`); the engine applies the same rules inline in `demand.ts` and `behavior.ts`.

They are kept for the baseline and are to be fixed in separate, reviewed changes (see
[known issues](../engineering/known-issues.md)).
