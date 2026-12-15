# Simulation 3.0.1: red-light compliance, intersection conflicts and the unified zone

Simulation 3.0.1 is in development. Nothing here is published, and every number is simulated: counts of what the
model's vehicles did at the model's lines, on the reconstructed site ([site reconstruction](site-reconstruction.md)).
None of it is an observation of the intersection.

The page showed vehicles that appeared to run red lights. This note says how every controlled movement was
instrumented, what was found on 3.0.0, what 3.0.1 corrects (each correction a switch of its own, with its known
issue: [KI-40](known-issues.md), KI-41, KI-42), and what the proposed unified signal does against its own operating
principle at stage 4 (KI-21, KI-43), which is an engineering outcome and is not corrected.

## The instrument

`src/site/compliance.ts` observes a running simulation and changes nothing in it: it calls no engine function that
writes, adds no field to the state, and a run observed is to the bit the run unobserved
(`tests/unit/compliance-observer.test.ts`). `scripts/site/compliance-audit.ts` runs it headless.

For every controlled line a vehicle's front bumper passes it records the vehicle (id, type), its movement, the time,
the bumper's position, the line, the face its driver reads and what it displayed (`displayedIndications`), the head
the engine read and its state, the permission (`movementPermission` for a turning movement, the head for a through
one), the speed, and a class with the reason in words.

The lines are the engine's own, on whatever path the vehicle is on when it passes them: the stop bars at US 78
(`K.xLine`, `K.nbLine`, `K.xEB`, `K.xWB`, each turn's `TURN[...].stop`), the bars at the railroad (`K.rrLine`,
`K.nbRR`), the Temple Street stop line (`K.tStop`) and, at stage 4, the unified signal's entry line north of Temple
Street (`K.tLine`) and the two paired repeater locations (`K.xLine` southbound, `K.nbTLine` northbound).

| Class                  | What it is                                                                                                                                                    | How it is verified, independently of the engine's own notes                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `protected`            | A green arrow, or the Temple Street phase of the unified signal, which runs alone                                                                             | The arrow head is green when the bumper passes the line                                                                                 |
| `green`                | A green ball, for a movement that does not have to yield                                                                                                      | The head is green                                                                                                                       |
| `permissive`           | A turn that must yield: on a flashing yellow arrow, or a left on a green ball                                                                                 | The head states that make the face flash; whether it yielded is the footprint check below                                               |
| `right-on-red`         | A right turn on red after a complete stop                                                                                                                     | The vehicle stood at rest within 0.8 m of the line for 1 s or more (measured from its speed and position), and no rule forbids the turn |
| `committed`            | Entered on yellow, unable to stop when the yellow began                                                                                                       | The engine's stopping rule (3 m/s²) evaluated by the observer at the step the yellow began, from the vehicle's position and speed then  |
| `preemption-clearance` | The track-clearance green of railroad preemption (stages 1 to 3)                                                                                              | The southbound head is green while a train is called                                                                                    |
| `repeater-traverse`    | Stage 4: passing a paired repeater location, which is not a stop line at that stage                                                                           | The line is one of the two repeater locations; what the repeater showed is recorded                                                     |
| `stop-sign`            | Temple Street under stop control (stages 1 to 3), after a complete stop                                                                                       | At rest within 0.8 m of the line for 1 s or more                                                                                        |
| `rail-clear`           | A bar at the railroad, no train called                                                                                                                        |                                                                                                                                         |
| `rail-warning`         | A bar at the railroad while a train is called and the gates are not yet counted down                                                                          | Preemption active, `gateOn()` false                                                                                                     |
| `rail-committed`       | A bar at the railroad with the gates down, unable to stop when they came down                                                                                 | The engine's rule (6.5 m/s²) evaluated by the observer at the step the gates came down                                                  |
| `unauthorized`         | Everything else: on red, on yellow though able to stop, a right on red without a stop or where none applies, a held movement, the gates down and able to stop | No other class could be proved                                                                                                          |

`tests/unit/compliance-observer.test.ts` pushes vehicles over a red line, over a line on yellow, and through a right
turn without a stop, behind the engine's back, and checks that each is reported as unauthorized: a detector that
cannot fail proves nothing.

