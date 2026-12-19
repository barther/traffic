// Railroad preemption (legacy addTrain, updatePreempt, wantPreempt). During preemption the controller's normal
// decisions are replaced by wantPreempt.
import timing from '../../data/timing/path-a.json' with { type: 'json' };
import { gateOn, trainClearAt } from './crossing.ts';
import { log } from '../simulation/state.ts';
import { occ, onTrackZone, sbDirAny, zoneSouthBusy } from '../simulation/occupancy.ts';
import { RAIL } from '../simulation/parameters.ts';
import { rgen } from '../simulation/random.ts';
import { FT, MPH, sampleObservation, TRAIN_OBSERVATIONS } from '../simulation/train-observations.ts';
import type { Sim, Train, Wants } from '../simulation/types.ts';

/**
 * Announces a train (dir 1 eastbound, -1 westbound; omitted: alternate, or with KI-35 the direction of the observed
 * train drawn) and starts preemption.
 */
export function addTrain(sim: Sim, dir?: number | null): boolean {
  return announce(sim, dir);
}

/** An explicit call leaves the seeded train draw for the next random call. */
export function callObservedTrain(sim: Sim, id: string): boolean {
  const observation = TRAIN_OBSERVATIONS.find((o) => o.id === id);
  return !!observation && sim.B.has('KI-35') && announce(sim, null, observation);
}

function announce(sim: Sim, dir?: number | null, selected?: (typeof TRAIN_OBSERVATIONS)[number]): boolean {
  const S = sim.S;
  const K = sim.K;
  if (S.pre) return false;
  let len: number;
  let sp: number;
  let cars: number;
  let obs: string | undefined;
  if (sim.B.has('KI-35')) {
    // One observed train, whole. Asked for in a direction: one of that direction's observations.
    const want = dir == null ? null : dir > 0 ? 'east' : 'west';
    const o =
      selected ??
      sampleObservation(
        rgen(sim, 'T'),
        want ? TRAIN_OBSERVATIONS.map((x) => (x.direction === want ? 1 : 0)) : undefined,
      );
    dir = o.direction === 'east' ? 1 : -1;
    len = o.lengthFt * FT;
    sp = o.speedMph * MPH;
    cars = o.cars;
    obs = o.id;
  } else {
    if (dir == null) {
      dir = S.trainDir;
      S.trainDir = -S.trainDir;
    }
    const Tr = K.train;
    const units = Tr.locos + Tr.cars;
    len = Tr.locos * Tr.loco + Tr.cars * Tr.car + (units - 1) * Tr.gap;
    sp = dir > 0 ? Tr.east : Tr.west;
    cars = Tr.cars;
  }
  const train: Train = {
    dir,
    arriveAt: S.t + (S.stage === 4 ? RAIL.unifiedWarn : K.warn),
    len,
    speed: sp,
    checked: false,
  };
  if (obs) train.obs = obs;
  S.trains.push(train);
  delete S.rings;
  S.pre = { start: S.t, phase: 'xfer', clearAt: 0 };
  S.ph = 'MAIN';
  S.st4 = 'MAIN';
  S.stSince = S.t;
  log(
    sim,
    (dir > 0 ? 'Eastbound' : 'Westbound') +
      ' train approaching at ' +
      Math.round(sp * 2.237) +
      ' mph, ' +
      cars +
      (obs ? ' reported cars' : ' cars') +
      '. It will hold the crossing for about ' +
      Math.round((len + 8) / sp) +
      ' s. Railroad preemption starts.',
    'warn',
  );
  return true;
}

/**
 * Checks each train on arrival (a vehicle on the tracks halts the simulation), records a conflicting green while a
 * train is at the crossing, and ends preemption 3 s after the last train has cleared.
 */
export function updatePreempt(sim: Sim): void {
  const S = sim.S;
  const K = sim.K;
  const t = S.t;
  let i: number;
  for (i = 0; i < S.trains.length; i++) {
    const tr = S.trains[i];
    if (sim.B.has('KI-27')) checkTracks(sim, tr);
    else if (!tr.checked && t >= tr.arriveAt - 0.4) {
      tr.checked = true;
      const foul = occ(sim, 'SB', K.trkN, K.trkS) || occ(sim, 'NB', K.nbTrkA, K.nbTrkB);
      if (foul) {
        S.halt =
          'A vehicle was still on the tracks when the train arrived. This is the outcome the blocked-exit and clearance tests are written to catch.';
        log(sim, 'Vehicle on the tracks at train arrival. Simulation stopped.', 'bad');
      }
    }
    if (t >= tr.arriveAt - 5 && t < trainClearAt(tr)) {
      const H = S.heads;
      if (H.XS.s === 'G' || H.XN.s === 'G' || (S.stage === 4 && (H.TSL?.s === 'G' || H.TS.s === 'G' || H.TL.s === 'G')))
        S.conflict = true;
    }
  }
  if (S.pre) {
    let all = true;
    for (i = 0; i < S.trains.length; i++) if (t < trainClearAt(S.trains[i]) + 3) all = false;
    if (all) {
      S.pre = null;
      S.preEndT = t;
      S.mainNeed = K.mainMin;
      S.ph = 'MAIN';
      S.st4 = S.stage === 4 ? 'CLR' : 'MAIN';
      S.next4 = S.temSince != null && (S.swSince == null || S.temSince < S.swSince) ? 'TEMPLE' : 'SW';
      S.cyc = {};
      S.stSince = t;
      log(sim, 'Crossing clear. Gates rising, normal operation resumes.', 'ok');
    }
  }
  S.trains = S.trains.filter((tr) => t < tr.arriveAt + (tr.len + 130) / tr.speed);
}

