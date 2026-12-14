Lithia Springs / Sweetwater Road + Temple Street + US 78

# Sweetwater Road signal demo

A working model of the four-page plan, now carrying the design-hour traffic from GDOT's concept report for P.I. 0013563. Pick a stage, an hour and a timing plan, then send a train or a blocked exit and watch what the controller does with it. The study results are further down the page.

N Sweetwater RdS Sweetwater RdTemple St Norfolk Southern US 78 / Veterans Memorial HwyClear zone, no standingStop controlExit blocked Test vehicleCB A D E

Drag to orbit / Traced and scaled from your map capture

**Simulation stopped**

[x] Detection overlays Sim time 0:50

What the controller is doing US 78 left turns have their green arrow.

### Signal indications

US 78

US 78 left arrows

Southbound Sweetwater

Northbound Sweetwater

Northbound left arrow

Temple left turn

Temple right turn

### Requests the controller can see

A not built B not installed C loops past tracks Northbound loop US 78 left lanes

### This run

3

southbound served

0:15

longest wait

0

waited over 90 s

0

green ended early

0

stopped on the tracks

0

greens nobody used

0

queued off the edge of the model

0

turns held for no room past US 78

0

stood inside the US 78 intersection

### Send traffic

The car, motorcycle and bus arrive southbound, stop at their stop line on a red and never creep past it. Until the unified signal, the bus also makes its crossing stop on a green.

Traffic demand

Demand multiplier

Timing plan

[ ] Block the exit past US 78\
A downstream queue leaves room for five more cars. [ ] Fail the upstream detection\
Applies once new detection is in service (steps 03 and 04).

Recall minimum green: 5 s Used in step 02. Try the bus at 5 seconds, then raise it.

## Acceptance tests

Each cell is the model's result for that test at that stage, using the recall setting above. Results fill in as they finish. Select a cell to watch the test run on the map.

| Test | Existing signal | Minimum recall | Detection pilot | Unified signal |
| --- | --- | --- | --- | --- |
| From page 4 of the plan |  |  |  |  |
| Lone car |  |  |  |  |
| Lone motorcycle |  |  |  |  |
| Lone bus |  |  |  |  |
| Blocked exit |  |  |  |  |
| Train and recovery |  |  |  |  |
| Detector failure | n/a | n/a |  |  |
| Temple movements | n/a | n/a | n/a |  |
| Added after the independent review |  |  |  |  |
| Temple and Sweetwater together |  |  |  |  |
| Protected arrow response |  |  |  |  |
| Left-turn queue discharge |  |  |  |  |
| Arrow while traffic clears |  |  |  |  |
| Turns into a blocked exit |  |  |  |  |
| Vehicle stalled in the zone | n/a | n/a | n/a |  |
| Detector failure during clearance | n/a | n/a |  |  |
| Sustained heavy traffic |  |  |  |  |
| Heavy traffic with trains |  |  |  |  |

Select a result to see why it passed or failed.

## Event log

- Nothing yet.

## Performance in this run

Measured since the last restart or stage change. Run at 12× for a few minutes to fill it in. Wait is time spent stopped before a vehicle crosses its stop line, including time queued off the edge of the model. The 95th percentile and the longest wait count vehicles that are still waiting, at their wait so far, so an unserved queue cannot hide.

| Approach | Served | Still waiting | 95th pct wait | Longest wait | Longest at the stop line |
| --- | --- | --- | --- | --- | --- |
| Southbound | 3 | 1 | 15 s | 15 s | 15 s |
| Northbound | 1 | 0 | 1 s | 1 s | 1 s |
| Northbound left | 1 | 1 | 20 s | 20 s | 20 s |
| Temple | 2 | 0 | 3 s | 3 s | 3 s |
| US 78 through | 3 | 10 | 31 s | 31 s | 31 s |
| US 78 left | 2 | 2 | 31 s | 31 s | 31 s |
| US 78 right | 1 | 1 | 0 s | 0 s | 0 s |

Average approach delay and level of service, vehicles served

EB 2 s A · WB 17 s B · NB 13 s B · SB 14 s B · Temple 5 s A

Northbound green arrow to first vehicle moving

none yet

Northbound green arrow to first vehicle over the stop line

none yet

US 78 left queue: start after green arrow, 1st to 4th

1.6 / 2.9 / - / - s

Southbound first vehicle over the stop line after green

1.1 s

Southbound queue headway after the third vehicle

none yet

Vehicles per phase: Sweetwater / US 78 lefts

5.0 / 2.0

Green with nobody approaching, same order

0% / 0%

Standing inside the US 78 intersection

0 vehicles, 0.0 s

Stopped on the tracks

0

Green arrow shown with a conflicting vehicle inside

0.0 s

## What the GDOT concept report changed

Source: Georgia DOT, P.I. 0013563, CR 817 / Lee Road / South Sweetwater Road widening, Approved Concept Report dated 3/25/2025. The project is the South Sweetwater corridor and ends on the south side of US 78, about 100 ft short of the railroad. Values on this page are marked Measured (read from the report), Derived (computed from it), Assumed and Optimized.

- Measured Design-hour turning movements for US 78 and for Temple Street in 2023, 2031, 2033, 2051 and 2053, AM and PM (PDF pages 40, 44, 48, 52, 56). The 2023 figures come from field counts; later years are the consultant's projections, approved by the GDOT Office of Planning on 3/14/2024. All ten sets balance exactly between the two intersections, with nothing left over.
- Measured Truck percentages by leg, 11 ft lanes and a 35 mph posted speed on Sweetwater near US 78, and a single railroad line.
- Derived The synthetic Heavy setting was about twice the real 2023 PM peak (3,675 against 1,895 vehicles an hour entering) and had the wrong mix: 400 an hour from Temple against a counted 90, and 550 southbound against 170.
- Assumed Everything about the signal and the crossing. The report gives no timings, phasing, detector layout, preemption or warning times, and does not say how its capacity analysis was run or whether the railroad, the short storage or blocking between the two intersections were in it. A separate signal upgrade at this intersection was finished in 2025, after the 2023 counts, and its as-built plans are listed as still to be requested.