It also keeps, step by step: the seconds each face shows "go" for a movement the engine holds, or "stop" for one it
allows; where vehicles come to rest first in line, against the lines; under the unified signal, every vehicle
standing in the clear zone with the observer's reading of why, and every stop at a paired repeater location; and,
with the paths of the site, every time the footprints of two vehicles on conflicting movements (paths that cross, or
turns into the same lane) overlap inside a junction. A footprint is a chain of discs of the vehicle's width along its
path from bumper to bumper, so it follows the curve of a turn.

```bash
node scripts/site/compliance-audit.ts                       # 3.0.0 and 3.0.1, four stages, 2023 AM and PM, trains
node scripts/site/compliance-audit.ts --versions 3.0.0 --add KI-41 --stages 1 --profiles 2023PM --seeds 71
node scripts/site/compliance-audit.ts --lines               # the engine's stop lines against the painted bars
node scripts/site/compliance-audit.ts --records out.jsonl   # every crossing record
```

## The engine's lines and the painted bars

Every line the engine stops vehicles at is the stop station of a lane of the lane model
(`data/site/roadway.json`), carried into `data/geometry/site-geometry.json` by its generator. The point of each path
at its line lies on the approach edge of the lane's bar to the centimetre:

| Path         | Line (engine)          | Along the path | Lane               | Bar painted | Off the bar |
| ------------ | ---------------------- | -------------- | ------------------ | ----------- | ----------- |
| SB           | `K.tLine` (stage 4)    | 312.24 m       | `sww-n-sb`         | 0.85 m      | 0.00 m      |
| SB           | `K.rrLine`             | 337.25 m       | `sww-x-sb-box`     | 0.75 m      | 0.00 m      |
| SB, SR, SL   | `K.xLine`              | 352.40 m       | `sww-x-sb-us78`    | 0.85 m      | 0.00 m      |
| NB, NR       | `K.nbLine`             | 305.56 m       | `sww-s-nb`         | 0.85 m      | 0.00 m      |
| NB           | `K.nbRR`               | 335.59 m       | `sww-x-nb-bar`     | 0.9 m       | 0.00 m      |
| NL           | `TURN.NL.stop`         | 302.91 m       | `sww-s-nb-left`    | 0.7 m       | 0.00 m      |
| EB0          | `K.xEB`                | 316.65 m       | `us78w-eb-through` | 0.6 m       | 0.00 m      |
| EL           | `TURN.EL.stop`         | 316.86 m       | `us78w-eb-left`    | 0.6 m       | 0.00 m      |
| ER           | `TURN.ER.stop`         | 317.70 m       | `us78w-eb-right`   | none        | 0.00 m      |
| WB0          | `K.xWB`                | 381.76 m       | `us78e-wb`         | 0.6 m       | 0.00 m      |
| WL           | `TURN.WL.stop`         | 382.73 m       | `us78e-wb-left`    | 0.6 m       | 0.00 m      |
| WR           | `TURN.WR.stop`         | 381.87 m       | `us78e-wb-right`   | none        | 0.00 m      |
| TL, TR       | `K.tStop`              | 434.56 m       | `temple-wb`        | 0.7 m       | 0.00 m      |
| NB (stage 4) | `K.nbTLine` (repeater) | 364.71 m       | none               |             |             |

The two US 78 right-turn lanes have no bar: their lines are taken level with the through lane beside them
(eastbound: unresolved in the image; westbound: not painted). The northbound repeater location is the point of the
northbound path abreast of the Temple Street stop line; nothing is painted there and nothing stops there.

So stop-line geometry is not why vehicles appear to run a red. One stopping location did not agree with a bar: at
stages 1 to 3 a southbound driver keeping the mouth of Temple Street clear stopped 2.6 m past the bar painted north of
it (KI-42, below).

## What 3.0.0 does

Simulation 3.0.0, 24 runs: the four stages, the 2023 AM and PM hours, seeds 20261212, 71 and 72, 60 minutes after a
2-minute warm-up, a train every 15 minutes (`node scripts/site/compliance-audit.ts --versions 3.0.0 --minutes 60
--trains 900`): 24.8 simulated hours. Each row is three runs.

