// Conflicting traffic for turning movements and protected arrows (legacy sbConflict, arrowFoul, oppBusy, sbOncoming,
// nbOncoming, nbNearTemple). Gap-acceptance constants (5 s, 6 m, 8 m, 10 m, 26 m) are the legacy rule values.
import lefts from '../../data/traffic/sweetwater-lefts.json' with { type: 'json' };
import { gateOn } from '../signals/crossing.ts';
import { overTrack } from './ground.ts';
import { inBox, occ } from './occupancy.ts';
import type { Head, PathCrossing, Sim, Vehicle } from './types.ts';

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
      if (p === 'SB' && f !== 'ER' && f !== 'WL' && !(S.heads.TSL && o.turn === 'SL')) return true;
    } else {
      if ((p === 'EB0' || p === 'WB0') && f !== 'NR' && f !== 'SR') {
        // Only the opposing left conflicts. The same-direction arrow
        // can continue after the opposing arrow has cleared.
        const h = S.highway;
        if (!h || h.through !== p || h.arrow.s !== 'R' || h.ball.s !== 'G') return true;
      }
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
  // KI-41 (versions that correct it): see inTheWay, below.
  const fix = sim.B.has('KI-41');
  // The gap this turn needs from the opposing through traffic: the same for every opposing vehicle (one path), so
  // worked out once, when the first is met.
  let need: number | undefined;
  for (i = 0; i < S.veh.length; i++) {
    o = S.veh[i];
    if (heldBack(sim, o)) continue;
    if (fix && (o.path === 'WB0' || o.path === 'EB0') && (o.path === 'WB0') === east) {
      need ??= gapNeeded(sim, v, toClear(sim, v, v.path, o.path));
      if (inTheWay(o, east ? sim.G.wbConflictForEL : sim.G.ebConflictForWL, need, 5, v)) return true;
    }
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
export function sbOncoming(sim: Sim, turner?: Vehicle): boolean {
  const S = sim.S;
  const K = sim.K;
  const h = S.stage === 4 ? S.heads.TS : S.heads.XS;
  const ln = S.stage === 4 ? K.tLine : K.xLine;
  // KI-41 (versions that correct it): see inTheWay, below. The left has to clear the southbound lane (`cross`
  // seconds); ahead of a right turn it has to finish its own turn (`merge`), since both end in the same lane.
  const fix = sim.B.has('KI-41');
  const cross = fix ? gapNeeded(sim, turner, turner && toClear(sim, turner, 'NL', 'SB')) : 0;
  const merge = fix ? gapNeeded(sim, turner, turner && sim.TURN.NL!.end - turner.x + turner.len) : 0;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    // KI-41: a vehicle turning left out of Temple Street is southbound traffic from the moment it starts its turn,
    // not from the moment it has joined the lane, 24 m before the intersection.
    if (fix && o.path === 'TL' && o.x > K.tStop + 0.3 && o.turn !== 'R' && o.us !== 'SL') {
      const joined = K.tlMerge - (K.tlEnd - o.x);
      if (K.boxN - joined < reach(o, o.us === 'SR' ? merge : cross) + 4) return true;
    }
    if (o.path !== 'SB' || o.x - o.len >= K.boxS || heldBack(sim, o)) continue;
    const d = K.boxN - o.x;
    if (h.s === 'R' && o.x <= ln + 0.3) continue; // held by a red signal
    if (o.x > K.xLine + 0.3 || (o.v > 1 && d < o.v * K.gapLeft + 4) || (S.stage < 4 && S.heads.XS.s === 'G' && d < 26))
      return true;
    // KI-41: a southbound vehicle that is standing or still gathering speed and could be at the intersection within
    // the gap. One turning left there, or into Temple Street, does not cross this turn.
    if (
      fix &&
      o.turn !== 'SL' &&
      o.turn !== 'TW' &&
      !(gateOn(sim) && o.x <= K.rrLine + 0.2) &&
      d >= 0 &&
      d < reach(o, o.turn === 'SR' ? merge : cross) + 4
    )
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
  // KI-41 (versions that correct it): a northbound right turn in progress is taking the lane this left turns into.
  const fix = sim.B.has('KI-41');
  // KI-41: and a northbound vehicle whose rear has passed the point where this left crosses its path is no longer
  // oncoming, wherever it then stands: at the bar before the track, 1.5 m past the intersection on the site, a car
  // waiting for the gates has its rear inside the intersection for as long as the train takes.
  const passed = fix ? crossingOf(sim, 'NB', 'SL') : undefined;
  for (i = 0; i < S.veh.length; i++) {
    o = S.veh[i];
    if (fix && o.path === 'NR') return true;
    if (o.path !== 'NB' || o.from || o.x - o.len >= K.nbBoxEnd || heldBack(sim, o)) continue;
    if (passed && o.x - o.len > passed.at + passed.clear) continue;
    d = a - o.x;
    if (S.heads.XN.s === 'R' && o.x <= K.nbLine + 0.3) continue;
    if (o.x > K.nbLine + 0.3 || (o.v > 1 && d < o.v * K.gapLeft + 4) || (S.heads.XN.s === 'G' && d < 26)) return true;
    // KI-41: and a northbound vehicle still gathering speed that could be at the intersection within the gap.
    // KI-41: and a northbound vehicle still gathering speed that could be at the intersection within the gap. The
    // gap stays the driver's (K.gapLeft) whatever the vehicle: this left has no protected interval to fall back on,
    // and a truck that had to find its own clearing time in northbound traffic would wait at the bar for good. A
    // long vehicle still crossing when northbound traffic arrives is yielded to (acrossAhead).
    if (fix && d >= 0 && d < reach(o, K.gapLeft) + 4) return true;
  }
  return false;
}

/**
 * KI-101: where a driver turning left from Sweetwater Road waits for a gap inside the US 78 intersection, along the
 * path of the turn: short of the oncoming lane by the distance at which it is clear of it (the crossing's own figure)
 * and a little more, the place acrossAhead holds it at. undefined where the geometry does not state the crossing.
 */
export function waitingPlace(sim: Sim, left: 'SL' | 'NL'): number | undefined {
  const c = crossingOf(sim, left, left === 'SL' ? 'NB' : 'SB');
  return c && c.at - c.clear - lefts.waitShort.value;
}

/**
 * KI-101: must a driver waiting inside the intersection to turn left from Sweetwater Road go on waiting? While the
 * oncoming traffic has its green, for a gap in it, as at the bar. Once that green has ended, only for a vehicle still
 * on its way through.
 */
export function leftMustWait(sim: Sim, v: Vehicle, left: 'SL' | 'NL'): boolean {
  const { heads } = sim.S;
  if ((left === 'SL' ? heads.XN : heads.XS).s !== 'G') return oncomingClearing(sim, left);
  return left === 'SL' ? nbOncoming(sim) : sbOncoming(sim, v) || occ(sim, 'SR', sim.K.xLine + 0.3, 1e9);
}

/**
 * Does oncoming vehicle `o`, short of its bar at `line` with its green over, go on through? A vehicle decides that
 * once, at the start of the yellow, by whether it can still stop comfortably (sigStop in behavior.ts); one that has not
 * been asked yet is judged by the same rule here.
 */
function runsYellow(o: Vehicle, line: number, h: Head): boolean {
  if (h.s !== 'Y' || o.v < 0.05) return false;
  return o.yk === line + ':' + h.since ? !o.ys : line - o.x < (o.v * o.v) / 6 - 0.05;
}

/**
 * KI-101: with the oncoming green over, is any oncoming vehicle still on its way through the left's path? That is one
 * past its bar that has not passed the point where the left crosses it, one turning right into the same lane, and one
 * that goes on through the yellow. A long southbound vehicle past the railroad stop line goes on to clear the track
 * (KI-80).
 */
function oncomingClearing(sim: Sim, left: 'SL' | 'NL'): boolean {
  const { S, K } = sim;
  const from = left === 'SL' ? 'NB' : 'SB';
  const right = left === 'SL' ? 'NR' : 'SR';
  const h = left === 'SL' ? S.heads.XN : S.heads.XS;
  const line = left === 'SL' ? K.nbLine : K.xLine;
  const end = left === 'SL' ? K.nbBoxEnd : K.boxS;
  const passed = crossingOf(sim, from, left);
  for (const o of S.veh) {
    if (o.path === right) return true;
    if (o.path !== from || o.from || o.x - o.len >= end) continue;
    if (passed && o.x - o.len > passed.at + passed.clear) continue;
    if (o.x > line + 0.3 || runsYellow(o, line, h)) return true;
    if (from === 'SB' && o.v >= 0.05 && o.x > K.rrLine + 0.2 && overTrack(sim, o)) return true;
  }
  return false;
}

/**
 * KI-104: a combination truck turning left at the existing signal can wait for its gap only before the track: inside
 * the intersection its trailer would stand on it. From there it needs some eight seconds to reach the oncoming lane.
 * Its driver judges the gap for the moment it gets there: every oncoming vehicle is in the intersection or about to
 * enter it and has passed by then, with a second to spare, or is still the driver's gap (K.gapLeft) away. Under way it
 * asks for less, so that it does not stop on the track over a fraction of a second. What is already on its way out of
 * the intersection, turning right into the same lane or going ahead of the truck, is gone by then. A left ahead of it
 * that has yet to find its own gap (KI-101) is waited for.
 */
export function freeOnArrival(sim: Sim, v: Vehicle): boolean {
  const { S, K } = sim;
  const own = crossingOf(sim, 'SL', 'NB');
  const theirs = crossingOf(sim, 'NB', 'SL');
  if (!own || !theirs) return false;
  const underWay = v.v >= 0.05 && v.x > K.rrLine + 0.2;
  const spare = underWay ? 0 : lefts.spare.value;
  const gap = K.gapLeft - (underWay ? lefts.spare.value : 0);
  const passing = lefts.passing.value;
  const starts = v.v >= 0.05 ? 0 : v.goAt == null ? v.T.react * v.rf : Math.max(0, v.goAt - S.t);
  const there = starts + timeToDrive(v, Math.max(0, own.at - own.clear - v.x));
  const h = S.heads.XN;
  for (const o of S.veh) {
    const ahead = o !== v && (o.path === 'SL' || o.path === 'SB') && o.x > v.x && o.x - o.len < own.at;
    if (ahead || o.path === 'NR') {
      if (o.v < passing || o.waiting || (o.path === 'SB' && o.turn === 'SL')) return false;
      continue;
    }
    if (o.path !== 'NB' || o.from || heldBack(sim, o)) continue;
    const left = theirs.at + theirs.clear + o.len - o.x;
    if (left <= 0 || (h.s !== 'G' && o.x <= K.nbLine + 0.3 && !runsYellow(o, K.nbLine, h))) continue;
    const passes = o.v > passing && timeToDrive(o, left) + spare <= there;
    if (passes && (underWay || K.nbLine - o.x < reach(o, lefts.entering.value))) continue;
    if (theirs.at - theirs.clear - o.x > reach(o, there + gap) + 4) continue;
    return false;
  }
  return true;
}

/** Northbound traffic near Temple Street, for a southbound left into Temple (extra: added gap, s). */
export function nbNearTemple(sim: Sim, extra?: number, turner?: Vehicle): boolean {
  const S = sim.S;
  const K = sim.K;
  // KI-41 (versions that correct it): northbound traffic includes a vehicle still turning onto northbound Sweetwater
  // from US 78 and one still gathering speed; and a right turn into Temple Street in progress is taking the lane this
  // left turns into.
  const fix = sim.B.has('KI-41');
  // The gap the turn needs depends only on the turner: worked out once, when the first vehicle is looked at.
  let need: number | undefined;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (fix) {
      if (o.path === 'TE' && o.x - o.len < K.tlEnd - K.tStop) return true;
      need ??= gapNeeded(sim, turner, turner && toClear(sim, turner, 'TW', 'NB'), extra || 0);
      if (northboundInTheWay(sim, o, sim.G.nbTempleConflict, need, 4)) return true;
    }
    if (o.path !== 'NB' || o.x - o.len >= sim.G.nbTempleReach) continue;
    if (S.heads.XN.s === 'R' && o.x <= K.nbLine + 0.3 && !o.from) continue;
    const d = sim.G.nbTempleConflict - o.x;
    if (d < 0 || (o.v > 1 && d < o.v * (K.gapLeft + (extra || 0)) + 4)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// KI-41 (versions that correct it): traffic that is physically in the way.
//
// The gap rules above read a conflicting vehicle's present speed: one that is standing, or has only just started, is
// taken to be going nowhere, and one on a turn is not on the path the rule reads at all. So a left turned in front of
// a queue released by the same green, a driver pulled out of Temple Street in front of a vehicle turning onto
// Sweetwater Road from US 78, and a long vehicle whose front had passed was turned into while its rear had not. The
// rules below ask the physical question instead: could this vehicle be at the conflict point before I am clear of
// it, and is any of it still there now.
// ---------------------------------------------------------------------------------------------------------------

/** The distance a vehicle could cover in `sec` seconds from its present speed, accelerating as hard as its type can. */
export function reach(o: Vehicle, sec: number): number {
  const T = o.T;
  const v = Math.min(o.v, T.vmax);
  const tv = (T.vmax - v) / T.a;
  if (tv >= sec) return v * sec + 0.5 * T.a * sec * sec;
  return (T.vmax * T.vmax - v * v) / (2 * T.a) + T.vmax * (sec - tv);
}

/**
 * Is vehicle `o` in the way of a movement that crosses its path at `at` (a distance along o's own path) and needs
 * `sec` seconds: it could reach the point within that time (plus `margin` metres), or part of it is still on the
 * point (within half the width of `turner`, the vehicle asking, and half a metre).
 */
export function inTheWay(o: Vehicle, at: number, sec: number, margin: number, turner: Vehicle): boolean {
  const d = at - o.x;
  if (d >= 0) return d < reach(o, sec) + margin;
  return o.x - o.len < at + turner.T.w / 2 + 0.5;
}

/**
 * The same for the northbound lane north of US 78, which three streams feed: northbound traffic from its stop line,
 * and the eastbound left and westbound right once they are past theirs. `at` is a distance along the northbound
 * path. A vehicle held by a red signal at its stop line, or by the lowered gates at the bar before the track, is not
 * coming.
 */
export function northboundInTheWay(sim: Sim, o: Vehicle, at: number, sec: number, margin: number): boolean {
  const { S, K } = sim;
  let x: number;
  if (o.path === 'NB') {
    if (S.heads.XN.s === 'R' && o.x <= K.nbLine + 0.3 && !o.from) return false;
    x = o.x;
  } else {
    const tc = sim.TURN[o.path];
    if (!tc || tc.to !== 'NB' || o.x <= tc.stop + 0.3) return false;
    // Where it is on the northbound path, counted back from the join.
    x = tc.at - (tc.end - o.x);
  }
  if (gateOn(sim) && x <= K.nbRR + 0.2) return false;
  const d = at - x;
  return (sim.B.has('KI-75') ? d > -o.len : d >= 0) && d < reach(o, sec) + margin;
}

/**
 * Temple Street under stop control (stages 1 to 3), in addition to templeBlocked: the driver needs the time to react
 * and to drive the turn from rest, and does not start while a northbound vehicle could be at the turn in that time,
 * nor, turning left, while a vehicle turning into Temple Street from southbound Sweetwater is still across the turn.
 */
export function templeInTheWay(sim: Sim, v: Vehicle): boolean {
  const { S, K } = sim;
  const right = v.turn === 'R';
  const turn = right ? K.trEnd - (K.trStop ?? K.tStop) : K.tlEnd - K.tStop;
  const sec = v.T.react + Math.sqrt((2 * (turn + (right ? 0 : v.len))) / v.T.a);
  // The right turn joins the northbound lane (and the driver behind it must not have to brake hard: its time gap is
  // added); the left crosses it abreast of the stop line.
  const at = right ? sim.G.trMergeExisting : K.nbTLine;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o === v) continue;
    if (!right && o.path === 'TW' && o.x - o.len < turn) return true;
    // KI-82: a northbound right into Temple Street leaves NB onto TE before its trailer clears the junction.
    if (sim.B.has('KI-82') && o.path === 'TE' && o.x - o.len < (sim.G.teJunctionEnd ?? 0)) return true;
    if (northboundInTheWay(sim, o, at, sec + (right ? o.T.tau : 0), 4)) return true;
  }
  return false;
}

/**
 * The time a vehicle needs to drive `dist` metres from its present speed, accelerating as hard as its type can: what
 * a turn takes. A combination truck needs more than twice the gap a car does, and the gap rules gave both the same.
 */
export function timeToDrive(v: Vehicle, dist: number): number {
  const T = v.T;
  const u = Math.min(v.v, T.vmax);
  const toTop = (T.vmax * T.vmax - u * u) / (2 * T.a);
  if (dist <= toTop) return (-u + Math.sqrt(u * u + 2 * T.a * dist)) / T.a;
  return (T.vmax - u) / T.a + (dist - toTop) / T.vmax;
}

/**
 * The gap a turning vehicle needs: the driver's gap (K.gapLeft, plus `extra`), or the time its own vehicle takes to
 * drive `dist` metres, whichever is longer. `dist` is how far it has to go to be clear of what it crosses
 * (toClear); without it, or without the vehicle, the driver's gap.
 */
export function gapNeeded(sim: Sim, v: Vehicle | undefined, dist: number | undefined, extra = 0): number {
  const g = sim.K.gapLeft + extra;
  return v && dist !== undefined ? Math.max(g, timeToDrive(v, dist)) : g;
}

/**
 * How far `v` has to drive for its rear to be clear of the point where its turn (the path `turn`, which it is on or
 * about to take) crosses the path `other`: to the crossing, its own length, and the distance at which it is clear. undefined where
 * the geometry does not state the crossing.
 */
export function toClear(sim: Sim, v: Vehicle, turn: string, other: string): number | undefined {
  const c = crossingOf(sim, turn, other);
  if (!c) return undefined;
  const at = c.at;
  let ahead: number;
  if (v.path === turn) ahead = at - v.x;
  else {
    const sw = sim.SWITCH[turn];
    if (!sw || sw.from !== v.path) return undefined;
    // A turn into Temple Street is measured from where it leaves Sweetwater Road; the others along their own lane.
    ahead = turn === 'TE' || turn === 'TW' ? sw.at - v.x + at : at - v.x;
  }
  return Math.max(0, ahead) + v.len + c.clear;
}

/**
 * Is any of vehicle `o` at the point `at` of `path` (within `half` metres either way)? Its body lies on its own path
 * from rear to front and, until its rear has passed the join, on the path it has just left: a turn at US 78, the
 * Temple Street approach it turned out of, or Sweetwater Road as it turns into Temple Street.
 */
export function covers(sim: Sim, o: Vehicle, path: string, at: number, half: number): boolean {
  const K = sim.K;
  const rear = o.x - o.len;
  if (o.path === path) {
    // KI-83: the tail of a northbound right is still on NR. It never travelled
    // along EB0 upstream of the join. Ground occupancy still checks the sweep.
    // KI-84: a trailer that joined a receiving path cannot occupy the
    // section upstream of that join. Its remaining length stays on the turn.
    const incoming = o.from && sim.S.stage === 4 && sim.B.has('KI-84') ? sim.TURN[o.from] : undefined;
    const join =
      incoming?.to === path
        ? incoming.at
        : o.from === 'NR' && path === 'EB0' && sim.B.has('KI-83')
          ? sim.TURN.NR!.at
          : rear;
    return o.x > at - half && Math.max(rear, join) < at + half;
  }
  // The part of it still on the path it left: from the place of its rear to that path's end.
  let back = -1;
  const tc = o.from ? sim.TURN[o.from] : undefined;
  if (tc && o.from === path && tc.to === o.path) {
    if (rear < tc.at) back = tc.end - (tc.at - rear);
  } else if (path === 'TL' && o.path === 'SB' && o.origin === 'TL') {
    if (rear < K.tlMerge) back = K.tlEnd - (K.tlMerge - rear);
  } else if ((o.path === 'TE' || o.path === 'TW') && sim.SWITCH[o.path]!.from === path) {
    // Sweetwater Road is left at the switch point; the rest of the vehicle is behind it there.
    const sw = sim.SWITCH[o.path]!.at;
    return rear < 0 && sw > at - half && sw + rear < at + half;
  }
  return back >= 0 && back < at + half;
}

/** How far ahead a driver looks for a vehicle across the path, metres: beyond the distance a stop from top speed takes. */
const AHEAD = 30;

/**
 * Nobody drives into a vehicle that is across the path. Returns the point where `v` must hold because another
 * vehicle's body is on a crossing of its path ahead (G.crossings), or null. The point is short of the crossing by the
 * distance at which a vehicle on this path is clear of the other (the crossing's own figure: the paths meet at an
 * angle and curve) and 0.3 m; where a vehicle too long to stand there would stand on the track, it is the bar before
 * the track instead. Whatever the signal shows and whoever had the right of way.
 */
export function acrossAhead(sim: Sim, v: Vehicle): number | null {
  const list = sim.G.crossings?.[v.path];
  if (!list) return null;
  const { S, K } = sim;
  if (sim.B.has('KI-60')) return nearestHold(sim, v, list);
  for (let k = 0; k < list.length; k++) {
    const c = list[k];
    // A little short of where it would be clear, so that a vehicle holding here is not itself across the other path.
    const hp = c.at - c.clear - 0.3;
    if (v.x > hp + 0.2) continue;
    if (hp - v.x > AHEAD) break;
    for (let i = 0; i < S.veh.length; i++) {
      const o = S.veh[i];
      if (o === v || !covers(sim, o, c.path, c.otherAt, c.otherClear)) continue;
      if (v.path === 'NB' && hp > K.nbTrkA && hp - v.len < K.nbTrkB && v.x <= K.nbRR + 0.2) return K.nbRR;
      if (v.path === 'SB' && hp > K.trkN && hp - v.len < K.trkS && v.x <= K.rrLine + 0.2) return K.rrLine;
      return hp;
    }
  }
  return null;
}

/**
 * KI-60 (versions that correct it): acrossAhead over every crossing ahead. The crossings are listed by where the paths
 * meet, but a vehicle holds short of each by that crossing's own clearance, so the hold points are not in the same
 * order (up to 1.6 m out on the site geometry), and a long vehicle that would stand on the track holds at the bar
 * before it, well short of the crossing. The legacy loop returned the first occupied crossing of the list and stopped
 * looking at the first crossing more than AHEAD beyond the vehicle, both by the crossing's own hold point; the caller
 * then dropped a point the vehicle could no longer stop for, so a nearer point was missed for a farther one, a farther
 * one the vehicle could still stop for was never looked at, and a combination truck first saw a vehicle across its path
 * beyond the track too late to stop at the bar. Here each occupied crossing gives the point where this vehicle would
 * hold (the bar for one that would stand on the track), the distance ahead is measured to that point, and the nearest
 * point the vehicle can still stop for is returned (the caller's rule: K.brake), else the nearest.
 */
function nearestHold(sim: Sim, v: Vehicle, list: readonly PathCrossing[]): number | null {
  const { S, K } = sim;
  // How far the vehicle needs to stop, by the caller's rule (hold in behavior.ts).
  const reach = (v.v * v.v) / (2 * K.brake) - 0.05;
  let nearest: number | null = null;
  let stoppable: number | null = null;
  for (let k = 0; k < list.length; k++) {
    const c = list[k];
    const hp = c.at - c.clear - 0.3;
    if (v.x > hp + 0.2) continue;
    let at = hp;
    if (v.path === 'NB' && hp > K.nbTrkA && hp - v.len < K.nbTrkB && v.x <= K.nbRR + 0.2) at = K.nbRR;
    if (v.path === 'SB' && hp > K.trkN && hp - v.len < K.trkS && v.x <= K.rrLine + 0.2) at = K.rrLine;
    if (at - v.x > AHEAD) continue;
    const canStop = at - v.x >= reach;
    // Only a point nearer than those already found can change the answer.
    if (!(nearest === null || at < nearest || (canStop && (stoppable === null || at < stoppable)))) continue;
    if (!S.veh.some((o) => o !== v && covers(sim, o, c.path, c.otherAt, c.otherClear))) continue;
    if (nearest === null || at < nearest) nearest = at;
    if (canStop && (stoppable === null || at < stoppable)) stoppable = at;
  }
  return stoppable ?? nearest;
}

/** The crossing of the path `a` with the path `b`, as `a` has it; undefined where the geometry does not state it. */
function crossingOf(sim: Sim, a: string, b: string): PathCrossing | undefined {
  return sim.G.crossings?.[a]?.find((c) => c.path === b);
}

/**
 * Can a vehicle start the left out of Temple Street (stop control, stages 1 to 3) without ending up across the
 * northbound lane? The turn joins the southbound lane 8 m before the bar at the track. A vehicle that can stand at
 * that bar with its rear clear of the northbound lane can; a longer one (a combination truck) only when it will not
 * have to stop there: the southbound signal at US 78 green, no train called, nothing standing or crawling ahead of it
 * as far as the far side of US 78.
 */
export function templeLeftFits(sim: Sim, v: Vehicle): boolean {
  const cross = crossingOf(sim, 'TL', 'NB');
  if (!cross) return true;
  const { S, K } = sim;
  // Where its rear is along the turn when its front is at the bar at the track.
  const rear = K.tlEnd - (K.tlMerge - (K.rrLine - v.len));
  if (rear >= cross.at + cross.clear) return true;
  if (S.pre || S.heads.XS.s !== 'G') return false;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.path === 'SB' && o.x > K.tlMerge - 1 && o.x - o.len < K.boxS && o.v < 2) return false;
  }
  return true;
}

