// One headless run and one replicated set (legacy sweetwater-study.js runOne and runSet), on the migrated engine.
// No rendering and no wall-clock dependence: the engine advances in fixed 0.05 s steps from seeded random streams.
// Output fields, rounding and order are the legacy script's, so results compare exactly with the archived study.
import { createSim as defaultCreateSim, type CreateSimOptions, type Simulation } from '../../src/simulation/engine.ts';
import { bayLine } from '../../src/simulation/ground.ts';
import { buildSwitches, buildTurns, FIXED } from '../../src/simulation/parameters.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import { behaviorOf } from '../../src/simulation/version.ts';
import { stat } from '../analysis/stats.ts';
import { canonical } from './config.ts';
import { PLANS, SEEDS } from './plans.ts';
import { watchStandstill } from './standstill.ts';
import type { CongestionEpisode, Plan, RunOptions, RunResult, SetResult, StudyEvent, TrainRecovery } from './types.ts';

/** Approaches reported by the study. */
export const APPS = ['EB', 'WB', 'NB', 'SB', 'Temple'] as const;

/**
 * Anything with a legacy-compatible createSim (the migrated engine, or the frozen legacy engine in tests). runOne passes
 * the behaviour version only when the options name one; the frozen legacy engine has none and takes no argument.
 */
export interface EngineFactory {
  createSim(
    opts?: CreateSimOptions,
  ): Pick<Simulation, 'S' | 'K' | 'SWITCH' | 'step' | 'setStage' | 'addTrain' | 'headMax' | 'waitMax'> &
    Partial<Pick<Simulation, 'behavior' | 'G' | 'TURN'>>;
}

export const migratedEngine: EngineFactory = { createSim: defaultCreateSim };

// Turn-bay geometry, from data/geometry/model-geometry.json through the engine's parameter builders: a bay runs from
// where its vehicles leave the through path (switches.WL.at / EL.at) to the turn's stop line (turns.WL.stop /
// EL.stop). The wlBay / elBay options move the start of the bay; without them the engine keeps the data's positions.
const TURNS = buildTurns();
const SWITCHES = buildSwitches();
/** Stop lines the turn-bay options are measured back from, m (the legacy script's literals 94 and 54). */
const WB_LEFT_STOP = TURNS.WL!.stop;
const EB_LEFT_STOP = TURNS.EL!.stop;
/** Model bay lengths, m (31.5 and 30 in the data). */
export const DEFAULT_WL_BAY = WB_LEFT_STOP - SWITCHES.WL!.at;
export const DEFAULT_EL_BAY = EB_LEFT_STOP - SWITCHES.EL!.at;
/**
 * Where the 'stall' event stops its vehicle on the model geometry: the scorecard zone-stall test's position
 * (fixedPoints.zoneStallPoint). A run reads the position of its own engine's geometry set (sim.G), which on the model
 * set is this one; the frozen legacy engine, which carries no geometry of its own, uses this.
 */
export const STALL_X = FIXED.zoneStallPoint;
/** A stall is given to a southbound through vehicle at least this far short of the stall point (the legacy 78 - 50). */
const STALL_UPSTREAM = STALL_X - 50;
/**
 * A stalled vehicle counts as stopped in the zone from this position, 0.3 m short of the stall point, so it follows a
 * reviewed change of the stall point. With the data's 78 m it is the legacy script's literal 77.7 (78 - 0.3 === 77.7 in
 * double precision; tests/unit/study.test.ts checks it).
 */
export const STALL_STOPPED_X = STALL_X - 0.3;

const PEND_APP: Record<string, string> = { EB0: 'EB', ER: 'EB', WB0: 'WB', NB: 'NB', NL: 'NB', SB: 'SB', TP: 'Temple' };

/**
 * Applies a plan and the run options to a fresh engine and runs it: warm-up, then the measured duration. Note: events
 * are marked done on the option objects themselves, exactly as the legacy script did (so on 1.0.0 runSet with events
 * applies them to the first seed only; versions that correct KI-19 give each seed its own copy; see
 * docs/engineering/known-issues.md).
 */