## Documented traffic

Vehicles per hour in the design hour. North is to the right on the GDOT diagrams. A southbound left at US 78 marked MM (minimal) in every PM hour is entered as zero. Select any column from the Traffic demand menu above.

| Movement | 2023 AM | 2023 PM | 2031 AM | 2031 PM | 2033 AM | 2033 PM | 2051 AM | 2051 PM | 2053 AM | 2053 PM |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| US 78 eastbound left to N Sweetwater | 50 | 100 | 55 | 110 | 55 | 115 | 70 | 140 | 70 | 145 |
| US 78 eastbound through | 505 | 345 | 555 | 380 | 570 | 390 | 705 | 480 | 720 | 495 |
| US 78 eastbound right to S Sweetwater | 165 | 110 | 180 | 120 | 185 | 125 | 230 | 155 | 235 | 155 |
| US 78 westbound left to S Sweetwater | 105 | 185 | 120 | 200 | 120 | 205 | 145 | 255 | 145 | 260 |
| US 78 westbound through | 245 | 510 | 270 | 560 | 275 | 575 | 340 | 710 | 350 | 730 |
| US 78 westbound right to N Sweetwater | 10 | 45 | 10 | 50 | 10 | 50 | 15 | 65 | 15 | 65 |
| S Sweetwater northbound left to US 78 west | 55 | 50 | 60 | 55 | 60 | 55 | 75 | 70 | 75 | 70 |
| S Sweetwater northbound through | 155 | 260 | 170 | 285 | 175 | 295 | 215 | 365 | 220 | 370 |
| S Sweetwater northbound right to US 78 east | 105 | 30 | 115 | 35 | 120 | 35 | 145 | 40 | 150 | 45 |
| N Sweetwater southbound left to US 78 east | 20 | 0 | 20 | 0 | 25 | 0 | 30 | 0 | 30 | 0 |
| N Sweetwater southbound through | 160 | 175 | 175 | 195 | 180 | 195 | 225 | 245 | 230 | 250 |
| N Sweetwater southbound right to US 78 west | 55 | 55 | 60 | 60 | 60 | 60 | 75 | 75 | 80 | 80 |
| N Sweetwater southbound, entering north of Temple | 195 | 170 | 215 | 185 | 220 | 185 | 275 | 235 | 280 | 240 |
| N Sweetwater southbound left into Temple | 10 | 5 | 10 | 5 | 10 | 5 | 15 | 5 | 15 | 5 |
| N Sweetwater southbound through at Temple | 185 | 165 | 205 | 180 | 210 | 180 | 260 | 230 | 265 | 235 |
| N Sweetwater northbound through at Temple | 100 | 285 | 110 | 315 | 110 | 325 | 140 | 400 | 145 | 410 |
| N Sweetwater northbound right into Temple | 115 | 120 | 125 | 130 | 130 | 135 | 160 | 170 | 160 | 170 |
| Temple westbound left (toward US 78) | 50 | 65 | 50 | 75 | 55 | 75 | 70 | 90 | 75 | 95 |
| Temple westbound right (north) | 10 | 25 | 10 | 30 | 10 | 30 | 15 | 35 | 15 | 35 |
| **Total entering the two intersections** | **1650** | **1895** | **1810** | **2085** | **1855** | **2135** | **2300** | **2640** | **2350** | **2705** |

Trucks in the design hour, combination / single unit: US 78 from the west 2.5% / 4.0% AM and 1.0% / 3.0% PM; from the east 3.0% / 6.5% and 1.0% / 3.5%; North Sweetwater 1.0% / 3.0% and 0.5% / 1.0%; South Sweetwater 2.0% / 5.0% and 0.5% / 3.5%. Reading the first figure as AM and the one in parentheses as PM is my interpretation of the diagram. Two routing assumptions were needed and are listed with the data file.

## Geometry against drawing 13-0007

The drawing (PDF page 21) is a concept-level sheet at 1 in = 100 ft as reproduced. I read its vector lines directly; the scale bar gives 1.389 ft per point and the station labels agree. It shows pavement edges and the two rails, but no lane lines, stop bars, signals or gates, and the lines are not labeled, so it can check the model and cannot replace it. The three-dimensional scene was left as it was.

| Measure | Model before | Drawing | Adopted | Confidence | Note |
| --- | --- | --- | --- | --- | --- |
| Track centerline to US 78 centerline | 71.5 ft | 75 ft | 71.5 ft | medium | 5% apart; left unchanged |
| South rail to US 78 edge | 40.6 ft | 40 west side, 30 to 35 east side ft | 40.6 ft | medium | Matches the drawing on the southbound side; 6 to 10 ft longer than the drawing on the northbound side and than the 33 ft sign. Left unchanged; tested as a sensitivity run with the track moved 7 ft |
| Track clearance zone to US 78 edge (room to stand clear) | 33.1 ft | not drawn | 33.1 ft | low | The model keeps vehicles 7.5 ft clear of the rail. This is the figure earlier versions wrongly set beside the 33 ft sign |
| US 78 crossing width | 57 ft | 63 to 74 ft | 57 ft | low | drawing suggests 6 to 17 ft more pavement; not adopted because the lines are unlabeled. Effect if true: about 0.2 to 0.5 s more clearance per crossing |
| N Sweetwater pavement width | 21 ft | 22.6 ft | 21 ft | high | two 11 ft lanes, matches the report's typical section |
| Temple centerline to track centerline | 59 ft | not measurable | 59 ft | low | the drawing shows the east pavement edge sweeping from US 78 across the track into Temple in one curve, so Temple meets Sweetwater as a Y; no single offset is defined |
| US 78 turn-bay lengths | about 100 ft | not shown | about 100 ft | low | traced from the map capture; governs westbound delay in the model and needs field measurement |

