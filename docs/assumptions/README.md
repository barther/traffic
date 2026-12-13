# Assumptions

Every engineering input of the model lives in `data/`, separate from the code, with its provenance. The generated
[assumption register](register.md) lists each value with its unit, condition, basis, confidence and sources, and
`tests/unit/provenance.test.ts` fails if the register falls behind the data or if a value cites an unknown source or
an unknown basis.

Nothing in this repository has been measured in the field. "Measured" means read from a document or drawing at a
stated scale; most geometry is "estimated" (traced from imagery or a concept drawing) and most controller and driver
values are "assumed" (model values with no source value).

## Where the inputs are

| File                                         | What it holds                                                                                                          |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `data/geometry/model-geometry.json`          | Positions along each path (stop lines, track clearance zone, bays, detectors), arcs, turn paths and lane-change points |
| `data/timing/controller-defaults.json`       | The placeholder controller timing: yellow, all-red, minimum and maximum greens, gaps, recalls                          |
| `data/timing/railroad.json`                  | Preemption warning and gate times, train consist and speeds                                                            |
| `data/timing/study-plans.json`               | Timing plans, seeds and the grid of the headless study                                                                 |
| `data/timing/best-plans.json`                | The best plans found by the December 2026 timing search                                                                |
| `data/timing/page-plans.json`                | Timing plans offered by the page's plan menu                                                                           |
| `data/traffic/gdot-design-hour-volumes.json` | GDOT design-hour turning-movement volumes for 2023, 2031, 2033, 2051 and 2053, AM and PM                               |
| `data/traffic/gdot-truck-percentages.json`   | GDOT truck percentages by entry leg                                                                                    |
| `data/traffic/synthetic-streams.json`        | The Light and Synthetic Heavy stress-test streams                                                                      |
| `data/traffic/vehicle-types.json`            | Vehicle classes and their performance                                                                                  |
| `data/traffic/driver-behavior.json`          | Gap acceptance, braking, creep and other driver parameters                                                             |
| `data/scenarios/rail-scenarios.json`         | Railroad and failure scenarios (trains, stalls, blockages, detector failure)                                           |
| `data/reference/gdot-no-build-delay.json`    | GDOT no-build delays per approach, used only for comparison                                                            |
| `data/reference/sources.json`                | The source registry and the basis and condition vocabularies                                                           |

The engine reads these through `src/simulation/parameters.ts`; `tests/unit/parameters.test.ts` proves the values
equal the literals of the legacy engine exactly.

## The inputs that matter most and are least certain

These are discussed in [known issues](../engineering/known-issues.md):

- Every position in the model geometry (KI-06), above all the westbound left-turn storage (KI-07) and the distance
  between the tracks and the US 78 stop lines, which set how many vehicles fit between the tracks and the
  intersection.
- The railroad warning time, gate timing and train speeds (KI-08), which set how long preemption lasts and whether the
  track clearance phase empties the tracks in time.
- The controller timing. The placeholder plan is a model value, and the "existing" plans in the studies are Webster
  estimates; the GDOT report gives no field timing (KI-09).
- Driver behaviour, which has not been calibrated to this site (KI-13).

## Changing an assumption

1. Change the value in its data file, keep or update its basis, confidence and sources, and add any new source to
   `data/reference/sources.json`.
2. Increase the data file's `version`. Increase `SIMULATION_VERSION` in `src/simulation/version.ts` if results can
   change.
3. Run `node scripts/docs/assumptions-register.ts` to refresh the register.
4. Regression parity with the legacy engine will fail for any run the value affects. That is expected: record the
   change in `docs/engineering/known-issues.md` (or its change log) and capture new baselines deliberately, as
   described in [regression parity](../architecture/regression-parity.md).
5. Rerun and republish the studies the change affects. Never edit published results.
6. Say in the commit message which value changed, why, from what source, and that results change.
