// Where vehicles physically are: occupancy of path ranges, the US 78 intersection box, the unified clear zone and
// receiving space at the exits. These read true positions; what the detection reports is in detection.ts.
// (Legacy occ, inBox, sbDir, nbDir, inZone, zoneOcc, sbDirAny, sbWaiting, zoneMoving, zoneSouthBusy, standing,
// whereOf, boxBusy, crossing, mainBusy, oppInBox, turnBusy, exitRoom, turningLeft.)
import { gateOn } from '../signals/crossing.ts';
import { seen } from './detection.ts';
import { SERVED } from './routing.ts';
import type { Sim, Vehicle } from './types.ts';

type Positioned = Pick<Vehicle, 'path' | 'x' | 'len'>;

/**
 * The part of a vehicle that is still on Sweetwater Road, whichever path it is on (KI-48): the direction, and the
 * distances along the southbound or northbound path of the rear bumper and of the far end of that part. A vehicle on
 * SB or NB lies wholly on it. A turn that left SB or NB at its switch point (SR and SL from SB, NR from NB) shares
 * its distances up to that point and is on the curve beyond it, so only what is behind the switch point is on
 * Sweetwater Road. A turn into Temple Street (TW from SB, TE from NB) is measured from the point where it left (fx):
 * only the part of the vehicle still behind that point is on Sweetwater Road, and none once its rear has passed it.
 * null for a vehicle with no part on Sweetwater Road.
 */
export function onSweetwater(sim: Sim, o: Vehicle): { dir: 'SB' | 'NB'; rear: number; front: number } | null {
  const p = o.path;
  if (p === 'SB' || p === 'NB') return { dir: p, rear: o.x - o.len, front: o.x };
  if (p === 'SR' || p === 'SL' || p === 'NR') {
    const at = sim.SWITCH[p]?.at;
    if (at === undefined || o.x - o.len >= at) return null;
    return { dir: p === 'NR' ? 'NB' : 'SB', rear: o.x - o.len, front: Math.min(o.x, at) };
  }
  if (p === 'TW' || p === 'TE') {
    const from = o.fx ?? sim.SWITCH[p]?.at;
    if (from === undefined || o.x - o.len >= 0) return null;
    return { dir: p === 'TW' ? 'SB' : 'NB', rear: from + o.x - o.len, front: from };
  }
  return null;
}

/**
 * Whether any part of a vehicle is on the tracks (between the edges of the track zone of its direction). With KI-48
 * the part of a vehicle still on Sweetwater Road counts, on whatever path the vehicle now is: a tractor-trailer that
 * has begun to turn at US 78 or into Temple Street still has its trailer across the tracks. Without it only vehicles
 * on SB and NB count, as before.
 */
export function onTrackZone(sim: Sim, o: Vehicle): boolean {
  const K = sim.K;
  if (!sim.B.has('KI-48')) {
    if (o.path === 'SB') return o.x > K.trkN && o.x - o.len < K.trkS;
    if (o.path === 'NB') return o.x > K.nbTrkA && o.x - o.len < K.nbTrkB;
    return false;
  }
  const on = onSweetwater(sim, o);
  if (!on) return false;
  return on.dir === 'SB' ? on.front > K.trkN && on.rear < K.trkS : on.front > K.nbTrkA && on.rear < K.nbTrkB;
}

/** Is any vehicle on `path` overlapping the open interval (a, b)? */
export function occ(sim: Sim, path: string, a: number, b: number): boolean {
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const v = veh[i];
    if (v.path === path && v.x > a && v.x - v.len < b) return true;
  }
  return false;
}

/**
 * Inside the US 78 intersection. A vehicle is in a place for as long as any part of it is, front bumper to rear
 * bumper, on any path, turning or not.
 */
export function inBox(sim: Sim, o: Positioned): boolean {
  const K = sim.K;
  const p = o.path;
  const x = o.x;
  const r = x - o.len;
  const tc = sim.TURN[p];
  if (p === 'SB') return x > K.boxN && r < K.boxS;
  if (p === 'NB') return x > sim.G.nbBoxStart && r < K.nbBoxEnd;
  if (p === 'EB0') return x > K.xEB + 0.3 && r < sim.G.ebBoxEnd;
  if (p === 'WB0') return x > K.xWB + 0.3 && r < sim.G.wbBoxEnd;
  return !!tc && x > tc.stop + 0.3;
}

/** Southbound-direction vehicle inside the unified clear zone (past the Temple stop line, short of the US 78 exit). */
export function sbDir(sim: Sim, o: Positioned): boolean {
  const K = sim.K;
  return (o.path === 'SB' && o.x > K.tLine + 0.5 && o.x - o.len < K.boxS) || (o.path === 'TL' && o.x > K.tStop + 0.3);
}

