# Sweetwater Road unified signal: feasibility findings

Dec 13, 2026 · @Bart

## Finding

As drawn in the four-page plan, the unified signal does not keep its zone clear on GDOT's counted traffic. With southbound left turns allowed, a vehicle stood in the zone under every one of 48 timing plans tried, and in five simulated 2023 AM peak hours vehicles stood there 230 times and on the tracks 52 times.

A modified version does keep it clear in normal operation. With southbound lefts prohibited, the northbound left on its arrow only, and no turn on red into the two lanes that lead out of the zone, it ran 50 simulated hours across every documented year, and every train scenario, with no vehicle standing in the zone or on the tracks. It averaged 35 s of delay in the 2023 AM peak against 42 s for the existing signal, and 69 s against 40 s in the PM peak. On trip time from one edge of the model to the other, which is measured the same way for both, the gap is the same: 53 s against 60 s in the AM and 87 s against 59 s in the PM.

Three problems remain, and the evidence says the design needs more work before it is taken to the agencies as a proposal.

- **Stall recovery.** After a vehicle stalled in the zone restarts, nothing flushes the zone, and a following vehicle stood on the tracks for 3 to 4 s in all three runs of that scenario.
- **Detector failure.** The fallback mode cannot carry the PM peak: 193 s of average delay and a queue that never recovers after a train.
- **The 90 s limit.** No timing plan that carries the peak keeps the first vehicle in line under 90 s. None of the 336 plans in the search met it. The preferred plans run to 117 s in the AM and 161 s in the PM. The one plan tested that did meet it could not serve the PM peak.
- **The PM peak depends on a length nobody has measured.** With the 103 ft westbound left-turn bay the model assumes, the unified signal runs 69 s in the 2023 PM peak and is over capacity by 2031. With 200 ft it runs 44 s, and with 300 ft it carries the 2033 PM forecast at 56 s. By 2053 the PM peak is over capacity at every length tested.

Every figure here is a model result on assumed signal timings, assumed railroad warning times and an assumed left-turn bay length. The model's existing-signal delays are two to five times those in GDOT's own capacity table, so its comparisons between arrangements are more reliable than its absolute numbers. The 2025 signal upgrade as-built plans would replace most of the assumptions.

## Second independent review: corrections and follow-up tests

A second outside review re-ran the delivered code, reproduced the headline numbers and reported four defects. All four are real. The tables in this report were re-run on the corrected model.

| Reported defect | What was wrong | Effect once fixed |
| --- | --- | --- |
| Temple right-turn traffic removed | Drivers turning right out of Temple were given a US 78 movement they never make, and the left-turn prohibition then deleted some of them | About one vehicle an hour in the AM. Lefts-prohibited delay in the 2023 AM peak moved from 34.6 s to 34.8 s. No PM figure changed. The zero-stop result held |
| The 33 ft compared with the wrong line | The model's 33.1 ft is measured from the edge of the 7.5 ft clearance zone it keeps beside the rail. Its rail is 40.6 ft from the US 78 edge. The geometry file set the 33.1 ft beside the sign as if it were the rail distance | Corrected in the geometry file and on the page. The drawing gives 40 ft on the southbound side and 30 to 35 ft on the northbound side, so the model matches one side and is 6 to 10 ft long on the other |
| Delay measured to different points | Southbound and Temple delay ran to the Temple stop line under the unified signal and to the US 78 stop line under the existing one, about 130 ft apart | Trip time from edge to edge added to every run. The comparison between arrangements did not change by more than a second. As proposed, the old measure hid about 4 s per southbound vehicle spent inside the zone |
| The 90 s limit still fails | The earlier report gave the waits and did not say the criterion failed | Said plainly above, and tested below |

The review also noted that the repeated exit-blockage scenario left one vehicle standing in the zone. That is correct and is in the railroad section.

### Which southbound left causes the trouble

The review tested the two southbound lefts separately. The corrected model gives the same answer. Unified signal, 2023 AM peak, five one-hour runs:

| Southbound lefts | Average delay | Stops in the zone | Stops on the tracks |
| --- | --- | --- | --- |
| Both allowed | 45 s | 247 | 58 |
| Left into Temple prohibited | 43 s | 248 | 67 |
| Left onto US 78 prohibited | 37 s | 33 | 0 |
| Left onto US 78 prohibited, Temple left waits behind the stop line | 37 s | 0 | 0 |
| Both prohibited | 35 s | 0 | 0 |