**The 33 ft sign, corrected.** The drawing puts the nearest rail 30 to 35 ft from the US 78 pavement edge on the east side of Sweetwater and 40 ft on the west side. The model has 40.6 ft from the south rail to the US 78 edge on both sides. Its 33.1 ft is measured from the edge of the 7.5 ft clearance zone it keeps beside the rail, and an earlier version of this table set that figure beside the sign as if it were the rail distance. So the sign agrees with the east side of the drawing, and the model is 6 to 10 ft long there. The sensitivity table further down shows what moving the track 7 ft toward US 78 does.

## Existing signal against the GDOT capacity table

Average delay per vehicle and level of service by approach. GDOT figures are from PDF page 57 (no-build). The model columns are one-hour runs after a five-minute warm-up, averaged over 5 seeded arrival schedules, with Webster-derived maximum greens because the real timings are unknown. "Detection working" is the detection-pilot stage, where a southbound vehicle is seen before the tracks; "as the plan describes it" is the existing-signal stage, where it is not. Model delay is time from the edge of the model to the stop line less free-flow time, which is close to control delay but leaves out acceleration after the line. The figure after the plus-or-minus sign is the 95% confidence half-width across the runs.

| Hour | Approach | GDOT report | Model, detection working | Model, as the plan describes it |
| --- | --- | --- | --- | --- |
| 2023 AM | EB | 20.0 s C | 27 ± 3 s C | 23 ± 2 s C |
| WB | 15.3 s B | 42 ± 13 s D | 29 ± 3 s C |  |
| NB | 19.2 s B | 26 ± 2 s C | 26 ± 3 s C |  |
| SB | 19.0 s B | 109 ± 43 s F | 206 ± 104 s F |  |
| US 78 intersection | 18.7 s B | 40 ± 8 s D | 46 ± 11 s D |  |
| Temple (stop sign) | 10.7 s B | 86 ± 48 s F | 123 ± 43 s F |  |
| 2023 PM | EB | 18.9 s B | 26 ± 2 s C | 22 ± 3 s C |
| WB | 20.0 s C | 55 ± 17 s D | 38 ± 6 s D |  |
| NB | 19.4 s B | 29 ± 3 s C | 29 ± 1 s C |  |
| SB | 18.8 s B | 36 ± 7 s D | 50 ± 18 s D |  |
| US 78 intersection | 19.4 s B | 39 ± 6 s D | 32 ± 4 s C |  |
| Temple (stop sign) | 10.7 s B | 55 ± 14 s F | 104 ± 49 s F |  |
| 2053 AM | EB | 34.8 s C | 65 ± 30 s E | 39 ± 2 s D |
| WB | 18.5 s B | 457 ± 198 s F | 335 ± 104 s F |  |
| NB | 39.4 s D | 57 ± 17 s E | 51 ± 5 s D |  |
| SB | 91.6 s F | 1134 ± 463 s F | 1160 ± 337 s F |  |
| US 78 intersection | 40.2 s D | 206 ± 37 s F | 171 ± 20 s F |  |
| Temple (stop sign) | 12.4 s B | 573 ± 156 s F | 558 ± 205 s F |  |
| 2053 PM | EB | 22.2 s C | 92 ± 74 s F | 58 ± 17 s E |
| WB | 37.0 s D | 767 ± 83 s F | 731 ± 51 s F |  |
| NB | 44.7 s D | 40 ± 3 s D | 41 ± 4 s D |  |
| SB | 41.0 s D | 57 ± 8 s E | 69 ± 24 s E |  |
| US 78 intersection | 34.5 s C | 277 ± 22 s F | 262 ± 6 s F |  |
| Temple (stop sign) | 12.4 s B | 603 ± 287 s F | 748 ± 279 s F |  |

## Timing search

Derived Webster's method on the critical lane groups gives a first estimate of cycle length and green split for each hour. It treats the signal as fixed-time and knows nothing about the short storage, so it is a starting point only. Saturation flow 1,650 vehicles an hour for through lanes and 1,550 for turns, 7.5 s lost per phase, five phases, with half of the US 78 left turns and 40% of the northbound lefts taken to go on gaps and not on the arrow; all assumed.

| Hour | Phasing | Sum of critical flow ratios | Webster cycle | Reading |
| --- | --- | --- | --- | --- |
| 2023 AM | Together | 0.55 | 136 s | Workable with a long cycle |
| 2023 AM | Split | 0.67 | 186 s | Needs a cycle over 3 minutes |
| 2023 PM | Together | 0.60 | 154 s | Workable with a long cycle |
| 2023 PM | Split | 0.72 | 221 s | Needs a cycle over 3 minutes |
| 2053 AM | Together | 0.78 | 281 s | Needs a cycle over 3 minutes |
| 2053 AM | Split | 0.96 | none | At capacity |
| 2053 PM | Together | 0.86 | 445 s | Needs a cycle over 3 minutes |
| 2053 PM | Split | 1.03 | none | Over capacity at any cycle length |

Optimized The simulation then ran a grid of maximum greens for each of the four hours: 36 plans with southbound lefts prohibited, 36 split plans and 12 plans as proposed, 84 an hour and 336 in all. Each plan ran for 30 minutes after a five-minute warm-up on two seeded arrival schedules. Plans were ranked first on safety (no stop in the zone, on the tracks or in the US 78 intersection, no arrow shown with a conflict), then on seconds of delay per arriving vehicle, counting anything still unserved at the end as having waited half the run. This is a grid search over the listed values. It is not a global optimum, and minimum greens, gap times and clearance intervals were not varied. As proposed, none of the 48 plan-hours ran without a vehicle standing in the zone, so that result does not depend on the timing. Of the 288 split and lefts-prohibited plan-hours, 287 ran clean. The exception was one truck on eastbound US 78 that stood 3 s in the intersection behind a tractor-trailer turning right on red off northbound Sweetwater; it was nowhere near the tracks. An earlier pass of the same grid, before the eastbound No Turn On Red rule listed under the assumptions, had six plan-hours with one to four brief stops. The grid was run with that rule and before the Temple Street one; Temple rights are 10 to 25 an hour, so the ranking should not move, but it was not re-run.

