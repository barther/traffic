# Instructions for agents and contributors

This repository holds a traffic simulation and engineering feasibility study for the US 78 / South Sweetwater Road /
Temple Street intersection and the railroad crossing between them. Its results may be used in discussions with public
agencies, so correctness and honesty about what the model is come before everything else.

## Mandatory principles

1. Never silently alter engineering assumptions.
2. Never discard unserved arrivals.
3. Never fabricate simulation results.
4. Never claim a study was executed unless it was executed.
5. Never change the simulation to improve reported results without documenting the change.
6. Never duplicate signal logic between rendering and simulation.
7. Preserve deterministic execution.
8. Maintain source provenance.
9. Separate engineering acceptance from software regression testing.
10. Clearly distinguish simulated behavior from verified field conditions.

What these mean in practice here:

- **Assumptions live in `data/`**, with their provenance. Every value or position in the geometry, controller,
  railroad, driver and demand-mix files records its basis (measured, derived, estimated, assumed, reported,
  model-output) and sources. Beyond that the files differ: every geometry entry also records its unit, condition
  (existing, proposed, model) and confidence; every controller default a confidence, a unit where the value has one,
  and a condition only for the time step and the detection-pilot and unified-signal parameters; railroad, driver and
  demand-mix values a unit where the value has one and neither a condition nor a confidence. The design-hour volumes
  record a unit, condition (existing for 2023, forecast for later years), basis, confidence and sources for each
  profile, beside the volumes. Timing plans, truck percentages, vehicle types, synthetic streams and rail scenarios
  state their sources once for the whole file. `docs/assumptions/README.md` says exactly what each file records.
  `tests/unit/provenance.test.ts` checks the basis and sources of every value or position, the extra geometry fields, a
  confidence on every controller default, the units of the demand mix, the provenance of every design-hour profile,
  the vocabularies, the rules for `measured`, `reported` and `model-output`, and that the register is current. The
  vocabularies and the source registry are in `data/reference/sources.json`. Changing a value is a reviewed change with
  a note in the commit message, a new data `version`, a refreshed register (`node scripts/docs/assumptions-register.ts`)
  and updated docs where it matters.
- **Unserved vehicles stay in the results.** Pending arrivals queue off the edge of the model and are counted as
  unserved; `tests/validation/model-integrity.test.ts` checks every vehicle is accounted for. Do not filter, cap or
  drop them to improve delay figures.
- **Results come from runs.** Only `node study/cli.ts publish` promotes results to `study/results/published/`, and only
  from a complete batch with its manifest. Do not edit published or archived result files by hand.
- **Behaviour changes are versioned.** Anything that can change a simulated result needs a new
  `SIMULATION_VERSION` (`src/simulation/version.ts`), a note in `docs/engineering/known-issues.md` or the change log
  of that file, new regression baselines captured deliberately, and republished results.
- **One source of signal truth.** The controller (`src/signals/controller.ts`) decides phases; head states are in
  the simulation state; movement permissions are in `src/signals/permissions.ts`; what faces display is
  `displayedIndications()` in `src/signals/display.ts`. Renderers and UI read these and never compute signal logic.
  Renderers never write to the simulation. UI handlers write to it only to perform the user actions the legacy page
  performed (choose a stage, plan, traffic profile or multiplier, add a vehicle or a train, set a failure flag, start
  a test). Only the fixed-step driver (`FixedStepDriver`, `src/simulation/clock.ts`) and the page's start-up warm-up
  advance the engine.
- **Determinism.** The core uses fixed 0.05 s steps and seeded per-stream generators. No `Math.random`, `Date`,
  timers, DOM, Three.js, Node or Cloudflare APIs in `src/simulation` or `src/signals` (ESLint and
  `tests/unit/core-purity.test.ts` enforce this). Event and vehicle ordering must not change.
- **Parity is not acceptance.** `tests/regression` proves the engine reproduces the legacy engine exactly, failures
  included. `tests/safety` and `tests/validation` state engineering criteria; known failures are `it.fails` and tied
  to a known issue. Never relax a criterion to turn a failing engineering scenario into a passing one.
- **Say what is simulated.** Pages, API responses and documents must not present model output as measured or field
  conditions.
