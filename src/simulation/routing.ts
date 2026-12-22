// Paths, movements and how vehicles pass from one path to another (legacy GRP, APP, LEG, PHASE_OF, SERVED,
// leaderOf, nearest, lineOf, turnStep, trMergeU).
import { bay, leftFile, pathA } from './path-a.ts';
import type { HeadKey, Leader, Sim, Vehicle } from './types.ts';

/** Reporting group of each path (performance panel). */
export const GRP: Readonly<Record<string, string>> = {
  SB: 'Southbound',
  NB: 'Northbound',
  TL: 'Temple',
  TR: 'Temple',
  ER: 'US 78 right',
  WR: 'US 78 right',
  EL: 'US 78 left',
  WL: 'US 78 left',
  NL: 'Northbound left',
  EB0: 'US 78 through',
  WB0: 'US 78 through',
  NR: 'Northbound',
  SR: 'Southbound',
  SL: 'Southbound',
};

/** Approach of each entry path (delay and trip time). */
export const APP: Readonly<Record<string, string>> = {
  SB: 'SB',
  TL: 'Temple',
  TR: 'Temple',
  NB: 'NB',
  NL: 'NB',
  EB0: 'EB',
  ER: 'EB',
  EL: 'EB',
  WB0: 'WB',
  WL: 'WB',
  WR: 'WB',
};

/** Leg each arrival stream enters on (truck percentages). */
export const LEG: Readonly<Record<string, 'W' | 'E' | 'S' | 'N'>> = {
  EB0: 'W',
  ER: 'W',
  WB0: 'E',
  NB: 'S',
  NL: 'S',
  SB: 'N',
  TP: 'N',
};

export type PhaseKey = 'SW' | 'TEMPLE' | 'ML';

/** Phase that serves each path (vehicles per phase, unused green). */
export const PHASE_OF: Readonly<Record<string, PhaseKey | undefined>> = {
  SB: 'SW',
  NB: 'SW',
  NL: 'SW',
  NR: 'SW',
  SR: 'SW',
  SL: 'SW',
  TL: 'TEMPLE',
  TR: 'TEMPLE',
  EL: 'ML',
  WL: 'ML',
};

/** Signal head that serves each turning path. */
export const SERVED: Readonly<Record<string, HeadKey | undefined>> = {
  EL: 'ML',
  WL: 'ML',
  ER: 'M',
  WR: 'M',
  NL: 'XN',
  NR: 'XN',
  SR: 'XS',
  SL: 'XS',
};

/**
 * The nearest vehicle ahead on the same path, or a vehicle on a path that branches off this one that has not yet
 * fully left it (returned as a stub with its position translated onto this path). A vehicle bound for a turn lane
 * lines up behind the last vehicle in it (limitFor), so with KI-34 a full bay queues back through the taper, where
 * each vehicle still holds the through lane, and then in the through lane itself.
 */
/** Tells the index of vehicles by path that a vehicle has moved onto another path. */
export function pathChanged(sim: Sim): void {
  sim.gen = (sim.gen ?? 0) + 1;
}

/**
 * The vehicles that can be the vehicle ahead of one on `path`: those on it, and those on a path that branches off it,
 * in the order of S.veh (so that a tie between two goes to the same one as when every vehicle was looked at). The
 * index is rebuilt at each step, when a vehicle has changed path, and when the list of vehicles has changed.
 */
function candidates(sim: Sim, path: string): Vehicle[] {
  const S = sim.S;
  const gen = sim.gen ?? 0;
  let ix = sim.idx;
  if (!ix || ix.gen !== gen || ix.t !== S.t || ix.veh !== S.veh || ix.len !== S.veh.length) {
    const by = new Map<string, Vehicle[]>();
    // Append in vehicle order to both the occupied path and its parent. This preserves
    // tie-breaking without concatenating and sorting the same lists for every follower.
    const append = (key: string, vehicle: Vehicle): void => {
      const list = by.get(key);
      if (list) list.push(vehicle);
      else by.set(key, [vehicle]);
    };
    for (const o of S.veh) {
      append(o.path, o);
      const parent = sim.SWITCH[o.path]?.from;
      if (parent) append(parent, o);
    }
    ix = sim.idx = { gen, t: S.t, veh: S.veh, len: S.veh.length, by };
  }
  return ix.by.get(path) ?? [];
}