| Hour | How it runs | Plans tried | With no safety event | Best plan | Its cost | Worst plan's cost |
| --- | --- | --- | --- | --- | --- | --- |
| 2023 AM | As proposed: both Sweetwater directions together | 12 | 0 | 60/28/8/8/10 | 51 s | 59 s |
| 2023 AM | Split: southbound, then northbound | 36 | 36 | 75/24/32/8/16 | 84 s | 123 s |
| 2023 AM | Together, southbound lefts prohibited, northbound left on its arrow only | 36 | 36 | 45/24/8/8/16 | 51 s | 62 s |
| 2023 PM | As proposed: both Sweetwater directions together | 12 | 0 | 60/20/8/8/10 | 70 s | 111 s |
| 2023 PM | Split: southbound, then northbound | 36 | 36 | 75/24/28/8/16 | 225 s | 293 s |
| 2023 PM | Together, southbound lefts prohibited, northbound left on its arrow only | 36 | 35 | 90/24/8/8/12 | 79 s | 156 s |
| 2053 AM | As proposed: both Sweetwater directions together | 12 | 0 | 60/28/8/8/16 | 210 s | 283 s |
| 2053 AM | Split: southbound, then northbound | 36 | 36 | 90/24/24/8/22 | 328 s | 377 s |
| 2053 AM | Together, southbound lefts prohibited, northbound left on its arrow only | 36 | 36 | 75/24/8/8/16 | 139 s | 259 s |
| 2053 PM | As proposed: both Sweetwater directions together | 12 | 0 | 60/28/8/8/16 | 333 s | 363 s |
| 2053 PM | Split: southbound, then northbound | 36 | 36 | 90/24/32/8/16 | 463 s | 514 s |
| 2053 PM | Together, southbound lefts prohibited, northbound left on its arrow only | 36 | 36 | 75/24/8/8/12 | 333 s | 395 s |

Plans are US 78 / Sweetwater (southbound in split plans) / northbound left arrow (northbound in split plans) / Temple / US 78 lefts, maximum green in seconds. US 78 green is actuated: it ends early when both US 78 detectors go quiet, so these are ceilings, not fixed times. Pick any of them from the Timing plan menu.

## The unified signal on documented traffic

Three ways of running it, each with the best maximum greens found for that hour (the plan is shown as US 78 / southbound / northbound / Temple / US 78 lefts, in seconds). One-hour runs after a five-minute warm-up, 5 seeds, counts summed over the seeds. A stop in the zone is any vehicle standing a second or more between the Temple stop line and the far side of US 78. The plans for 2031 and 2033 are the 2023 plans and those for 2051 are the 2053 plans; they were not searched separately. Delay to the stop line is not measured at the same place in every row: under the unified signal the southbound and Temple stop lines are north of the crossing, and under the existing signal they are at US 78, about 130 ft away. Trip time is the common measure. It runs from arrival at the edge of the model to leaving the far edge, for vehicles that finished. The first-in-line wait is red wherever it is over the 90 s limit, which is every row.