- **The site reconstruction uses public sources only.** `data/site/` and `public/site/` are built from USGS lidar,
  USDA NAIP orthoimagery and OpenStreetMap (`scripts/site/`), in one frame (`data/site/frame.json`), and
  `data/site/roadway.json` is digitized on the public orthoimage. Nothing from `private/` or from Google imagery goes
  into them. Every lane records its basis (measured, estimated, unresolved); do not idealise a taper, a stop bar or a
  lane count, and do not move a source by eye: registrations are measured and recorded. Of the versions on the
  reconstructed site, 3.1.5, 3.1.7 and 3.1.8 are frozen and their studies are published
  (`study/results/corrected/`); every other one is in development (`IN_DEVELOPMENT` in `src/simulation/version.ts`)
  and nothing run on it is published. See `docs/engineering/site-reconstruction.md`.
- **Reference geometry is not an input, and not all of it is public.** A reference dataset
  (`src/geometry/reference-geometry.ts`) is drawn with `?overlay=` and measured against the model by
  `scripts/geometry/reference-geometry-review.ts`; the engine, the studies and the Worker read none (a test checks
  this). Every layer of a dataset states its own provenance and reuse terms. Only datasets cleared for publication go
  in `data/reference/`; today that is the synthetic one, generated from the model. Geometry traced over Google Earth
  imagery, and anything derived from it (a dataset, a review, a screenshot, a figure quoted from it), stays in
  `private/`, which git ignores: do not commit it, paste it into a document or test, or deploy it. Using any reference
  geometry to change the model is a change to an engineering assumption, with everything that requires. See
  `docs/engineering/reference-geometry.md`.

## Known defects are preserved on purpose

The migration kept every legacy behaviour, defects included, as the regression baseline. In particular KI-01 (the
eastbound US 78 left shows a flashing yellow arrow while the engine prohibits the movement, during railroad preemption
and during a stage-4 zone hold) and KI-02 (the westbound right held under a green ball in the same two situations)
are demonstrated by `tests/regression/known-defects.test.ts`, as are KI-22 (the drawn crossing gate arms come down 2 s
after the engine counts the gates as down) and KI-24 (under a lefts-prohibited plan the southbound and northbound left
faces flash yellow for lefts the engine removes or holds). Fix a known issue only in its own change, with
its tests, documentation and version updated together. See `docs/engineering/known-issues.md`.

## Map

| Path              | What it is                                                                           |
| ----------------- | ------------------------------------------------------------------------------------ |
| `src/simulation/` | The simulation engine (pure TypeScript, no platform APIs)                            |
| `src/signals/`    | Controller, phases, preemption, head indications, permissions, displayed indications |
| `src/geometry/`   | Coordinate transforms and drawing paths shared by both renderers                     |
| `src/rendering/`  | Overhead canvas and Three.js renderers (read-only views of the state)                |
| `src/ui/`         | Page controls, dashboard, scorecard, study findings                                  |
| `src/workers/`    | Browser Web Worker running scorecard tests off the main thread                       |
| `worker/`         | Cloudflare Worker (server side): static assets and the read-only `/api`              |
| `data/`           | Geometry, timing, traffic, scenarios and source references, independent of code      |
| `data/site/`      | The reconstructed site (3.x): frame, terrain, track, buildings, lane-level roadway   |
| `src/site/`       | The site of the 3.x simulations: lane model, paths, 3D scene, the engine's view      |
| `scripts/site/`   | Rebuilds the site's lidar, orthoimage and OpenStreetMap products from public sources |
| `study/`          | Headless study runner, configurations, optimizer, analysis, results                  |
| `tests/`          | unit, integration, regression (parity), safety and validation (engineering), browser |
| `legacy/`         | The original files, preserved byte for byte, and the frozen reference engine         |
| `docs/`           | Architecture, engineering, findings, sources, assumptions                            |

## Commands

```bash
npm ci
npm run dev              # Vite dev server, http://localhost:5173
npm run build            # production build into dist/client
npx wrangler dev         # the Cloudflare Worker locally on http://localhost:8787 (after a build)
npm run typecheck && npm run lint && npm test
npm run test:regression  # parity with the legacy engine (several minutes)
npm run test:browser     # Playwright smoke test (after npx playwright install chromium)
npm run study -- help    # headless studies
```

Node 22.19 or later runs the TypeScript study runner directly (`node study/cli.ts`); no build step is needed.

## Deployment

Never deploy, create Cloudflare resources or add routes or domains without explicit authorization from the owner.
The repository builds, tests and runs locally without credentials. See `docs/architecture/cloudflare.md`.

## Commits

Keep changes reviewable: one logical change per commit, engineering changes separate from refactors, and say in the
message whether results can change.

## Path A (3.1.5, frozen)

Keep KI-84 (lane overlay) and KI-85 (protected dual-left control) confined to Stage 4.
Regenerate the overlay with `node scripts/geometry/site-geometry.ts`. Preserve the frozen 3.1.5 study and earlier datasets.
