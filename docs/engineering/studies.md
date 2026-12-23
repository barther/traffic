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
npm run study:plans             # unified signal, placeholder/split/nolefts plans, every hour (30 rows, 150 runs)
npm run study:baseline          # the December 2026 main comparison (38 rows, 190 runs)
npm run study:capacity          # demand x0.5 to x1.5 (60 rows, 180 runs)
npm run study:rail              # railroad and failure scenarios (18 rows, 54 runs)
npm run study:geometry          # westbound left bay and track position (22 rows, 110 runs)
npm run study:followup          # shorter maxima, southbound-left variants (20 rows, 100 runs)
npm run study:webster           # Webster's method (calculation only)
npm run study:grid              # the timing search (336 rows, 672 runs) + ranking.json
npm run study:all               # all of the above in order
npm run study:compare           # latest baseline batch against the archived final.jsonl
npm run study -- run --resume <dir>   # continue any incomplete batch
```

`plans` is the legacy study script's `plans` command (`legacy/sweetwater-study.js`) with its defaults: every plan of
`data/timing/study-plans.json` (`placeholder`, `split` and `nolefts`, the legacy `PLANS`) at stage 4 for the ten
documented hours, five one-hour runs after a five-minute warm-up. Its rows are field for field the legacy command's
(`tests/unit/study.test.ts` checks that it expands to the runs the legacy command makes; when it was added, a full run
of it and of the legacy command, compared with `compare --expect-identical`, gave 30 identical rows). The legacy
command's environment overrides map to options: `PROFILES=2023PM,2053PM` is `--profiles 2023PM,2053PM`, `SEEDS=n` is
`--seeds n`, and `PLANLIST='{...}'` (other plans) is a configuration of your own with those plans as plan objects, run
with `run --config`. Its results are not part of the December 2026 archive.

A one-hour run takes roughly 10 to 15 s of one CPU core; batches use worker threads (CPU count minus one by default).

## Options

| Option                           | Effect                                                                                                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--threads n`                    | Worker threads                                                                                                                                                               |
| `--seeds n`                      | Replications per row (the first n of the ten study seeds; 1 to 10)                                                                                                           |
| `--dur s`, `--warm s`            | Measured duration (above 0) and warm-up (0 or more)                                                                                                                          |
| `--profiles 2023AM,2053PM`       | Only these design hours (each must exist)                                                                                                                                    |
| `--loads 0.8,1.2`                | Demand multipliers (above 0)                                                                                                                                                 |
| `--best ranking.json`            | Use other best plans for `best:P/S/C` (a `ranking.json` from a grid batch)                                                                                                   |
| `--simulation 1.0.0`             | Behaviour version of the engine (default: the current version; 1.0.0 reproduces the legacy engine and the results published under it). Recorded with its corrections         |
| `--out dir`                      | Result directory (must not exist)                                                                                                                                            |
| `--resume dir`                   | Continue an incomplete batch with the configuration and options saved in it (options that would change them are refused); `run --resume dir` works for any batch             |
| `--allow-commit-change`          | Resume at another git commit, or clean/dirty working-tree state, than the batch was started with (recorded; see below)                                                       |
| `--max-runs n`, `--time-limit s` | Stop early; the batch is checkpointed and resumable. With `all`, one budget for the whole invocation: n runs across its batches, and one deadline s seconds after it started |
| `--dry-run`                      | List rows and runs without running                                                                                                                                           |
| `--quiet`                        | No result table                                                                                                                                                              |
| `--expect-identical`             | `compare`: exit 1 unless every matched row is exactly identical and no row is only in A                                                                                      |
| `--allow-added-fields`           | `compare --expect-identical`: also accept rows identical except fields A has and B lacks                                                                                     |
| `--allow-dirty`                  | `publish`: publish a batch whose code is not one clean commit (recorded in its provenance)                                                                                   |
| `--allow-standstill`             | `publish`: publish a batch with a run in which a vehicle stood still for 600 s or more (the runs are listed in its provenance)                                               |
| `--corrected`                    | `publish`: into the corrected result set of the batch's version, `study/results/corrected/<version>/`, not `study/results/published/` (refused for 1.0.0)                    |