| Hour | How it runs | Plan | Avg delay to the stop line | Avg trip time, edge to edge | Left unserved after 1 h | Longest wait, first in line | Stops in the zone | Stops on the tracks | Arrow shown with a conflict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2023 AM | Existing signal, detection working | Webster | 42 ± 9 s D | 60 s | 19 | 381 s | n/a | 29 | 0.0 s |
| As proposed: both Sweetwater directions together | 60/28/8/8/10 | 35 ± 6 s C | 53 s | 22 | 124 s | 230 | 52 | 0.0 s |  |
| Split: southbound, then northbound | 75/24/32/8/16 | 58 ± 10 s E | 76 s | 30 | 172 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 45/24/8/8/16 | 35 ± 1 s C | 53 s | 22 | 117 s | 0 | 0 | 0.0 s |  |
| 2023 PM | Existing signal, detection working | Webster | 40 ± 6 s D | 59 s | 31 | 114 s | n/a | 2 | 0.0 s |
| As proposed: both Sweetwater directions together | 60/20/8/8/10 | 54 ± 16 s D | 72 s | 33 | 139 s | 15 | 0 | 0.0 s |  |
| Split: southbound, then northbound | 75/24/28/8/16 | 202 ± 16 s F | 219 s | 195 | 172 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 90/24/8/8/12 | 69 ± 15 s E | 87 s | 52 | 161 s | 0 | 0 | 0.0 s |  |
| 2031 AM | Existing signal, detection working | Webster | 66 ± 24 s E | 84 s | 29 | 211 s | n/a | 45 | 0.0 s |
| Split: southbound, then northbound | 75/24/32/8/16 | 88 ± 24 s F | 106 s | 63 | 178 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 45/24/8/8/16 | 42 ± 4 s D | 60 s | 23 | 122 s | 0 | 0 | 0.0 s |  |
| 2031 PM | Existing signal, detection working | Webster | 80 ± 9 s E | 98 s | 80 | 173 s | n/a | 3 | 0.0 s |
| Split: southbound, then northbound | 75/24/28/8/16 | 272 ± 21 s F | 289 s | 315 | 173 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 90/24/8/8/12 | 143 ± 27 s F | 161 s | 153 | 165 s | 0 | 0 | 0.0 s |  |
| 2033 AM | Existing signal, detection working | Webster | 77 ± 27 s E | 95 s | 59 | 319 s | n/a | 42 | 0.0 s |
| Split: southbound, then northbound | 75/24/32/8/16 | 107 ± 28 s F | 125 s | 75 | 177 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 45/24/8/8/16 | 49 ± 8 s D | 66 s | 27 | 122 s | 0 | 0 | 0.0 s |  |
| 2033 PM | Existing signal, detection working | Webster | 116 ± 33 s F | 135 s | 123 | 116 s | n/a | 2 | 0.0 s |
| Split: southbound, then northbound | 75/24/28/8/16 | 302 ± 35 s F | 319 s | 361 | 174 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 90/24/8/8/12 | 166 ± 31 s F | 184 s | 177 | 161 s | 0 | 0 | 0.0 s |  |
| 2051 AM | Existing signal, detection working | Webster | 202 ± 34 s F | 219 s | 307 | 561 s | n/a | 36 | 0.0 s |
| Split: southbound, then northbound | 90/24/24/8/22 | 304 ± 34 s F | 321 s | 400 | 191 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 75/24/8/8/16 | 126 ± 13 s F | 143 s | 126 | 154 s | 0 | 0 | 0.0 s |  |
| 2051 PM | Existing signal, detection working | Webster | 280 ± 27 s F | 298 s | 450 | 142 s | n/a | 1 | 0.0 s |
| Split: southbound, then northbound | 90/24/32/8/16 | 461 ± 65 s F | 477 s | 765 | 193 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 75/24/8/8/12 | 291 ± 14 s F | 307 s | 486 | 151 s | 0 | 0 | 0.0 s |  |
| 2053 AM | Existing signal, detection working | Webster | 217 ± 38 s F | 235 s | 327 | 603 s | n/a | 29 | 0.0 s |
| As proposed: both Sweetwater directions together | 60/28/8/8/16 | 212 ± 48 s F | 229 s | 255 | 349 s | 425 | 100 | 0.0 s |  |
| Split: southbound, then northbound | 90/24/24/8/22 | 311 ± 35 s F | 328 s | 438 | 196 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 75/24/8/8/16 | 132 ± 22 s F | 149 s | 147 | 156 s | 0 | 0 | 0.0 s |  |
| 2053 PM | Existing signal, detection working | Webster | 290 ± 25 s F | 308 s | 487 | 217 s | n/a | 1 | 0.0 s |
| As proposed: both Sweetwater directions together | 60/28/8/8/16 | 311 ± 28 s F | 327 s | 526 | 181 s | 14 | 0 | 0.0 s |  |
| Split: southbound, then northbound | 90/24/32/8/16 | 478 ± 58 s F | 494 s | 828 | 193 s | 0 | 0 | 0.0 s |  |
| Together, southbound lefts prohibited, northbound left on its arrow only | 75/24/8/8/12 | 312 ± 37 s F | 328 s | 543 | 154 s | 0 | 0 | 0.0 s |  |

## Follow-up tests after the second independent review

Five one-hour runs each on the same seeds. These tests use options in the headless script; the bay-length and track-position tests change dimensions the three-dimensional scene does not redraw.

### Which southbound left causes the trouble

Unified signal, northbound left on its arrow only, best lefts-prohibited plan for the hour. "Waits behind the line" means the driver turning left into Temple waits for a 7.5 s gap at the stop line and does not pull forward into the zone; that is a behavior a sign would have to produce and the model simply assumes it.

| Hour | Southbound lefts | Avg delay | Avg trip time | Stops in the zone | Stops on the tracks |
| --- | --- | --- | --- | --- | --- |
| 2023 AM | Both allowed | 45 ± 6 s D | 63 s | 247 | 58 |
| 2023 AM | Left into Temple prohibited | 43 ± 5 s D | 61 s | 248 | 67 |
| 2023 AM | Left onto US 78 prohibited | 37 ± 2 s D | 55 s | 33 | 0 |
| 2023 AM | Left onto US 78 prohibited, Temple left waits behind the line | 37 ± 1 s D | 55 s | 0 | 0 |
| 2023 AM | Both prohibited | 35 ± 1 s C | 53 s | 0 | 0 |
| 2023 PM | Left onto US 78 prohibited | 69 ± 35 s E | 87 s | 13 | 0 |
| 2023 PM | Left onto US 78 prohibited, Temple left waits behind the line | 74 ± 23 s E | 92 s | 2 | 0 |
| 2023 PM | Both prohibited | 69 ± 15 s E | 87 s | 0 | 0 |
| 2053 AM | Left into Temple prohibited | 222 ± 35 s F | 239 s | 378 | 105 |
| 2053 AM | Left onto US 78 prohibited | 161 ± 17 s F | 178 s | 48 | 0 |
| 2053 AM | Left onto US 78 prohibited, Temple left waits behind the line | 172 ± 23 s F | 189 s | 5 | 0 |
| 2053 AM | Both prohibited | 132 ± 22 s F | 149 s | 0 | 0 |
| 2053 PM | Left onto US 78 prohibited, Temple left waits behind the line | 315 ± 20 s F | 331 s | 1 | 0 |
| 2053 PM | Both prohibited | 312 ± 37 s F | 328 s | 0 | 0 |

### Westbound left-turn bay length

The page assumes a 103 ft bay on US 78, traced from an aerial image. Average delay for all vehicles, then westbound US 78 alone.

