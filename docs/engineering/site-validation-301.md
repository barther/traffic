# Site validation of 3.0.1

These are development simulations of the reconstructed site. None is a field observation or a published study result.

## Temple Street right turn

Run `node scripts/site/temple-clearance.ts` for the point-to-body distances during a complete isolated turn. Each vehicle follows its own path through the engine at 0.05 s intervals. The script checks every body at each step. The pole is the northeast corner utility pole in `data/site/equipment.json`, digitized from the foot of a shadow in USDA NAIP 2025 at (−5.7, 30.7) m and registered to the site frame at (−5.11, 30.43) m. The inventory estimates position to ±0.5 m.

Minimum signed separation in metres, with negative values indicating that the pole point lies inside the modeled body.

| Body              | Stage 1 | Stage 4 |
| ----------------- | ------: | ------: |
| Motorcycle        |    6.75 |    4.75 |
| Car               |    6.15 |    4.11 |
| Single-unit truck |    5.65 |    3.53 |
| Bus               |    5.39 |    3.21 |
| Tractor           |    5.51 |    3.37 |
| Semitrailer       |    0.58 |   −0.92 |

The stage-4 trailer covered the point in 33 samples. Its maximum penetration agrees to the centimetre with the separate quarter-metre static sweep in `scripts/site/swept-path-audit.ts`. The trailer tracks inside the tractor on the proposed right-turn line. The tractor alone would miss the conflict. Shifting the pole by 0.5 m in any direction would still leave the point inside that deepest footprint if the modeled path and vehicle were exact.

The test excludes pole diameter and any required clearance allowance. The line is hypothetical, steering is fixed, and both path and equipment have positional uncertainty. Verify the pole and curb by survey and run a design-vehicle swept-path review before relying on the proposed lane. No pole, line or vehicle dimension was moved to resolve the conflict.

## Engine timing and reproducibility

Compared the ground lookup change alone (1d81a41 to eba8406), before the KI-65 scenario and KI-73 behavior changes. Measured process CPU time for one 360 s simulation per row with no warm-up, seed 3 and an eastbound train at 180 s on 3.0.1.

| Scenario         | Before (s) | After (s) | Result SHA-256 |
| ---------------- | ---------: | --------: | -------------- |
| Stage 1, 2023 AM |      5.732 |     5.347 | identical      |
| Stage 4, 2023 PM |      9.150 |     7.654 | identical      |

Combined CPU time fell 12.6% in this pair. A single pair does not establish a typical speedup or predict total study duration. The paired stage 1 and 4 result hashes also matched for each of 1.0.0, 2.0.0, 3.0.0 and 3.0.1 at 2023 PM, seed 71, 180 s without warm-up or events.

## Full-demand train recovery

Run `node scripts/site/recovery-check.ts` for the current pair. For the before case, use the same script with the engine at 63d7611. The test takes the first stage 1 eastbound train scenario in the rail study (2023 PM, seed 20261212), explicitly selects 3.0.1 and full demand, and repeats it with no events. The warm-up is 300 s and the measurement is 3,600 s. The longest standstill uses the site suite's half-metre criterion. The separate drain period stops new arrivals and keeps processing every pending vehicle for up to another 3,600 s.

| Case                    | Signal cycles | Longest standstill (s) | Unserved at end | Time to empty after arrivals stop (s) |
| ----------------------- | ------------: | ---------------------: | --------------: | ------------------------------------: |
| Train before KI-73      |             8 |               2,745.55 |           1,530 |                Still blocked at 3,600 |
| Train with KI-73        |            38 |                 258.25 |             110 |                                   408 |
| No train, both versions |            42 |                 246.55 |              56 |                                 374.5 |

Before KI-73 the northbound right on red and westbound left locked together. After the extra hour, 1,307 arrivals were still pending and 198 vehicles remained on the network. With KI-73 the trucks cleared. All four runs accounted for every arrival, and the no-train results matched exactly before and after the change.

The train was called at 600.1 s with 47 vehicles unserved and cleared at 804.7 s. Neither train run returned to 47 during the measured hour. Recovery is censored at 2,795.3 s after clearance. The 408 s drain has a different starting time and no new demand. It cannot be reported as train recovery. The corrected train run ended with 54 more unserved vehicles than the control, mostly on US 78. This single pair leaves full-demand recovery unresolved and cannot establish steady-state capacity.

## Reading the site acceptance tests

The stage 4 arrangement C test uses 2023 AM seeds 71 and 72 and PM seed 71. Across those three 22-minute simulated runs, 24 vehicles stood for at least one second in the clearance zone, with 191.2 vehicle-seconds stopped. No vehicle stood on the track for two seconds. The track is only part of the zone. The broader no-stop criterion still fails (KI-21).

Permissive lefts and their queues explained 108.4 vehicle-seconds (56.7%), below the existing 60% attribution threshold. The other causes included queues behind turning vehicles and lack of receiving space. All four stops at the repeater were permissive lefts. Removing KI-73 gave the same results. Removing KI-67 through KI-73 together produced one qualifying track stop and a left-turn share of 114.3 / 193.35 (59.1%). These comparisons do not isolate which earlier change removed the stop.

At stages 1 and 3 a lone semitrailer cannot wait beyond the northbound lane at the rail stop bar (KI-41). The southbound signal stays red while it waits at Temple Street. After 60 s it takes the modeled right-turn diversion. All six combinations of these stages and requested TL-SB, TL-SR and TL-SL routes failed to complete the intended route. The tests preserve the completion criterion separately and require the diverted movements to be accounted for, the right to complete and the vehicle to exit. The same lone vehicles completed the intended routes at stages 2 and 4.

In arrangement P with a 90 s stall north of the track, neither run showed a stop at a repeater. A stall south of the track produced two qualifying track stops across the AM and PM cases. Neither stall scenario recorded a train meeting a vehicle. The south-side stall remains a clearance concern (KI-43).
