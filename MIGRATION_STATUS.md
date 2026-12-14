# Migration status

The migration of the single-file Sweetwater Road signal demo and its study script into this repository. It is a
behaviour-preserving refactor: no signal timing, geometry, demand, vehicle behaviour or known defect was changed.

Last updated: 2026-12-14, branch `claude/inspiring-turing-2z6k4x`.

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

Every item below was executed in this environment (Node 22, Linux, 4 cores) on commit `00e8a6c` with a clean
working tree, unless another commit is named.

- `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- `npm test`: 18 files, 241 tests pass and 13 are expected failures, each an engineering criterion the model does not
  meet, tied to its known issue and failing on that criterion.
- `npm run test:regression`: 12 files, 219 tests, every one identical to the legacy engine (traces, scorecard, study
  runs, replicated sets including scripted events, Webster, grid, archived ranking, known defects, live
  differential).
- The six published datasets were re-run with the CLI from a clean checkout of `c3deb74` and published from those
  batches; each records that commit, a clean tree and no provenance issues. Compared row by row with the archived
  December 2026 study:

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

- **Deployment.** Nothing was deployed and no Cloudflare resource, route or domain was created. The deploy workflow
  stays inert until the owner sets `DEPLOY_ENABLED` and the two secrets.
- **GitHub Actions** have not run on GitHub yet; the same commands were run locally.
- **Known issues are not fixed.** By design: each needs its own reviewed change (see `docs/engineering/known-issues.md`).
- **The timing search (`grid`) and `validate` were not republished.** They are not among the published datasets; the
  regression suite reproduces the legacy grid and the archived ranking exactly.

## Continuing

```bash
npm ci
npm run check
npm run test:regression
npm run build && npx wrangler dev
```

To reproduce the published datasets: `npm run study:all`, then
`npm run study -- compare <batch dir> study/results/archive/2026-12-december-study/<file>`.