| Hour | Arrangement | 103 ft (as modeled) | 150 ft | 200 ft | 300 ft |
| --- | --- | --- | --- | --- | --- |
| 2023 PM | Existing signal, detection working | 40 s D westbound 55 s, 30 left | 34 s C westbound 37 s, 29 left | 31 s C westbound 33 s, 19 left | 29 s C westbound 30 s, 18 left |
| 2023 PM | Unified, lefts prohibited | 69 s E westbound 112 s, 51 left | 46 s D westbound 54 s, 31 left | 44 s D westbound 46 s, 27 left | 40 s D westbound 39 s, 26 left |
| 2033 PM | Existing signal, detection working | 116 s F westbound 250 s, 123 left | 68 s E westbound 100 s, 50 left | 58 s E westbound 67 s, 31 left | 41 s D westbound 39 s, 31 left |
| 2033 PM | Unified, lefts prohibited | 166 s F westbound 375 s, 177 left | 90 s F westbound 142 s, 96 left | 80 s E westbound 104 s, 59 left | 56 s E westbound 49 s, 38 left |
| 2053 PM | Existing signal, detection working | 290 s F westbound 767 s, 487 left | 264 s F westbound 568 s, 392 left | 256 s F westbound 526 s, 372 left | 235 s F westbound 370 s, 307 left |
| 2053 PM | Unified, lefts prohibited | 312 s F westbound 866 s, 543 left | 307 s F westbound 751 s, 484 left | 298 s F westbound 656 s, 452 left | 214 s F westbound 188 s, 300 left |

### Track 7 ft closer to US 78

Puts the south rail 33 ft from the US 78 edge, as the sign and the east side of the drawing have it, in place of 40.6 ft.

| Hour | Arrangement | Rail at 40.6 ft | Rail at 33 ft |
| --- | --- | --- | --- |
| 2023 AM | Existing signal, detection working | 42 s D n/a zone stops, 29 track stops | 35 s D n/a zone stops, 24 track stops |
| 2023 AM | Unified, lefts prohibited | 35 s C 0 zone stops, 0 track stops | 35 s C 0 zone stops, 0 track stops |
| 2023 PM | Existing signal, detection working | 40 s D n/a zone stops, 2 track stops | 39 s D n/a zone stops, 2 track stops |
| 2023 PM | Unified, lefts prohibited | 69 s E 0 zone stops, 0 track stops | 69 s E 0 zone stops, 0 track stops |

### The 90 s limit for the first vehicle in line

None of the 336 plans in the timing search met it in any hour; the best was 107 s. Shorter maximum greens, lefts prohibited:

| Hour | Plan | Longest first-in-line wait | Where | Avg delay | Left unserved | Stops in the zone |
| --- | --- | --- | --- | --- | --- | --- |
| 2023 AM | 30/20/8/8/10 | 94 s | Temple | 45 ± 11 s D | 27 | 0 |
| 2023 AM | 30/24/8/8/12 | 99 s | Temple | 51 ± 13 s D | 36 | 0 |
| 2023 AM | 36/20/8/8/10 | 104 s | Temple | 37 ± 4 s D | 19 | 0 |
| 2023 AM | 24/16/6/6/8 | 85 s | Northbound left | 76 ± 22 s E | 61 | 0 |
| 2023 PM | 30/20/8/8/10 | 98 s | Northbound left | 145 ± 13 s F | 155 | 0 |
| 2023 PM | 30/24/8/8/12 | 108 s | Temple | 151 ± 12 s F | 157 | 0 |
| 2023 PM | 36/20/8/8/10 | 103 s | Temple | 134 ± 20 s F | 132 | 0 |
| 2023 PM | 24/16/6/6/8 | 84 s | Temple | 173 ± 17 s F | 193 | 0 |

## Demand against capacity

Each documented hour scaled from 50% to 150%, 45-minute runs after a five-minute warm-up, three seeds. Above 80 s of average delay a signal is at level of service F. "Left unserved" is every vehicle still waiting at the end, on the map or queued off its edge; when it keeps rising from quarter-hour to quarter-hour the demand is more than that arrangement can carry. These runs all use the 103 ft westbound left-turn bay the model assumes. The follow-up tests above show that in the PM the result depends heavily on that length, so the point where each line turns up is not a measured capacity. The charts show average delay in seconds, drawn no higher than 300.

Existing signal, detection working Unified, split Unified, lefts prohibited

2023 AM

2023 PM

2053 AM

2053 PM

| Hour | Arrangement | 50% | 75% | 100% | 125% | 150% |
| --- | --- | --- | --- | --- | --- | --- |
| 2023 AM | Existing, detection working | 14 s B 4 left, 4/4 | 20 s B 9 left, 10/8 | 46 s D 26 left, 25/34 | 119 s F 151 left, 82/112 | 206 s F 381 left, 162/277 |
| 2023 AM | Unified, split | 26 s C 12 left, 5/6 | 38 s D 15 left, 13/14 | 62 s E 27 left, 32/28 | 188 s F 176 left, 93/139 | 361 s F 454 left, 195/325 |
| 2023 AM | Unified, lefts prohibited | 16 s B 5 left, 4/5 | 22 s C 9 left, 8/9 | 36 s D 16 left, 19/20 | 94 s F 79 left, 55/71 | 192 s F 263 left, 114/184 |
| 2023 PM | Existing, detection working | 14 s B 5 left, 6/6 | 21 s C 7 left, 10/13 | 42 s D 23 left, 27/26 | 164 s F 225 left, 96/161 | 252 s F 470 left, 210/331 |
| 2023 PM | Unified, split | 33 s C 8 left, 7/11 | 55 s D 22 left, 25/19 | 179 s F 157 left, 83/123 | 319 s F 409 left, 192/299 | 448 s F 735 left, 320/521 |
| 2023 PM | Unified, lefts prohibited | 18 s B 5 left, 7/7 | 28 s C 11 left, 11/15 | 64 s E 51 left, 29/35 | 184 s F 259 left, 111/182 | 284 s F 498 left, 225/359 |
| 2053 AM | Existing, detection working | 18 s B 8 left, 11/9 | 44 s D 27 left, 28/29 | 180 s F 272 left, 124/212 | 308 s F 643 left, 265/469 | 402 s F 1083 left, 448/768 |
| 2053 AM | Unified, split | 36 s D 16 left, 14/13 | 108 s F 76 left, 48/70 | 259 s F 354 left, 158/264 | 457 s F 761 left, 315/540 | 574 s F 1192 left, 482/830 |
| 2053 AM | Unified, lefts prohibited | 21 s C 8 left, 8/12 | 38 s D 21 left, 20/24 | 106 s F 114 left, 62/87 | 334 s F 496 left, 205/348 | 498 s F 913 left, 385/637 |
| 2053 PM | Existing, detection working | 20 s C 10 left, 10/8 | 62 s E 49 left, 37/43 | 236 s F 403 left, 179/273 | 350 s F 777 left, 324/550 | 427 s F 1211 left, 502/859 |
| 2053 PM | Unified, split | 50 s D 19 left, 14/22 | 208 s F 208 left, 103/158 | 398 s F 659 left, 272/462 | 579 s F 1142 left, 466/812 | 702 s F 1663 left, 673/1185 |
| 2053 PM | Unified, lefts prohibited | 27 s C 15 left, 12/10 | 78 s E 71 left, 53/49 | 252 s F 410 left, 193/284 | 434 s F 874 left, 380/623 | 589 s F 1386 left, 571/984 |

