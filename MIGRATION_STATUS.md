# Migration status

The migration of the single-file Sweetwater Road signal demo and its study script into this repository. It is a
behaviour-preserving refactor: no signal timing, geometry, demand, vehicle behaviour or known defect was changed.

Last updated: 2026-12-14, branch `claude/correctness-2-0-1797221219` (simulation 2.0.0, below).

## Phases

| Phase | Work                                                                                                                         | Status                       |
| ----- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 1     | Inventory of the legacy application (`docs/architecture/legacy-inventory.md`)                                                | Done                         |
| 2     | Originals preserved byte for byte with checksums; legacy baselines captured; archived study re-verified on the legacy engine | Done                         |
| 3     | Toolchain: strict TypeScript, Vite, Vitest, ESLint, Prettier, Playwright, Wrangler                                           | Done                         |
| 4     | Engine ported to TypeScript modules (`src/simulation`)                                                                       | Done                         |
| 5     | Geometry, timing, demand and scenarios moved to typed data with provenance (`data/`)                                         | Done                         |
| 6     | Signal controller, permissions and displayed indications separated (`src/signals`)                                           | Done                         |
| 7     | Renderers (overhead canvas, Three.js from npm) as read-only views                                                            | Done                         |
| 8     | Page UI and the browser Web Worker                                                                                           | Done                         |
| 9     | Headless study runner: modules, CLI, configurations, worker threads, checkpoints, publishing                                 | Done                         |
| 10    | Cloudflare Worker with static assets and the read-only API                                                                   | Done                         |
| 11    | Tests: unit, integration, regression parity, safety, validation, browser                                                     | Done                         |
| 12    | GitHub Actions: CI, gated deployment, on-demand studies                                                                      | Done (not yet run on GitHub) |
| 13    | Documentation                                                                                                                | Done                         |

## Verified

Every item below was executed in this environment (Node 22, Linux, 4 cores) with a clean working tree, on commit
`3094f64` unless another commit is named.

- `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- `npm test` (on `0fa94d8`): 20 files, 407 tests pass and 13 are expected failures, each an engineering criterion the
  model does not meet, tied to its known issue and failing on that criterion.
- `npm run test:regression` (on `3670660`; the later commit changes documentation only): 12 files, 222 tests pass:
  the migrated engine is identical to the legacy engine (traces, scorecard, study runs, replicated sets including
  scripted events, Webster, grid, archived ranking, live differential), and the preserved defects are demonstrated on
  both engines.
- `npm run test:browser` (on `0c51f75`): 10 pass and 1 is skipped (the API test, which needs `wrangler dev`; on
  `00e8a6c` it passed there too). In CI on `603d452`, with Playwright's own Chromium, the same 10 pass and 1 is
  skipped; all three CI jobs pass there.
- The six published datasets were re-run with the CLI from a clean checkout of `c3deb74` and published from those
  batches; each records that commit, a clean tree and no provenance issues. Later commits changed the runner's
  bookkeeping and added provenance to the demand data (per-profile provenance of the design-hour volumes, and the
  arrival-rule literals moved into `data/traffic/demand-mix.json`) without changing any value; the regression suite
  shows the engine's results are unchanged, so the datasets were not re-run, and the data versions they record are
  those of `c3deb74`. Compared row by row with the archived December 2026 study:

| Study    | Compared with                       | Result                                                   |
| -------- | ----------------------------------- | -------------------------------------------------------- |
| baseline | `final.jsonl`                       | 38 of 38 rows identical                                  |
| capacity | `capacity.jsonl`                    | 60 of 60 identical                                       |
| geometry | `x.jsonl`                           | 22 of 22 identical                                       |
| rail     | `rail.json`                         | 18 of 18 identical                                       |
| webster  | `webster.json`                      | 20 of 20 identical                                       |
| followup | `x.jsonl`, `left.jsonl`, `tw.jsonl` | 8 identical; 8 and 5 identical except fields added since |

- The study runner's integration tests (in `npm test`): a batch stopped with `--max-runs` and resumed gives the same
  results as an uninterrupted run on a different number of threads; an existing output directory is refused; a
  resume with another engine or data version is refused, and one at another commit or tree state only with
  `--allow-commit-change`, which is recorded; a dirty batch is published only with `--allow-dirty`, also recorded.
- `npm run build` succeeds (`build-info.json` records the commit and a clean tree); `wrangler deploy --dry-run`
  bundles the Worker without credentials.
- `wrangler dev` serves the page, the fingerprinted assets with their types and immutable caching, the 404 page and
  the API: health, version, summary, profiles, results and a filtered dataset, all marked as model output; a weak
  ETag answered with 304; JSON 404s (including `/api/study/results/constructor`); 405 with `Allow: GET, HEAD`.
- Browser tests (`npm run test:browser`, Chromium): under `vite preview` with the production security headers, 6 pass
  and the API test is skipped; behind `wrangler dev` (`BASE_URL=http://127.0.0.1:8787 WITH_API=1`), all 7 pass. They
  cover the page under the Content-Security-Policy with no errors and no outside requests, the controls, the
  scorecard Web Worker against the legacy scorecard, the flat-map fallback without WebGL, the study content without
  JavaScript, KI-23, and the API.