| Stage | Hour    | Crossings | Protected | Green  | Permissive | Right on red | Committed | Track clearance | Repeater passed | Stop sign | Rail bar, no train | Rail bar, warning | Rail bar, gates down, committed | Unauthorized | Stopped in one step |
| ----- | ------- | --------- | --------- | ------ | ---------- | ------------ | --------- | --------------- | --------------- | --------- | ------------------ | ----------------- | ------------------------------- | ------------ | ------------------- |
| 1     | 2023 AM | 5,658     | 400       | 3,440  | 238        | 245          | 120       | 14              | 0               | 158       | 1,034              | 8                 | 1                               | **0**        | 9                   |
| 1     | 2023 PM | 7,106     | 601       | 3,920  | 309        | 175          | 161       | 13              | 0               | 229       | 1,688              | 9                 | 1                               | **0**        | 9                   |
| 2     | 2023 AM | 5,719     | 396       | 3,500  | 253        | 226          | 122       | 15              | 0               | 162       | 1,035              | 9                 | 1                               | **0**        | 8                   |
| 2     | 2023 PM | 7,065     | 603       | 3,874  | 291        | 189          | 160       | 14              | 0               | 226       | 1,702              | 5                 | 1                               | **0**        | 9                   |
| 3     | 2023 AM | 5,638     | 393       | 3,392  | 230        | 252          | 129       | 12              | 0               | 162       | 1,061              | 7                 | 0                               | **0**        | 6                   |
| 3     | 2023 PM | 7,070     | 578       | 3,870  | 308        | 197          | 151       | 10              | 0               | 232       | 1,718              | 6                 | 0                               | **0**        | 7                   |
| 4     | 2023 AM | 6,881     | 473       | 3,587  | 340        | 140          | 130       | 0               | 939             | 0         | 1,264              | 8                 | 0                               | **0**        | 7                   |
| 4     | 2023 PM | 8,413     | 685       | 3,856  | 380        | 92           | 145       | 0               | 1,465           | 0         | 1,779              | 11                | 0                               | **0**        | 5                   |
| All   |         | 53,550    | 4,129     | 29,439 | 2,349      | 1,516        | 1,118     | 78              | 2,404           | 1,169     | 11,281             | 63                | 4                               | **0**        | 60                  |

**The engine lets no vehicle past a red.** In 53,550 crossings there is not one unauthorized entry. The engine caps a
vehicle at its line for as long as its head is red and decides once, when a yellow begins, whether it stops. What a
viewer takes for a vehicle running a red is one of these:

| What is seen                                                                                               | Class or measure on 3.0.0 (24 runs, 24.8 h)                                               | Root cause                                                                                                                                                                                                                                      | In 3.0.1                                                                                  |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| A right turn on a red ball                                                                                 | `right-on-red`: 1,516, each after a measured stop of 1 s or more                          | Lawful: the northbound right and the two US 78 rights, where no rule of the arrangement forbids it                                                                                                                                              | Unchanged                                                                                 |
| A left turning under a red arrow, or across a green ball                                                   | `permissive`: 2,349                                                                       | Lawful: the flashing yellow arrow (US 78 lefts, northbound left), or a southbound left on its green ball. Whether the turn yielded is the next row but two                                                                                      | Unchanged                                                                                 |
| A vehicle entering as the signal turns red                                                                 | `committed`: 1,118                                                                        | Lawful: on yellow, unable to stop at 3 m/s² when it began                                                                                                                                                                                       | Unchanged                                                                                 |
| A southbound vehicle crossing US 78 while a train is called                                                | `preemption-clearance`: 78                                                                | The track-clearance green of the existing signal                                                                                                                                                                                                | Unchanged                                                                                 |
| A flashing yellow arrow, or a green ball over the right-turn lane, with a queue held under it for a train  | 19,416 s for the eastbound left and the same for the westbound right; 52 s in a zone hold | **Displayed indication.** The face is derived from the heads; the engine holds the turn by a rule the heads do not carry (KI-01, KI-02)                                                                                                         | **Corrected (KI-40)**: the face shows the hold                                            |
| At stage 4, vehicles passing the southbound head at US 78, or the northbound head at Temple Street, on red | 1,089 of 2,404 passages of a repeater location                                            | **The proposal's control arrangement.** A repeater copies its entry signal. A vehicle that entered by another signal (Temple Street; a US 78 turn), or that is still in the zone when its own entry signal ends, passes it red. Not a stop line | **Not corrected: an engineering outcome (KI-43)**                                         |
| A vehicle turning into the side of another, or driving through one                                         | 102 footprint overlaps of conflicting movements                                           | **Vehicle behaviour.** Gap rules read a present speed and one path; nothing stops for a vehicle across its path (KI-41)                                                                                                                         | **Corrected (KI-41)**                                                                     |
| A southbound vehicle standing over the bar north of Temple Street                                          | 45 and 47 vehicles an hour at stage 1 (AM, PM; seed 71), every one 2.6 m past the bar     | **Stopping location.** The keep-clear rule stops at the point where a left into Temple Street begins, 2.6 m past the bar (KI-42)                                                                                                                | **Corrected (KI-42)**                                                                     |
| A vehicle stopping dead at its line                                                                        | 60 vehicles brought to rest in one step from more than 1.5 m/s                            | **Vehicle behaviour.** The engine's clamp when a limit closes in front of a moving vehicle (a permissive left as its gap closes)                                                                                                                | Not corrected: not a signal matter; counted                                               |
| A vehicle driving onto the crossing with the lights flashing                                               | `rail-warning`: 63; `rail-committed`: 4                                                   | The engine stops vehicles for the gates, which it counts as down 3 s (12 s under the unified signal) after the train is called; before that, vehicles go on. At stage 4 these are vehicles clearing the zone                                    | Unchanged here (the crossing sequence is corrected separately)                            |
| A head showing an indication for a lane it does not control                                                | Not measured here                                                                         | **Drawn equipment.** Which head shows which face is decided in `src/site/actors/placements.ts` by estimated rules: one face (`ML`) for both US 78 lefts, the through ball over each right-turn lane, no northbound repeater at Temple Street    | The faces each head must show are in the table below; the equipment is rebuilt separately |