Every option is declared. An unknown option, an option the command does not use, a missing value, a value given to
a flag that takes none, or an invalid value (seeds or reps outside 1 to 10, an unknown profile, a load, duration or
limit that is not a positive number) is an error with exit code 2; the runner never runs something other than what
was asked. Configuration files are checked the same way, before anything runs or any result directory is made, and a
problem in one is also an error with exit code 2: seeds, reps, profiles, loads, `dur`, `warm`, every stage (a whole
number from 1 to 4, in `stages`, `alternatives` and rail groups; the engine tests the stage with `=== 4`, so the string
`"4"` or 7 would otherwise run the existing-signal controller under the requested label) and every plan reference
(one of the forms below; a name must be an entry of the plan table itself, not an inherited property such as
`constructor`; a plan object may have only the fields of a plan, with five maximum greens above 0). Every group's
stages and plans are checked whatever `--profiles` selects. A configuration that expands to no runs is an error too (a
Webster batch is a calculation and has rows but no runs). `run --options` checks the stage the same way; its plan is a
plan of `data/timing/study-plans.json` (`placeholder`, `split`, `nolefts`) or a plan object, as in the legacy run
command (the other plan forms are resolved in configurations).
`all` takes the batch options except `--out`, `--resume` and `--allow-commit-change` (it starts new batches in the
default directories; resume a batch it left incomplete with that batch's own command). It checks every configuration
before it starts any batch, and skips, with a message, one that its `--profiles` filter leaves empty (the rail study
has only the 2023 PM hour).

Custom studies: write a configuration like those in `study/configs/` and run
`npm run study -- run --config my-study.json`. Plans can be `placeholder`, `split`, `nolefts`, `existing` (Webster
maxima for the hour), `best:P`, `best:S`, `best:C`, a grid name such as `P45/24/8/8/16`, `grid`, a follow-up
`X-noUS78` and so on, or an explicit object `{"name": "...", "max": [...], "split": false, ...}`. Groups can vary
`loads`, `wlBay`, `elBay`, `trackShift`, `ntor`, `trainEvery` and `events`. Set rows always carry `tag`, `wlBay` and
`trackShift` (as the legacy rows did); `elBay`, `ntor` (only `false`), `trainEvery` and `events` (canonical JSON of the
scripted events) follow `trackShift` only in rows of sets that set them, so rows without them are field for field
the legacy rows and rows that differ only in these options stay distinguishable. Without `wlBay` or `elBay` the
engine keeps the bay positions of `data/geometry/model-geometry.json` (31.5 m and 30 m); with them the bay starts that
many metres before the turn's stop line in the same file. One run or set can be run directly with
`npm run study -- run --options '{"stage":4,"profile":"2023PM","plan":"split","seed":71}'`.

## Outputs

Each batch writes a new directory, by default `study/results/runs/<command>/<UTC time>-<config hash>/` (ignored by
git):

| File               | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `results.json`     | One row per configuration (legacy field names and rounding)                                                                                                                                                                                                                                                                                                                                                                                                         |
| `results.csv`      | The same rows flattened (`delay.EB.mean` ...)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `summary.json`     | Totals of safety events over the batch                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `checkpoint.jsonl` | One line per finished run, with the id of the invocation that ran it; used to resume, and to account for every run when publishing                                                                                                                                                                                                                                                                                                                                  |
| `config.json`      | The configuration, overrides and the resolved run list                                                                                                                                                                                                                                                                                                                                                                                                              |
| `manifest.json`    | Simulation version, legacy core hash, git commit and dirty flag, config hash, data versions and content hashes, seeds, timestamps, how the batch was started, every invocation (recorded when it starts, with the commit, dirty flag, simulation version and data versions it ran on; see [Resuming](#resuming)), status (`running` while an invocation runs or after one was interrupted, `incomplete`, `complete` or `failed`), and `resultsSha256` once complete |
| `batch.lock`       | Only while an invocation runs: the process that holds the batch (see [Resuming](#resuming))                                                                                                                                                                                                                                                                                                                                                                         |
| `ranking.json`     | Grid batches only: the best plan per hour and arrangement                                                                                                                                                                                                                                                                                                                                                                                                           |

Existing directories are never overwritten. Results are independent of thread count and of interruption.

The dirty flag counts untracked files that git does not ignore (a new source file can change a result as much as an
edited one); the batch's own result directory is left out of that check.

The data versions are those of the files the batch's runs read, which depends on the simulation version each run
uses: every version reads the model geometry, the demand, the timing and the rail scenarios; a run on 3.0.0 also
reads the site geometry set and the train observations, and a batch with such a run records those two as well, each
with the hash of its content. A batch whose runs are all on 1.0.0 or 2.0.0 records what it always did.

## Resuming

An incomplete batch's manifest has `continueWith`, the command that continues it: the study command with
`--resume <dir>`, or `run --resume <dir>` for a batch started with `run --config` (and for a batch whose manifest does
not record how it was started). It is written when an invocation starts, so an interrupted batch has it too, and removed
when the batch completes. A study command continues only a batch that command started (the first word of the
manifest's `startedWith`, or its `command` for an older batch); `rail --resume <a validate batch>` is a usage error that
points to `run --resume <dir>`, which continues any batch. A resumed batch runs exactly what it was started with, from
the `config.json` in its directory. It is refused when the simulation version, the corrections that version applies (recorded
in the manifest; a version in development gains corrections as they are made, so its name alone does not fix the
engine), the legacy core hash or any data version differs from the manifest's: one batch never mixes two models. It is also refused at another git commit, or when the
working tree is clean where the batch's was dirty or the reverse, unless `--allow-commit-change` is given; the
invocation then records `allowCommitChange` and the batch can only be published with `--allow-dirty`. Only the
clean/dirty flag is compared, not the changes themselves: edits made to an already dirty working tree between
invocations (to `study/` code, say, or to a data file identified by its version alone, without a version bump) are not
detected. Resume on a clean commit to rely on the check; a batch started or resumed on a dirty tree can be published
only with `--allow-dirty`. A checkpoint line cut short by an interruption is removed before the resume appends to the
checkpoint, so only that run runs again.

Every invocation is written to `manifest.json` (schema 2) before it dispatches its first run, and completed when it
ends. The record has a unique `id`, the process id, the command line (`argv`), whether it resumed the batch, the thread
count, the runs still pending, the limits, the git commit and dirty flag, the simulation and data versions, and
`allowCommitChange`; at the end it gains `finishedAt`, `wallSeconds`, `unitsRun` and `outcome` (`complete`,
`incomplete` or `failed`, with `errors`). Every checkpoint line carries the `inv` id of the invocation that ran it. An
invocation that is interrupted (Ctrl-C, a crash, a full disk, a job stopped at its timeout) therefore stays on record
with the commit and options it ran with; the next invocation marks it `interrupted` and sets its `unitsRun` from the
checkpoint lines that carry its id. The manifest is written to a temporary file and renamed, so an interruption never
leaves it cut short. Batches made before schema 2 (invocations recorded only when they ended, checkpoint lines without
`inv`) are still read and resumed.

The first failure ends the invocation's worker pool (`study/runner/pool.ts`): an error a worker thread raises, a thread
that exits before answering (an abort, running out of memory), or a checkpoint line that cannot be written. No result
is checkpointed after it, so a line cut short by a full disk is the last line of the file and is repaired on resume;
the other threads are stopped, and the invocation is recorded `failed`.

While an invocation runs, the batch directory holds `batch.lock`, naming its process id, machine and start time; a
second invocation of the same directory (two resumes started at once, say) is refused while that process runs. The lock
is removed when the invocation ends. A lock left by a process that no longer runs on this machine, or written on another
machine (a directory copied from elsewhere, such as a workflow artifact saved after its job was stopped, whose process
cannot be checked from here), is taken over, and the invocation records it as `tookOverLock`; so is a lock file that
names no process, once it is ten seconds old (a younger one may still be being written). Two invocations can find the
same lock stale at once, so a stale lock is replaced only by the one holding `batch.lock.takeover` for that instant, and
only if it is still the file examined; the other gives way. The takeover file names the invocation, and is renamed over
the stale lock, so the directory is never without a lock while it changes hands. That file exists only for an instant;
if an invocation is killed in it, the next refuses to run and asks for the directory to be checked and the file
deleted.

## Comparing

`npm run study -- compare A B` matches rows of A (the new results) and B (the reference) by their identifying fields.
A and B can each be a result directory (its `results.json`), a JSON array of rows, a JSON-lines file of rows (the
archive's `.jsonl` files) or a published dataset (`study/results/published/<id>.json`, whose rows are under `rows`);
anything else, such as `index.json`, is refused with an error that names these forms. `publish --compare` and `rank`
read the same forms. A field present in A and absent in B is an added field (the study output has gained it since); a
field present in B and missing from A is a difference. `--expect-identical` requires every matched row to be exactly
identical and no row to be only in A; with `--allow-added-fields` it also accepts rows identical except added fields.

## Publishing

`npm run study -- publish <dir> --title "..." --compare <archived file>` copies a complete batch into
`study/results/published/<id>.json` with its provenance and the comparison, and updates `index.json`. The site and
its API serve only published datasets. Publishing refuses to replace a dataset unless `--replace` is given; commit the
change so git keeps the history. Add the new file to `worker/data/published.ts`. The dataset id (`--as`, by default
the configuration's name) is lowercase letters, digits and dashes, and not `index`, which is the name of the index
file publishing writes; a refused id is refused before anything is written.

Publishing checks that the rows it is about to publish are the ones the batch produced: `results.json` must have one
row per job of the batch, and its rows must hash to the `resultsSha256` the batch recorded in its manifest when it wrote
them (SHA-256 of the rows' compact JSON, `resultsHash` in `study/runner/output.ts`). A `results.json` edited or replaced
since is refused, with or without `--allow-dirty`. Every committed dataset is checked the same way by
`tests/unit/study-published.test.ts`.

Publishing also refuses a batch that is not identified by one clean commit: one started or resumed on a working tree
with uncommitted or untracked changes (or without git), resumed at another commit, or resumed with
`--allow-commit-change`, including an invocation that was interrupted. It refuses a batch whose runs are not all
accounted for by the invocations its manifest records: every run of the batch must be in the checkpoint, every
checkpoint line must carry the id of a recorded invocation, and each invocation's `unitsRun` must equal the number of
lines that carry its id. Lines without an id (batches made before schema 2) must add up to the `unitsRun` of the
invocations recorded without an id; when they do not, an invocation was interrupted before the runner of that time
recorded it, and nobody can say which commit its runs came from. `--allow-dirty` publishes it anyway and records
`allowDirty: true` and the reasons (`provenanceIssues`) in its provenance; `index.json` lists `gitDirty` and
`allowDirty` for every dataset (`null` for datasets published before the flag existed). The provenance names what
produced the rows: the simulation engine, or for a Webster batch the Webster formula (`study/analysis/stats.ts`), with a
note that it is a calculation from the documented GDOT volumes and not a simulation.

From simulation 3.1.9 every run also reports the longest time a vehicle stood still (`standstill`: how long, from when,
which vehicle and where; `study/runner/standstill.ts`). A vehicle that has not moved for 600 s while the signals go on
is stuck: two vehicles are in each other's way, or one is waiting for something that never comes, and everything queued
behind it waits too. The delays of such a run describe the stuck vehicle, not the layout. Publishing refuses a batch
with such a run. `--allow-standstill` publishes it anyway and lists the runs (`standstills`) in its provenance (KI-103).
Each row must have one report per replication, matching both `reps` and the saved job. Times must be finite and
nonnegative. The vehicle description can be empty only when both times are zero. No flag waives these checks.
Earlier versions omit `standstill`, so their rows cannot establish whether a vehicle was stuck.
`node scripts/site/standstill.ts <version> <stage> <profile> [seed ...]` measures the hours of the redesign study on
any version from 3.0.0.

From 3.1.9 a row also gives, for each run, how many drivers gave up a turn after the warm-up and went another way
(`gaveUp`): `TL`, a left out of Temple Street made as a right after a minute at the stop sign, and `SL`, a
tractor-trailer's left onto US 78 driven straight on (KI-104). They are served, and their delay is that of the way they
took, so the delay figures do not show them.

### Corrected result sets

The published datasets were run on simulation version 1.0.0 and stay as published. A later version's results, the
same studies re-run with its corrections, are published with `--corrected` into its own corrected result set,
`study/results/corrected/<version>/` (for example `study/results/corrected/2.0.0/rail.json`), with its own
`index.json`. Every check above applies. A batch on 1.0.0 is refused: its results are the published ones. The site
does not serve corrected sets; serving one is a separate decision. `tests/unit/study-published.test.ts` checks the
corrected sets as it checks the published datasets.

## On GitHub

The "Engineering study" workflow (`.github/workflows/study.yml`) runs one command on demand with a time limit,
uploads the result directory as an artifact, and can continue a stopped batch from an earlier run's artifact. To
continue, it downloads the artifact first and checks out the commit recorded in its manifest (failing if there is
none) before installing and running, so the batch resumes on the code it was started with. The job summary gives the
run id to resume with only while the batch is incomplete.

## Ranking

`study/optimizer/rank.ts` ranks grid rows per hour and arrangement: plans with no safety event (no stop in the zone,
on the tracks or in the intersection, no arrow shown with a conflicting vehicle) first, then the lowest cost, where
cost is delay per arriving vehicle counting each vehicle unserved at the end as having waited half the run. It
reproduces the archived `best.json` exactly from the archived grid. It is a grid search, not an optimum.

## What the numbers are

Simulated results from a model with unverified geometry, timing and railroad inputs, not field measurements. Read
[known issues](known-issues.md) before quoting any figure.