export function leaderOf(sim: Sim, v: { path: string; x: number; turn?: string; T?: { w: number } }): Leader | null {
  const SWITCH = sim.SWITCH;
  // The side-by-side scenario (K.abreast, off unless asked for): in the flare of the southbound approach the
  // right-turning file and the file of through and left-turning vehicles stand beside each other, so a vehicle of
  // one is not a vehicle ahead for the other once it is wholly in the flare.
  const flare = sim.K.abreast ? sim.G.flare : undefined;
  const mine = flare && v.path === 'SB' ? inFlareFile(sim, v) : false;
  // KI-34 (versions that correct it): a vehicle that has moved off this path into a turn lane has left it once its
  // rear has passed the point where that lane is full width (sw.full), not the point where the lane opens (sw.at).
  // Until then it stands partly in this lane. A geometry set that does not state where a lane is full width (the
  // model set) takes it to be where the lane opens, and the rule changes nothing.
  const taper = sim.B.has('KI-34');
  // KI-37: the vehicle ahead is the one whose REAR is nearest. The legacy engine takes the one whose front is
  // nearest, which is the same thing in one file but not once a turn lane holds a vehicle beside the through lane:
  // a car in the bay then hides a longer vehicle beyond it whose rear is nearer.
  const byRear = sim.B.has('KI-37');
  let best: Vehicle | null = null;
  let bx = 1e9;
  let br = 1e9;
  const near = candidates(sim, v.path);
  for (let i = 0; i < near.length; i++) {
    const o = near[i];
    const sw = SWITCH[o.path];
    let ox = o.x;
    if (o === v) continue;
    // KI-84. Both files use SB longitudinal coordinates through the
    // common bar. As in KI-34 the rear must be clear of the taper.
    if (v.path === 'SB' && pathA(sim) && (o.path === 'SB' || o.path === 'TW' || o.path === 'SL' || o.path === 'SR')) {
      const station = o.path === 'TW' ? ox + SWITCH.TW!.at : ox;
      if (station - o.len >= bay.full.value && leftFile(v.turn) !== leftFile(o.path === 'SB' ? o.turn : o.path))
        continue;
    }
    if (o.path !== v.path) {
      if (!sw || sw.from !== v.path) continue;
      if (o.path === 'TE' || o.path === 'TW') ox += sw.at;
      if (ox - o.len >= (taper && sw.full !== undefined ? sw.full : sw.at)) continue;
      // KI-95. A long right turn can draw alongside a queue beyond
      // the taper while its trailer still occupies the taper. Its nose
      // passing a through vehicle cannot put its rear ahead of that
      // vehicle. Keep the actual body and braking checks in groundLeader.
      // KI-99: the same holds for every turn bay, at every stage.
      if (
        (sim.B.has('KI-99') || (o.path === 'ER' && pathA(sim))) &&
        sim.B.has('KI-95') &&
        sw.full !== undefined &&
        v.x >= sw.full &&
        ox - o.len < v.x
      )
        continue;
      // A right turn that left from the flare's right-hand side does not stand in the way of the other file.
      if (flare && o.path === 'SR' && !mine && inFlareFile(sim, o)) continue;
    } else if (flare && v.path === 'SB' && ox - o.len >= flare.from && inFlareFile(sim, o) !== mine) continue;
    if (byRear) {
      if (ox > v.x && ox - o.len < br) {
        br = ox - o.len;
        bx = ox;
        best = o;
      }
    } else if (ox > v.x && ox < bx) {
      bx = ox;
      best = o;
    }
  }
  if (best && best.path !== v.path) return { x: bx, len: best.len, v: best.v, path: best.path };
  return best;
}

/**
 * Whether a southbound vehicle keeps to the right-hand side of the flare at US 78 under the side-by-side scenario:
 * it is turning right there (or has just begun to, on the SR path) and is narrow enough to stand beside another
 * vehicle (its width plus the side clearance within the flare's narrowest width). Every other vehicle keeps to the
 * marked single file. Only read while K.abreast is set and the geometry has a flare.
 */
export function inFlareFile(sim: Sim, v: { path: string; turn?: string; T?: { w: number } }): boolean {
  const flare = sim.G.flare;
  if (!flare || !v.T) return false;
  return (v.path === 'SR' || (v.path === 'SB' && v.turn === 'SR')) && v.T.w + flare.margin <= flare.width;
}

