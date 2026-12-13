# Running engineering studies

The headless study runner (`study/`) runs the same engine as the page, in Node, with no browser. It replaces
`legacy/sweetwater-study.js`, which sliced the engine out of the HTML page and evaluated it; the new runner imports
the engine and produces the same numbers (see [regression parity](../architecture/regression-parity.md)).

Requires Node 22.19 or later (TypeScript runs natively). `npm ci` once.

## Commands

```bash
npm run study -- help           # all commands and options
npm run study -- list           # configurations with their row and run counts
npm run study:validate          # existing signal and detection pilot, placeholder timing (8 rows, 40 runs)
npm run study:baseline          # the December 2026 main comparison (38 rows, 190 runs)
npm run study:capacity          # demand x0.5 to x1.5 (60 rows, 180 runs)
npm run study:rail              # railroad and failure scenarios (18 rows, 54 runs)
npm run study:geometry          # westbound left bay and track position (22 rows, 110 runs)
npm run study:followup          # shorter maxima, southbound-left variants (20 rows, 100 runs)
npm run study:webster           # Webster's method (calculation only)
npm run study:grid              # the timing search (336 rows, 672 runs) + ranking.json
npm run study:all               # all of the above in order
npm run study:compare           # latest baseline batch against the archived final.jsonl
```

A one-hour run takes roughly 10 to 15 s of one CPU core; batches use worker threads (CPU count minus one by default).

## Options

| Option                           | Effect                                                                     |
| -------------------------------- | -------------------------------------------------------------------------- |
| `--threads n`                    | Worker threads                                                             |
| `--seeds n`                      | Replications per row (the first n of the ten study seeds)                  |
| `--dur s`, `--warm s`            | Measured duration and warm-up                                              |
| `--profiles 2023AM,2053PM`       | Only these design hours                                                    |
| `--loads 0.8,1.2`                | Demand multipliers                                                         |
| `--best ranking.json`            | Use other best plans for `best:P/S/C` (a `ranking.json` from a grid batch) |
| `--out dir`                      | Result directory (must not exist)                                          |
| `--resume dir`                   | Continue an incomplete batch (uses the configuration saved in it)          |
| `--max-runs n`, `--time-limit s` | Stop early; the batch is checkpointed and resumable                        |
| `--dry-run`                      | List rows and runs without running                                         |

Custom studies: write a configuration like those in `study/configs/` and run
`npm run study -- run --config my-study.json`. Plans can be `placeholder`, `split`, `nolefts`, `existing` (Webster
maxima for the hour), `best:P`, `best:S`, `best:C`, a grid name such as `P45/24/8/8/16`, `grid`, a follow-up
`X-noUS78` and so on, or an explicit object `{"name": "...", "max": [...], "split": false, ...}`. Groups can vary
`loads`, `wlBay`, `elBay`, `trackShift`, `ntor`, `trainEvery` and `events`. One run or set can be run directly with
`npm run study -- run --options '{"stage":4,"profile":"2023PM","plan":"split","seed":71}'`.

## Outputs

Each batch writes a new directory, by default `study/results/runs/<command>/<UTC time>-<config hash>/` (ignored by
git):

| File               | Content                                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `results.json`     | One row per configuration (legacy field names and rounding)                                                                                                 |
| `results.csv`      | The same rows flattened (`delay.EB.mean` ...)                                                                                                               |
| `summary.json`     | Totals of safety events over the batch                                                                                                                      |
| `checkpoint.jsonl` | One line per finished run; used to resume                                                                                                                   |
| `config.json`      | The configuration, overrides and the resolved run list                                                                                                      |
| `manifest.json`    | Simulation version, legacy core hash, git commit and dirty flag, config hash, data versions and content hashes, seeds, timestamps, every invocation, status |
| `ranking.json`     | Grid batches only: the best plan per hour and arrangement                                                                                                   |

Existing directories are never overwritten. Results are independent of thread count and of interruption.

## Publishing

`npm run study -- publish <dir> --title "..." --compare <archived file>` copies a complete batch into
`study/results/published/<id>.json` with its provenance and the comparison, and updates `index.json`. The site and
its API serve only published datasets. Publishing refuses to replace a dataset unless `--replace` is given; commit the
change so git keeps the history. Add the new file to `worker/data/published.ts`.

## On GitHub

The "Engineering study" workflow (`.github/workflows/study.yml`) runs one command on demand with a time limit,
uploads the result directory as an artifact, and can continue a stopped batch from an earlier run's artifact.

## Ranking

`study/optimizer/rank.ts` ranks grid rows per hour and arrangement: plans with no safety event (no stop in the zone,
on the tracks or in the intersection, no arrow shown with a conflicting vehicle) first, then the lowest cost, where
cost is delay per arriving vehicle counting each vehicle unserved at the end as having waited half the run. It
reproduces the archived `best.json` exactly from the archived grid. It is a grid search, not an optimum.

## What the numbers are

Simulated results from a model with unverified geometry, timing and railroad inputs, not field measurements. Read
[known issues](known-issues.md) before quoting any figure.