export function runOne(o: RunOptions, mod: EngineFactory = migratedEngine): RunResult {
  const sim = o.simulation ? mod.createSim({ version: o.simulation }) : mod.createSim();
  const S = sim.S;
  const K = sim.K;
  const dt = K.dt;
  const plan = (typeof o.plan === 'string' ? PLANS[o.plan] : o.plan || PLANS.placeholder) as Plan;
  S.seed = o.seed as number;
  S.load = o.load || 1;
  S.profile = o.profile;
  S.recallMin = 5;
  sim.setStage(o.stage);
  if (plan.max) {
    K.mainMax = plan.max[0];
    K.entryMax = plan.max[1];
    K.swMax = Math.max(K.swMax, plan.max[1]);
    if (plan.split) K.nbMax = plan.max[2];
    else K.nlMax = plan.max[2];
    K.templeMax = plan.max[3];
    K.leftMax = plan.max[4];
  }
  K.split = !!plan.split;
  K.noSBL = !!plan.noSBL;
  K.noTW = !!plan.noTW;
  K.noSL = !!plan.noSL;
  K.twHold = !!plan.twHold;
  K.nlProt = !!(plan.noSBL || plan.nlProt);
  // Sensitivity options. wlBay / elBay: length in metres of the westbound / eastbound left-turn bay on US 78 (the
  // model has 31.5 and 30). trackShift: metres to move the track toward US 78 (2.1 puts the south rail 33 ft from the
  // US 78 edge; the model has 40.6 ft). Positions the legacy engine wrote as literals do not move (known issue).
  // Without a bay option the engine keeps the bay start from the data (the legacy script wrote 94 - 31.5 and 54 - 30,
  // the same positions); 0, like a missing option, means the model's bay, as in the legacy script.
  // The stop lines are those of the engine's own geometry set (the model's, for the frozen legacy engine, which does
  // not expose its turn table).
  // KI-62 (versions that correct it): on a geometry set that states where a turn lane is full width (sw.full, the
  // site set), the option moves that point with the opening, so the taper keeps its length; a bay shorter than its
  // taper is refused. The legacy option moved the opening alone: a longer bay stretched the taper, and one shorter
  // than the full-width part put the opening beyond the point where the lane is full width.
  const keepTaper = !!sim.behavior?.has('KI-62');
  const bay = (key: 'WL' | 'EL', stop: number, length: number): void => {
    const sw = sim.SWITCH[key]!;
    const at = stop - length;
    if (keepTaper && sw.full !== undefined) {
      const taper = sw.full - sw.at;
      if (length < taper)
        throw new Error(`${key} bay of ${length} m is shorter than its taper (${taper.toFixed(2)} m) on this geometry`);
      const lines = sim.G?.ground?.lines;
      if (lines && sim.behavior?.has('KI-70') && Math.abs(at - sw.at) > 1e-9) {
        sw.bayLine = bayLine(lines[sw.from], lines[key], sw.at, sw.full, stop, at);
      }
      sw.full = at + taper;
    }
    sw.at = at;
  };
  if (sim.SWITCH) {
    if (o.wlBay) bay('WL', sim.TURN?.WL?.stop ?? WB_LEFT_STOP, o.wlBay);
    if (o.elBay) bay('EL', sim.TURN?.EL?.stop ?? EB_LEFT_STOP, o.elBay);
  }
  // Where a 'stall' event stops its vehicle, on this engine's geometry (on the model set: STALL_X and its companions).
  const stallX = sim.G ? sim.G.zoneStallPoint : STALL_X;
  const stallStoppedX = stallX - 0.3;
  const stallFrom = stallX - STALL_UPSTREAM;
  if (o.trackShift) {
    const d = o.trackShift;
    K.trkN += d;
    K.trkS += d;
    K.rrLine += d;
    K.nbTrkA -= d;
    K.nbTrkB -= d;
    K.nbRR -= d;
  }
  if (plan.ntor === false || o.ntor === false) K.ntor = false;
  if (plan.mainMin) K.mainMin = plan.mainMin;
  S.flags.traffic = o.profile === 'heavy' ? 2 : 3;
  const warm = o.warm == null ? 300 : o.warm;
  const dur = o.dur || 3600;
  const total = warm + dur;
  const ev: StudyEvent[] = o.events || [];
  let base: Record<string, number> | null = null;
  const qMax: Record<string, number> = {};
  const qSum: Record<string, number> = {};
  let qN = 0;
  const growth: number[] = [];
  const recov: number[] = [];
  let preWas = false;
  let preEnd: number | null = null;
  let qAtPre = 0;
  // KI-31 (versions that correct it): a record per train and per congestion episode, on the same samples (every 5 s)
  // and with the same baseline rule (the waiting count at the first sample showing the train) as the legacy measurement
  // above, so a train that no other train follows reports the legacy value. A train whose recovery the next train's call
  // cuts short is censored ('next-train'): it took at least `atLeast` s, and nothing more is observed. Trains whose
  // recoveries overlap form one episode, from the first call back to the waiting count at that call after the last
  // train's gates rose. Times are seconds after the warm-up.
  // The engine that ran decides the report, so a run of the frozen legacy engine (no behaviour) reports as 1.0.0.
  const censoring = !!sim.behavior?.has('KI-31');
  const trains: TrainRecovery[] = [];
  const episodes: CongestionEpisode[] = [];
  let open: TrainRecovery | null = null;
  let episode: CongestionEpisode | null = null;
  let stalls = 0;
  let holdSec = 0;
  // KI-50 (versions that correct it): no train is lost. A train the engine refuses because another is being served
  // waits here and is called as soon as the crossing is free; each train's call and the rising of its gates are
  // recorded at the step they happen, not at the next five-second sample.
  const lifecycle = !!sim.behavior?.has('KI-50');
  const waitingTrains: { dir: number | null | undefined; since: number }[] = [];
  const trainCalls = { asked: 0, called: 0, deferred: 0, deferredSec: 0, waitingAtEnd: 0 };
  const callTrain = (dir: number | null | undefined, t: number): void => {
    if (!lifecycle) {
      sim.addTrain(dir);
      return;
    }
    trainCalls.asked++;
    if (!waitingTrains.length && sim.addTrain(dir)) trainCalls.called++;
    else waitingTrains.push({ dir, since: t });
  };
  // KI-51 (versions that correct it): the cycles and the zone-hold time count from the end of the warm-up.
  const fromWarm = !!sim.behavior?.has('KI-51');
  const episodeClears = !!sim.behavior?.has('KI-63');
  // KI-103 (versions that correct it): the longest any vehicle stood still, over the whole run.
  const standing = sim.behavior?.has('KI-103') ? watchStandstill(S) : null;
  // KI-104 (versions that correct it): the drivers who gave up a turn after the warm-up and went another way.
  const gaveUp = sim.behavior?.has('KI-104') ? S.mv!.gaveUp : null;
  let gaveUpBefore: Record<string, number> = {};
  let cyclesAtWarm = 0;
  const stalled: { v: Vehicle; for: number; at: number | null; end?: boolean }[] = [];
  const unserved = (): Record<string, number> => {
    const q: Record<string, number> = {};
    for (const v of S.veh)
      if (!v.out) {
        q[v.app] = (q[v.app] || 0) + 1;
      }
    for (const e of S.pend) {
      const a = PEND_APP[e.path];
      q[a] = (q[a] || 0) + 1;
    }
    return q;
  };
  const tot = (q: Record<string, number>): number => Object.values(q).reduce((a, b) => a + b, 0);
  const steps = Math.round(total / dt);
  for (let i = 0; i < steps; i++) {
    const t = S.t;
    for (const e of ev)
      if (!e.done && t >= warm + e.at) {
        e.done = true;
        if (e.type === 'train') callTrain(e.dir, t);
        else if (e.type === 'block') S.flags.blocked = e.on;
        else if (e.type === 'fault') S.flags.fault = e.on;
        else if (e.type === 'stall') {
          const c = S.veh
            .filter((v) => v.path === 'SB' && v.origin === 'SB' && v.x < stallFrom && !v.turn)
            .sort((a, b) => b.x - a.x)[0];
          if (c) {
            c.stall = { x: stallX, until: 1e9 };
            stalled.push({ v: c, for: e.for || 60, at: null });
          } else e.done = false; // no southbound through vehicle upstream yet: try again next step
        }
      }
    if (
      o.trainEvery &&
      t >= warm &&
      Math.floor((t - warm) / o.trainEvery) !== Math.floor((t - dt - warm) / o.trainEvery)
    )
      callTrain(undefined, t);
    // A train kept waiting is called once the crossing is free (preemption over), in the order asked.
    if (lifecycle && waitingTrains.length && !S.pre) {
      const w = waitingTrains[0];
      if (sim.addTrain(w.dir)) {
        waitingTrains.shift();
        trainCalls.called++;
        trainCalls.deferred++;
        trainCalls.deferredSec += t - w.since;
      }
    }
    sim.step();
    standing?.look();
    if (S.halt) break;
    if (S.zoneHold && (!fromWarm || base !== null)) holdSec += dt;
    for (const q of stalled) {
      // the stall time starts when the vehicle has actually stopped in the zone
      if (q.at === null && q.v.x >= stallStoppedX && q.v.v < 0.1) {
        q.at = S.t;
        stalls++;
      }
      if (q.at !== null && !q.end && S.t >= q.at + q.for) {
        q.v.stall!.until = S.t;
        q.end = true;
      }
    }
    if (base === null && S.t >= warm) {
      base = Object.assign({}, S.counters) as unknown as Record<string, number>;
      cyclesAtWarm = S.perf.ph.SW.n;
      gaveUpBefore = { ...gaveUp };
      S.perf.delay = {};
      S.perf.trip = {};
      S.perf.wait = {};
      S.perf.head = {};
    }
    const sample = base !== null && i % 100 === 0;
    if (sample || (base && lifecycle && !!S.pre !== preWas)) {
      const q = unserved();
      if (sample) {
        qN++;
        for (const a of APPS) {
          const n = q[a] || 0;
          qSum[a] = (qSum[a] || 0) + n;
          if (!(qMax[a] >= n)) qMax[a] = n;
        }
        const m = (S.t - warm) / 900;
        if (m >= growth.length + 1) growth.push(tot(q));
      }
      // recovery after a train: time from the gates rising until the unserved count is back to what it was when the
      // train was called
      if (S.pre && !preWas) {
        qAtPre = tot(q);
      }
      if (!S.pre && preWas) {
        preEnd = S.t;
      }
      if (preEnd != null && tot(q) <= qAtPre + 2) {
        recov.push(S.t - preEnd);
        preEnd = null;
      }
      if (censoring) {
        const n = tot(q);
        const ts = S.t - warm;
        if (!S.pre && preWas) {
          if (open) open.cleared = ts;
          if (episode) episode.cleared = ts;
        }
        // Recoveries first, each against its own baseline: a train or an episode back to its baseline at the sample
        // where the next train is called has recovered (the legacy measurement reports the same value). An episode can
        // recover only while none of its trains is at the crossing.
        if (open && open.cleared != null && n <= open.queueAtCall + 2) {
          open.recovery = ts - open.cleared;
          open = null;
        }
        if (episode && !(S.pre && preWas) && episode.cleared != null && n <= episode.queueAtCall + 2) {
          episode.recovery = ts - episode.cleared;
          episode.duration = ts - episode.called;
          episode = null;
        }
        if (S.pre && !preWas) {
          if (open) {
            open.censored = 'next-train';
            open.atLeast = open.cleared == null ? 0 : ts - open.cleared;
          }
          open = { called: ts, cleared: null, queueAtCall: n, recovery: null, censored: null };
          trains.push(open);
          if (episode) {
            episode.trains++;
            // KI-63 (versions that correct it): the episode clears with its last train, which has not cleared yet.
            // The legacy record kept the earlier train's time, which a run ending during this one reported.
            if (episodeClears) episode.cleared = null;
          } else {
            episode = {
              trains: 1,
              called: ts,
              cleared: null,
              queueAtCall: n,
              recovery: null,
              duration: null,
              censored: null,
            };
            episodes.push(episode);
          }
        }
      }
      preWas = !!S.pre;
    }
  }
  if (preEnd != null) recov.push(-1); // never recovered within the run
  if (open) {
    open.censored = 'end';
    open.atLeast = open.cleared == null ? 0 : S.t - warm - open.cleared;
  }
  if (episode) {
    episode.censored = 'end';
    episode.atLeast = S.t - warm - episode.called;
  }
  const C = S.counters as unknown as Record<string, number>;
  const b: Record<string, number> = base || {};
  const P = S.perf;
  const r = {
    stage: o.stage,
    profile: o.profile,
    load: o.load || 1,
    plan: o.planName || (typeof o.plan === 'string' ? o.plan : 'custom'),
    seed: o.seed,
    halt: !!S.halt,
    conflict: !!S.conflict,
  } as RunResult;
  r.delay = {};
  r.served = {};
  let ds = 0;
  let dn = 0;
  for (const a of APPS) {
    const d = P.delay[a];
    r.delay[a] = d && d.n ? +(d.s / d.n).toFixed(1) : null;
    r.served[a] = d ? d.n : 0;
    if (d && a !== 'Temple') {
      ds += d.s;
      dn += d.n;
    }
  }
  r.delayInt = dn ? +(ds / dn).toFixed(1) : null; // all vehicles through the US 78 signal
  let as = 0;
  let an = 0;
  for (const a of APPS) {
    const d = P.delay[a];
    if (d) {
      as += d.s;
      an += d.n;
    }
  }
  r.delayAll = an ? +(as / an).toFixed(1) : null;
  r.servedAll = an;
  r.trip = {};
  {
    let ts = 0;
    let tn = 0;
    for (const a of APPS) {
      const d = (P.trip || {})[a];
      r.trip[a] = d && d.n ? +(d.s / d.n).toFixed(1) : null;
      if (d) {
        ts += d.s;
        tn += d.n;
      }
    }
    r.tripAll = tn ? +(ts / tn).toFixed(1) : null;
    r.tripN = tn;
  }
  const q = unserved();
  r.left = tot(q);
  r.leftBy = q;
  r.qMax = qMax;
  r.qMean = {};
  for (const a of APPS) r.qMean[a] = +((qSum[a] || 0) / Math.max(1, qN)).toFixed(1);
  r.growth = growth;
  r.lead = +sim.headMax().s.toFixed(0);
  r.leadGrp = sim.headMax().g;
  r.longest = +sim.waitMax().toFixed(0);
  const w: number[] = [];
  for (const g in P.wait) for (const x of P.wait[g]) w.push(x);
  for (const v of S.veh) if (!v.out) w.push(v.w);
  for (const e of S.pend) w.push(S.t - e.t);
  w.sort((x, y) => x - y);
  r.p95 = w.length ? +w[Math.min(w.length - 1, Math.ceil(w.length * 0.95) - 1)].toFixed(0) : 0;
  r.zoneStops = C.stood - (b.stood || 0);
  r.zoneSec = +(C.zoneSec - (b.zoneSec || 0)).toFixed(1);
  r.boxStops = C.boxStood - (b.boxStood || 0);
  r.trackStops = C.blockages - (b.blockages || 0);
  r.protBad = +(C.protBad - (b.protBad || 0)).toFixed(1);
  r.unverified = C.unverified - (b.unverified || 0);
  r.falseClear = C.falseClear - (b.falseClear || 0);
  // Versions that correct KI-27: vehicles on the tracks only in the advance margin before a train (absent in 1.0.0).
  if (C.trackMargin !== undefined) r.trackMargin = C.trackMargin - (b.trackMargin || 0);
  r.hard = C.hard - (b.hard || 0);
  r.empty = C.empty - (b.empty || 0);
  if (censoring) {
    r.trains = trains.map(roundTimes);
    r.episodes = episodes.filter((e) => e.trains >= 2).map(roundTimes);
  } else r.recovery = recov;
  r.cycles = P.ph.SW.n - (fromWarm ? cyclesAtWarm : 0);
  if (lifecycle) {
    trainCalls.waitingAtEnd = waitingTrains.length;
    trainCalls.deferredSec = +trainCalls.deferredSec.toFixed(1);
    r.trainCalls = trainCalls;
  }
  r.stalls = stalls;
  r.holdSec = +holdSec.toFixed(1);
  if (standing) r.standstill = standing.longest();
  if (gaveUp) {
    r.gaveUp = {};
    for (const m in gaveUp) {
      const n = gaveUp[m] - (gaveUpBefore[m] ?? 0);
      if (n) r.gaveUp[m] = n;
    }
  }
  return r;
}

