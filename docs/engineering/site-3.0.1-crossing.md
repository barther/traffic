# The railroad crossing in simulation 3.0.1

Simulation 3.0.1 is in development. Nothing here is a published result, and nothing here describes the equipment at
crossing 726570V: every time of the sequence below is an assumption, identified as one in
`data/timing/railroad.json`, until records of the railroad or of the signal agency are available. What this note
records is how the model's crossing works, what was wrong with it in 3.0.0, and what was measured before and after.
The issue is KI-44 in the [known issues](known-issues.md).

## What was wrong

The page of 3.0.0 had three timings for the gates, each on its own:

| Where                                                | What it decided                                                                                               | On which clock              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `gateOn()`, `src/signals/crossing.ts`                | From when vehicles stop at the gate lines: 3 s after the call at stages 1 to 3, 12 s under the unified signal | Simulated time              |
| `gateArmTarget()`, `src/signals/display.ts`          | When the drawn arms' target flips to "down": 5 s and 14 s after the call, literals of the legacy page (KI-22) | Simulated time              |
| `Equipment.update()`, `src/site/actors/equipment.ts` | How the arms move toward the target: one ninth of their travel per second, at most a quarter second per frame | Real time, from `viewer.ts` |

The third is the defect. At 1x the arms took 9 real seconds, which is 9 simulated seconds. At 12x the same 9 real
seconds are 108 simulated seconds, and the train is called only 28 s before it arrives. The arms also kept moving
while the simulation was paused, and how far they got in a frame depended on the frame rate.

### Measured on the 3.0.0 page

Commit `4172b94`, `?simulation=3.0.0`, stage 1, an eastbound train called with the page's own rule (observation T3:
28 mph, 7,103 ft; it arrives 28 s after the call), headless Chromium with software WebGL drawing 3 to 4 frames a
second in a 360 by 260 window. The arm position is read from the scene every frame
(`sweetwaterSite.debug.equipment().arm`); times are simulated seconds.

| Playback | Arms start to move | Arms down          | When the train arrives            | Arms up after the release |
| -------- | ------------------ | ------------------ | --------------------------------- | ------------------------- |
| 1x       | 5.1 s after call   | 8.7 s after call   | down for 19.3 s                   | 3.6 s                     |
| 4x       | 5.2 s              | 19.6 s             | down for 8.4 s                    | 14.2 s                    |
| 12x      | 6.0 s              | not before arrival | **53 % down**, 56 % a frame later | 35.8 s                    |

At this frame rate the page's driver runs slower than real time (it counts at most 0.1 s of a frame), which makes
these figures better than a faster machine gives. By the rule itself, at 60 frames a second the arms take 9 real
seconds, so they are down 14 s after the call at 1x, 41 s after it at 4x (the train arrives at 28 s with the arms 64 %
down) and 113 s after it at 12x (21 % down at arrival). Those three are derived from the code, not measured.

## The sequence

One function, `crossingSequence(S)` in `src/signals/crossing-sequence.ts`, gives the phase, the flashers and the arm
position for the simulation state. It reads `S.pre`, `S.preEndT`, `S.trains`, `S.stage` and the times of the data
file. It has no state and no clock.

| Step | What happens                    | When                                                                                  | Stages 1 to 3                    | Unified signal (stage 4) |
| ---- | ------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------- | ------------------------ |
| 1    | Railroad preemption begins      | The train is called (`S.pre.start`); it arrives `warn` seconds later                  | 0 s                              | 0 s                      |
| 2    | The flashers start              | `lightsLead` before the arms move                                                     | 0 s                              | 9 s                      |
| 3    | The arms start to come down     | The engine's gate delay after the call: `gateOn()` turns true, vehicles stop entering | 3 s                              | 12 s                     |
| 4    | The arms are down               | `gateDescent` later                                                                   | 15 s                             | 24 s                     |
| 5    | The train occupies the crossing | `Train.arriveAt`                                                                      | 28 s                             | 34 s                     |
| 6    | The last car has cleared        | `trainClearAt(train)`: the train's length plus 8 m of crossing, at its speed          | 1 to 5.5 min later, by the train |                          |
| 7    | Preemption is released          | 3 s after step 6 (`S.preEndT`); the signal resumes                                    | + 3 s                            | + 3 s                    |
| 8    | The arms go up                  | For `gateRise` from the release; the flashers run until they are up                   | + 8 s                            | + 8 s                    |
| 9    | Normal operation                | The arms are up; from 3.0.1 the engine lets vehicles cross again only now             |                                  |                          |

