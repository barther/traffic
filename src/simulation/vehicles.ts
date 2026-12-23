// Vehicles: entry onto a path and movement each step (legacy add, moveVehicles, stoodInZone).
import { committed, legHistory, noteLeg } from './ground.ts';
import { behaviorStep } from './kinematics.ts';
import { served } from './metrics.ts';
import { admitted, follow, left } from './movements.ts';
import { inBox, inZone, onTrackZone, whereOf } from './occupancy.ts';
import { rgen } from './random.ts';
import { APP, GRP, leaderOf, lineOf, pathChanged, sharedEntry, trMergeU, turnStep } from './routing.ts';
import { log } from './state.ts';
import type { AddOptions, Sim, Vehicle, VehicleTypeName } from './types.ts';

/**
 * Places a vehicle at the start of a path if there is room behind the last vehicle on it, entering at a speed it can
 * stop from. Returns null when there is no room (the caller keeps the arrival waiting).
 */
export function add(sim: Sim, path: string, type: VehicleTypeName, o?: AddOptions | null): Vehicle | null {
  const S = sim.S;
  o = o || {};
  // KI-36: a movement whose path shares a lane with another from the edge of the model enters on that lane's path
  // and carries its turn, so that it queues with the traffic it shares the lane with.
  const entry = path;
  const lane = sharedEntry(sim, path);
  if (lane) {
    path = lane.path;
    o = { ...o, turn: o.turn || lane.turn };
  }
  const T = sim.TYPES[type];
  let rear = 1e9;
  const u = leaderOf(sim, { path, x: -0.01 });
  if (u) rear = u.x - u.len;
  if (rear < T.gap + 1) return null;
  const v: Vehicle = {
    id: ++S.nid,
    path,
    type,
    T,
    len: T.len,
    x: 0,
    v: Math.min(T.vmax * 0.8, Math.sqrt(6.4 * (rear - T.gap))),
    cautious: !!o.cautious,
    mustStop: type === 'bus' && path === 'SB' && S.stage < 4,
    dwell: 0,
    goAt: null,
    turn: o.turn || '',
    stopped: 0,
    waitClear: 0,
    everStopped: false,
    released: false,
    second: false,
    done: false,
    onTrk: 0,
    blk: false,
    missed: false,
    tracked: !!o.tracked,
    origin: sim.B.has('KI-68') && entry === 'TR' ? entry : path,
    hue: S.nid % 3,
    rf: 0.8 + 0.5 * rgen(sim, 'D'),
    w: 0,
    hw: 0,
    st: 0,
    mt: 9,
    out: false,
    grp: GRP[path],
    app: APP[path],
    t0: S.t,
  };
  // Where a vehicle sent by hand is to go beyond its first turn (an arrival is given these by the demand).
  if (o.us) {
    v.us = o.us;
    if (path === 'SB' && !v.turn) v.turn = o.us;
  }
  if (o.toT) v.toT = true;
  S.veh.push(v);
  if (o.tracked) S.tracked = v;
  // KI-39: counted as admitted for every movement of its route.
  if (S.mv) admitted(sim, v, o.route, o);
  return v;
}

function stoodInZone(sim: Sim, v: Vehicle, dt: number): void {
  const C = sim.S.counters;
  v.zs = (v.zs || 0) + dt;
  C.zoneSec += dt;
  if (v.zs >= 1 && !v.zflag) {
    v.zflag = true;
    C.stood++;
    log(sim, 'A vehicle is standing ' + whereOf(sim, v) + ', inside the clear zone.', 'bad');
  }
}

/** Where a path ends: a vehicle whose rear has passed it has left the model (sim.G.pathEnd). */
function pathEnd(sim: Sim, path: string): number {
  const G = sim.G;
  switch (path) {
    case 'SB':
    case 'NB':
    case 'EB0':
    case 'WB0':
    case 'TE':
    case 'TW':
      return G.pathEnd[path];
    default:
      return G.pathEndOther;
  }
}