## The corrections

Each is a switch of 3.0.1 (`src/simulation/version.ts`), tied to its known issue, and tested on its own against the
same engine and geometry without it.

- **KI-40**, displayed indication. A face never shows "go" for a movement the engine holds. No vehicle's behaviour
  changes (`tests/unit/face-permission.test.ts`: 3.0.0 with and without it, to the bit).
- **KI-41**, vehicle behaviour. A vehicle that must yield yields to traffic that is physically in the way, and nobody
  drives into a vehicle across its path (`tests/unit/yield-rules.test.ts`).
- **KI-42**, stopping location. A southbound driver keeping Temple Street clear stops at the painted bar.

1.0.0 and 2.0.0 are not touched: every rule is guarded by its switch, the model geometry states no crossings, and
`tests/regression` passes unchanged, known defects included.

## What 3.0.1 does

Simulation 3.0.1, the acceptance suite (`npm run test:site`, `tests/site/signal-compliance.test.ts`): the four
stages, the 2023 AM and PM hours, the same three seeds, 20 minutes after a 2-minute warm-up, a train every
10 minutes: 24 runs, 8.8 simulated hours. Each row is three runs. The runs are shorter than those of the table for
3.0.0, so the counts compare as rates, not as totals.

| Stage | Hour    | Crossings | Protected | Green | Permissive | Right on red | Committed | Track clearance | Repeater passed | Stop sign | Rail bar, no train | Rail bar, warning | Rail bar, gates down, committed | Unauthorized | Stopped in one step |
| ----- | ------- | --------- | --------- | ----- | ---------- | ------------ | --------- | --------------- | --------------- | --------- | ------------------ | ----------------- | ------------------------------- | ------------ | ------------------- |
| 1     | 2023 AM | 1,825     | 126       | 1,144 | 88         | 72           | 36        | 7               | 0               | 54        | 295                | 2                 | 1                               | **0**        | 0                   |
| 1     | 2023 PM | 2,176     | 184       | 1,222 | 107        | 45           | 44        | 4               | 0               | 71        | 495                | 2                 | 2                               | **0**        | 0                   |
| 2     | 2023 AM | 1,792     | 131       | 1,144 | 80         | 60           | 31        | 3               | 0               | 51        | 291                | 1                 | 0                               | **0**        | 4                   |
| 2     | 2023 PM | 2,220     | 169       | 1,248 | 104        | 50           | 42        | 6               | 0               | 70        | 529                | 2                 | 0                               | **0**        | 1                   |
| 3     | 2023 AM | 1,916     | 135       | 1,178 | 79         | 79           | 36        | 6               | 0               | 52        | 349                | 1                 | 1                               | **0**        | 1                   |
| 3     | 2023 PM | 2,251     | 164       | 1,264 | 120        | 41           | 41        | 4               | 0               | 72        | 542                | 3                 | 0                               | **0**        | 2                   |
| 4     | 2023 AM | 2,145     | 147       | 1,158 | 107        | 38           | 36        | 0               | 277             | 0         | 379                | 3                 | 0                               | **0**        | 1                   |
| 4     | 2023 PM | 2,524     | 202       | 1,155 | 124        | 25           | 47        | 0               | 439             | 0         | 531                | 1                 | 0                               | **0**        | 1                   |
| All   |         | 16,849    | 1,258     | 9,513 | 809        | 410          | 313       | 30              | 716             | 370       | 3,411              | 15                | 4                               | **0**        | 10                  |