## Final review

An independent review of the whole repository raised 42 findings; a second reviewer confirmed most of them. The
confirmed ones were fixed in reviewed commits, each checked by a separate skeptic:

- **Study runner**: every invocation is recorded before it runs and the batch directory is locked; publish recomputes
  the results hash and accounts for every run; stages and plans are validated before anything runs; a study command
  resumes only its own batch; the id `index` is reserved; `compare` accepts published datasets; the legacy `plans`
  command is restored as the `plans` study.
- **Worker and CI**: the Webster dataset is labelled a calculation; `stopsInZone` is null where the engine does not
  count it (KI-26); `/api` itself answers with the JSON error contract; deployment runs only from `main`; the core
  purity checks reject `Date`, `Intl`, `Math.random` aliases, timers and `cloudflare:` imports.
- **Data**: the demand-mix literals moved into `data/traffic/demand-mix.json`, and every design-hour profile records
  its unit, condition (2023 existing, later years forecast), basis, confidence and sources.
- **Known issues and docs**: KI-09, KI-10, KI-16, KI-20 and KI-21 corrected against the published data; KI-24 (left
  faces flash for lefts a prohibited-lefts plan holds), KI-25 (renderers draw at literal coordinates) and KI-26
  (zone stops counted only under the unified signal) recorded; a change log added; new tests for KI-17, KI-20 and the
  rail failure scenarios; the page-parity results made reproducible (`tests/browser/legacy-parity.spec.ts`).

## External review after the merge

A static review of the source and the study tooling (2026-12-14) raised 16 points. Each was checked against the code
and, where it concerned behaviour, against the engine before anything was changed:

- **Fixed, no result can change:** `publish` now refuses a `config.json` that does not hash to the batch's
  `configHash`; the timing-search ranking refuses rows run under different conditions; `compare` refuses repeated row
  identities, and a rail row at stages 1 to 3 is labelled `existing` only when it runs the existing timing; geometry
  overrides, seeds, the train interval and scripted events are validated before a batch starts; the baseline capture
  script refuses a bad `--jobs` or `--only` and writes nothing if a job is missing; the 3D view frees each vehicle's
  own geometry when it leaves; the deploy docs say to keep the Cloudflare credentials as environment secrets of the
  protected environments, not repository secrets.
- **Recorded as known issues, not fixed in the migration** (each fix changes simulated results or a scorecard verdict):
  KI-27 to KI-33. KI-28 and KI-31 affect figures in the archived reports; `docs/findings/README.md` lists them. All
  are corrected in simulation 2.0.0 (below).
- **Already recorded:** scripted events in a replicated set (KI-19).
- **The owner's decision:** which Cloudflare deployment path is authoritative (Workers Builds deploys the default
  configuration as `traffic`; the repository's workflow targets `preview` and `production`); see
  `docs/architecture/cloudflare.md`.

## Simulation 2.0.0 (correctness release)

After the behaviour-preserving phase, the owner authorized corrections of confirmed defects. Simulation 2.0.0 corrects
KI-19 and KI-27 to KI-33 and is the default; 1.0.0 stays selectable and reproduces the legacy engine and the published
results (`--simulation 1.0.0`, `?simulation=1.0.0`). Each correction is a separate switch, was preceded by a failing
criterion on every version, and has its measured effect in its known-issue entry. The regression suite holds 1.0.0 to
the legacy engine and 2.0.0 to its own baselines, captured at the release (`tests/regression/baselines/2.0.0/`).

The six studies were re-run on 2.0.0 from a clean commit and published as a separate corrected result set,
`study/results/corrected/2.0.0/`. The published 1.0.0 datasets, the archive and the legacy files are unchanged, and the
site still serves the 1.0.0 datasets; serving the corrected set is the owner's decision. The discrepancy report,
[docs/findings/2.0.0-discrepancy-report.md](docs/findings/2.0.0-discrepancy-report.md), compares every corrected
result with the published one. Of 178 rows, 172 are identical, 4 rail rows differ only in how recovery after a
train is reported (KI-31), and 2 rail rows changed, both detector failure under the unified signal (KI-28: in the whole hour 209 timed
clearances instead of 181 and 225 s of delay instead of 193 s; with a train, one of three runs recovering instead of
none). No published conclusion is reversed.

| Correction | What changed                                                                                         | Study rows changed                           |
| ---------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| KI-19      | Scripted events copied for each seed of a replicated set                                             | None (no published configuration has events) |
| KI-27      | Tracks checked at every step while a train passes; the 0.4 s before arrival counted as `trackMargin` | None (`trackMargin` 0 everywhere)            |
| KI-28      | Every release under detector failure goes through the timed, counted clearance                       | 2 rail rows                                  |
| KI-29      | Zone alarm for a northbound vehicle standing in the zone                                             | None                                         |
| KI-30      | The stalled-vehicle test requires both waiting vehicles served                                       | None (scorecard only)                        |
| KI-31      | Interrupted recoveries censored; successive-train episodes reported separately                       | 4 rail rows, reporting only                  |
| KI-32      | The recall slider re-runs stage 2 without dropping other stages' scorecard tests                     | None (page only)                             |
| KI-33      | The scenario controls are locked while a test is watched                                             | None (page only)                             |

