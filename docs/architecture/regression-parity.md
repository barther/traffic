# Regression parity with the legacy engine

The migration had to reproduce the original simulation exactly, defects included. This page records how that is
proven and what was verified.

## Reference engine

`legacy/engine/legacy-core.cjs` is the simulation core of `legacy/sweetwater-signal-demo.html`, copied byte for byte
between its `/*CORE-START*/` and `/*CORE-END*/` markers (SHA-256 `bf0256c6...`), with a CommonJS export added after
it. The original page and study script ran this text through `new Function`; the frozen copy lets tests run it as an
ordinary module. `tests/regression/legacy-integrity.test.ts` checks it is still the page's exact core and that every
preserved file matches `legacy/CHECKSUMS.sha256`. It runs in `npm test` and in CI's regression job.

## Baselines

`scripts/legacy/capture-baselines.mjs` ran the reference engine (and the legacy study script) once and stored the
results in `tests/regression/baselines/legacy/`:

| File                              | Content                                                                                                                                                                                                                                                                 |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `traces.json`                     | 9 scripted interactive sessions (page controls: stages, plans, profiles, loads, trains, failures, inserted vehicles, watched tests): full canonical-state fingerprints sampled through each run, observable state, every head and displayed-indication transition, logs |
| `matrix.json`                     | The acceptance-test scorecard: every test at every stage, and stage 2 at every recall setting                                                                                                                                                                           |
| `runs.json`                       | 83 headless study runs (`runOne`): every profile and stage, plans, loads, events, geometry options                                                                                                                                                                      |
| `sets.json`                       | 4 replicated sets (`runSet`)                                                                                                                                                                                                                                            |
| `webster.json`, `grid-plans.json` | Webster's method for every profile; the timing grid                                                                                                                                                                                                                     |
| `archive-reproduction.json`       | The reference engine re-running the archived December 2026 study rows                                                                                                                                                                                                   |

The canonical state serializer (`tests/regression/support/state-digest.mjs`) writes every number with its shortest
round-trip text and sorts keys, so two states match only if every number is bit-identical.

A behaviour version later than 1.0.0 has no legacy reference, so its baselines are its own results, captured
deliberately once when it is released: `scripts/regression/capture-version-baselines.ts <version>` re-runs the same
83 study runs, 4 replicated sets and whole scorecard on that version and writes `tests/regression/baselines/<version>/`
(with a manifest that records the version and its corrections). Version 2.0.0's are in
`tests/regression/baselines/2.0.0/`. The scripted page sessions (`traces.json`) are not re-captured: they drive the
legacy page, and the page behaviours 2.0.0 changes have their own criteria (`tests/unit/page-controls.test.ts`,
`tests/browser/`).

## Tests

`npm run test:regression` re-executes all of it on the migrated engine and requires identical JSON. Every migrated
engine the suite builds runs behaviour version 1.0.0 (`tests/regression/support/pinned.ts`), as does the browser test
that compares the page with the legacy page (`?simulation=1.0.0`), so the suite proves that 1.0.0 reproduces the legacy
engine whatever the default version is. The suite covers traces, scorecard, runs (four shards), sets, Webster, grid,
the archived ranking, plus a live differential test that runs new configurations (other seeds, loads, profiles, events
and geometry options) on both engines side by side and compares the full state every 50 steps. `tests/regression/known-defects.test.ts` demonstrates the preserved defects
on both engines. `version-baselines.test.ts` and `version-runs-*.test.ts` re-run each later version's captured
baselines on that version and require identical JSON, so a change to what 2.0.0 computes fails as a change to 1.0.0
does.

## Verified results

Recorded for the migration (commit history of this branch):

- Regression suite: 222 tests in 12 files, all passing. Most compare the migrated engine with the legacy engine and
  require identical output; `legacy-integrity.test.ts` checks the frozen legacy core itself, and
  `known-defects.test.ts` demonstrates the preserved defects on both engines (some of its checks, such as
  `movementPermission`, exist only on the migrated side).
- Archive reproduction through the new command line (`node study/cli.ts <command>`), compared row by row with the
  archived December 2026 results (`study/results/archive/2026-12-december-study`). This was run once and is not part
  of the test suite, which reads only `best.json` from the archive (the ranking); each published dataset records its
  own comparison with the archive in `provenance.comparisons`:

| Archive file                  | Rows        | Result                                                                                              |
| ----------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `rail.json`                   | 18          | 18 identical                                                                                        |
| `x.jsonl` (bay, shift, short) | 30          | 30 identical                                                                                        |
| `left.jsonl`                  | 8           | 8 identical except fields added to the study output since (`tag`, `wlBay`, `trackShift`, `leadGrp`) |
| `tw.jsonl`                    | 5           | 5 identical except the same added fields                                                            |
| `webster.json`                | 20          | 20 identical                                                                                        |
| `best.json`                   | 12 rankings | ranking the archived grid reproduces it exactly                                                     |
| `final.jsonl`                 | 38          | 38 identical                                                                                        |
| `capacity.jsonl`              | 60          | 60 identical                                                                                        |
| `grid.jsonl`                  | 336         | not expected to match: the grid predates later model corrections (KI-18)                            |

The legacy engine itself reproduced `final`, `capacity`, `x`, `rail`, `left` and `tw` exactly before the migration
(`archive-reproduction.json`), and the migrated engine reproduces the legacy engine, so both paths agree.

## Parity is not acceptance

These tests prove the software did not change. They say nothing about whether the design is acceptable: failing
scorecard cells and the failed 90 s criterion are reproduced faithfully. Engineering criteria are in `tests/safety` and
`tests/validation`, and the known failures in [known issues](../engineering/known-issues.md).

## Updating baselines

Only when behaviour is meant to change. A behaviour change is a new version (`src/simulation/version.ts`), never an
edit of 1.0.0: version 1.0.0 and `baselines/legacy/` stay as they are, and this suite keeps proving that 1.0.0
reproduces the legacy engine. Explain the change in [known issues](../engineering/known-issues.md), capture baselines
of the new version deliberately into a new directory, run the studies on it into a separate result set, and keep the
results published under 1.0.0.