The left onto US 78, 20 vehicles an hour in the AM, accounts for every stop on the tracks. A driver making it waits for a gap in the 33 ft past the tracks, and the next vehicle stops on them.

With only that left prohibited, the remaining stops are drivers turning left into Temple and the vehicles behind them, about 65 ft north of the tracks. If the Temple left-turner waits for the gap behind the stop line, those nearly disappear: none in the 2023 AM peak, 2 in five 2023 PM hours, 5 in 2053 AM and 1 in 2053 PM. The few left are drivers who started across when northbound traffic was still held at its red and then met it.

That last row rests on a behavior the model assumes and cannot enforce. A real driver tends to pull forward to wait. It would take signs and markings to change that, and it is not known whether they would.

### Westbound left-turn bay length

Average delay for all vehicles, five one-hour runs:

| Hour | Arrangement | 103 ft, as modeled | 150 ft | 200 ft | 300 ft |
| --- | --- | --- | --- | --- | --- |
| 2023 PM | Existing signal, detection working | 40 s | 34 s | 31 s | 29 s |
| 2023 PM | Unified, lefts prohibited | 69 s | 46 s | 44 s | 40 s |
| 2033 PM | Existing signal, detection working | 116 s | 68 s | 58 s | 41 s |
| 2033 PM | Unified, lefts prohibited | 166 s | 90 s | 80 s | 56 s |
| 2053 PM | Existing signal, detection working | 290 s | 264 s | 256 s | 235 s |
| 2053 PM | Unified, lefts prohibited | 312 s | 307 s | 298 s | 214 s |

The PM results turn on this one dimension. The earlier statement that the layout carries 1,850 to 1,900 vehicles an hour described the assumed 103 ft bay and should not be read as a property of the intersection. With a longer bay the unified signal is still 11 to 22 s slower than the existing one in the 2023 and 2033 PM peaks.

### Track 7 ft closer to US 78

Moving the track so the rail is 33 ft from the US 78 edge changed nothing under the unified signal with lefts prohibited: 35 s in the AM and 69 s in the PM, with no stops, exactly as before. Under the existing signal the 2023 AM peak ran 35 s with 24 stops on the tracks against 42 s with 29, which is inside the spread between runs.

### The 90 s limit

| Hour | Plan, lefts prohibited | Longest first-in-line wait | Average delay | Unserved after 1 h |
| --- | --- | --- | --- | --- |
| 2023 AM | 45 / 24 / 8 / 8 / 16 (preferred) | 117 s | 35 s | 22 |
| 2023 AM | 36 / 20 / 8 / 8 / 10 | 104 s | 37 s | 19 |
| 2023 AM | 30 / 20 / 8 / 8 / 10 | 94 s | 45 s | 27 |
| 2023 AM | 24 / 16 / 6 / 6 / 8 | 85 s | 76 s | 61 |
| 2023 PM | 90 / 24 / 8 / 8 / 12 (preferred) | 161 s | 69 s | 52 |
| 2023 PM | 36 / 20 / 8 / 8 / 10 | 103 s | 134 s | 132 |
| 2023 PM | 30 / 20 / 8 / 8 / 10 | 98 s | 145 s | 155 |
| 2023 PM | 24 / 16 / 6 / 6 / 8 | 84 s | 173 s | 193 |

With five phases, each with its own clearance, the 90 s limit and carrying the peak pull in opposite directions. The limit is met only by a plan short enough that the PM peak cannot be served. The existing signal does not meet it either in this model: its longest first-in-line waits run from 114 s to 381 s in 2023. The limit needs either restating for peak hours or a design with fewer phases.

### Not tested

- **Demand-actuated protected service for southbound lefts.** With one shared southbound lane the controller cannot tell that a driver means to turn left until that driver has already stopped in the zone to wait. A signal could react at that point by ending the northbound green early. That would shorten the stop and not prevent it. It was not built.
- **Rerouting of prohibited movements.** Prohibited vehicles are still deleted. Where they would go and what they would add elsewhere is not modeled.
- **A southbound left-turn lane.** Split phasing remains the only arrangement tested that keeps every movement and holds the zone clear, and it cannot carry the PM peak.