/** A train or episode record with its times rounded to 0.1 s (counts are whole numbers already). */
function roundTimes<T extends TrainRecovery | CongestionEpisode>(x: T): T {
  const out = { ...x } as unknown as Record<string, unknown>;
  for (const k of ['called', 'cleared', 'recovery', 'duration', 'atLeast'])
    if (typeof out[k] === 'number') out[k] = +(out[k] as number).toFixed(1);
  return out as unknown as T;
}

/** One configuration over several seeds: the same seed gives every alternative the same arrivals. */
export function runSet(o: RunOptions, mod: EngineFactory = migratedEngine): SetResult {
  const n = o.seeds || 5;
  // KI-19 (versions that correct it): every seed gets its own copy of the scripted events. The legacy runSet passed
  // the same event objects to every seed, and runOne marks them done, so only the first seed saw them.
  const ownEvents = behaviorOf(o.simulation).has('KI-19') && !!o.events;
  const rs: RunResult[] = [];
  for (let i = 0; i < n; i++) {
    const seed = { seed: SEEDS[i], ...(ownEvents ? { events: o.events!.map((e) => ({ ...e })) } : {}) };
    rs.push(runOne(Object.assign({}, o, seed), mod));
  }
  return aggregateSet(o, rs);
}

/**
 * Signature of a set's scripted events for its row: canonical JSON of the events as configured (without the `done`
 * marks runs leave on them), so two sets that differ only in their events never share a row identity.
 */
