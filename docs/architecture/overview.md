# Architecture overview

One simulation engine, many callers. The engine is plain TypeScript with no platform dependencies; everything else is
a thin host around it.

```
                    data/  (geometry, timing, traffic, scenarios, sources)
                      │
                      ▼
      ┌──────────────────────────────────────────┐
      │ src/simulation + src/signals  (the core) │  fixed 0.05 s steps, seeded streams, no DOM/Node/timers
      └──────────────────────────────────────────┘
        │              │                 │                    │
        ▼              ▼                 ▼                    ▼
  browser page   browser Web Worker   study/ (Node)       tests/
  src/app.ts     src/workers/          runner, batch,      regression parity,
  ui/, rendering/ scorecard tests      optimizer, CLI      safety, validation
        │
        ▼
  Cloudflare Worker (worker/): serves the built page as static assets and a read-only /api of
  precomputed results. It never runs the simulation.
```

## Layers

| Layer              | Path                                   | Responsibility                                                                                                     | May depend on                    |
| ------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| Data               | `data/`                                | Engineering inputs with their provenance (what each file records: `docs/assumptions/README.md`)                    | nothing                          |
| Simulation         | `src/simulation/`                      | State, demand and arrival streams, routing, detection, driver behaviour, kinematics, metrics, scorecard tests      | data, signals                    |
| Signals            | `src/signals/`                         | Controller decisions, phases, clearance, preemption, head indications, movement permissions, displayed indications | simulation types                 |
| Geometry           | `src/geometry/`                        | Model coordinates to drawing coordinates and paths, shared by both renderers                                       | data                             |
| Rendering          | `src/rendering/`                       | Overhead canvas and Three.js scene; read-only views of the state                                                   | core (read only), geometry       |
| UI                 | `src/ui/`, `src/app.ts`, `src/main.ts` | Controls, dashboard, scorecard, study pages; drives the engine through its public API                              | everything above                 |
| Browser Web Worker | `src/workers/`                         | Runs scorecard tests off the main thread                                                                           | core                             |
| Study              | `study/`                               | Headless runs, batches on worker threads, configs, optimizer, analysis, publishing                                 | core, Node                       |
| Cloudflare Worker  | `worker/`                              | Static assets and `/api`                                                                                           | published results, data, version |

The simulation and signals layers are checked for purity by ESLint (`eslint.config.js`) and
`tests/unit/core-purity.test.ts`.

## The engine's public interface

`createSim()` (`src/simulation/engine.ts`) returns the same object the legacy engine did: `S` (state), `K`
(constants and timing), `TYPES`, `SWITCH`, `step()`, `advance(s)`, `reset()`, `setStage(n)`, `add(path, type, opts)`,
`addTrain(dir)`, `startTest(id)`, `reason()`, `gateOn()`, `trainClearAt()`, `log()`, `headMax()`, `waitMax()`, plus
`TURN` and `context` (the internal `Sim` for permission and display queries). Internally every module is a function of
that `Sim` context; there are no hidden globals, so any number of engines can run side by side (the regression suite
runs the legacy and migrated engines in lockstep).

Field names in `S` and `K` are the legacy names, kept so the full state can be compared with the original engine
field by field. [state.md](state.md) is the glossary.

## One step

`step()` advances exactly `K.dt` = 0.05 s, in this order, which is part of the model:

1. `S.t += dt`
2. arrivals (`spawnAuto`: synthetic streams or a documented profile)
3. scripted test actions due at this time
4. railroad preemption state (`updatePreempt`)
5. detector calls (`readCalls`)
6. controller decision: preemption, unified signal (stage 4) or existing signal (stages 1 to 3)
7. head indications (`updateHeads`, `updateArrows`)
8. vehicles (`moveVehicles`: permissions, behaviour, kinematics, routing)
9. performance measures (`perfStep`)
10. acceptance-test checks (`checkTest`)

## Signals: decisions, permissions, indications, responses, pictures

See [signals.md](signals.md). In short: the controller decides; heads hold the indication; `permissions.ts` says what
each movement may do; vehicles act on permissions; `display.ts` says what each face shows; renderers draw that. No
other code computes signal logic.

## Browser Web Workers and Cloudflare Workers

Two unrelated things share the word "worker":

- **Browser Web Worker** (`src/workers/simulation.worker.ts`): a thread in the visitor's browser. The page uses it to
  run the scorecard's acceptance tests without freezing the animation. It runs the same engine.
- **Cloudflare Worker** (`worker/index.ts`): server-side code at Cloudflare's edge. It serves the files and answers
  `/api/*` with precomputed JSON. It never runs the simulation; all simulation happens in the browser or in Node.

## Determinism

See [determinism.md](determinism.md).

## Hosting

See [cloudflare.md](cloudflare.md). The site is static plus a small read-only API, so it works without any database,
and the same build can be embedded in a larger platform later ([future-platform.md](future-platform.md)).