## What the GDOT concept report provides

The source is Georgia DOT P.I. 0013563, the Approved Concept Report for the CR 817 / Lee Road / South Sweetwater Road widening, dated 3/25/2025. The project is the South Sweetwater corridor. It ends on the south side of US 78, about 100 ft short of the Norfolk Southern line, so Temple Street and the crossing appear only as background.

| Item | What the report gives | PDF page | Used as |
| --- | --- | --- | --- |
| Turning movements, US 78 and Temple Street | Design-hour volumes for 2023, 2031, 2033, 2051 and 2053, AM and PM | 40, 44, 48, 52, 56 | Demand, all ten hours |
| Basis of the volumes | 2023 from field counts; later years projected by Lowe Engineers; approved by GDOT Planning 3/14/2024 | 4, 36 | Measured (2023), projected (others) |
| Trucks | Combination and single-unit percentages by leg | 40 | Vehicle mix |
| Capacity analysis | No-build delay and level of service by approach, 2023 and 2053 | 57 | Comparison only |
| Roadway | Two 11 ft lanes, 35 mph posted, WB-67 check vehicle | 4, 6 | Lane width, truck length |
| Drawing 13-0007 | Pavement edges and the two rails at 1 in = 100 ft; no lane lines, stop bars, signals or gates | 21 | Check on the model's scale |
| Railroad | One Norfolk Southern line north of US 78; no impact expected; coordination required | 8 | Single track |
| Signal | A separate signal upgrade at this intersection was completed in 2025; as-builts still to be requested | 4 | Not available |

All ten volume sets balance exactly between the two intersections: every approach total, departure total and the link between US 78 and Temple closes with nothing left over.

The report gives no signal timings, phasing, detector layout, preemption or warning times. It does not name the software behind its capacity table or say whether the railroad, the 33 ft of storage or blocking between the two intersections were in the analysis.

## Existing signal: model against the GDOT capacity table

The model does not reproduce the report's existing-condition results. It agrees roughly for eastbound and northbound traffic and is far worse for southbound Sweetwater in the AM, westbound US 78 in the PM, and Temple Street at all times.

Average delay per vehicle in seconds, with level of service. GDOT figures are the no-build analysis on PDF page 57. Model figures are one-hour runs after a five-minute warm-up, averaged over five seeded arrival schedules, with southbound detection working and maximum greens from Webster's method.

| Approach | 2023 AM GDOT | 2023 AM model | 2023 PM GDOT | 2023 PM model | 2053 AM GDOT | 2053 AM model | 2053 PM GDOT | 2053 PM model |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Eastbound US 78 | 20.0 C | 27 C | 18.9 B | 26 C | 34.8 C | 65 E | 22.2 C | 92 F |
| Westbound US 78 | 15.3 B | 42 D | 20.0 C | 55 D | 18.5 B | 457 F | 37.0 D | 767 F |
| Northbound Sweetwater | 19.2 B | 26 C | 19.4 B | 29 C | 39.4 D | 57 E | 44.7 D | 40 D |
| Southbound Sweetwater | 19.0 B | 109 F | 18.8 B | 36 D | 91.6 F | 1,134 F | 41.0 D | 57 E |
| US 78 intersection | 18.7 B | 40 D | 19.4 B | 39 D | 40.2 D | 206 F | 34.5 C | 277 F |
| Temple Street (stop sign) | 10.7 B | 86 F | 10.7 B | 55 F | 12.4 B | 573 F | 12.4 B | 603 F |

Both sources agree on one point: southbound Sweetwater in the AM is the approach that fails. The report puts that failure in 2053 at 91.6 s. The model puts it in 2023.

Three things explain the gap, and none of them was tuned to close it.

- **Queue interaction.** The report scores each intersection alone. In the model a southbound driver waiting to turn left onto US 78 blocks the only southbound lane with 33 ft of storage behind the tracks, and the queue from the crossing blocks Temple Street 60 ft upstream. With 20 southbound lefts an hour in the 2023 AM peak the model recorded 29 vehicles stopped on the tracks in five simulated hours.
- **Westbound left-turn storage.** The model's westbound left-turn bay holds four cars. With 185 lefts an hour in the 2023 PM peak the bay overflows and blocks the single westbound through lane. The bay length is traced from an aerial image and is not on the GDOT drawing.
- **Unknown timings.** The real signal's greens are not in the report. A 2025 signal upgrade also postdates the 2023 counts.

