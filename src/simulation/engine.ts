// The simulation engine. One engine serves the interactive page, the browser Web Worker, the headless study runner,
// the timing optimizer and the regression suite. It depends on nothing but the ECMAScript standard library and the
// data files: no DOM, no Three.js, no timers, no Node or Cloudflare APIs.
//
// createSim() returns the same interface the legacy engine returned (S, K, TYPES, SWITCH, step, advance, ...), so the
// migrated page, study and tests drive it exactly as the original page drove the original engine. It runs one behaviour
// version (src/simulation/version.ts): 1.0.0 reproduces the legacy engine, defects included; later versions apply the
// corrections they list. The version is fixed when the engine is created.
import { storageLayout } from './path-a-storage.ts';
import { widenedUS78, pathATimingController, proposedGeometry, selectLayout } from './path-a.ts';
import { gateOn as gateOnFn, trainClearAt } from '../signals/crossing.ts';
import { ctl13, ctl4 } from '../signals/controller.ts';
import { updateArrows, updateHeads } from '../signals/indications.ts';
import { addTrain as addTrainFn, updatePreempt, wantPreempt } from '../signals/preemption.ts';
import { reason as reasonFn } from '../signals/status.ts';
import { spawnAuto } from './demand.ts';
import { readCalls } from './detection.ts';
import { headMax as headMaxFn, perfStep, waitMax as waitMaxFn } from './metrics.ts';
import { buildConstants, buildGeometry, buildSwitches, buildTurns, buildVehicleTypes } from './parameters.ts';
import { checkTest, startTest as startTestFn } from './scorecard.ts';
import { createInitialState, log as logFn, reset as resetFn, setStage as setStageFn } from './state.ts';
import { add as addFn, moveVehicles } from './vehicles.ts';
import type {
  AddOptions,
  SimConstants,
  Sim,
  SimGeometry,
  SimState,
  SwitchTable,
  Train,
  TurnTable,
  Vehicle,
  VehicleType,
  VehicleTypeName,
} from './types.ts';
import { behaviorOf, type Behavior, type SimulationVersion } from './version.ts';

/** Version of the simulation engine's behaviour. Bump it whenever a change can alter any simulated result. */
export { SIMULATION_VERSION } from './version.ts';

/** Advances the simulation by exactly one fixed time step (K.dt). The order of operations is part of the model. */
export function step(sim: Sim): void {
  const S = sim.S;
  if (S.halt) {
    if (S.test && !S.test.done) checkTest(sim);
    return;
  }
  S.t += sim.K.dt;
  spawnAuto(sim);
  while (S.script.length && S.script[0].at <= S.t) S.script.shift()!.fn();
  updatePreempt(sim);
  if (S.halt) {
    // KI-64 (versions that correct it): the heads stand as they were, and so does what the engine holds; restamped so
    // that the halted frame shows the faces of the step before, not the legacy mapping.
    if (S.held && sim.B.has('KI-64')) S.held = { ...S.held, t: S.t };
    return;
  }
  const c = readCalls(sim);
  const W = S.pre ? wantPreempt(sim) : S.stage === 4 ? ctl4(sim, c) : ctl13(sim, c);
  updateHeads(sim, W, !!S.pre);
  updateArrows(sim);
  moveVehicles(sim);
  perfStep(sim);
  if (S.test) checkTest(sim);
}

/** Advances by sec seconds, rounded to whole steps. */
export function advance(sim: Sim, sec: number): void {
  const n = Math.round(sec / sim.K.dt);
  for (let i = 0; i < n; i++) step(sim);
}

/** The engine interface (the legacy createSim() return value, plus the context and turn table). */
export interface Simulation {
  /** The behaviour version this engine runs. */
  readonly version: SimulationVersion;
  /** Its corrections (empty for 1.0.0). */
  readonly behavior: Behavior;
  readonly S: SimState;
  readonly K: SimConstants;
  /** Geometry that is not in K, TURN or SWITCH: the fixed points and per-path positions of the version's geometry set. */
  readonly G: SimGeometry;
  readonly TYPES: Record<VehicleTypeName, VehicleType>;
  readonly SWITCH: SwitchTable;
  readonly TURN: TurnTable;
  /** The context object every core function takes. */
  readonly context: Sim;
  step(): void;
  advance(sec: number): void;
  reset(): void;
  setStage(n: number): void;
  add(path: string, type: VehicleTypeName, o?: AddOptions | null): Vehicle | null;
  addTrain(dir?: number | null): boolean;
  startTest(id: string): void;
  reason(): { tone: string; text: string };
  gateOn(): boolean;
  trainClearAt(tr: Train): number;
  log(text: string, kind?: string): void;
  headMax(): { s: number; g: string };
  waitMax(): number;
}

export interface CreateSimOptions {
  /** Behaviour version (default SIMULATION_VERSION). Unknown versions are refused. */
  version?: SimulationVersion;
}

/** Creates an independent engine with default parameters, stage 1, no traffic. */
export function createSim(opts: CreateSimOptions = {}): Simulation {
  return createWithBehavior(behaviorOf(opts.version));
}

/** Audit variants must select corrections before switch tables and counters are built. */
export function createWithBehavior(B: Behavior): Simulation {
  const K = buildConstants(B.geometry);
  const sim: Sim = {
    B,
    S: createInitialState(),
    K,
    G: buildGeometry(B.geometry, K),
    TYPES: buildVehicleTypes(),
    TURN: buildTurns(B.geometry),
    SWITCH: buildSwitches(B.geometry, B.has('KI-36')),
    rs: {},
  };
  const site = sim.G;
  const proposed = B.has('KI-84') ? proposedGeometry(site) : site;
  const storage = B.has('KI-84') && widenedUS78(B) ? storageLayout(sim, proposed) : undefined;
  const updateTiming = B.has('KI-85') ? pathATimingController(sim) : undefined;
  const original = { ...K };
  const tr = sim.SWITCH.TR;
  const wl = sim.TURN.WL!.stop;
  resetFn(sim);
  return {
    version: B.version,
    behavior: B,
    S: sim.S,
    K: sim.K,
    get G() {
      return sim.G;
    },
    TYPES: sim.TYPES,
    SWITCH: sim.SWITCH,
    TURN: sim.TURN,
    context: sim,
    step: () => step(sim),
    advance: (sec) => advance(sim, sec),
    reset: () => resetFn(sim),
    setStage: (n) => {
      setStageFn(sim, n);
      if (proposed !== site) selectLayout(sim, site, proposed, original, tr, wl);
      storage?.();
      updateTiming?.();
    },
    add: (path, type, o) => addFn(sim, path, type, o),
    addTrain: (dir) => addTrainFn(sim, dir),
    startTest: (id) => startTestFn(sim, id),
    reason: () => reasonFn(sim),
    gateOn: () => gateOnFn(sim),
    trainClearAt,
    log: (text, kind) => logFn(sim, text, kind),
    headMax: () => headMaxFn(sim),
    waitMax: () => waitMaxFn(sim),
  };
}