export function eventsSignature(events: readonly StudyEvent[]): string {
  return canonical(events.map(({ done: _done, ...e }) => e));
}

/**
 * Identifying options a set row carries only when they are set (they are not in the legacy row, so rows without
 * them stay field for field the legacy rows): elBay, ntor (false), trainEvery and an events signature.
 */
function setIdentity(o: RunOptions): Partial<Pick<SetResult, 'elBay' | 'ntor' | 'trainEvery' | 'events'>> {
  const id: Partial<Pick<SetResult, 'elBay' | 'ntor' | 'trainEvery' | 'events'>> = {};
  if (o.elBay) id.elBay = o.elBay;
  if (o.ntor === false) id.ntor = false;
  if (o.trainEvery) id.trainEvery = o.trainEvery;
  if (o.events && o.events.length) id.events = eventsSignature(o.events);
  return id;
}

/** Aggregates the runs of a set (separated from runSet so a parallel runner can aggregate runs from several threads). */
export function aggregateSet(o: RunOptions, rs: RunResult[]): SetResult {
  const n = rs.length;
  const out = {
    tag: o.tag || null,
    wlBay: o.wlBay || null,
    trackShift: o.trackShift || null,
    ...setIdentity(o),
    stage: o.stage,
    profile: o.profile,
    load: o.load || 1,
    plan: o.planName || o.plan || 'placeholder',
    reps: n,
    dur: o.dur || 3600,
    variant: o.stage === 4 && o.planName && 'CSP'.includes(o.planName[0]) ? o.planName[0] : null,
    delay: {},
    served: {},
    qMax: {},
  } as SetResult;
  for (const a of APPS) {
    out.delay[a] = stat(rs.map((r) => r.delay[a]));
    out.served[a] = stat(rs.map((r) => r.served[a])).mean;
    out.qMax[a] = Math.max(...rs.map((r) => r.qMax[a] || 0));
  }
  out.trip = {};
  for (const a of APPS) out.trip[a] = stat(rs.map((r) => r.trip[a]));
  out.tripAll = stat(rs.map((r) => r.tripAll));
  out.delayInt = stat(rs.map((r) => r.delayInt));
  out.delayAll = stat(rs.map((r) => r.delayAll));
  out.servedAll = stat(rs.map((r) => r.servedAll));
  out.left = stat(rs.map((r) => r.left));
  out.p95 = stat(rs.map((r) => r.p95));
  out.lead = Math.max(...rs.map((r) => r.lead));
  out.longest = Math.max(...rs.map((r) => r.longest));
  out.leadGrp = rs.slice().sort((x, y) => y.lead - x.lead)[0].leadGrp;
  const sums = [
    'zoneStops',
    'zoneSec',
    'boxStops',
    'trackStops',
    'protBad',
    'unverified',
    'falseClear',
    'hard',
  ] as const;
  for (const k of sums) out[k] = +rs.reduce((a, r) => a + r[k], 0).toFixed(1);
  if (rs.some((r) => r.trackMargin !== undefined)) out.trackMargin = rs.reduce((a, r) => a + (r.trackMargin ?? 0), 0);
  out.halts = rs.filter((r) => r.halt).length;
  out.conflicts = rs.filter((r) => r.conflict).length;
  out.growth = rs[0].growth.map((_, j) => +(rs.reduce((a, r) => a + (r.growth[j] || 0), 0) / n).toFixed(0));
  if (rs.some((r) => r.trains)) {
    out.trains = rs.map((r) => r.trains ?? []);
    out.episodes = rs.map((r) => r.episodes ?? []);
  } else out.recovery = rs.map((r) => r.recovery as number[]);
  // Versions that correct KI-50: each run's train calls, so that a train that waited, or was still waiting, is seen.
  if (rs.some((r) => r.trainCalls)) out.trainCalls = rs.map((r) => r.trainCalls ?? null);
  // Versions that correct KI-103: each run's longest standstill, so that a run with a stuck vehicle is seen.
  if (rs.some((r) => r.standstill)) out.standstill = rs.map((r) => r.standstill ?? null);
  // Versions that correct KI-104: each run's drivers who gave up a turn. Their delay is that of the way they took.
  if (rs.some((r) => r.gaveUp)) out.gaveUp = rs.map((r) => r.gaveUp ?? {});
  return out;
}