With southbound detection missing, as the four-page plan describes the existing signal, the 2023 AM southbound delay rises from 109 s to 206 s and Temple Street from 86 s to 123 s. US 78 is slightly quicker, because Sweetwater is called less often.

The model should not be read as a forecast of what the report's analysts would find. Until the real timings and bay lengths are known, its absolute delays are less reliable than its comparisons between arrangements run on the same arrivals.

## The unified signal run three ways

The unified signal was run in three arrangements on the documented traffic:

- **As proposed.** Both Sweetwater directions move together and every turn in the counts is allowed.
- **Split.** Southbound moves, then northbound, so a southbound left never waits for a gap.
- **Lefts prohibited.** Both directions move together. Southbound lefts into Temple Street and onto US 78 are removed, and the northbound left onto US 78 moves on its green arrow only.

Each row is the best plan the timing search found for that hour, run for one hour after a five-minute warm-up on five seeded arrival schedules. Delay is the average per vehicle with its 95% confidence half-width. Counts are totals over the five hours.

| Hour | Arrangement | Average delay | Trip time, edge to edge | Unserved after 1 h | Stops in the zone | Stops on the tracks |
| --- | --- | --- | --- | --- | --- | --- |
| 2023 AM | Existing signal, detection working | 42 ± 9 s, D | 60 s | 19 | n/a | 29 |
| 2023 AM | Unified, as proposed | 35 ± 6 s, C | 53 s | 22 | 230 | 52 |
| 2023 AM | Unified, split | 58 ± 10 s, E | 76 s | 30 | 0 | 0 |
| 2023 AM | Unified, lefts prohibited | 35 ± 1 s, C | 53 s | 22 | 0 | 0 |
| 2023 PM | Existing signal, detection working | 40 ± 6 s, D | 59 s | 31 | n/a | 2 |
| 2023 PM | Unified, as proposed | 54 ± 16 s, D | 72 s | 33 | 15 | 0 |
| 2023 PM | Unified, split | 202 ± 16 s, F | 219 s | 195 | 0 | 0 |
| 2023 PM | Unified, lefts prohibited | 69 ± 15 s, E | 87 s | 52 | 0 | 0 |
| 2053 AM | Existing signal, detection working | 217 ± 38 s, F | 235 s | 327 | n/a | 29 |
| 2053 AM | Unified, as proposed | 212 ± 48 s, F | 229 s | 255 | 425 | 100 |
| 2053 AM | Unified, split | 311 ± 35 s, F | 328 s | 438 | 0 | 0 |
| 2053 AM | Unified, lefts prohibited | 132 ± 22 s, F | 149 s | 147 | 0 | 0 |
| 2053 PM | Existing signal, detection working | 291 ± 25 s, F | 308 s | 487 | n/a | 1 |
| 2053 PM | Unified, as proposed | 311 ± 28 s, F | 327 s | 526 | 14 | 0 |
| 2053 PM | Unified, split | 478 ± 59 s, F | 494 s | 828 | 0 | 0 |
| 2053 PM | Unified, lefts prohibited | 312 ± 37 s, F | 328 s | 543 | 0 | 0 |

### As proposed, it does not hold its own rule

The plan's central rule is that nothing stores between the Temple stop line and the far side of US 78. With the counted turns allowed, that rule fails in every hour tested. A southbound driver turning left, into Temple or onto US 78, shares the only southbound lane and waits for a gap in northbound traffic. Under the unified signal that wait happens inside the zone, and the vehicles behind wait there too.

This is not a timing problem. The search tried 12 timing plans as proposed in each of four hours, and none of the 48 ran without a vehicle standing in the zone. The AM is far worse than the PM because the report counts 20 southbound lefts onto US 78 in the AM peak and marks that movement minimal in the PM.

### Split phasing is safe and slow

All 144 split plan-hours in the search ran without a stop in the zone, and so did the final runs. The cost is a fifth phase on a signal with little spare capacity. Split phasing is at level of service E in the 2023 AM peak and cannot serve the 2023 PM peak: the unserved count is still climbing at the end of the hour.

### Lefts prohibited is safe and the fastest of the three