Deployment was prepared on its own branch (`claude/deploy-pipeline-179723068110288`): a preview Worker after CI and a
manual, approved promotion to the production Worker `traffic`, both inert until the owner enables them. The production
cutover has not been performed.

## Page

The page was compared with the hosted legacy page (`legacy/Sweetwater Road signal demo (3).html`) in Chromium.

`tests/browser/legacy-parity.spec.ts` repeats the comparison on every browser run. It serves the legacy file
unchanged, answers its CDN three.js r128 and Google Fonts with the same release and font files from `node_modules`,
and delivers the same hand-timed frames to both pages:

- The full simulation state (every number at full precision) and the dashboard's DOM are identical after load and
  after every control in a long sequence on the flat map (stages, speed, plan, traffic, demand, trains, detector
  failure, blocked exit, a sent vehicle, overlays, restart), and in a shorter sequence with the 3D view drawing every
  frame. The only state left out is the pose the legacy 3D renderer cached on each vehicle (`v._p`, inventory item 7),
  which nothing reads.
- The scorecards reach the same verdicts (38 pass, 16 fail, 10 n/a).
- The performance list's KI-23 layout matches at 390, 768, 1024, 1280, 1400 and 1920 px.

Two independent reviews during the migration went further, with scripts that are not part of the repository, so
these results are recorded here but cannot be re-run from it: layout boxes and page height equal after every
control; 3D views pixel-identical for every stage and camera, trains, gates and flashers, overlays, zoom and orbit,
with a 459-frame loop giving identical simulation and DOM digests; the flat map without WebGL, reduced motion, a
narrow viewport and a resize pixel-identical; full-page screenshots identical at four widths; and KI-23 seen in the
standalone legacy file as well.

Deliberate differences, recorded in the inventory:

- The page carries its hosting shell's baseline CSS, so it matches the hosted page rather than the standalone file.
- The head metadata differs (charset and viewport declared by the page itself, `lang`, a standard description meta,
  host-specific metas and CDN links dropped).
- The study content is written into `index.html` at build time from separate source files.

Two legacy display defects found during the port are preserved and documented: KI-22 (the drawn gate arms come down
2 s after the engine counts the gates as down) and KI-23 (the performance list's label column collapses).

## Not done, and why

- **Deployment.** The migration itself deployed nothing and created no Cloudflare resource, route or domain. After it
  merged, the owner's Cloudflare Workers Builds connection deployed `main` (`881830c`) as the Worker `traffic` at
  https://traffic.bart-a2f.workers.dev, with the default (development) configuration. The smoke, no-script and flat-map
  browser tests and the API test pass against that URL (`BASE_URL=https://traffic.bart-a2f.workers.dev WITH_API=1`).
  The repository's deploy workflow stayed inert (it was skipped on that push). It has since been replaced by a preview
  deployment after CI and a manual, approved promotion to production (`docs/architecture/cloudflare.md`), both inert
  until the owner enables them; the production cutover from Workers Builds has not been performed.
- **Known issues are not fixed.** By design: each needs its own reviewed change (see `docs/engineering/known-issues.md`).
- **The timing search (`grid`), `validate` and `plans` were not published.** They are not among the published
  datasets; the regression suite reproduces the legacy grid and the archived ranking exactly, and `plans` (the legacy
  study script's `plans` command, restored after the final review) reproduced the legacy command's 30 rows exactly
  when it was added.
- **Minor follow-ups from the last review round are open.** None can change a simulated result:
  - study runner: a stale `batch.lock` naming the runner's own process id (a container where node is PID 1) is
    treated as held and must be deleted by hand; a batch from the old manifest format that had failed loses its
    recorded errors when the new runner completes it, and keeps `schema: 1`; the study workflow's command list lacks
    `plans`;
  - API: `/api/study/profiles` does not return the new per-profile provenance its description mentions; the zone-stop
    sentence is added to `followup`, whose rows are all stage 4;
  - data: `gdot-no-build-delay.json` marks its 2053 hours `existing` while the volumes call those years forecasts;
    there is no confidence vocabulary, and the per-profile provenance test checks less than its name says; one
    demand-mix description says no bus enters on US 78 (true of the documented demand only);
  - checks: `worker/tsconfig.json` excludes `wrangler types` output only at the top of `worker/`; the core purity
    checks do not reject locale-dependent methods, a call of `Function` without `new`, the Function constructor
    reached through `.constructor`, or imports from `study/`, `scripts/` or `tests/`; the README's deployment
    paragraph does not say that deployment runs only from `main`.

## Continuing

```bash
npm ci
npm run check
npm run test:regression
npm run build && npx wrangler dev
```

To reproduce the published datasets: `npm run study:all`, then
`npm run study -- compare <batch dir> study/results/archive/2026-12-december-study/<file>`.
