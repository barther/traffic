# Sweetwater Road signal simulation and feasibility study

A microscopic traffic simulation of the US 78 (Bankhead Highway) / South Sweetwater Road / Temple Street
intersection in Lithia Springs, Georgia, and the Norfolk Southern grade crossing between Temple Street and US 78,
together with the headless engineering study that compares the existing signals with a proposed unified signal.

> **This is a model, not field data.** Geometry was traced from imagery and a concept drawing, controller timing and
> railroad warning times are assumed, the train consist and speeds are as reported by the requester, and the model
> has not been validated against observed traffic. Every result in this repository is simulated output. Read
> [known issues](docs/engineering/known-issues.md) before quoting any figure.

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
- **Typed data with provenance** (`data/`), kept apart from the code. Every geometry entry (parameters, arcs, turns,
  switch points, fixed points) records its unit, condition, basis, confidence and sources; every controller default its
  basis, confidence and sources; every railroad, driver and demand-mix value its basis and sources; every design-hour
  volume profile its unit, condition (existing for 2023, forecast later), basis, confidence and sources. Truck
  percentages, vehicle types, synthetic streams, timing plans and rail scenarios record their sources once for the
  whole file. The [assumption register](docs/assumptions/register.md) lists all of it.
- **The legacy originals** (`legacy/`), byte for byte with checksums, and a regression suite that proves the migrated
  engine reproduces the original engine exactly, known defects included.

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
| `npm test`                | Unit, integration, safety and validation tests, and the legacy integrity check                    |
| `npm run test:regression` | Parity with the legacy engine (several minutes)                                                   |
| `npm run test:browser`    | Playwright tests of the built page, including its parity with the legacy page                     |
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
npm run study:plans             # the legacy plans command: three placeholder plans, unified signal, every hour
npm run study:rail              # trains, stalls, blockages, detector failure
npm run study:all               # historical schematic grid
npm run study:path-a            # frozen 3.1.8, existing and proposed layouts, both 2023 peaks
```

Each batch writes a new directory under `study/results/runs/` with `results.json`, `results.csv`, `summary.json`, a
checkpoint and a manifest (simulation version, git commit, data versions, seeds, configuration hash). Batches can be
stopped and resumed and give the same results on any number of threads. Existing results are never overwritten.
Datasets are promoted to `study/results/published/` (served by the site) only by `npm run study -- publish`. See
[running studies](docs/engineering/studies.md).

The study runner and the API run simulation version 2.0.0 by default, the correctness release; 1.0.0, which
reproduces the legacy engine, stays selectable (`--simulation 1.0.0`, `?simulation=1.0.0`). The interactive page opens
simulation 3.1.8 on the reconstructed site. Run `npm run study:path-a` to reproduce the matched AM/PM
comparison of Stages 1 and 4 (20 runs, no train). Compare the rows in `results.json` with
[`3.1.8/path-a.json`](study/results/corrected/3.1.8/path-a.json). For a separate sensitivity check,
`npm run study:path-a -- --seeds 10` uses all ten registered seeds, including the five in the published study.
The [3.1.7](study/results/corrected/3.1.7/) and [3.1.5](study/results/corrected/3.1.5/) results remain archived.
The schematic `study:all` grid includes different timing
and turn restrictions. Its 1.0.0 and 2.0.0 datasets remain available separately.
See [known issues](docs/engineering/known-issues.md) for what each version changes.

## API

See [petition setup](docs/deployment/petition.md) for optional signing, email and count endpoints. The read-only study API supports `GET` and `HEAD` on the following paths.

| Endpoint                 | Returns                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `/api/health`            | Liveness (not cached, no ETag)                                                                                   |
| `/api/version`           | Application and simulation versions, legacy core hash, git commit, dirty flag, build time and environment        |
| `/api/study/summary`     | The published datasets with their provenance and headline counts                                                 |
| `/api/study/profiles`    | The design-hour profiles and timing plans                                                                        |
| `/api/study/results`     | The index of published datasets                                                                                  |
| `/api/study/results/:id` | One published dataset, optionally filtered by `profile`, `stage`, `plan`, `tag`, `scenario`, `variant` or `load` |

Every successful `/api/study` response carries a top-level `notice` saying what its data are and that they are not
field measurements: simulated results (model output); for the Webster dataset, a calculation from model inputs, not a
simulation (the notice follows the engine in each dataset's provenance, not its id); for `/api/study/profiles`, model
inputs and timing plans found by the model. The engine counts stops in the clear zone only under the unified signal
(stage 4): in published rows for stages 1 to 3, `zoneStops` and `zoneSec` are 0 because they are not counted, which
the notice says, and the summary's `stopsInZone` is `null` there. Every successful response in this table except `/api/health`
carries a weak ETag computed from its body and is answered with 304 when `If-None-Match` matches; `/api/health` and
error responses are `no-store` with no ETag. Errors are JSON, `{error: {status, code, message, requestId}}`, with no
notice, for every path under `/api`, including `/api` itself. Data versions are not in `/api/version`; each published
dataset records its own in its provenance. See [Cloudflare](docs/architecture/cloudflare.md).

## Tests

| Suite               | Proves                                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit`        | Parameters equal the legacy literals, displayed indications, clock, engine purity, data provenance, study helpers            |
| `tests/integration` | The batch runner (resume, thread independence) and the Cloudflare Worker                                                     |
| `tests/regression`  | The migrated engine and runner reproduce the legacy engine exactly, defects included (and the archived ranking, `best.json`) |
| `tests/safety`      | Engineering safety criteria (no stop in the track zone, clearance, recovery)                                                 |
| `tests/validation`  | Model integrity (determinism, conservation of vehicles) and comparison with the GDOT capacity table                          |
| `tests/browser`     | The built page loads, runs, makes no outside requests, degrades to 2-D and matches the legacy page in the same browser       |