The phases the function names are `idle`, `preempted` (step 1 to 2, the unified signal only), `warning`,
`descending`, `down`, `occupied`, `clearing` (step 6 to 7), `rising`. The arm position is the fraction of its travel,
linear in time. The flasher lit alternates every half second of simulated time.

### What the engine's gate delay is

The legacy engine calls `gateOn()` "the gates are down". It uses it in three places, all to the same effect: a
vehicle that can still stop does not pass the gate line, and the unified signal stops waiting for the approach to
empty. Nothing needs the arms to be horizontal then, and at stages 1 to 3 they cannot be, 3 s after the call. Under
the unified signal the engine lets the vehicles between Temple Street and the track go on for 12 s. If the picture
showed the arms down at that moment, it would show a gate falling in under 3 s at the existing signal, and vehicles
driving under moving arms at the unified one.

The sequence therefore takes the delay for what the engine uses it as: the moment the crossing closes to road
vehicles, when the arms start down. Read so, the two delays describe the same driver at both signals (three seconds
of flashers, then nobody enters), and the 12 s of the unified signal is nine seconds of advance preemption, which is
what KI-08 already says of it. Measured on 3.0.0, 2023 PM traffic, 64 train passages (the runs of the table further
down): no vehicle's front passed a gate line later than 0.95 s after `gateOn()`, when an arm that takes 12 s has moved
8 % of its travel. In the same runs on 3.0.1 the latest was 1.85 s after it (15 %).

### The assumed times

| Parameter (`data/timing/railroad.json`) | Value      | Basis   | What it rests on                                                                                        |
| --------------------------------------- | ---------- | ------- | ------------------------------------------------------------------------------------------------------- |
| `warn`, `unifiedWarn`                   | 28 s, 34 s | assumed | The legacy model. Unchanged                                                                             |
| `gateDelay`, `unifiedGateDelay`         | 3 s, 12 s  | assumed | The legacy model. Unchanged in value; described now as the moment the arms start down                   |
| `lightsLead`                            | 3 s        | assumed | The least the federal rule allows any such gate (49 CFR 234.223: not less than 3 s)                     |
| `gateDescent`                           | 12 s       | assumed | Of the order usual for such a gate. Leaves the arms down 13 s and 10 s before the train (the rule: 5 s) |
| `gateRise`                              | 8 s        | assumed | Of the order usual for such a gate                                                                      |

The regulation (source `cfr-49-part-234`, read from the eCFR on 14 December 2026) gives minimums for the maintenance
of any crossing warning system: flashers at least 3 s before a gate arm starts down, the arm horizontal at least 5 s
before a normal train movement arrives, at least 20 s of warning. The assumed times are kept within them (the
flashers start 28 s before the train at stages 1 to 3 and 25 s before it under the unified signal). It is not a
record of how the equipment at this crossing is set, and no time here comes from it. `tests/unit/crossing-sequence.test.ts`
checks that every one of these values is recorded as an assumption.

### Successive trains

A train called while the arms are still going up after the train before: the flashers have not stopped, so the arms
turn back at once from where they are, and the crossing does not reopen in between. The arm position is continuous
through the call (tested for calls 0 to 7.9 s after the release, at every stage). A train called once the arms are up
starts a whole sequence.

A train cannot be called while another is being served: the engine refuses it (`addTrain` returns false), and the
arms stay down. On a single track that is what can happen; the site has one track, and a second is not modelled.

## What the scene draws

`src/site/live.ts` puts `crossingSequence(S)` into the view (`GateView`: `arm`, `flasher`, `phase`), and
`src/site/actors/equipment.ts` puts the arm meshes where `arm` says. There is no easing and no time in the scene's
gate code; `sweetwaterSite.debug.settleGates()` does nothing any more. A train's head was already placed by simulated
time: `Train.arriveAt` is when it reaches the near edge of the crossing, 4 m before its centre.

### Measured on the 3.0.1 page

The same measurement as above on the build of this change, `?simulation=3.0.1`, the same train:

