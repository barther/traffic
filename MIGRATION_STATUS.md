# Migration status

The migration of the single-file Sweetwater Road signal demo and its study script into this repository. It is a
behaviour-preserving refactor: no signal timing, geometry, demand, vehicle behaviour or known defect was changed.

Last updated: 2026-12-13, branch `claude/inspiring-turing-2z6k4x`.

## Phases

| Phase | Work                                                                                                                         | Status                                          |
| ----- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1     | Inventory of the legacy application (`docs/architecture/legacy-inventory.md`)                                                | Done                                            |
| 2     | Originals preserved byte for byte with checksums; legacy baselines captured; archived study re-verified on the legacy engine | Done                                            |
| 3     | Toolchain: strict TypeScript, Vite, Vitest, ESLint, Prettier, Playwright, Wrangler                                           | Done                                            |
| 4     | Engine ported to TypeScript modules (`src/simulation`)                                                                       | Done                                            |
| 5     | Geometry, timing, demand and scenarios moved to typed data with provenance (`data/`)                                         | Done                                            |
| 6     | Signal controller, permissions and displayed indications separated (`src/signals`)                                           | Done                                            |
| 7     | Renderers (overhead canvas, Three.js from npm) as read-only views                                                            | See "Page" below                                |
| 8     | Page UI and the browser Web Worker                                                                                           | See "Page" below                                |
| 9     | Headless study runner: modules, CLI, configurations, worker threads, checkpoints, publishing                                 | Done                                            |
| 10    | Cloudflare Worker with static assets and the read-only API                                                                   | Done                                            |
| 11    | Tests: unit, integration, regression parity, safety, validation, browser smoke                                               | Done except the browser smoke test (see "Page") |
| 12    | GitHub Actions: CI, gated deployment, on-demand studies                                                                      | Done (not yet run on GitHub)                    |
| 13    | Documentation                                                                                                                | Done                                            |

## Verified

Every item below was executed in this environment (Node 22, Linux, 4 cores).

- `npm run test:regression`: 207 tests, every one identical to the legacy engine (traces, scorecard, 83 study runs,
  4 replicated sets, Webster, grid, archived ranking, known defects, live differential).
- The archived December 2026 study re-run through the new CLI and compared row by row:

| Study    | Compared with                       | Result                                                   |
| -------- | ----------------------------------- | -------------------------------------------------------- |
| rail     | `rail.json`                         | 18 of 18 rows identical                                  |
| followup | `x.jsonl`, `left.jsonl`, `tw.jsonl` | 8 identical; 8 and 5 identical except fields added since |
| geometry | `x.jsonl`                           | 22 of 22 identical                                       |
| capacity | `capacity.jsonl`                    | 60 of 60 identical                                       |
| webster  | `webster.json`                      | 20 of 20 identical                                       |
| baseline | `final.jsonl`                       | 38 of 38 identical                                       |

- A batch stopped with `--max-runs` and resumed gives byte-identical results to an uninterrupted run on a different
  number of threads; an existing output directory is refused.
- `npm run build` succeeds; `wrangler dev` serves the page, the assets with correct types and caching, the 404 page,
  and the API (health, version, summary, profiles, results with filters, ETag 304, JSON 404 and 405).
- `wrangler deploy --dry-run` bundles the Worker without credentials.
- `npm test`: unit, integration, safety and validation suites pass, with the engineering known failures reported as
  expected failures.

## Page

The interactive page port (Phases 7 and 8) is in progress. This section is updated when it is verified.

## Not done, and why

- **Deployment.** Nothing was deployed and no Cloudflare resource, route or domain was created. The deploy workflow
  stays inert until the owner sets `DEPLOY_ENABLED` and the two secrets.
- **GitHub Actions** have not run on GitHub yet; the same commands were run locally.
- **Known issues are not fixed.** By design: each needs its own reviewed change (see `docs/engineering/known-issues.md`).
- **Republish every dataset from a clean commit.** Outstanding. The datasets in `study/results/published/` were
  produced from uncommitted runner code: five record a working tree with uncommitted changes, and `rail` cites a
  commit that does not contain the study runner. Each must be re-run and republished (`npm run study -- publish`) from
  a clean commit that contains the runner and its configurations, so that its recorded commit identifies the code. The
  republished datasets will also record the new versions of the data files whose provenance metadata was completed
  (`model-geometry`, `controller-defaults`, `railroad`, `driver-behavior` 1.0.1; no value changed).

## Continuing

```bash
npm ci
npm run check
npm run test:regression
npm run build && npx wrangler dev
```

To reproduce the published datasets: `npm run study:all`, then
`npm run study -- compare <batch dir> study/results/archive/2026-12-december-study/<file>`.