In every one of these runs the suite also asserts, and found: no second of disagreement between a face and its
movement's permission (3.0.0: 19,416 s for each of the two turns toward the railroad, and 3,866 s for the southbound
turns at stage 4), no footprint overlap of conflicting movements (3.0.0: 102), and no train meeting a vehicle. The
same holds in its runs of synthetic light and heavy traffic at every stage, and with the scenarios
`K.preemptPermissive` and `K.abreast` on (`tests/site/signal-scenarios.test.ts`). With `K.preemptPermissive` on, no
turn toward the crossing crossed its stop line while a train was called in these runs: with the gates down there is
no room beyond, and 10 to 12 vehicles a run were held for want of it, none with the scenario off.

The right turns on red, the permissive lefts, the entries on yellow and, at stage 4, the passages of a red repeater
are still there, and a viewer will still see them: they are lawful, or they are the proposal's.

## What the corrections cost

Each correction on its own, added to 3.0.0, and all of them (3.0.1): one seed (71), 62 minutes, a train every
15 minutes, mean delay per vehicle in seconds. This shows that each switch does something of a plausible size and
direction. It is not a study: one seed does not separate an effect of some tens of seconds from the variation between
runs, and nothing of it is published.

| Stage, hour | Version       | Eastbound                                                                  | Westbound | Northbound | Southbound | Temple Street | Unserved at the end | Stopped on the track 2 s or more |
| ----------- | ------------- | -------------------------------------------------------------------------- | --------- | ---------- | ---------- | ------------- | ------------------- | -------------------------------- |
| 1, 2023 AM  | 3.0.0         | 274                                                                        | 42        | 103        | 956        | 113           | 115                 | 4                                |
| 1, 2023 AM  | 3.0.0 + KI-41 | 103                                                                        | 43        | 103        | 843        | 147           | 42                  | 6                                |
| 1, 2023 AM  | 3.0.0 + KI-42 | the run stopped at 1,498 s: a train met a vehicle on the track (see KI-41) |           |            |            |               |                     |                                  |
| 1, 2023 AM  | 3.0.1         | 99                                                                         | 48        | 104        | 973        | 146           | 68                  | 5                                |
| 1, 2023 PM  | 3.0.0         | 112                                                                        | 142       | 84         | 139        | 98            | 36                  | 0                                |
| 1, 2023 PM  | 3.0.0 + KI-41 | 109                                                                        | 143       | 91         | 111        | 140           | 36                  | 0                                |
| 1, 2023 PM  | 3.0.0 + KI-42 | 110                                                                        | 145       | 90         | 125        | 134           | 36                  | 1                                |
| 1, 2023 PM  | 3.0.1         | 121                                                                        | 162       | 87         | 185        | 176           | 37                  | 0                                |
| 4, 2023 AM  | 3.0.0         | 134                                                                        | 39        | 146        | 143        | 131           | 21                  | 14                               |
| 4, 2023 AM  | 3.0.0 + KI-41 | 137                                                                        | 59        | 133        | 148        | 148           | 21                  | 8                                |
| 4, 2023 AM  | 3.0.0 + KI-42 | 134                                                                        | 39        | 146        | 143        | 131           | 21                  | 14                               |
| 4, 2023 AM  | 3.0.1         | 137                                                                        | 59        | 133        | 148        | 148           | 21                  | 8                                |