| Playback | Arms start to move | Arms down         | When the train arrives | Arms up after the release |
| -------- | ------------------ | ----------------- | ---------------------- | ------------------------- |
| 1x       | 3.1 s after call   | 15.0 s after call | down for 13.0 s        | 8.05 s                    |
| 4x       | 3.2 s              | 15.2 s            | down for 12.8 s        | 8.15 s                    |
| 12x      | 3.6 s              | 15.6 s            | down for 12.4 s        | 8.15 s                    |

The sequence has them at 3.0 s, 15.0 s, 13.0 s and 8.0 s. The differences between the rows are the frames: the
figure in each cell is the simulated time of the first frame drawn after the event, and at 12x a frame is up to 1.2
simulated seconds. In every frame, at every speed, the arm drawn is the sequence's arm for that frame's simulated
time, to the last bit: that is what `tests/browser/site-crossing.spec.ts` checks, frame by frame, and it then pauses
each playback at the same nine simulated times and requires the three records of the drawn arm to be equal.

## The engine, from 3.0.1

With arms that take 8 s to go up, one more thing showed: the legacy engine reopens the crossing the moment preemption
is released. A driver standing at the gate line started at once, under an arm that had not moved. 3.0.1 keeps
`gateOn()` true until the arms are up (the switch `KI-44`; 1.0.0, 2.0.0 and 3.0.0 keep the legacy rule).

2023 PM traffic, the eight observed trains in turn, seeds 11 and 23, 16 trains per cell
(`tests/site/crossing-gates.test.ts`). A vehicle is counted when its front passes the line of a gate arm with the arms
more than a quarter of the way down:

| Stage | 3.0.0: vehicles counted, of those that passed a gate line | lowest arm | 3.0.1    | lowest arm at a front | lowest arm over a body |
| ----- | --------------------------------------------------------- | ---------- | -------- | --------------------- | ---------------------- |
| 1     | 13 of 579                                                 | 74 % down  | 0 of 518 | 9 % down              | 13 % down              |
| 2     | 15 of 579                                                 | 75 % down  | 0 of 538 | 6 % down              | 15 % down              |
| 3     | 13 of 568                                                 | 74 % down  | 0 of 541 | 15 % down             | 19 % down              |
| 4     | 0 of 613                                                  | 17 % down  | 0 of 620 | 17 % down             | 17 % down              |

At a quarter of its travel an arm stands about 61 degrees above horizontal and is some 2.8 m above the near edge of
the lane: above a car. It is not a clearance for a 4.1 m trailer, which an arm reaches from about a tenth of its
travel. A long vehicle too close to stop when the crossing closes is under the arm as it comes down, in the model
as on a road; none was in these runs.

What it does to results is in KI-44: vehicles at the gates start up to 8 s later after each train. Over an hour
with five trains at the existing signal, northbound mean delay rose in 7 of 8 seeds (96.4 to 103.8 s on average),
the whole-intersection figures moved both ways by amounts of the size of the difference between seeds, and under the
unified signal the hour is unchanged to a tenth of a second.

## Tests

| Test                                   | What it checks                                                                                                                                                                                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/unit/crossing-sequence.test.ts` | Every observed train at every stage: the phases in order, the arm by the data's times, monotone and continuous, down from 5 s before the train until it has cleared, flashers, `gateOn()` equal to the sequence; no state; restart; successive trains; the legacy rule on 1.0.0, 2.0.0 and 3.0.0 |
| `tests/site/crossing-playback.test.ts` | The page's fixed-step driver at 1x, 4x, 12x, 60 and 4 frames a second, irregular frames and a pause: the view's gates equal at equal simulated times, and equal to a run with no frames                                                                                                          |
| `tests/site/crossing-gates.test.ts`    | No vehicle passes or stands across a gate line under an arm more than a quarter down (3.0.1); the same criterion failing on 3.0.0                                                                                                                                                                |
| `tests/browser/site-crossing.spec.ts`  | On the running page: the arm, flasher and train drawn are the sequence at 1x, 4x and 12x; pause freezes; restart resets                                                                                                                                                                          |

## What is not known

- The times of the equipment at this crossing, and whether the signal is preempted in advance of the crossing's own
  warning at all. Every figure above is an assumption (KI-08).
- The 3 s between the last car clearing and the release is a literal of the legacy engine.
- The arms' length and the gate masts' headings are estimated (`data/site/equipment.json` locates the masts).
- Trains keep one speed and do not stop or switch at the crossing.