With southbound lefts removed and the northbound left on its arrow only, there were no stops in the zone, in the US 78 intersection or on the tracks in 50 simulated hours across all ten documented hours. Split phasing ran another 50 hours the same way. In the AM, lefts prohibited beats the existing signal in every year: 35 s against 42 s in 2023, 49 s against 77 s in 2033, 132 s against 217 s in 2053.

In the PM it is slower than the existing signal until both are overwhelmed: 69 s against 40 s in 2023 and 167 s against 117 s in 2033, converging near 300 s by 2051. The extra delay is almost all on westbound US 78, which averages 112 s in the 2023 PM peak against 55 s today in the model.

The vehicles this arrangement removes have to go somewhere. The counts put them at 30 an hour in the 2023 AM peak (20 onto US 78, 10 into Temple) and 5 an hour in the PM. By 2053 that is 45 in the AM and still 5 in the PM. The model deletes them. It does not reroute them, so their detour and its effect on other streets are not in these numbers.

### Two right-turn-on-red rules the runs forced

The first pass of the timing search found six split and lefts-prohibited plan-hours with one to four vehicles standing briefly in the zone. Each traced to a tractor-trailer turning right on red from eastbound US 78 onto southbound Sweetwater, in front of a platoon the signal had already released through the zone. The first five-seed final runs found the same thing from Temple Street: a tractor-trailer turned right on red in front of a car that had already crossed the tracks northbound.

Both turns enter the only lane leading out of the zone. The model now holds the eastbound right on red while Sweetwater or Temple traffic is moving or clearing and during a train, and holds the Temple right on red at all times. All results in this report include both rules. In the field they would be No Turn On Red signs, the first one a blank-out.

One event remains in 288 plan-hours of the search: a truck on eastbound US 78 stood 3 s in the intersection behind a tractor-trailer that had turned right on red off northbound Sweetwater. It was on US 78 and nowhere near the tracks.

## Timing search and capacity

### Webster's method first

Webster's method on the critical lane groups gives a first estimate from the documented volumes. It treats the signal as fixed-time and knows nothing about the short storage, so it is a starting point only. Assumed: saturation flow of 1,650 vehicles an hour for through lanes and 1,550 for turns, 7.5 s lost per phase, five phases, and half of the US 78 lefts and 40% of the northbound lefts served on gaps.

| Hour | Phasing | Sum of critical flow ratios | Webster cycle |
| --- | --- | --- | --- |
| 2023 AM | Together | 0.55 | 136 s |
| 2023 AM | Split | 0.67 | 186 s |
| 2023 PM | Together | 0.60 | 154 s |
| 2023 PM | Split | 0.72 | 221 s |
| 2053 AM | Together | 0.78 | 281 s |
| 2053 AM | Split | 0.96 | none: at capacity |
| 2053 PM | Together | 0.86 | 445 s |
| 2053 PM | Split | 1.03 | none: over capacity |

Even on paper, five phases with 7.5 s lost in each want a cycle over two minutes today. By 2053 no cycle length serves split phasing.

### Then a grid search in the simulation

The simulation ran 84 timing plans for each of four hours (2023 AM, 2023 PM, 2053 AM, 2053 PM), 336 runs in all. Each ran 30 minutes after a five-minute warm-up on two seeded arrival schedules.

- Lefts prohibited, 36 plans: US 78 maximum green of 45, 60, 75 or 90 s; Sweetwater 24, 28 or 34 s; US 78 lefts 12, 16 or 22 s.
- Split, 36 plans: US 78 at 60, 75 or 90 s; southbound 24 or 28 s; northbound 24, 28 or 32 s; US 78 lefts 16 or 22 s.
- As proposed, 12 plans: US 78 at 45, 60 or 75 s; Sweetwater 20 or 28 s; US 78 lefts 10 or 16 s.

Plans were ranked on safety first: no stop in the zone, on the tracks or in the US 78 intersection, no arrow shown with a conflicting vehicle inside, no vehicle on the tracks at train arrival. Among plans that passed, the lowest cost won, where cost is seconds of delay per arriving vehicle and a vehicle still unserved at the end counts as having waited half the run.