KI-40 changes no vehicle and is not in the table. KI-42 does nothing at stage 4, as it should. Temple Street waits
longer with KI-41: its drivers no longer pull out in front of traffic 4 to 6 s away. In the stage 1 AM run on 3.0.0 US 78 stayed red through a whole train (207 s) behind a vehicle standing at the
northbound bar, which is where the eastbound 274 s comes from. The southbound delays of the AM hour at stage 1 are those of an approach that does not clear between
trains on this demand.

## The faces each signal head shows

For the equipment of the site scene. Each head shows one key of `displayedIndications()`; nothing else decides an
indication. `EBL`, `WBL` and `WBR` exist in every version and differ from `ML`, `ML` and `M` only where KI-40 is
corrected.

| Approach and lane                                            | Kind of face              | Stages 1 to 3      | Stage 4                                                           |
| ------------------------------------------------------------ | ------------------------- | ------------------ | ----------------------------------------------------------------- |
| Eastbound US 78, left lane (`us78w-eb-left`)                 | Left arrow (four section) | `EBL`              | `EBL`                                                             |
| Eastbound US 78, through lane (`us78w-eb-through`)           | Ball                      | `M`                | `M`                                                               |
| Eastbound US 78, right lane (`us78w-eb-right`)               | Ball                      | `M`                | `M`                                                               |
| Westbound US 78, left lane (`us78e-wb-left`)                 | Left arrow                | `WBL`              | `WBL`                                                             |
| Westbound US 78, through lane (`us78e-wb`)                   | Ball                      | `M`                | `M`                                                               |
| Westbound US 78, right lane (`us78e-wb-right`)               | Ball                      | `WBR`              | `WBR`                                                             |
| Northbound Sweetwater at US 78, left lane (`sww-s-nb-left`)  | Left arrow                | `NLA`              | `NLA`                                                             |
| Northbound Sweetwater at US 78, shared lane (`sww-s-nb`)     | Ball                      | `XN`               | `XN`: the primary northbound entry control                        |
| Northbound Sweetwater at Temple Street                       | Ball                      | no head            | `XN`: the paired northbound repeater, the same key as its primary |
| Southbound Sweetwater north of Temple Street (`sww-n-sb`)    | Ball                      | no head            | `SB`: the primary southbound entry control                        |
| Southbound Sweetwater at US 78 (`sww-x-sb-us78`), ball       | Ball                      | `SB`               | `SB`: the paired southbound repeater, the same key as its primary |
| Southbound Sweetwater at US 78 (`sww-x-sb-us78`), left arrow | Left arrow                | `SBL`              | `SBL`                                                             |
| Westbound Temple Street, left                                | Ball                      | no head: stop sign | `TL`                                                              |
| Westbound Temple Street, right                               | Ball                      | no head: stop sign | `TR`                                                              |

`SB` is the southbound head of the stage: `XS` at the existing signal, `TS` under the unified one. A repeater and its
primary read the same key, so they cannot differ. `ML` remains for the earlier page's panel and views; a head over a
lane should not read it.

## Observed indication, assumed permission

The requester reports the eastbound left's face flashing yellow while a train occupied the crossing. That is the one
observed indication in this matter, and it is a report, not a record. Everything else is assumed and is marked so:

- that the existing controller holds the two turns toward the crossing during preemption (the default, at every
  stage), and what it would display while it did: 3.0.1 displays the hold (KI-40);
- under `K.preemptPermissive` (stages 1 to 3, off unless set), that drivers may turn on the reported indication when
  there is a gap and room beyond. The engine then follows the faces, which show the flashing arrow and the green ball.

Both readings are consistent in 3.0.1: at no step does a face show "go" for a held movement
(`tests/site/signal-scenarios.test.ts`). Which is the existing operation cannot be said without controller records.

## Stage 4: the unified intersection's operating principle

The principle: from the bar north of Temple Street (`K.tLine`) to the far side of US 78, the railroad crossing
included, is one intersection with no intended storage. A vehicle that enters has a receiving path to complete its
movement. The southbound head at US 78 and the northbound head at Temple Street are paired repeaters of the two
entry signals and stop nobody.

Two different things are said about it, and `tests/site/unified-zone.test.ts` keeps them apart.

**Acceptance of the simulation.** The engine has no stopping control inside the zone: `K.xLine` southbound and
`K.nbTLine` northbound are not stop lines at stage 4, no rule stops a vehicle for a repeater's indication, and in
every run below every stop at a repeater location has another cause, which the observer names. No entry is
unauthorized, no vehicle is driven into, and display and permission agree, under every arrangement and condition
tried.

