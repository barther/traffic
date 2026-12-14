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
  resumed is byte-identical to an uninterrupted one (`tests/integration/batch.test.ts`), provided it resumes on the
  same code and data. The runner checks what it can: a resume is refused unless the simulation version, the legacy
  core hash and every data version match the batch's manifest, and, unless `--allow-commit-change` is given (and
  recorded), the git commit and the working tree's clean/dirty flag too. Only that flag is compared, not the changes
  themselves, so edits made to an already dirty working tree between invocations are not detected (for example to
  `study/` code, or to a data file identified by its version alone, without a version bump). That is one reason a
  batch started or resumed on a dirty tree can be published only with `--allow-dirty`. Every invocation records the
  commit, dirty flag, simulation version and data versions it ran on.

## What can change results

Only a change to the engine, to `data/`, or to a study configuration. Engine changes require a new
behaviour version (`src/simulation/version.ts`), and the earlier versions stay selectable: an engine created with
version 1.0.0 (`createSim({ version: '1.0.0' })`, `--simulation 1.0.0`, `?simulation=1.0.0`) still reproduces the
legacy engine; data files carry their own versions and the study manifests record content hashes of the
geometry, demand (design-hour volumes and demand mix) and rail scenario data. The study runner reads the turn-bay
positions and the stall point from `data/geometry/model-geometry.json` through the engine's parameters (the position
from which a stalled vehicle counts as stopped in the zone is derived from the stall point, 0.3 m short of it), so a
reviewed change to them reaches the studies as it reaches the page.
