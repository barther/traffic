// Conflicting traffic for turning movements and protected arrows (legacy sbConflict, arrowFoul, oppBusy, sbOncoming,
// nbOncoming, nbNearTemple). Gap-acceptance constants (5 s, 6 m, 8 m, 10 m, 26 m) are the legacy rule values.
import { inBox } from './occupancy.ts';
import type { Sim, Vehicle } from './types.ts';

/**
 * KI-37: a vehicle standing at its stop line because the way through the junction is not free for it is not about
 * to come: a driver with a gap to judge does not wait for it. Without this, two drivers can each wait for the other:
 * the one at the line for the way to clear, the other for the one at the line to go first.
 */
function heldBack(sim: Sim, o: Vehicle): boolean {
  return o._held !== undefined && o.v < 0.05 && sim.S.t - o._held < 0.3;
}

/**
 * Southbound traffic that has entered the conflict area of the northbound left (and, at stage 4, Temple lefts past the
 * stop line). The northbound green arrow waits until this is false.
 */
export function sbConflict(sim: Sim): boolean {
  const S = sim.S;
  const K = sim.K;
  const st4 = S.stage === 4;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.from) continue;
    if (o.path === 'SB' && o.x > (st4 ? K.tLine + 0.5 : K.xLine + 0.3) && o.x - o.len < K.boxS) return true;
    if (st4 && o.path === 'TL' && o.x > K.tStop + 0.3) return true;
  }
  return false;
}

/**
 * Conflict check behind the "green arrow shown with a conflicting vehicle inside" counter. It counts every vehicle
 * whose path crosses the protected turn. A vehicle that has finished a right turn and is driving away in its receiving
 * lane (northbound right into eastbound US 78, southbound right into westbound US 78, a US 78 right turn or left turn
 * already in the southbound lane south of the intersection) does not cross a protected left turn and is not counted.
 * Everything else in the intersection is.
 */
export function arrowFoul(sim: Sim, k: 'NLA' | 'ML'): boolean {
  const S = sim.S;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    const p = o.path;
    const f = o.from;
    if (!inBox(sim, o)) continue;
    if (k === 'NLA') {
      if (p === 'SB' && f !== 'ER' && f !== 'WL') return true;
    } else {
      if ((p === 'EB0' || p === 'WB0') && f !== 'NR' && f !== 'SR') return true;
      if (
        (p === 'SB' && f !== 'ER' && f !== 'WL') ||
        (p === 'NB' && f !== 'EL' && f !== 'WR') ||
        p === 'SL' ||
        p === 'NL'
      )
        return true;
    }
  }
  return false;
}

/** Opposing US 78 traffic for a permissive US 78 left turn (through vehicles and the opposing right turn). */
export function oppBusy(sim: Sim, v: Vehicle): boolean {
  const S = sim.S;
  const K = sim.K;
  const east = v.path === 'EL';
  let i: number;
  let o: Vehicle;
  let d: number;
  for (i = 0; i < S.veh.length; i++) {
    o = S.veh[i];
    if (heldBack(sim, o)) continue;
    if (east) {
      if (o.path === 'WB0' && o.x < sim.G.wbOpposingReach) {
        d = sim.G.wbConflictForEL - o.x;
        if (d < 0 || (o.v > 1 && d < o.v * K.gapLeft + 5) || (o.v <= 1 && d < 10)) return true;
      }
      if (
        o.path === 'WR' &&
        (o.x > sim.G.wrStop || (o.v > 1 && sim.G.wrStop - o.x < o.v * 5 + 6) || (o.v <= 1 && sim.G.wrStop - o.x < 8))
      )
        return true;
    } else {
      if (o.path === 'EB0' && o.x < sim.G.ebOpposingReach) {
        d = sim.G.ebConflictForWL - o.x;
        if (d < 0 || (o.v > 1 && d < o.v * K.gapLeft + 5) || (o.v <= 1 && d < 10)) return true;
      }
      if (
        o.path === 'ER' &&
        (o.x > sim.G.erStop || (o.v > 1 && sim.G.erStop - o.x < o.v * 5 + 6) || (o.v <= 1 && sim.G.erStop - o.x < 8))
      )
        return true;
    }
  }
  return false;
}

/** Oncoming southbound traffic for the northbound left (ignores vehicles held by a red signal). */
export function sbOncoming(sim: Sim): boolean {
  const S = sim.S;
  const K = sim.K;
  const h = S.stage === 4 ? S.heads.TS : S.heads.XS;
  const ln = S.stage === 4 ? K.tLine : K.xLine;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.path !== 'SB' || o.x - o.len >= K.boxS || heldBack(sim, o)) continue;
    const d = K.boxN - o.x;
    if (h.s === 'R' && o.x <= ln + 0.3) continue; // held by a red signal
    if (o.x > K.xLine + 0.3 || (o.v > 1 && d < o.v * K.gapLeft + 4) || (S.stage < 4 && S.heads.XS.s === 'G' && d < 26))
      return true;
  }
  return false;
}

/** Oncoming northbound traffic for a southbound left at US 78. */
export function nbOncoming(sim: Sim): boolean {
  const S = sim.S;
  const K = sim.K;
  const a = sim.G.nbBoxStart;
  let i: number;
  let o: Vehicle;
  let d: number;
  for (i = 0; i < S.veh.length; i++) {
    o = S.veh[i];
    if (o.path !== 'NB' || o.from || o.x - o.len >= K.nbBoxEnd || heldBack(sim, o)) continue;
    d = a - o.x;
    if (S.heads.XN.s === 'R' && o.x <= K.nbLine + 0.3) continue;
    if (o.x > K.nbLine + 0.3 || (o.v > 1 && d < o.v * K.gapLeft + 4) || (S.heads.XN.s === 'G' && d < 26)) return true;
  }
  return false;
}

/** Northbound traffic near Temple Street, for a southbound left into Temple (extra: added gap, s). */
export function nbNearTemple(sim: Sim, extra?: number): boolean {
  const S = sim.S;
  const K = sim.K;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.path !== 'NB' || o.x - o.len >= sim.G.nbTempleReach) continue;
    if (S.heads.XN.s === 'R' && o.x <= K.nbLine + 0.3 && !o.from) continue;
    const d = sim.G.nbTempleConflict - o.x;
    if (d < 0 || (o.v > 1 && d < o.v * (K.gapLeft + (extra || 0)) + 4)) return true;
  }
  return false;
}
