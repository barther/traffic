# Sweetwater Road signal simulation and feasibility study

A microscopic traffic simulation of the US 78 (Bankhead Highway) / South Sweetwater Road / Temple Street
intersection in Lithia Springs, Georgia, and the Norfolk Southern grade crossing between Temple Street and US 78,
together with the headless engineering study that compares the existing signals with a proposed unified signal.

> **This is a model, not field data.** Geometry was traced from imagery and a concept drawing, controller timing is
> assumed, the railroad figures are as reported, and the model has not been validated against observed traffic.
> Every result in this repository is simulated output. Read [known issues](docs/engineering/known-issues.md) before
> quoting any figure.

## What is here

- **An interactive page** that animates the intersection in an overhead view and a 3-D view, with the four signal
  arrangements (stages 1 to 4), the GDOT design-hour demand profiles, trains, failures, a dashboard, a safety
  scorecard and the study findings.
- **One simulation engine** (`src/simulation`, `src/signals`) in strict TypeScript, deterministic (fixed 0.05 s
  steps, seeded independent arrival streams), with no browser, Node or Cloudflare dependencies. The page, the
  browser Web Worker, the headless study runner and the test suites all run this same engine.
- **A headless study runner** (`study/`) with a CLI: configurations in JSON, parallel batches on worker threads,
  resumable checkpoints, JSON and CSV output with reproducibility manifests, a ranking of timing plans, comparison
  and publishing.
- **A Cloudflare Worker** (`worker/`) that serves the built page as static assets and a small read-only API of
  precomputed study results. Nothing is simulated on the server.
- **Typed data with provenance** (`data/`): every geometry, timing, demand, vehicle and driver value with its unit,
  condition, basis, confidence and sources ([assumption register](docs/assumptions/register.md)).
- **The legacy originals** (`legacy/`), byte for byte with checksums, and a regression suite that proves the migrated
  engine reproduces the original exactly, known defects included.

## Requirements

- Node.js 22.19 or later (the study runner runs TypeScript directly; CI uses Node 22)
- npm
- For the browser smoke test: Playwright's Chromium (`npx playwright install chromium`)
- No Cloudflare account or credentials are needed to build, test or run anything locally.

## Quick start

```bash
npm ci
npm run dev
```

Open http://localhost:5173. To run the production build behind the Cloudflare Worker locally:

```bash
npm run build
npx wrangler dev
```

Open http://localhost:8787 (the page) or http://localhost:8787/api/health (the API).

## Commands

| Command                   | What it does                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run dev`             | Vite dev server with hot reload                                                                   |
| `npm run build`           | Production build into `dist/client` (with `build-info.json`)                                      |
| `npm run preview`         | Serve the production build with Vite                                                              |
| `npm run dev:worker`      | Build, then run the Cloudflare Worker locally with Wrangler                                       |
| `npm run typecheck`       | Strict type checks of every part (core, page, Web Worker, Cloudflare Worker, Node, browser tests) |
| `npm run lint`            | ESLint, including the purity rules for the engine                                                 |
| `npm run format:check`    | Prettier                                                                                          |
| `npm test`                | Unit, integration, safety and validation tests                                                    |
| `npm run test:regression` | Parity with the legacy engine (several minutes)                                                   |
| `npm run test:browser`    | Playwright smoke test of the built page                                                           |
| `npm run check`           | typecheck, lint, format check and tests                                                           |
| `npm run study -- help`   | The headless study CLI                                                                            |

## The page

The page is a static single-page application built with Vite; Three.js and the fonts come from npm and are bundled,
so it makes no requests to other sites. Rendering is a read-only view of the simulation state: the overhead canvas
and the Three.js scene draw what `displayedIndications()` says each signal face shows and never compute signal logic
or advance the simulation. Scorecard acceptance tests run in a browser Web Worker so the animation keeps running.

## Studies

```bash
npm run study -- list           # the configurations
npm run study:baseline          # existing vs. proposed, every design hour (190 runs)
npm run study:rail              # trains, stalls, blockages, detector failure
npm run study:all               # everything
```

Each batch writes a new directory under `study/results/runs/` with `results.json`, `results.csv`, `summary.json`, a
checkpoint and a manifest (simulation version, git commit, data versions, seeds, configuration hash). Batches can be
stopped and resumed and give the same results on any number of threads. Existing results are never overwritten.
Datasets are promoted to `study/results/published/` (served by the site) only by `npm run study -- publish`. See
[running studies](docs/engineering/studies.md).

## API

The Cloudflare Worker answers `GET` (and `HEAD`) on:

| Endpoint                 | Returns                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `/api/health`            | Liveness                                                                                                         |
| `/api/version`           | Application, simulation and data versions, git commit and build time                                             |
| `/api/study/summary`     | The published datasets with their provenance and headline counts                                                 |
| `/api/study/profiles`    | The design-hour profiles and timing plans                                                                        |
| `/api/study/results`     | The index of published datasets                                                                                  |
| `/api/study/results/:id` | One published dataset, optionally filtered by `profile`, `stage`, `plan`, `tag`, `scenario`, `variant` or `load` |

Every response is labelled as simulated output. Responses are JSON with ETags; errors are structured JSON. See
[Cloudflare](docs/architecture/cloudflare.md).

## Tests

| Suite               | Proves                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit`        | Parameters equal the legacy literals, displayed indications, clock, engine purity, data provenance, study helpers         |
| `tests/integration` | The batch runner (resume, thread independence) and the Cloudflare Worker                                                  |
| `tests/regression`  | The migrated engine and runner reproduce the legacy engine and the archived December 2026 study exactly, defects included |
| `tests/safety`      | Engineering safety criteria (no stop in the track zone, clearance, recovery)                                              |
| `tests/validation`  | Model integrity (determinism, conservation of vehicles) and comparison with the GDOT capacity table                       |
| `tests/browser`     | The built page loads, runs, makes no outside requests and degrades to 2-D without WebGL                                   |