Under each delay: vehicles left unserved at the end, then the unserved count at 15, 30 and 45 minutes.

## Railroad and failure scenarios

2023 PM traffic, one-hour runs, three seeds each (counts summed), with your train: 115 cars and two locomotives, 25 mph westbound and 42 mph eastbound. The unified signal runs as "lefts prohibited, 90/24/8/8/12". Recovery is the time from the gates rising until the number of vehicles waiting is back to what it was when the train was called, shown as the shortest and longest over the trains in the three runs. Detector failure applies to the unified signal only; the existing signal has no detection ahead of the tracks to lose. Warning and preemption times are assumed, not field settings. The existing signal here is the stage the four-page plan describes, with no detection ahead of the tracks. In the stall scenario one southbound vehicle stops between Temple Street and the tracks for 60 s; the counts are of the other vehicles. Under the unified signal the vehicles behind it stood in the zone, and in all three runs one of them then stood on the tracks for 3 to 4 s: US 78 was green when the stalled vehicle restarted, it stopped at the US 78 line, and the vehicle behind followed it onto the tracks. The unified logic has no way to flush the zone after a stall, and that needs designing. With detection failed the unified signal clears the zone on a timer, and each of those clearances is counted as unverified.

| Scenario | Signal | Avg delay | Left unserved | Recovery after each train | Stops in the zone | Stops on the tracks | On the tracks at train arrival | Timed, unverified clearances | Arrow shown with a conflict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Eastbound train | Existing | 38 s D | 23 | 89 to 494 s | n/a | 1 | 0 | - | 0.0 s |
| Unified | 67 s E | 48 | 99 to 729 s | 0 | 0 | 0 | 0 | 0.0 s |  |
| Westbound train | Existing | 42 s D | 32 | 349 to 449 s | n/a | 0 | 0 | - | 0.0 s |
| Unified | 77 s E | 45 | 364 to 1134 s | 0 | 0 | 0 | 0 | 0.0 s |  |
| Two trains, 5 min apart | Existing | 47 s D | 32 | 89 to 364 s | n/a | 2 | 0 | - | 0.0 s |
| Unified | 76 s E | 42 | 99 to 389 s | 0 | 0 | 0 | 0 | 0.0 s |  |
| Train every 20 min | Existing | 50 s D | 23 | 0 to 340 s, 1 of 9 not within the hour | n/a | 1 | 0 | - | 0.0 s |
| Unified | 82 s F | 56 | 0 to 350 s | 0 | 0 | 0 | 0 | 0.0 s |  |
| Exit blocked during a train | Existing | 46 s D | 24 | 424 to 1014 s | n/a | 0 | 0 | - | 0.0 s |
| Unified | 98 s F | 61 | 369 to 549 s, 1 of 3 not within the hour | 0 | 0 | 0 | 0 | 0.0 s |  |
| Detector failure, whole hour | Unified | 193 s F | 201 | - | 0 | 0 | 0 | 181 | 0.0 s |
| Detector failure with a train | Unified | 214 s F | 230 | 3 of 3 not within the hour | 0 | 0 | 0 | 178 | 0.0 s |
| Vehicle stalled in the zone 60 s | Existing | 35 s C | 23 | - | n/a | 1 | 0 | - | 0.0 s |
| Unified | 56 s E | 34 | - | 6 | 3 | 0 | 0 | 0.0 s |  |
| Exit blocked 45 s of every 150 s | Existing | 66 s E | 69 | - | n/a | 10 | 0 | - | 0.0 s |
| Unified | 88 s F | 75 | - | 1 | 0 | 0 | 0 | 0.0 s |  |

## Results table

Every final run on this page as comma-separated text, for a spreadsheet.

**What this model assumes.** Nothing here has been measured in the field or read from the real controller. It shows how the plan's logic behaves, not how the intersection will.

