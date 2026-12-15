// Arrivals (legacy gapOf, enter, spawnProfile, spawnAuto). A vehicle that cannot enter because its approach is backed
// up to the edge of the model waits its turn there and is counted; it is not thrown away.
// The vehicle, turn and driver mix and the headway rule are data (data/traffic/demand-mix.json, through DEMAND_MIX).
// Each draw is compared with them exactly as the legacy engine compared its literals, and the draws are taken in the
// legacy order, so the same seed gives the same arrivals.
import volumes from '../../data/traffic/gdot-design-hour-volumes.json' with { type: 'json' };
import trucks from '../../data/traffic/gdot-truck-percentages.json' with { type: 'json' };
import MOVES from '../../data/traffic/synthetic-movements.json' with { type: 'json' };
import synthetic from '../../data/traffic/synthetic-streams.json' with { type: 'json' };
import { requested, restricted } from './movements.ts';
import { DEMAND_MIX } from './parameters.ts';
import { add } from './vehicles.ts';
import { ARRIVAL_STREAMS, rgen, type ArrivalStream } from './random.ts';
import { LEG, sharedEntry } from './routing.ts';
import type { AddOptions, PendingArrival, Sim } from './types.ts';

/** Design-hour volumes by profile (17 movements; see data/traffic/gdot-design-hour-volumes.json for the order). */
export const PROFILES: Readonly<Record<string, readonly number[]>> = volumes.profiles;
export const PROFILE_KEYS: readonly string[] = Object.keys(volumes.profiles);
export const MOVEMENTS: readonly string[] = volumes.movements;

/** Truck percentages [combination, single unit] by period and entry leg. */
export const TRUCK: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>> = trucks.percent;

type Headway = { base: number; span: number };
const HEADWAY = synthetic.headway as Record<ArrivalStream, { light: Headway; heavy: Headway }>;

/** Mix and headway rule of the documented demand, and the mix of the synthetic streams. */
const MIX = DEMAND_MIX.profile;
const SYN = DEMAND_MIX.synthetic;

/** Seconds between synthetic arrivals on stream k for a uniform draw r (Light or Heavy). */
export function gapOf(k: ArrivalStream, r: number, hv: boolean): number {
  const h = hv ? HEADWAY[k].heavy : HEADWAY[k].light;
  return h.base + r * h.span;
}

/** Tries to put a waiting arrival onto the model. Returns false if there is no room yet. */
export function enter(sim: Sim, e: PendingArrival): boolean {
  const S = sim.S;
  let path = e.path;
  const o: AddOptions = { cautious: e.cautious, route: e.route };
  if (path === 'TP') {
    if (S.stage === 4) path = e.lr === 'L' ? 'TL' : 'TR';
    else {
      path = 'TL';
      o.turn = e.lr;
    }
  }
  const v = add(sim, path, e.type, o);
  if (!v) return false;
  if (e.turn) v.turn = e.turn;
  if (e.us) {
    v.us = e.us;
    if (path === 'SB' && !e.turn) v.turn = e.us;
  }
  if (e.toT) v.toT = true;
  if (sim.B.has('KI-36')) v.stream = e.path;
  v.t0 = e.t;
  v.w = S.t - e.t;
  return true;
}

/**
 * Documented demand: one arrival stream per entry, each vehicle carrying its whole route through both intersections,
 * so nothing is counted twice. Arrivals come at the profile's hourly rates times the load multiplier, with shifted
 * exponential headways (minimum MIX.minHeadway) while the mean headway exceeds MIX.evenSpacingMax, and evenly spaced
 * otherwise.
 */