/**
 * A southbound vehicle about to turn left onto eastbound US 78, for a northbound right turn on red into the same
 * lane: one in the turn, or one that could be at the intersection within the gap and is not held at its own signal.
 */
export function southboundLeftComing(sim: Sim): boolean {
  const { S, K } = sim;
  const st4 = S.stage === 4;
  const h = st4 ? S.heads.TS : S.heads.XS;
  const ln = st4 ? K.tLine : K.xLine;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.path !== 'SB' || o.turn !== 'SL') continue;
    // Held at its own signal. At stage 4 that is the southbound head north of Temple Street, which a left out of
    // Temple Street joins the path beyond; at stages 1 to 3 it is the southbound signal at US 78, which holds a left
    // out of Temple Street like any other (KI-56: KI-41 as first made asked for a southbound origin at every stage).
    if (h.s === 'R' && o.x <= ln + 0.3 && (o.origin === 'SB' || (!st4 && sim.B.has('KI-56')))) continue;
    const d = K.boxN - o.x;
    if (d < reach(o, K.gapLeft) + 4) return true;
  }
  return false;
}

/**
 * Where a Sweetwater vehicle has passed every point at which another movement crosses its path inside the US 78
 * intersection: the last of those crossings and the distance at which it is clear of it, along its path. undefined where the
 * geometry states no crossings. The junction outline goes on beyond it (to K.boxS southbound, K.nbBoxEnd northbound);
 * a vehicle standing in that stretch, at the bar before the track for instance, is inside the outline and in nobody's
 * way.
 */