| Hour | Best plan, lefts prohibited | Cost | Best plan, split | Cost |
| --- | --- | --- | --- | --- |
| 2023 AM | 45 / 24 / 8 / 8 / 16 | 51 s | 75 / 24 / 32 / 8 / 16 | 84 s |
| 2023 PM | 90 / 24 / 8 / 8 / 12 | 79 s | 75 / 24 / 28 / 8 / 16 | 225 s |
| 2053 AM | 75 / 24 / 8 / 8 / 16 | 139 s | 90 / 24 / 24 / 8 / 22 | 328 s |
| 2053 PM | 75 / 24 / 8 / 8 / 12 | 333 s | 90 / 24 / 32 / 8 / 16 | 463 s |

Plans are maximum greens in seconds for US 78, Sweetwater, the northbound left arrow, Temple and the US 78 lefts. In split plans the second and third numbers are southbound and northbound. US 78 green is actuated, so these are ceilings: it ends early when both US 78 detectors go quiet.

Three things stand out.

- **One plan serves both 2023 peaks.** The PM winner, 90 / 24 / 8 / 8 / 12, costs 52 s in the AM against 51 s for the AM winner. Because the US 78 green is actuated, a high ceiling costs little when US 78 is light. The reverse does not hold: the AM winner with its 45 s ceiling costs 131 s in the PM against 79 s.
- **The AM is forgiving and the PM is not.** Across the 36 lefts-prohibited plans the AM cost runs from 51 to 62 s. In the PM it runs from 79 to 156 s.
- **Sweetwater's best maximum was the shortest value tried.** Every winning plan has 24 s, the bottom of the grid, so a shorter value might do better. That was not tested.

This is a grid search over the listed values and not a global optimum. Minimum greens, gap times, yellow and all-red intervals, and the Temple and arrow maxima were held fixed. The years 2031, 2033 and 2051 were not searched; they reuse the 2023 and 2053 plans. No adaptive plan and no off-peak or night plan was built. The headless script lists exactly what ran and has a command to continue the search.

### Demand against capacity

Each of the four hours was scaled from 50% to 150% and run for 45 minutes on three seeds. An arrangement is carrying the demand when the count of unserved vehicles stops rising.

| Hour, entering volume at 100% | Existing signal, detection working | Unified, lefts prohibited | Unified, split |
| --- | --- | --- | --- |
| 2023 AM, 1,650 an hour | Holds at 100%, fails at 125% | Holds at 100%, fails at 125% | Holds at 100%, fails at 125% |
| 2023 PM, 1,895 an hour | Holds at 100%, fails at 125% | Holds at 75%, queue grows slowly at 100% | Holds at 75%, fails at 100% |
| 2053 AM, 2,350 an hour | Holds at 75%, fails at 100% | Holds at 75%, fails at 100% | Holds at 50%, fails at 75% |
| 2053 PM, 2,705 an hour | Holds at 50%, queue grows slowly at 75% | Holds at 50%, queue grows slowly at 75% | Holds at 50%, fails at 75% |

With the 103 ft westbound left-turn bay the model assumes, the most this layout carries is roughly 1,850 to 1,900 entering vehicles an hour, under the existing signal or the unified one. GDOT's forecast passes that in the PM peak by 2031 (2,085 an hour) and in the AM peak by 2051 (2,300). The bay-length test in the second-review section shows the PM figure moves a long way with that one dimension, so it is not a measured capacity.

The governing bottleneck changes with the hour:

- **PM, every arrangement:** westbound US 78. Its through lane is blocked when the left-turn bay overflows. At 100% of the 2023 PM peak westbound delay is 55 s under the existing signal and 112 s under the unified signal with lefts prohibited.
- **AM, existing signal:** southbound Sweetwater, 109 s at 100% and over 700 s at 125%.
- **AM, unified with lefts prohibited:** eastbound US 78, which reaches 136 s at 125% while southbound Sweetwater stays near 50 s.

No timing plan fixes the PM bottleneck. It is storage: the length of the westbound left-turn bay, which this model assumes and nobody has measured.

## Railroad and failure scenarios

Nine scenarios were run on 2023 PM traffic, one hour each on three seeds. Trains are 115 cars and two locomotives, 25 mph westbound and 42 mph eastbound. The unified signal runs with lefts prohibited on its 2023 PM plan. The existing signal is the stage the four-page plan describes, with no detection ahead of the tracks.