export function spawnProfile(sim: Sim): void {
  const S = sim.S;
  const K = sim.K;
  const t = S.t;
  const p = PROFILES[S.profile];
  const ld = S.load || 1;
  let i: number;
  let k: ArrivalStream;
  let e: PendingArrival;
  let r1: number;
  let r2: number;
  let r3: number;
  let r4: number;
  let tk: readonly number[];
  const pk = S.profile.slice(4);
  const q: Record<ArrivalStream, number> = {
    EB0: p[0] + p[1],
    ER: p[2],
    WB0: p[3] + p[4] + p[5],
    NB: p[7] + p[8],
    NL: p[6],
    SB: p[12],
    TP: p[15] + p[16],
  };
  const sbIn = p[9] + p[10] + p[11];
  const link = p[7] + p[0] + p[5];
  const pT = link ? p[14] / link : 0;
  const us = (r: number): string => (r < p[11] / sbIn ? 'SR' : r < (p[11] + p[9]) / sbIn ? 'SL' : '');
  for (i = 0; i < ARRIVAL_STREAMS.length; i++) {
    k = ARRIVAL_STREAMS[i];
    const rate = q[k] * ld;
    if (!(rate > 0)) {
      if (S.next[k] < t + 1) S.next[k] = t + 1;
      continue;
    }
    while (t >= S.next[k]) {
      r1 = rgen(sim, k);
      r2 = rgen(sim, k);
      r3 = rgen(sim, k);
      r4 = rgen(sim, k);
      tk = TRUCK[pk][LEG[k]];
      e = { path: k, t: S.next[k] } as PendingArrival;
      e.type =
        r1 < tk[0] / 100
          ? 'semi'
          : r1 < (tk[0] + tk[1]) / 100
            ? 'su'
            : r2 < MIX.motoBelow
              ? 'moto'
              : MIX.busLegs.includes(LEG[k]) && r2 < MIX.busBelow
                ? 'bus'
                : 'car';
      if (k === 'EB0') {
        if (r3 < p[0] / q.EB0) {
          e.turn = 'EL';
          e.toT = r4 < pT;
        }
      } else if (k === 'WB0') {
        if (r3 < p[3] / q.WB0) e.turn = 'WL';
        else if (r3 < (p[3] + p[5]) / q.WB0) {
          e.turn = 'WR';
          e.toT = r4 < pT;
        }
      } else if (k === 'NB') {
        if (r3 < p[8] / q.NB) e.turn = 'NR';
        else if (r4 < pT) e.turn = 'TE';
      } else if (k === 'SB') {
        e.cautious = r2 > MIX.cautiousAbove;
        if (r3 < p[13] / p[12]) e.turn = 'TW';
        else e.us = us(r4);
      } else if (k === 'TP') {
        e.lr = r3 < p[15] / q.TP ? 'L' : 'R';
        if (e.lr === 'L') e.us = us(r4); // only a Temple left heads for US 78; a right goes north and has no movement there
      }
      // Option for the unified signal: southbound left turns prohibited, at Temple and at US 78. Those drivers are taken
      // to use another route and leave the demand (they are not rerouted; see docs/engineering/known-issues.md).
      // K.noSBL prohibits both; K.noTW the left into Temple alone; K.noSL the left onto US 78 alone.
      // KI-39: every arrival is counted as requested for the movements of its route, and a prohibited one as
      // restricted; whether it is queued is decided as before.
      const route = S.mv ? requested(sim, e) : null;
      if (!(S.stage === 4 && (((K.noSBL || K.noTW) && e.turn === 'TW') || ((K.noSBL || K.noSL) && e.us === 'SL'))))
        S.pend.push(e);
      else if (route) restricted(sim, route);
      // The draw is taken only for a random headway, as in the legacy engine.
      const mean = 3600 / rate;
      S.next[k] +=
        mean > MIX.evenSpacingMax ? MIX.minHeadway - Math.log(1 - rgen(sim, k)) * (mean - MIX.minHeadway) : mean;
    }
  }
}

/**
 * KI-38: gives a synthetic arrival one of the turns the legacy streams never make, from a uniform draw r and the
 * assumed shares of data/traffic/synthetic-movements.json. An arrival the legacy rule already sent on a turn keeps it.
 */