/** Northbound-direction vehicle inside the unified clear zone. */
export function nbDir(sim: Sim, o: Positioned): boolean {
  const K = sim.K;
  return (
    (o.path === 'NB' && o.x > K.nbLine + 0.5 && o.x - o.len < K.nbClear) ||
    (o.path === 'TR' && o.x > (K.trStop ?? K.tStop) + 0.3)
  );
}

/** Unified intersection: everything from the Temple stop line to the far side of US 78 is one clear zone. */
export function inZone(sim: Sim, o: Positioned): boolean {
  return inBox(sim, o) || sbDir(sim, o) || nbDir(sim, o);
}

/** Any Sweetwater or Temple vehicle in the zone. truth=false: only what the detection can see. */
export function zoneOcc(sim: Sim, truth: boolean): boolean {
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (o.path === 'EB0' || o.path === 'WB0') continue;
    if (inZone(sim, o) && (truth || seen(sim, o))) return true;
  }
  return false;
}

export function sbDirAny(sim: Sim, truth: boolean): boolean {
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (sbDir(sim, o) && (truth || seen(sim, o))) return true;
  }
  return false;
}

export function sbWaiting(sim: Sim): boolean {
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (sbDir(sim, o) && seen(sim, o) && o.v < 0.05) return true;
  }
  return false;
}

export function zoneMoving(sim: Sim): boolean {
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (sbDir(sim, o) && seen(sim, o) && o.v > 0.5) return true;
  }
  return false;
}

/** The track area, the storage past it and the intersection (true positions). */
export function zoneSouthBusy(sim: Sim): boolean {
  const K = sim.K;
  if (occ(sim, 'SB', K.rrLine + 0.3, K.boxS) || boxBusy(sim) || turnBusy(sim, '')) return true;
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const v = veh[i];
    if (v.path === 'TL' && v.x > K.tStop + 0.3) return true;
  }
  return false;
}

/**
 * The vehicle that has stood longest inside the zone, if any has stood long enough to be reported as standing rather
 * than passing through.
 */
export function standing(sim: Sim): Vehicle | null {
  const K = sim.K;
  const veh = sim.S.veh;
  let best: Vehicle | null = null;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (o.path === 'EB0' || o.path === 'WB0') continue;
    if (inZone(sim, o) && seen(sim, o) && o.st >= K.zoneStill && (!best || o.st > best.st)) best = o;
  }
  return best;
}

/**
 * The northbound-direction vehicle (`nbDir`) that has stood longest inside the zone, if the detection can see it and
 * it has stood long enough to be reported (KI-29, 2.0.0 and later). A northbound vehicle there has passed its last
 * signal, so standing is never waiting for a green; and it blocks only Temple's clearance, so the clearance-state check
 * (`standing` in `CLR`) reaches it only when Temple is next.
 */
export function standingNorthbound(sim: Sim): Vehicle | null {
  const K = sim.K;
  const veh = sim.S.veh;
  let best: Vehicle | null = null;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (nbDir(sim, o) && seen(sim, o) && o.st >= K.zoneStill && (!best || o.st > best.st)) best = o;
  }
  return best;
}

/** Plain-language location of a vehicle in the zone. */
export function whereOf(sim: Sim, o: Positioned): string {
  const K = sim.K;
  const x = o.x;
  const r = x - o.len;
  if (inBox(sim, o)) return 'in the US 78 intersection';
  if (o.path === 'SB')
    return x > K.trkN && r < K.trkS
      ? 'on the tracks'
      : x <= K.trkN
        ? 'between Temple Street and the tracks'
        : 'between the tracks and US 78';
  if (o.path === 'NB')
    return x > K.nbTrkA && r < K.nbTrkB
      ? 'on the tracks'
      : x <= K.nbTrkA
        ? 'between US 78 and the tracks'
        : 'between the tracks and Temple Street';
  return 'at Temple Street';
}

/** Sweetwater traffic inside the US 78 intersection. */
export function boxBusy(sim: Sim): boolean {
  const K = sim.K;
  return occ(sim, 'SB', K.boxN, K.boxS) || occ(sim, 'NB', sim.G.nbBoxStart, sim.G.nbBoxNorth);
}

/** Sweetwater traffic crossing US 78. A vehicle that has just finished a turn off US 78 is leaving, not crossing. */
export function crossing(sim: Sim, sbOnly: boolean): boolean {
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (!o.from && (o.path === 'SB' || (!sbOnly && o.path === 'NB')) && inBox(sim, o)) return true;
  }
  return false;
}