The one-time re-run of the archived December 2026 study through the new runner is not a test: it is recorded in
[regression parity](docs/architecture/regression-parity.md) and in each published dataset's `comparisons`. The
legacy integrity check (`tests/regression/legacy-integrity.test.ts`) runs in `npm test` and in CI's regression job.

Regression parity is not engineering acceptance. A known engineering failure is written as `it.fails` and tied to a
known issue, so it shows as an expected failure until the model is changed to fix it; criteria are never relaxed to
make a scenario pass. See [regression parity](docs/architecture/regression-parity.md).

## Known issues

[docs/engineering/known-issues.md](docs/engineering/known-issues.md) lists the defects kept on purpose as the
regression baseline and the engineering limits of the study, including:

- the eastbound US 78 left shows a flashing yellow arrow, and the westbound right a green ball, while the engine
  prohibits the movement, during railroad preemption and during a stage-4 zone hold (KI-01, KI-02),
- the drawn crossing gate arms come down 2 s after the engine counts the gates as down (KI-22),
- under a unified-signal plan that prohibits lefts, the southbound and northbound left faces still show flashing yellow
  arrows for the lefts the engine removes or holds (KI-24),
- incomplete recovery from stalled vehicles and blockages, and detector-failure fallback limits, including untimed
  releases under detector failure that are not counted (KI-28),
- gaps in the model's own checks: the tracks are checked once per train, 0.4 s before it arrives (KI-27); the zone
  alarm does not see a northbound vehicle on the tracks (KI-29); the stalled-vehicle test checks one of its two
  waiting vehicles (KI-30),
- the recovery reported for a train followed by another before the queue recovered ends at the second train's call
  (KI-31),
- prohibited movements removed from demand instead of rerouted,
- unverified geometry, westbound left-turn storage and railroad timing,
- the existing-condition model does not match the GDOT capacity table, and the unified signal does not meet the
  90-second lead-vehicle criterion,
- the unified signal as proposed (southbound lefts allowed) lets vehicles stop in the track clearance zone on the
  design-hour traffic (KI-21), the study's first finding.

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
- [Site reconstruction](docs/engineering/site-reconstruction.md) describes how the model uses public lidar and
  orthoimagery. The page opens the frozen 3.1.8 release. The first site model, 3.0.0, remains selectable as a
  development version with `?simulation=3.0.0`.
- [Signal equipment of the 3.0.1 scene](docs/engineering/site-3.0.1-signals.md): what the scene draws of the signals,
  their span wire and the Temple Street stop control, and what is established, reported, estimated and assumed.
- [Reference geometry](docs/engineering/reference-geometry.md): interchangeable reference datasets and their overlay
  (`?overlay=synthetic`, `?overlay=local`), kept apart from the simulation engine
- [Assumptions](docs/assumptions/README.md) and the [assumption register](docs/assumptions/register.md)
- [Sources](docs/sources/README.md)
- [Findings](docs/findings/README.md)
- [Migration status](MIGRATION_STATUS.md)
- [Instructions for agents and contributors](AGENTS.md)

## Deployment

GitHub Actions decides what is deployed. CI runs on every pull request and push to `main`. When CI succeeds on a push
to `main`, `deploy-preview.yml` deploys that commit to the preview Worker `traffic-preview`. Production, the existing
Worker `traffic` at https://traffic.bart-a2f.workers.dev, is deployed only by `promote-production.yml`: started by
hand, for a commit of `main` whose CI succeeded, after a reviewer approves the `production` environment. Both stay
inert until the owner sets the repository variable `DEPLOY_ENABLED` and each environment's own secrets.

Until the production cutover, the owner's Cloudflare Workers Builds connection (set up in the Cloudflare dashboard)
still deploys each push to `main` to `traffic` with the default (development) configuration, so `/api/version` reports
`"environment": "development"`. The cutover (disconnect Workers Builds, then promote) has not been performed.
`wrangler.jsonc` defines no routes or custom domains. The owner's steps in GitHub and Cloudflare are listed in
[Cloudflare](docs/architecture/cloudflare.md#what-the-owner-sets-up).

## Contributing

Read [AGENTS.md](AGENTS.md). In short: assumptions change only in `data/` with provenance and a version; any change
that can alter a result gets a new simulation version, a known-issues entry, deliberate new baselines and
republished results; the engine stays deterministic and free of platform APIs; and nothing presents model output as
a field measurement.