Regression parity is not engineering acceptance. A known engineering failure is written as `it.fails` and tied to a
known issue, so it shows as an expected failure until the model is changed to fix it; criteria are never relaxed to
make a scenario pass. See [regression parity](docs/architecture/regression-parity.md).

## Known issues

[docs/engineering/known-issues.md](docs/engineering/known-issues.md) lists the defects kept on purpose as the
regression baseline and the engineering limits of the study, including:

- the eastbound US 78 left shows a flashing yellow arrow during railroad preemption while the engine prohibits the
  movement (KI-01),
- incomplete recovery from stalled vehicles and blockages, and detector-failure fallback limits,
- prohibited movements removed from demand instead of rerouted,
- unverified geometry, westbound left-turn storage and railroad timing,
- the existing-condition model does not match the GDOT capacity table, and the unified signal does not meet the
  90-second lead-vehicle criterion.

## Repository map

| Path                 | What it is                                                                        |
| -------------------- | --------------------------------------------------------------------------------- |
| `src/simulation/`    | The engine                                                                        |
| `src/signals/`       | Controller, phases, preemption, heads, permissions, displayed indications         |
| `src/geometry/`      | Model-to-drawing coordinates shared by both renderers                             |
| `src/rendering/`     | Overhead canvas and Three.js renderers                                            |
| `src/ui/`            | Page controls, dashboard, scorecard, study findings                               |
| `src/workers/`       | Browser Web Worker                                                                |
| `worker/`            | Cloudflare Worker                                                                 |
| `data/`              | Engineering inputs with provenance                                                |
| `study/`             | Study runner, configurations, optimizer, analysis, archived and published results |
| `tests/`             | Test suites                                                                       |
| `legacy/`            | The originals, unchanged                                                          |
| `docs/`              | Architecture, engineering, findings, sources, assumptions                         |
| `.github/workflows/` | CI, deployment and on-demand studies                                              |

## Documentation

- [Architecture overview](docs/architecture/overview.md), [signals](docs/architecture/signals.md),
  [determinism](docs/architecture/determinism.md), [state glossary](docs/architecture/state.md),
  [Cloudflare](docs/architecture/cloudflare.md), [future platform](docs/architecture/future-platform.md),
  [regression parity](docs/architecture/regression-parity.md), [legacy inventory](docs/architecture/legacy-inventory.md)
- [Known issues](docs/engineering/known-issues.md), [running studies](docs/engineering/studies.md)
- [Assumptions](docs/assumptions/README.md) and the [assumption register](docs/assumptions/register.md)
- [Sources](docs/sources/README.md)
- [Findings](docs/findings/README.md)
- [Migration status](MIGRATION_STATUS.md)
- [Instructions for agents and contributors](AGENTS.md)

## Deployment

The repository deploys to Cloudflare Workers only through `.github/workflows/deploy.yml`, which does nothing unless
the repository variable `DEPLOY_ENABLED` is `true` and the secrets `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` are set. `wrangler.jsonc` defines `preview` and `production` environments and no routes or
custom domains. Nothing has been deployed by this migration. See [Cloudflare](docs/architecture/cloudflare.md).

## Contributing

Read [AGENTS.md](AGENTS.md). In short: assumptions change only in `data/` with provenance and a version; any change
that can alter a result gets a new simulation version, a known-issues entry, deliberate new baselines and
republished results; the engine stays deterministic and free of platform APIs; and nothing presents model output as
a field measurement.