- Distances, widths and the angle of each leg are traced from the Google Maps capture and have now been checked against GDOT drawing 13-0007; the geometry table above lists where they agree and where they do not. Buildings, lots and trees are rough placements. The ground is drawn, not an aerial photo. The railroad is a single main track, so one train at a time.
- Trains use the figures you gave: 115 cars of 50 ft and locomotives of 75 ft, westbound at 25 mph on the grade and eastbound at 42 mph. Two locomotives and 5 ft of draft gear between units are my assumptions. That makes a train about 6,470 ft long, on the crossing for about 3 minutes westbound and 1 minute 45 seconds eastbound. Speed is constant.
- Traffic now comes from the GDOT concept report: ten design-hour profiles, each vehicle carrying its whole route through both intersections. Arrivals are random with the documented hourly rates, and vehicles that cannot enter wait off the edge of the model and are counted. The Light and Heavy settings are the old synthetic streams; Heavy is roughly twice the 2023 PM peak and is kept only as a stress test.
- Movements added from the counts: northbound right, southbound right and southbound left at US 78, the northbound right into Temple and the southbound left into Temple. The southbound movements share one lane. A southbound left waits for a gap in northbound traffic wherever it happens to be, which under the unified signal is inside the clear zone. Southbound rights do not turn on red. Northbound rights do, after a stop.
- Trucks follow the report's percentages: single-unit trucks 30 ft long and tractor-trailers 73.5 ft (the report's WB-67 check vehicle), slower to start and to accelerate. One percent buses on Sweetwater and half a percent motorcycles are my assumptions. A truck too long for the 33 ft past the tracks does not cross on red.
- Left turns on a flashing yellow arrow take a 4.5 s gap, the Highway Capacity Manual default, in place of the 6.5 to 7.4 s used before, and ignore oncoming vehicles held by a red signal.
- US 78 green is now actuated like the others: at least 18 s, extended while vehicles keep crossing its stop-line detectors, up to the plan's maximum. The timing plans on this page are maximum greens found by search on this model. They are not the field settings, which the report does not give.
- Each US 78 turn bay holds about four cars. A vehicle that finds its bay full waits in the through lane and holds up the traffic behind it. Earlier versions sent it straight on instead, which lost turns and flattered the through lane.
- Drivers: the first in line reacts to the signal in about 1.25 s in a car, 1.05 s on a motorcycle and 1.9 s in a bus, and each driver runs between 72% and 143% of that. Queued drivers react to the vehicle ahead starting to move, a little quicker, then keep about a one-second gap behind it. Braking is limited to what a vehicle can do. The random draws are seeded, so a run repeats exactly at any playback speed.
- Signals hang from span wire with yellow-bordered backplates, and every approach has a flashing-yellow-arrow left-turn face, a yield sign and a street-name sign, as your street views show. Exactly where each wire crosses the intersection is my placement.
- Turns at US 78 are simulated with traffic on: left and right off US 78 in both directions, and the northbound left from South Sweetwater. Lefts yield on the flashing yellow arrow, to oncoming through traffic and to an oncoming right turn headed for the same lane, and also get a green-arrow interval when a queue forms; when that interval is called is assumed. A green arrow is displayed only once the opposing signal has been red through its all-red time and the opposing vehicles have left the intersection, and its timer starts then. Turns toward the crossing are held while a train is called.
- Right turns on red are allowed after a full stop and a gap at the existing signal: eastbound and westbound rights off US 78 and the northbound right onto US 78. The unified signal takes three of them away. The westbound right turns into the clear zone and stays held on red. The eastbound right turns into the one lane that leads south out of the zone, so it is held on red while the Sweetwater or Temple phase runs, while the zone is being cleared after one, and during a train; in the field that would be a blank-out No Turn On Red sign. The Temple right turns into the one lane that leads north out of the zone and is held on red at all times. The last two rules were added during this study, after the runs caught tractor-trailers turning on red in front of vehicles that were already inside the zone. Drivers in this model accept the same gap whatever they are driving, which is too short for a 73 ft truck.
- Timings are placeholders: 18 s minimum green on US 78, 3.5 s yellow, 1.5 s all-red, 28 s of warning before a train.
- Northbound and southbound Sweetwater share one phase at US 78, so a northbound arrival also turns the southbound signal green.
- Until the unified signal is built, southbound traffic stops before the tracks and the only loops are past them. About six background drivers in ten give up after 40 s without a green and pull across the tracks onto the loops. Everyone follows a moving queue on green.
- The unified signal has one southbound stop line north of Temple and one northbound stop line south of US 78. Its southbound faces stand on the north side of the tracks and its Temple Street faces on the far side of Sweetwater, so a driver stopped at either line is looking at them. Between movements it holds all red until the vehicles that cross the next movement's path have left; nothing is treated as clear because time has passed. If a vehicle stands in the zone for 4 s the controller reports where it is and locks out Sweetwater and Temple until the zone is empty. US 78 runs meanwhile only if that vehicle is clear of the tracks, the storage past them and the intersection. The model assumes detection that sees the whole zone.
- Delay to the stop line is measured where each arrangement puts its stop line, and under the unified signal the southbound and Temple lines are about 130 ft north of where they are today. The study also reports trip time from one edge of the model to the other, which is measured the same way at every stage.
- Timing plans marked "US 78 left prohibited" keep the southbound left into Temple and assume its driver waits for a gap behind the stop line. Nothing in the model makes a driver do that; a real one would tend to pull forward.
- Known gap in the unified logic: after a vehicle that stalled in the zone starts moving again, nothing flushes the zone. If US 78 has the green at that moment the vehicle stops at the US 78 line and the one behind can follow it onto the tracks. The study's stall scenario found this in all three of its runs, for 3 to 4 s each time. The plan needs either a clearance phase for this case or a way to hold followers north of the tracks.
- Receiving space: nobody turns off US 78, and under the unified signal nobody enters from Sweetwater or Temple, unless there is room past US 78 after counting every vehicle already headed for the same exit. For the turns off US 78 that is the driver's judgment at the stop line, and the model's drivers always get it right. A blockage that appears while vehicles are already inside the zone can still strand them, so the exit detector has to report while a platoon's worth of space is left.
- With the upstream detection failed, the unified signal cannot see the north end of its zone. It falls back on a fixed 16 s clearance, as an ordinary signal would, and a vehicle stalled there would go unseen.
- The sustained-traffic tests apply the 90 s limit to the first vehicle in line on each approach. Delay further back in a queue is reported separately, because under Heavy it measures the overload more than the signal.
- Under the unified signal a train call gives 12 s of advance notice, enough for the yellow and for the last vehicle to leave the zone, then 22 s of warning before the train.
- Under the unified signal buses do not make the crossing stop on a green. Georgia's stop rule excepts crossings where a traffic-control signal directs traffic to proceed (O.C.G.A. 40-6-142(b)). Whether that applies to this design, and to the school district's own policy, needs confirming.
- Under railroad preemption the existing signal clears the track area for 8 s, then holds Sweetwater red until the crossing is clear.