/** US 78 through traffic inside the intersection. */
export function mainBusy(sim: Sim): boolean {
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if ((o.path === 'EB0' || o.path === 'WB0') && inBox(sim, o)) return true;
  }
  return false;
}

/** Opposing through or right-turning traffic inside the intersection, for a US 78 left turn. */
export function oppInBox(sim: Sim, v: Vehicle): boolean {
  const east = v.path === 'EL';
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (o.path === (east ? 'WB0' : 'EB0') && inBox(sim, o)) return true;
    if (o.path === (east ? 'WR' : 'ER') && inBox(sim, o)) return true;
  }
  return false;
}

/**
 * A turning vehicle past its stop line that conflicts with head k. k='' asks whether any turning vehicle is still
 * in the intersection.
 */
export function turnBusy(sim: Sim, k: string): boolean {
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    const tc = sim.TURN[o.path];
    if (!tc || o.x <= tc.stop + 0.3) continue;
    const sv = SERVED[o.path];
    if (k === sv || (sv === 'XS' && k === 'TS')) continue;
    if ((o.path === 'NL' || o.path === 'NR') && (k === 'XS' || k === 'TS')) continue;
    if (o.path === 'SR' && k === 'XN') continue;
    return true;
  }
  return false;
}

/**
 * Receiving space. A vehicle may enter only if, with every vehicle already committed to the same exit stacked up
 * behind whatever is stopping that exit, its own rear bumper would still end up beyond the controlled area. An exit
 * with nothing stopped in it has room.
 */
export function exitRoom(sim: Sim, v: Vehicle, lane: string): boolean {
  const S = sim.S;
  const K = sim.K;
  const st4 = S.stage === 4;
  let B = 1e9;
  let edge: number;
  let entry: number;
  let tp: string;
  let used = v.len + v.T.gap;
  let i: number;
  let o: Vehicle;
  if (lane === 'S') {
    tp = 'SB';
    edge = K.boxS;
    entry = st4 ? K.tLine + 0.3 : K.xLine + 0.3;
    if (S.flags.blocked) B = K.blockAt;
  } else if (lane === 'N') {
    tp = 'NB';
    edge = st4 ? K.nbClear : K.nbBoxEnd;
    entry = K.nbLine + 0.3;
    if (!st4 && gateOn(sim)) B = K.nbRR + v.T.gap;
  } else if (lane === 'W') {
    tp = 'WB0';
    edge = sim.G.wbBoxEnd;
    entry = K.xWB + 0.3;
  } else {
    tp = 'EB0';
    edge = sim.G.ebBoxEnd;
    entry = K.xEB + 0.3;
  }
  for (i = 0; i < S.veh.length; i++) {
    o = S.veh[i];
    if (o !== v && o.path === tp && o.x > edge && o.v < 0.3 && o.x - o.len < B) B = o.x - o.len;
  }
  if (B >= 1e9) return true;
  for (i = 0; i < S.veh.length; i++) {
    o = S.veh[i];
    if (o === v) continue;
    const tc = sim.TURN[o.path];
    if (o.path === tp) {
      // on the same lane, only the vehicles ahead take space first
      if (o.x > (v.path === tp ? v.x : entry) && o.x - o.len < B - 0.01) used += o.len + o.T.gap;
    } else if (tc) {
      if (tc.lane === lane && o.x > tc.stop + 0.3) used += o.len + o.T.gap;
    } else if (
      st4 &&
      ((lane === 'S' && o.path === 'TL') || (lane === 'N' && o.path === 'TR')) &&
      o.x > (o.path === 'TR' ? (K.trStop ?? K.tStop) : K.tStop) + 0.05
    )
      used += o.len + o.T.gap;
  }
  return B - used >= edge + 0.3;
}

/**
 * A southbound left past its bar, which northbound traffic does not enter in front of. KI-101: one still waiting inside
 * the intersection is waiting for that traffic, not in its way.
 */
export function southboundLeftTurning(sim: Sim): boolean {
  const line = sim.K.xLine + 0.3;
  return sim.S.veh.some((o) => o.path === 'SL' && !o.waiting && o.x > line);
}

/** A Temple Street vehicle past the stop line turning left (stages 1 to 3). */
export function turningLeft(sim: Sim): boolean {
  const K = sim.K;
  const veh = sim.S.veh;
  for (let i = 0; i < veh.length; i++) {
    const o = veh[i];
    if (o.path === 'TL' && o.turn !== 'R' && o.x > K.tStop + 0.05) return true;
  }
  return false;
}