**Engineering outcome of the proposal.** Whether the zone stays clear. Where it does not, nothing was prohibited,
discarded or redesigned to make it: the criterion is written out, marked `it.fails`, and tied to KI-21 or KI-43.

Runs: simulation 3.0.1, stage 4, 20 minutes after a 2-minute warm-up, a train every 10 minutes unless stated
(`tests/site/unified-zone.test.ts`, which prints these figures). The three arrangements: the 2023 AM hour on seeds 71
and 72 and the PM hour on seed 71. The conditions: the AM and the PM hour on seed 71. "Stood" is at rest in the zone
for 1 s or more, the engine's own threshold; the causes are the observer's reading of the engine's state.

| Arrangement and condition                                    | Runs | Stood in the zone: vehicles | Seconds | By cause                                                                                                               | Stops at a repeater location | Stopped on the track 2 s or more | Passed a repeater not green, of passages |
| ------------------------------------------------------------ | ---- | --------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------- | -------------------------------- | ---------------------------------------- |
| Arrangement C                                                | 3    | 30                          | 389     | a left waiting for its gap, and the queue behind it 313 s; the bar at the track: no room beyond it yet 74 s; other 1 s | 7                            | 5                                | 157 of 309                               |
| Arrangement P                                                | 3    | 0                           | 0       | none                                                                                                                   | 0                            | 0                                | 140 of 334                               |
| Arrangement S                                                | 3    | 0                           | 0       | none                                                                                                                   | 0                            | 0                                | 131 of 285                               |
| Arrangement C, two abreast in the flare                      | 2    | 16                          | 191     | a left waiting for its gap, and the queue behind it 148 s; the bar at the track: no room beyond it yet 42 s; other 1 s | 4                            | 2                                | 111 of 216                               |
| Arrangement P, receiving lane blocked                        | 2    | 0                           | 0       | none                                                                                                                   | 0                            | 0                                | 49 of 107                                |
| Arrangement P, a train every 240 s                           | 2    | 0                           | 0       | none                                                                                                                   | 0                            | 0                                | 22 of 65                                 |
| Arrangement P, upstream detection failed                     | 2    | 0                           | 0       | none                                                                                                                   | 0                            | 0                                | 94 of 218                                |
| Arrangement P, a vehicle stalled north of the track for 90 s | 2    | 4                           | 138     | the stalled vehicle 102 s; behind the stalled vehicle 31 s; US 78 still green, at the southbound repeater location 4 s | 1                            | 0                                | 109 of 237                               |
| Arrangement P, a vehicle stalled south of the track for 90 s | 2    | 8                           | 160     | the stalled vehicle 99 s; behind the stalled vehicle 61 s; other 1 s                                                   | 0                            | 3                                | 111 of 240                               |

No train met a vehicle in any of these runs. The vehicles that stood under arrangement C were 28 cars, a single-unit
truck and a combination truck.

Arrangement C is the proposal as drawn (southbound lefts allowed). P prohibits the southbound left onto US 78 and
into Temple Street, whose arrivals then leave the demand (KI-05: they are not rerouted, and that demand is not served
by the arrangement), and lets the northbound left turn only on its green arrow. S splits Sweetwater's two directions.

The request's nine points, in its order:

1. **Vehicles waiting for permissive left turns inside the zone.** Under C they do, at two places: the southbound
   left onto US 78 waits for a gap in northbound traffic at the US 78 stop bar's position, which is the southbound
   repeater location, and the southbound left into Temple Street waits at its turn. Both are inside the zone, and
   the queue behind the first stands back over the track. This is KI-21, on the site as on the model. It is not a
   defect of the simulation: the arrangement lets a left turn across opposing traffic and gives it nowhere outside
   the zone to wait. Under P and S no vehicle stood in the zone.
2. **Entry without receiving space.** Every entry asks for it (`exitRoom`): the southbound entry at the bar north of
   Temple Street, the northbound entry at US 78, the Temple Street left, and each turn from US 78. No vehicle stood in
   the zone for want of receiving space beyond US 78 in any run. With the receiving lane blocked
   (`S.flags.blocked`) the controller withholds the southbound and Temple Street greens: no vehicle stood in the
   zone, and the demand that could not enter waited off the edge of the model, counted.