/** A vehicle on the tracks, either direction (Temple Street turns join Sweetwater beyond them). */
function onTracks(sim: Sim): boolean {
  const K = sim.K;
  // KI-48 (versions that correct it): every vehicle with any part on the tracks, on whatever path it now is.
  if (sim.B.has('KI-48')) return sim.S.veh.some((o) => onTrackZone(sim, o));
  return occ(sim, 'SB', K.trkN, K.trkS) || occ(sim, 'NB', K.nbTrkA, K.nbTrkB);
}

/**
 * The tracks while a train passes (KI-27, versions that correct it): checked at every step from 0.4 s before the
 * train arrives until it has cleared the crossing. A vehicle on them once the train has arrived is a train strike and
 * stops the run. One there in the 0.4 s before arrival, the advance margin of the legacy single sample, is counted once
 * per train (trackMargin) and stops the run only if it is still there when the train arrives.
 */
function checkTracks(sim: Sim, tr: Train): void {
  const S = sim.S;
  const t = S.t;
  if (t < tr.arriveAt - 0.4 || t >= trainClearAt(tr) || S.halt) return;
  tr.checked = true;
  if (!onTracks(sim)) return;
  if (t < tr.arriveAt) {
    if (!tr.margin) {
      tr.margin = true;
      S.counters.trackMargin = (S.counters.trackMargin ?? 0) + 1;
      log(sim, 'A vehicle was on the tracks less than 0.4 s before the train arrived.', 'bad');
    }
    return;
  }
  S.halt =
    'A vehicle was on the tracks while the train was at the crossing. This is the outcome the blocked-exit and clearance tests are written to catch.';
  log(sim, 'Vehicle on the tracks while the train was at the crossing. Simulation stopped.', 'bad');
}

// KI-89. M governs both through directions. Request ML alone, never
// concurrently with M. The existing rail lock holds EL and WR, including
// their displayed faces. updateHeads enforces yellow, all-red and occupancy.
function westHold(sim: Sim): boolean {
  const { S, TURN } = sim,
    p = S.pre!,
    { M, ML } = S.heads,
    plan = timing.westHold;
  if (p.westDone || S.zoneHold || !gateOn(sim)) return false;
  if (p.westRequest === undefined) {
    if (
      M.s !== 'G' ||
      S.t - M.since < plan.throughMin ||
      !S.trains.some((tr) => S.t >= tr.arriveAt && S.t < trainClearAt(tr))
    )
      return false;
    const line = TURN.WL!.stop;
    if (S.veh.filter((v) => v.path === 'WL' && v.x <= line + 0.05 && v.v < plan.speed).length < plan.stopped)
      return false;
    p.westRequest = S.t;
  }
  if (ML.s === 'G' ? S.t - ML.since >= plan.green : S.t - p.westRequest >= plan.waitMax) {
    p.westDone = true;
    return false;
  }
  return true;
}

/**
 * Heads wanted during preemption. Stages 1 to 3: a track-clearance green for southbound, then US 78 holds. Stage 4:
 * US 78 gets its green only once the track area and everything south of it is actually empty, and nothing can still
 * roll onto the tracks. KI-89 can interrupt through traffic for a protected westbound left.
 */
export function wantPreempt(sim: Sim): Wants {
  const S = sim.S;
  const K = sim.K;
  const p = S.pre!;
  const H = S.heads;
  const t = S.t;
  let i: number;
  if (S.stage === 4) {
    if (p.phase === 'xfer') {
      const red =
        (!H.TSL || (H.TSL.s === 'R' && H.NLA.s === 'R')) &&
        H.ML.s === 'R' &&
        H.TS.s === 'R' &&
        H.XN.s === 'R' &&
        H.TL.s === 'R' &&
        H.TR.s === 'R';
      if (red && !zoneSouthBusy(sim) && ((!H.TSL && gateOn(sim)) || !occ(sim, 'SB', K.tLine + 0.5, K.rrLine + 0.3)))
        p.phase = 'hold';
    }
    if (p.phase === 'xfer') return {};
    let gone = true;
    for (i = 0; i < S.trains.length; i++) if (t < trainClearAt(S.trains[i])) gone = false;
    if (!gone && sim.B.has('KI-89') && S.flags.traffic === 3 && S.profile === '2023PM' && westHold(sim))
      return { ML: 1 };
    // An interrupted request cannot restart if the profile changes back
    // or a zone hold ends before the train has cleared.
    if (p.westRequest !== undefined) p.westDone = true;
    return gone && sbDirAny(sim, false) ? {} : { M: 1 };
  }
  if (p.phase === 'xfer' && H.XS.s === 'G') {
    p.phase = 'clear';
    p.clearAt = t;
  }
  if (p.phase === 'clear' && t - p.clearAt >= K.clearGreen) {
    p.phase = 'hold';
  }
  return p.phase === 'hold' ? { M: 1, TN: 1 } : { XS: 1, TN: 1 };
}
