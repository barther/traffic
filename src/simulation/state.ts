// Simulation state: creation, reset and the event log. Field names are the legacy engine's (see types.ts).
import { newLedger } from './movements.ts';
import type { Heads, HeadKey, PhaseStat, Sim, SimState } from './types.ts';
import synthetic from '../../data/traffic/synthetic-streams.json' with { type: 'json' };

/** The persistent settings a freshly created engine starts with (legacy createSim). */
export function createInitialState(): SimState {
  return {
    stage: 1,
    recallMin: 5,
    seed: 20261212,
    load: 1,
    profile: '2023PM',
    flags: { traffic: 0, blocked: false, fault: false, external: false },
  } as SimState;
}

const HEAD_KEYS: readonly HeadKey[] = ['M', 'ML', 'XS', 'XN', 'TS', 'TN', 'TL', 'TR', 'NLA'];

function phaseStat(): PhaseStat {
  return { n: 0, served: 0, green: 0, unused: 0 };
}

/**
 * Clears the run state, keeping the stage, recall setting, traffic setting, external flag, seed, load and profile
 * (legacy reset). The random streams restart from the seed.
 */
export function reset(sim: Sim): void {
  const S = sim.S;
  const K = sim.K;
  const keep = { stage: S.stage, recallMin: S.recallMin, traffic: S.flags.traffic, external: S.flags.external };
  sim.rs = {};
  S.t = 0;
  S.veh = [];
  S.pend = [];
  S.nid = 0;
  S.ph = 'MAIN';
  S.st4 = 'MAIN';
  S.next4 = 'MAIN';
  S.stSince = 0;
  S.trains = [];
  S.pre = null;
  S.preEndT = null;
  S.halt = null;
  S.test = null;
  S.alarm = false;
  S.faultSince = null;
  S.lastB = -99;
  S.lastExt = -99;
  S.lastA = -99;
  S.lastD = -99;
  S.lastE = -99;
  S.sw0 = 0;
  S.callSB = false;
  S.conflict = false;
  S.tracked = null;
  S.mainNeed = K.mainMin;
  S.swStart = 0;
  S.script = [];
  S.log = [];
  S.calls = {};
  S.trainDir = 1;
  S.counters = {
    served: 0,
    nbServed: 0,
    maxWait: 0,
    missed: 0,
    second: 0,
    blockages: 0,
    empty: 0,
    stood: 0,
    zoneSec: 0,
    turns: 0,
    boxSec: 0,
    boxStood: 0,
    held: 0,
    hard: 0,
    protBad: 0,
    unverified: 0,
    falseClear: 0,
    ...(sim.B.has('KI-27') ? { trackMargin: 0 } : {}),
  };
  S.zoneAlarm = false;
  S.zoneHold = null;
  S.lastM = -99;
  S.cyc = {};
  S.swSince = null;
  S.temSince = null;
  S.next = { ...synthetic.initialArrival };
  S.lastL = -99;
  S.phSince = 0;
  S.swEnd = 0;
  S.flags = { traffic: keep.traffic, blocked: false, fault: false, external: keep.external };
  S.stage = keep.stage;
  S.recallMin = keep.recallMin;
  S.perf = {
    wait: {},
    head: {},
    nl: [],
    nlFail: 0,
    mlStart: [[], [], [], []],
    delay: {},
    trip: {},
    lastQ: null,
    hwSum: 0,
    hwN: 0,
    first: [],
    cur: '',
    ag: false,
    mg: false,
    sg: false,
    ev: null,
    q: null,
    sbLast: null,
    sbIdx: 0,
    sbT0: 0,
    gid: 0,
    ph: { SW: phaseStat(), TEMPLE: phaseStat(), ML: phaseStat() },
  };
  const h = {} as Heads;
  HEAD_KEYS.forEach((k) => {
    h[k] = { s: 'R', since: -100 };
  });
  h.M.s = 'G';
  h.TN.s = 'G';
  if (S.stage === 4 && sim.B.has('KI-85')) h.TSL = { s: 'R', since: -100 };
  delete S.rings;
  delete S.highway;
  S.heads = h;
  delete S.held;
  // KI-39: the account of demand by movement starts again with the run.
  if (sim.B.has('KI-39')) S.mv = newLedger();
}

/** Appends to the event log, keeping the last 60 entries. */
export function log(sim: Sim, text: string, kind?: string): void {
  const S = sim.S;
  S.log.push({ t: S.t, text, kind: kind || '' });
  if (S.log.length > 60) S.log.shift();
}

/** Changes stage and resets (legacy setStage). */
export function setStage(sim: Sim, n: number): void {
  sim.S.stage = n;
  reset(sim);
}