function pastCrossings(sim: Sim, path: 'SB' | 'NB'): number | undefined {
  const list = sim.G.crossings?.[path];
  if (!list) return undefined;
  const end = path === 'SB' ? sim.K.boxS : sim.K.nbBoxEnd;
  let last: PathCrossing | undefined;
  for (const c of list) if (c.at < end && (!last || c.at > last.at)) last = c;
  return last ? Math.min(end, last.at + last.clear) : undefined;
}

/**
 * Sweetwater traffic still in the way of US 78 inside the intersection (KI-41; the legacy `boxBusy`, which reads the
 * whole junction outline): a through vehicle that has not yet passed every crossing of its path, or a vehicle that
 * turned in from US 78 and whose rear is still inside the outline (its rear is on its turn, across the lanes it
 * crossed). US 78's heads wait for this, not for the outline, to be clear.
 */
export function sweetwaterInTheWay(sim: Sim): boolean {
  const { S, K } = sim;
  const sb = pastCrossings(sim, 'SB') ?? K.boxS;
  const nb = pastCrossings(sim, 'NB') ?? sim.G.nbBoxNorth;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    const rear = o.x - o.len;
    if (o.path === 'SB' && o.x > K.boxN && rear < (o.from ? K.boxS : sb)) return true;
    if (o.path === 'NB' && o.x > sim.G.nbBoxStart && rear < (o.from ? sim.G.nbBoxNorth : nb)) return true;
  }
  return false;
}

/**
 * Sweetwater traffic still crossing US 78 (KI-41; the legacy `crossing`, which reads the whole junction outline): a
 * vehicle that entered from Sweetwater Road, is inside the intersection and has not yet passed every crossing of its
 * path.
 */
export function stillCrossing(sim: Sim, sbOnly: boolean): boolean {
  const { S } = sim;
  const sb = pastCrossings(sim, 'SB') ?? Infinity;
  const nb = pastCrossings(sim, 'NB') ?? Infinity;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.from || !inBox(sim, o)) continue;
    if (o.path === 'SB' && o.x - o.len < sb) return true;
    if (!sbOnly && o.path === 'NB' && o.x - o.len < nb) return true;
  }
  return false;
}