Warning time, advance preemption and track clearance are assumed values. They are not Norfolk Southern or GDOT field settings and should not be quoted as such.

| Scenario | Signal | Average delay | Recovery after a train | Stops in the zone | Stops on the tracks |
| --- | --- | --- | --- | --- | --- |
| Eastbound train | Existing | 38 s | 90 to 495 s | n/a | 1 |
| Eastbound train | Unified | 67 s | 100 to 730 s | 0 | 0 |
| Westbound train | Existing | 42 s | 350 to 450 s | n/a | 0 |
| Westbound train | Unified | 77 s | 365 to 1,135 s | 0 | 0 |
| Two trains, 5 min apart | Existing | 47 s | 90 to 365 s | n/a | 2 |
| Two trains, 5 min apart | Unified | 76 s | 100 to 390 s | 0 | 0 |
| Train every 20 min | Existing | 50 s | 0 to 340 s, 1 of 9 not within the hour | n/a | 1 |
| Train every 20 min | Unified | 82 s | 0 to 350 s | 0 | 0 |
| Exit blocked during a train | Existing | 46 s | 425 to 1,015 s | n/a | 0 |
| Exit blocked during a train | Unified | 98 s | 370 to 550 s, 1 of 3 not within the hour | 0 | 0 |
| Detector failure, whole hour | Unified | 193 s | no train | 0 | 0 |
| Detector failure with a train | Unified | 214 s | 3 of 3 not within the hour | 0 | 0 |
| Vehicle stalled in the zone 60 s | Existing | 35 s | no train | n/a | 1 |
| Vehicle stalled in the zone 60 s | Unified | 56 s | no train | 6 | 3 |
| Exit blocked 45 s of every 150 s | Existing | 66 s | no train | n/a | 10 |
| Exit blocked 45 s of every 150 s | Unified | 88 s | no train | 1 | 0 |

Counts are totals over the three runs. Recovery is the time from the gates rising until the number of vehicles waiting is back to where it was when the train was called. No run in either column had a vehicle on the tracks when a train arrived, and no green arrow was shown with a conflicting vehicle inside.

### What the scenarios show

- **Trains.** The unified signal put no vehicle on the tracks or in the zone in any train scenario. The existing signal recorded one or two stops on the tracks in three of the four. The unified signal takes longer to recover after a long westbound train, up to 19 minutes in one run, because it is closer to its capacity in the PM peak to begin with.
- **A blocked exit.** With the southbound exit blocked for 45 s in every 150 s, the existing signal left 10 vehicles standing on the tracks in three hours. The unified signal left none there. One vehicle stood 8 s in the zone when a blockage formed after it had entered. The exit detector has to report while there is still a platoon's worth of space left.
- **A stalled vehicle exposes a gap in the unified logic.** One southbound vehicle was stopped between Temple Street and the tracks for 60 s in each run. The controller saw it, locked out Sweetwater and Temple, and kept serving US 78, as designed. When the vehicle restarted, US 78 had the green. The vehicle drove to the US 78 line and stopped, and the one behind followed it onto the tracks and stood there 3 to 4 s. That happened in all three runs. The plan has no clearance phase to flush the zone after a stall and nothing to hold followers north of the tracks. It needs one or the other.
- **Detector failure is the other weak point.** With upstream detection failed, the unified signal cannot see the north end of its zone and falls back to a fixed 16 s clearance. It made 181 timed clearances in three hours. None happened to have a vehicle in the path, so nothing went wrong, but none was verified. Capacity collapsed: average delay rose from 69 s to 193 s with 201 vehicles unserved at the end of the hour, and after a train the queue never recovered. The design needs redundant detection, or a fallback that is both safe and able to carry the peak. This model has neither.

The stall scenario was run three times before it was right. The first version never stalled a vehicle, because no southbound through vehicle was in position at the scheduled moment, and reported a clean result. The second started its 60 s clock before the vehicle had reached the zone. The row above is from the third, where the clock starts once the vehicle has stopped.

## Limits of the model and unresolved assumptions

This is a conceptual simulation for discussion with the agencies. Nothing in it is a field setting, and no result authorizes a timing change.