3. **Several vehicles competing for the same downstream storage.** The count a vehicle makes before entering
   includes every vehicle already committed to the same exit: those ahead on the lane, those on a turn into it, and a
   Temple Street left past its line. Entries from different approaches are separated by the phases. No case of two
   vehicles let in for one space was found.
4. **Stopping at the paired repeater locations.** Never for the repeater. Under C the southbound left waits there for
   its gap (point 1). After a stall north of the track one vehicle stopped there because US 78 was still green
   (point 6). At the northbound repeater location no vehicle stopped in any run.
5. **Queue spillback across the railroad.** A vehicle holds at the bar before the track when there is no receiving
   space or the vehicle ahead is slow and there is no room beyond the track; a driver who is not cautious follows a
   moving vehicle over the track without room beyond it (a rule of the driver model at every stage). Under C the
   vehicle behind a waiting left therefore stops on the track. Under P and S no vehicle stopped on the track.
6. **Stalled vehicles and recovery.** A vehicle stalled in the zone is reported after 4 s (the zone alarm), Sweetwater
   and Temple Street are locked out, and US 78 runs only while the stalled vehicle is clear of it. The vehicles that
   had entered behind it stand in the zone until it moves; behind a stall between the track and US 78 they stand on
   the track. When a vehicle stalled north of the track drives on, US 78 is still green and a vehicle stops at the
   southbound repeater location until it is red. No run stopped, and no train met a vehicle.
7. **Detector failure.** With the upstream detection failed (`S.flags.fault`), the controller falls back to
   recall and releases Sweetwater only through the timed clearance (KI-28). No vehicle stood in the zone, no entry
   was unauthorized, and no train met a vehicle. What the timed clearance cannot see is KI-04's subject and was not
   re-examined here.
8. **Railroad preemption during active movements.** When a train is called every head but US 78's goes to yellow at
   once; vehicles already in the zone drive on over the track (these are the `rail-warning` crossings at stage 4),
   and US 78 gets its green only when the track and everything south of it is empty. With a train every four minutes no vehicle stood in the zone, none was on the track
   when a train arrived, and the gates held none inside it.
9. **Vehicles entering from US 78 during railroad activity.** None: the eastbound left and the westbound right are
   held from the moment a train is called until 3 s after it has cleared, and with KI-40 their faces show it. No
   vehicle of either movement crossed its stop line while a train was called, in any run. With the crossing sequence
   of KI-44 the crossing stays closed for the 8 s the arms take to rise after that release, and the two turns were
   released with the preemption: a left placed at its stop line at the release crossed it 6.9 s later, before the
   arms were up (`tests/unit/face-permission.test.ts`). They are now held until the arms are up
   (`turnLocked`, under KI-44's switch), and their faces show it. The runs of this note were made before KI-44 and
   this rule were merged.

What the proposal cannot do on this evidence (KI-43): keep vehicles from passing a red repeater (every vehicle that
entered by Temple Street or by a turn from US 78 does: in three runs of arrangement C, all 55 that came out of Temple Street, 27 of the 28 eastbound lefts and all 7 westbound rights), keep the zone clear with southbound lefts allowed
(KI-21), and keep it clear around a stalled vehicle.

## What is not done

- The table of heads of the site scene (`SIGNAL_HEADS`, `src/site/actors/placements.ts`) agrees with the table above
  except for three faces, which read the legacy keys: the eastbound left lane (`ML`, should be `EBL`), the westbound
  left lane (`ML`, should be `WBL`, the same indication) and the westbound right-turn lane (`M`, should be `WBR`).
  Until the first and the third are changed the scene shows KI-01 and KI-02 as before even on 3.0.1: a flashing
  arrow and a green ball over turns the engine holds. The earlier page's panel has one lamp for both US 78 left
  faces.
- The engine's clamp (a vehicle brought to rest in one step) is counted, not corrected.
- Vehicles entering the crossing between the call of a train and the moment the crossing closes are counted
  (`rail-warning`), not judged: when the lights flash and when the arms move is the crossing sequence's matter
  (KI-44, made separately; the measurements here were made before it).
- Nothing here was measured in the field, and no study was run: the runs are checks of behaviour on a few seeds.