/** Advances every vehicle by one step, in list order, then removes vehicles that have left the model. */
export function moveVehicles(sim: Sim): void {
  const S = sim.S;
  const K = sim.K;
  const t = S.t;
  const dt = K.dt;
  const H = S.heads;
  const C = S.counters;
  const P = S.perf;
  let i: number;
  let v: Vehicle;
  const dl = S.stage === 4 ? K.tLine : K.rrLine;
  const ground = sim.B.has('KI-37') && !!sim.G.ground;
  for (i = 0; i < S.veh.length; i++) {
    v = S.veh[i];
    const x0 = v.x;
    const p0 = v.path;
    const { lim, d } = behaviorStep(sim, v);
    v.x += v.v * dt;
    if (v.x > lim && d >= 0) {
      if (v.v > 1.5) C.hard++;
      v.x = lim;
      v.v = 0;
    }
    const still = v.v < 0.05;
    v.st = still ? v.st + dt : 0;
    if (!v.out) {
      if (still) {
        v.w += dt;
        if (v._lead && !S.pre) v.hw += dt;
      }
      const ln = lineOf(sim, v);
      if (ln != null && v.x > ln + 0.3) {
        v.out = true;
        served(sim, v);
      }
    }
    // KI-101: a left waiting inside for its gap is not a vehicle left standing in the intersection, for as long as it is
    // the gap it waits for and its light has not turned red.
    if (still && !(v.waiting && v.forGap) && inBox(sim, v)) {
      C.boxSec += dt;
      v.bs = (v.bs || 0) + dt;
      if (v.bs >= 1 && !v.bflag) {
        v.bflag = true;
        C.boxStood++;
      }
    }
    if (S.stage === 4 && still && !v.stall && inZone(sim, v)) stoodInZone(sim, v, dt);
    if (v.path === 'SB') {
      if (v.mustStop && still && K.rrLine - v.x < 1.5 && v.x <= K.rrLine + 0.2) {
        v.dwell += dt;
        if (v.dwell >= 1.5) v.mustStop = false;
      }
      // southbound queue discharge measurement (performance panel)
      if (v.origin === 'SB' && x0 <= dl && v.x > dl && v.qg === P.gid && P.sg) {
        if (P.sbIdx === 0) P.first.push(t - P.sbT0);
        else if (P.sbIdx >= 3) {
          P.hwSum += t - (P.sbLast as number);
          P.hwN++;
        }
        P.sbLast = t;
        P.sbIdx++;
      }
      if (!v.done) {
        if (still) {
          v.stopped += dt;
          v.everStopped = true;
          if (!S.pre) v.waitClear += dt;
          if (
            S.stage < 4 &&
            v.released &&
            !v.second &&
            v.x > K.trkS &&
            v.x <= K.xLine + 0.3 &&
            H.XS.s === 'R' &&
            !S.flags.blocked &&
            !S.pre
          ) {
            v.second = true;
            C.second++;
            log(sim, 'Southbound green ended early. A released vehicle stopped between the tracks and US 78.', 'bad');
          }
          if (!v.missed && v.waitClear >= K.maxWait) {
            v.missed = true;
            C.missed++;
            log(sim, 'A southbound vehicle has waited ' + K.maxWait + ' s without service.', 'bad');
          }
        }
        if (x0 <= K.rrLine + 0.5 && v.x > K.rrLine + 0.5 && (S.stage === 4 || H.XS.s === 'G') && v.everStopped)
          v.released = true;
        if (v.x > K.xLine + 0.5) {
          v.done = true;
          C.served++;
          if (v.stopped > C.maxWait) C.maxWait = v.stopped;
        }
      }
      if (v.x > K.trkN && v.x - v.len < K.trkS && still) {
        v.onTrk += dt;
        if (v.onTrk >= 2 && !v.blk) {
          v.blk = true;
          C.blockages++;
          log(sim, 'A southbound vehicle is stopped on the tracks behind the queue.', 'bad');
        }
      } else v.onTrk = 0;
    } else if (v.path === 'NB') {
      if (!v.nbDone && v.x > K.nbLine + 0.5) {
        v.nbDone = true;
        C.nbServed++;
      }
      if (v.origin === 'TR' && v.x > K.trMerge + 3) v.done = true;
      if (v.x > K.nbTrkA && v.x - v.len < K.nbTrkB && still) {
        v.onTrk += dt;
        if (v.onTrk >= 2 && !v.blk) {
          v.blk = true;
          C.blockages++;
          log(sim, 'A northbound vehicle is stopped on the tracks.', 'bad');
        }
      } else v.onTrk = 0;
    } else if (v.path === 'TL') {
      if (still) {
        v.stopped += dt;
        v.everStopped = true;
        if (!S.pre) v.waitClear += dt;
      }
      if (S.stage < 4 && v.turn === 'R' && v.x > K.tStop + 0.05) {
        v.path = 'TR';
        pathChanged(sim);
      }
      // KI-36, unified signal: a right turn leaves the one Temple Street lane where the proposed right-turn lane opens.
      else if (S.stage === 4 && v.turn === 'R' && sim.SWITCH.TR && v.x >= sim.SWITCH.TR.at) {
        v.path = 'TR';
        pathChanged(sim);
      } else if (v.x >= K.tlEnd) {
        v.x = K.tlMerge + (v.x - K.tlEnd);
        v.path = 'SB';
        pathChanged(sim);
        v.released = true;
        v.cautious = false;
        v.turn = v.us || '';
      }
    } else if (v.path === 'TR') {
      if (still) {
        v.stopped += dt;
        if (!S.pre) v.waitClear += dt;
      }
      if (v.x >= K.trEnd) {
        v.x = trMergeU(sim) + (v.x - K.trEnd);
        v.path = 'NB';
        pathChanged(sim);
        v.nbDone = true;
        C.nbServed++;
      }
    }
    // KI-48: a vehicle that has begun a turn at US 78 or into Temple Street with its rear still on the tracks, and
    // stands there, is stopped on the tracks like one on SB or NB (those two are counted above).
    if (v.path !== 'SB' && v.path !== 'NB' && sim.B.has('KI-48')) {
      if (still && onTrackZone(sim, v)) {
        v.onTrk += dt;
        if (v.onTrk >= 2 && !v.blk) {
          v.blk = true;
          C.blockages++;
          log(sim, 'A turning vehicle is stopped with its rear on the tracks.', 'bad');
        }
      } else v.onTrk = 0;
    }
    turnStep(sim, v, x0);
    if (ground) {
      // KI-37: keep where the vehicle came from while part of it is still there, and forget it once it is not.
      if (v.path !== p0) noteLeg(sim, v, p0);
      if (v.legs?.length && (v.legs[0].to !== v.path || v.x - v.len > v.legs[0].at + legHistory(v))) v.legs.length = 0;
      // Committed from the step it crosses its stop line until its rear has left the junction.
      if (committed(sim, v) > 0) v.cT ??= t;
      else if (v.cT !== undefined) v.cT = undefined;
    }
    // KI-39: which movements of its route the vehicle has now made.
    if (S.mv) follow(sim, v, p0);
  }
  // Trip time: from arrival at the edge of the model (queueing off the edge included) to leaving it. Start and end are
  // the same at every stage, so it compares arrangements whose stop lines are in different places.
  S.veh = S.veh.filter((q) => {
    const keep = q.x - q.len < pathEnd(sim, q.path);
    if (!keep) left(sim, q);
    if (!keep && q.t0 != null && q.app) {
      const TP = S.perf.trip || (S.perf.trip = {});
      const tp = TP[q.app] || (TP[q.app] = { n: 0, s: 0 });
      tp.n++;
      tp.s += S.t - q.t0;
    }
    return keep;
  });
}