| Assumption | Why it matters | Status |
| --- | --- | --- |
| Signal timings, phasing and detection of the existing signal | The existing-signal results depend on them entirely | Unknown; the model uses maximum greens from Webster's method |
| US 78 left-turn bay lengths, about 100 ft each | They set when left-turn queues block the through lane, which drives westbound delay in the PM | Traced from an aerial image; not on the GDOT drawing |
| One through lane each way on US 78, a separate eastbound right-turn lane | Sets US 78 capacity | From the aerial image |
| 60% of southbound drivers will follow a moving queue onto the tracks | Produces nearly all the track stops at the existing signal | Assumed; no field data |
| Critical gap of 4.5 s for a left on flashing yellow | Sets how long a turning vehicle waits | Highway Capacity Manual default |
| Saturation headway about 2.1 s per vehicle | Sets capacity of every lane | Model output; HCM base is 1.9 s |
| Railroad warning 28 s existing, 34 s unified with 12 s advance preemption | Sets clearance before a train | Assumed, not field settings |
| Trains: 115 cars, two locomotives, 25 mph westbound, 42 mph eastbound | Crossing closed about 3 min westbound, 1 min 45 s eastbound | From the user; frequency unknown |
| Detection sees the whole zone under the unified signal | Every clearance decision relies on it | Assumed equipment |
| Drivers always judge receiving space correctly when turning off US 78 | Prevents stops inside the intersection | Optimistic |
| US 78 crossing width 57 ft | Clearance time | The GDOT drawing suggests 63 to 74 ft |
| First truck percentage on the diagram is AM, the one in parentheses PM | Truck mix by hour | Interpretation of the diagram |
| Southbound traffic splits the same way at US 78 whether it came from the north or from Temple | Routing between the two intersections | Needed to reconcile the diagrams |

The report's capacity table and this model measure different things. The table treats each intersection alone. The model lets queues from the crossing and from US 78 block Temple Street and each other, which is why its delays are higher.

Pedestrians, driveways, the Houston Street intersection just south of US 78, and coordination with adjacent US 78 signals are not modeled.

Drivers in the model accept the same gap for a right turn on red whatever they are driving. That is too short for a 73 ft tractor-trailer, and every brief stop the lefts-prohibited and split runs recorded in normal operation traced to a truck or bus turning on red in front of someone. Two of those turns are now prohibited under the unified signal. The third, the northbound right onto US 78, is still allowed and produced the one remaining event.

## Field verification and records to request

The 2025 signal upgrade as-builts are the most valuable single record: they postdate the 2023 counts and would replace most of the assumptions above.

| Request | From | What it settles |
| --- | --- | --- |
| Final as-built plans for the SR 8/US 78 at South Sweetwater Road signal upgrade completed in 2025 | GDOT District 7 | Signal heads, phasing, detector locations, stop bars, lane lines, turn-bay lengths |
| Current controller timing sheets and the railroad preemption settings | GDOT District 7 Traffic Operations | Minimum and maximum greens, clearance intervals, preemption sequence, track-clearance green |
| Detector layout and any detector fault logs | GDOT District 7 Traffic Operations | Whether a southbound vehicle stopped before the tracks is detected |
| The traffic study behind Attachment 6: software files, peak-hour factors, and whether the railroad was modeled | Douglas County DOT or Lowe Engineers | How the report reached 19 s of southbound delay |
| Raw 2023 turning-movement counts with 15-minute intervals and vehicle classes | Douglas County DOT | Peaking within the hour, and the AM and PM truck split |
| Crossing inventory, warning-time design and interconnect circuit for this crossing (its DOT inventory number needs confirming) | Norfolk Southern, Federal Railroad Administration inventory | Advance preemption time, constant-warning-time circuitry, gate timing |
| Train counts by direction and time of day | Norfolk Southern | How often the crossing is closed in each peak |
| Crash reports at the crossing and on the 190 ft between Temple Street and US 78, 2019 to 2023 | GDOT crash database | Whether vehicles stopping on the tracks is a recorded pattern |

Field measurements worth taking in one visit:

- Nearest rail to the US 78 edge line, and what the 33 ft on the sign measures.
- Nearest rail to the Temple Street centerline.
- Length of each US 78 left-turn bay.
- Pavement width of US 78 across Sweetwater.
- Cycle length and green times by stopwatch in the AM and PM peaks.
- A 15-minute count of southbound vehicles that stop on or straddle the tracks.
