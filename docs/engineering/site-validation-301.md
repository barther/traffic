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