function syntheticTurns(k: ArrivalStream, e: PendingArrival, r: number): void {
  if (k === 'SB') {
    if (r < MOVES.SB.rightBelow.value) e.us = 'SR';
    else if (r < MOVES.SB.leftBelow.value) e.us = 'SL';
    else if (r < MOVES.SB.templeBelow.value) e.turn = 'TW';
  } else if (k === 'NB') {
    if (r < MOVES.NB.rightBelow.value) e.turn = 'NR';
    else if (r < MOVES.NB.templeBelow.value) e.turn = 'TE';
  } else if (k === 'EB0' || k === 'WB0') {
    if ((e.turn === 'EL' || e.turn === 'WR') && r < MOVES.US78.templeBelow.value) e.toT = true;
  } else if (k === 'TP' && e.lr === 'L') {
    if (r < MOVES.TP.rightBelow.value) e.us = 'SR';
    else if (r < MOVES.TP.leftBelow.value) e.us = 'SL';
  }
}

/** Generates this step's arrivals (documented profile or synthetic stream) and enters waiting arrivals, one per path. */
export function spawnAuto(sim: Sim): void {
  const S = sim.S;
  const t = S.t;
  const tr = S.flags.traffic;
  const hv = tr === 2;
  let i: number;
  let k: ArrivalStream;
  let e: PendingArrival;
  let r1: number;
  let r2: number;
  const seenP: Record<string, number> = {};
  if (tr === 3 && !S.flags.external) spawnProfile(sim);
  else if (!S.flags.external)
    for (i = 0; i < ARRIVAL_STREAMS.length; i++) {
      k = ARRIVAL_STREAMS[i];
      if (i > 1 && !tr) {
        if (S.next[k] < t + 1) S.next[k] = t + 1;
        continue;
      }
      while (t >= S.next[k]) {
        r1 = rgen(sim, k);
        r2 = rgen(sim, k);
        e = { path: k, type: 'car', t: S.next[k] };
        if (k === 'EB0') {
          if (r1 < SYN.EB0.busBelow) e.type = 'bus';
          else if (tr && r2 < SYN.EB0.leftBelow) e.turn = 'EL';
        } else if (k === 'WB0') {
          if (r1 < SYN.WB0.busBelow) e.type = 'bus';
          else if (tr && r2 < SYN.WB0.leftBelow) e.turn = 'WL';
          else if (tr && r2 < SYN.WB0.rightBelow) e.turn = 'WR';
        } else if (k === 'SB') {
          e.type = r1 < SYN.SB.busBelow ? 'bus' : r1 < SYN.SB.motoBelow ? 'moto' : 'car';
          e.cautious = r2 < SYN.SB.cautiousBelow;
        } else if (k === 'TP') e.lr = r1 < SYN.TP.leftBelow ? 'L' : 'R';
        // KI-38: the turns the legacy streams never make, by assumed shares, from one more draw of a stream of its
        // own, so that the times, types and legacy turns above are exactly the legacy ones.
        if (tr && sim.B.has('KI-38')) syntheticTurns(k, e, rgen(sim, 'M'));
        const route = S.mv ? requested(sim, e) : null;
        // KI-38: a plan that prohibits southbound lefts applies to synthetic traffic as to the documented demand.
        const K = sim.K;
        if (
          sim.B.has('KI-38') &&
          S.stage === 4 &&
          (((K.noSBL || K.noTW) && e.turn === 'TW') || ((K.noSBL || K.noSL) && e.us === 'SL'))
        ) {
          if (route) restricted(sim, route);
          S.next[k] += gapOf(k, rgen(sim, k), hv) / (S.load || 1);
          continue;
        }
        S.pend.push(e);
        S.next[k] += gapOf(k, rgen(sim, k), hv) / (S.load || 1);
      }
    }
  for (i = 0; i < S.pend.length; i++) {
    e = S.pend[i];
    // One arrival enters each lane in a step, the longest-waiting first. KI-36: two streams that enter one lane (the
    // eastbound right with eastbound through traffic, the northbound left with northbound) wait in one line for it.
    const lane = sharedEntry(sim, e.path)?.path ?? e.path;
    if (seenP[lane]) continue;
    seenP[lane] = 1;
    if (enter(sim, e)) {
      S.pend.splice(i, 1);
      i--;
    }
  }
}
