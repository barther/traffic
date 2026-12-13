# Determinism

The same configuration and seed give bit-identical results in the browser, in a browser Web Worker, in Node, on any
number of threads, at any playback speed and after any interruption.

## How

- **Fixed time step.** `step()` always advances `K.dt` = 0.05 s. Real time only decides how many steps run
  (`FixedStepDriver`, `src/simulation/clock.ts`): at most 0.1 s of real time per frame and 60 steps per frame, as
  the legacy page did. Rendering interpolates between the last two states with `alpha` and never steps or mutates the
  simulation.
- **Seeded, independent streams.** Each arrival stream (`EB0`, `WB0`, `SB`, `NB`, `ER`, `NL`, `TP`) and the
  driver-behaviour stream (`D`) has its own mulberry32 generator seeded from `S.seed + id * 7919`
  (`src/simulation/random.ts`). One stream's draws never disturb another's, so signal timing cannot change the
  arrivals (`tests/validation/model-integrity.test.ts`).
- **Generation order.** Streams are generated in a fixed order each step and vehicles are processed in `S.veh` order,
  as in the legacy engine.
- **Numerical precision.** The migrated code performs the same floating-point operations in the same order as the
  legacy engine; the regression suite compares states with `String(n)` (shortest round-trip text), so any change in
  any bit of any number is a failure.
- **No ambient inputs.** No `Math.random`, `Date`, `performance.now`, timers or I/O in the core
  (`tests/unit/core-purity.test.ts`, ESLint).
- **Batches.** The study runner splits work into independent runs; the thread that runs one and the order in which
  runs finish cannot change a result, and rows are assembled in configuration order. A batch stopped by a limit and
  resumed is byte-identical to an uninterrupted one (`tests/integration/batch.test.ts`).

## What can change results

Only a change to the engine, to `data/`, or to a study configuration. Engine changes require a new
`SIMULATION_VERSION`; data files carry their own versions and the study manifests record content hashes of the
geometry and demand data.