/**
 * Where a movement that is named by a path of its own enters the model (versions with KI-36): the path of the lane it
 * actually enters on, and the turn it carries until its own lane opens. The eastbound right and the northbound left
 * enter on their through path; a Temple Street right turn enters on the one Temple Street lane (which the engine's
 * own arrivals always did at the stop sign, and now do under the unified signal too). null: the path is entered as
 * it is named, as in the legacy engine.
 */
export function sharedEntry(sim: Sim, path: string): { path: string; turn: string } | null {
  if (!sim.B.has('KI-36')) return null;
  if ((path === 'ER' || path === 'NL') && sim.SWITCH[path]) return { path: sim.SWITCH[path]!.from, turn: path };
  if (path === 'TR' && sim.SWITCH.TR) return { path: 'TL', turn: 'R' };
  return null;
}

/**
 * Whether a point of a vehicle's body on the southbound path or the right turn is to be laid in the right-hand file
 * of the flare: the vehicle is in that file (inFlareFile), or was until it finished its right turn a moment ago and
 * its rear is still on the turn. For placing a body on the ground only; who follows whom is inFlareFile's.
 */
export function laidInFlareFile(
  sim: Sim,
  v: { path: string; turn?: string; from?: string; T?: { w: number } },
): boolean {
  const flare = sim.G.flare;
  if (!flare || !v.T) return false;
  return inFlareFile(sim, v) || (v.from === 'SR' && v.T.w + flare.margin <= flare.width);
}

/** The nearest vehicle on a path beyond minX. */
export function nearest(sim: Sim, path: string, minX: number): Vehicle | null {
  const S = sim.S;
  let best: Vehicle | null = null;
  let bx = 1e9;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.path === path && o.x > minX && o.x < bx) {
      bx = o.x;
      best = o;
    }
  }
  return best;
}

/**
 * The stop line a vehicle is served at, -1 on a Temple exit path, or null when it has none on this path. KI-101: a left
 * that went into the intersection to wait for a gap is served when it leaves that place, so its wait there counts.
 */
export function lineOf(sim: Sim, v: Vehicle): number | null {
  const S = sim.S;
  const K = sim.K;
  const p = v.path;
  if (v.waitAt !== undefined && (p === 'SL' || p === 'NL' || (p === 'SB' && v.origin === 'SB'))) return v.waitAt;
  const tc = sim.TURN[p];
  if (tc) return tc.stop;
  if (p === 'TE' || p === 'TW') return -1;
  if (p === 'SB') return v.origin === 'SB' ? (S.stage === 4 ? K.tLine : K.xLine) : null;
  if (p === 'NB') return v.origin === 'NB' ? K.nbLine : null;
  if (p === 'TR') return K.trStop ?? K.tStop;
  if (p === 'TL') return K.tStop;
  return p === 'EB0' ? K.xEB : K.xWB;
}

/** Where a Temple right turn joins northbound Sweetwater: the unified signal's merge, or the existing one. */
export function trMergeU(sim: Sim): number {
  return sim.S.stage === 4 ? sim.K.trMerge : sim.G.trMergeExisting;
}

/** Moves a vehicle onto the next path when it completes a turn or reaches its switch point (legacy turnStep). */
export function turnStep(sim: Sim, v: Vehicle, x0: number): void {
  const S = sim.S;
  const tc = sim.TURN[v.path];
  if (tc) {
    if (v.x >= tc.end) {
      v.x = tc.at + (v.x - tc.end);
      v.from = v.path;
      v.path = tc.to;
      pathChanged(sim);
      if (tc.to === 'SB') v.done = true;
      if (tc.to === 'NB') {
        v.nbDone = true;
        if (v.toT) v.turn = 'TE';
      }
      S.counters.turns++;
    }
    return;
  }
  const sw = sim.SWITCH[v.turn];
  if (sw && v.path === sw.from && x0 < sw.at && v.x >= sw.at) {
    if (sw.from === 'SB' && !v.done && v.turn !== 'TW') {
      v.done = true;
      S.counters.served++;
      if (v.stopped > S.counters.maxWait) S.counters.maxWait = v.stopped;
    }
    v.path = v.turn;
    pathChanged(sim);
    if (GRP[v.path]) v.grp = GRP[v.path];
    if (v.path === 'TE' || v.path === 'TW') {
      // off into Temple Street: a new path measured from the turn
      v.fx = sw.at;
      v.x -= sw.at;
      S.counters.turns++;
    }
    v.turn = '';
  }
}
