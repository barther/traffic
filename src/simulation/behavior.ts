// Driver behaviour: how each vehicle responds to the signals, to other traffic and to the room ahead (legacy sigStop,
// hold, safeV, fullStop, nrOK, rtorOK, rtorTemple, templeBlocked, stopHold, courtesy, limitFor). Vehicles read the
// authoritative head states and the movement permissions in signals/permissions.ts; they never read what a display
// shows.
import timing from '../../data/timing/path-a.json' with { type: 'json' };
import lefts from '../../data/traffic/sweetwater-lefts.json' with { type: 'json' };
import { dual, leftFile } from './path-a.ts';
import { articulated } from './bodies.ts';
import { gateOn } from '../signals/crossing.ts';
import { highwayHead, arrowProtected, permissiveOnThroughGreen, turnLocked } from '../signals/permissions.ts';
import {
  acrossAhead,
  leftMustWait,
  nbNearTemple,
  nbOncoming,
  oppBusy,
  sbOncoming,
  southboundLeftComing,
  stillCrossing,
  templeInTheWay,
  templeLeftFits,
  waitingPlace,
} from './conflicts.ts';
import { entersAtTrack, groundLeader, junctionOf, overTrack } from './ground.ts';
import { giveUp } from './movements.ts';
import { crossing, exitRoom, occ, oppInBox, southboundLeftTurning, turningLeft } from './occupancy.ts';
import { leaderOf, nearest, trMergeU } from './routing.ts';
import { log } from './state.ts';
import type { Head, Leader, LeaderStub, Sim, TurnDef, Vehicle, VehicleType } from './types.ts';

/**
 * Sweetwater traffic crossing US 78. KI-41 (versions that correct it): only for as long as it is still in the way,
 * short of the last crossing of its path, not for as long as any of it is inside the junction outline.
 */
function inBoxStill(sim: Sim, sbOnly: boolean): boolean {
  return sim.B.has('KI-41') ? stillCrossing(sim, sbOnly) : crossing(sim, sbOnly);
}

/**
 * Must the vehicle stop for this head at this line? Red: yes. Yellow: decided once per yellow interval, by whether
 * the vehicle can still stop comfortably (3 m/s² equivalent). Green or flashing yellow arrow: no.
 */
export function sigStop(h: Head, line: number, v: Vehicle): boolean {
  if (h.s === 'R') return true;
  if (h.s === 'Y') {
    const k = line + ':' + h.since;
    if (v.yk !== k) {
      v.yk = k;
      v.ys = line - v.x >= (v.v * v.v) / 6 - 0.05;
    }
    return v.ys as boolean;
  }
  return false;
}

/** The vehicle can still stop short of this line. */
export function hold(sim: Sim, v: Vehicle, line: number): boolean {
  return line - v.x >= (v.v * v.v) / (2 * sim.K.brake) - 0.05;
}

/** Free acceleration for one time step, shared with the yellow clearance estimate. */
export function acceleratedSpeed(T: VehicleType, speed: number, moving: number, dt: number): number {
  const r = speed / T.vmax;
  return Math.min(speed + T.a * (1 - 0.5 * r * r) * (moving < 0.6 ? 0.5 + moving / 1.2 : 1) * dt, T.vmax);
}

/** Can a moving vehicle reach the far side of the stop-line tolerance before red, even on an empty road? */
function reachesBar(sim: Sim, v: Vehicle): boolean {
  const { S, K } = sim;
  let x = v.x;
  let speed = v.v;
  for (let elapsed = 0; elapsed < K.yellow - (S.t - S.heads.XS.since); elapsed += K.dt) {
    speed = acceleratedSpeed(v.T, speed, v.mt + elapsed + K.dt, K.dt);
    x += speed * K.dt;
    if (x > K.xLine + 0.2) return true;
  }
  return false;
}

/** Speed that still lets this driver stop behind the vehicle ahead if it brakes hard, keeping a time gap while both are moving. */
export function safeV(sim: Sim, d: number, lv: number, T: VehicleType): number {
  if (d <= 0) return 0;
  const K = sim.K;
  const b = K.follow;
  const bt = b * T.tau * Math.min(1, lv / 2.5);
  return -bt + Math.sqrt(bt * bt + 2 * b * d + (lv * lv * b) / K.brake);
}

/** Has the vehicle been stopped at the line for a full second (right turn on red)? */
export function fullStop(sim: Sim, v: Vehicle, line: number): boolean {
  if (v.v < 0.05 && line - v.x < 0.8) v.rtT = (v.rtT || 0) + sim.K.dt;
  return (v.rtT || 0) >= 1;
}

/**
 * Northbound right on red: after a full stop, with no eastbound vehicle near enough to matter and no southbound left
 * already turning into the same lane.
 */
export function nrOK(sim: Sim, v: Vehicle): boolean {
  const S = sim.S;
  const K = sim.K;
  if (!fullStop(sim, v, K.nbLine)) return false;
  // KI-41 (versions that correct it): a southbound left about to turn into the same lane.
  if (sim.B.has('KI-41') && southboundLeftComing(sim)) return false;
  const H = S.heads;
  let i: number;
  let o: Vehicle;
  let d: number;
  for (i = 0; i < S.veh.length; i++) {
    o = S.veh[i];
    if (o.path === 'SL') return false;
    // KI-96. The separate left arrow can release a southbound left
    // well upstream of the US 78 gap check. Both turns need the same
    // receiving lane. A large right also sweeps the adjacent left.
    if (dual(sim) && sim.B.has('KI-96') && hold(sim, v, K.nbLine)) {
      if (o.path === 'SB' && o.turn === 'SL' && (o.x > K.tLine + 0.3 || (H.TSL && H.TSL.s !== 'R' && o.x >= K.aN)))
        return false;
      if (
        v.len >= sim.TYPES.su.len &&
        H.NLA.s !== 'R' &&
        o.path === 'NL' &&
        o.x >= sim.G.nlLoop[0] &&
        o.x - o.len <= sim.TURN.NL!.stop
      )
        return false;
    }
    // KI-73: a westbound articulated left sweeps into the northbound right.
    // KI-87: a large northbound right also sweeps into an ordinary westbound left.
    // Yield at the red before either front enters, including driver reaction time.
    if (
      o.path === 'WL' &&
      sim.B.has('KI-73') &&
      (articulated(o.type) || (dual(sim) && sim.B.has('KI-87') && v.len >= sim.TYPES.su.len)) &&
      (o.x > sim.TURN.WL!.stop + 0.3 ||
        (o.x >= sim.G.wlLoop[0] &&
          (H.ML.s === 'G' ||
            (permissiveOnThroughGreen(sim, sim.TURN.WL!) && !turnLocked(sim, sim.TURN.WL!) && !oppBusy(sim, o)))))
    )
      return false;
    if (o.path === 'EB0' && o.x < sim.G.ebRightOnRedReach) {
      d = K.xEB - o.x;
      if (o.x > K.xEB + 0.3) return false;
      if (H.M.s !== 'R' && ((o.v > 1 && d < o.v * 5 + 6) || (o.v <= 1 && d < 8 && H.M.s === 'G'))) return false;
    }
  }
  return true;
}

/** US 78 right turn on red, after a full stop and a gap. */
export function rtorOK(sim: Sim, v: Vehicle, tc: TurnDef): boolean {
  const S = sim.S;
  const K = sim.K;
  const H = S.heads;
  let i: number;
  let o: Vehicle;
  let d: number;
  if (H[tc.head].s !== 'R' || !fullStop(sim, v, tc.stop)) return false;
  if (v.path === 'WR' && S.stage === 4) return false; // no turn on red into the clear zone
  // Unified signal: no right turn on red from eastbound US 78 onto southbound Sweetwater while the Sweetwater or
  // Temple phase is running, while the zone is being cleared after one, or during a train. That lane is the only way
  // out of the zone. Added after the timing search found a combination truck turning on red in front of a platoon
  // that had already been released through the zone (K.ntor=false restores the old rule).
  if (
    v.path === 'ER' &&
    S.stage === 4 &&
    K.ntor !== false &&
    (S.pre || S.st4 === 'SW' || S.st4 === 'TEMPLE' || S.st4 === 'CLR')
  )
    return false;
  for (i = 0; i < S.veh.length; i++) {
    o = S.veh[i];
    if (v.path === 'ER') {
      if (o.path === 'SB' && o.x - o.len < tc.at + 2) {
        d = K.boxS - o.x;
        if (
          o.x > K.xLine + 0.3 ||
          (o.v > 1 && d < o.v * 6 + 6) ||
          (H.XS.s === 'G' && d < 45) ||
          (H.TS.s === 'G' && d < 60)
        )
          return false;
      }
      if (o.path === 'WL' && (o.x > sim.G.wlPastStop || (H.ML.s !== 'R' && o.x > sim.G.wlApproach))) return false;
    } else {
      if (o.path === 'NB' && o.x - o.len < tc.at + 2) {
        d = tc.at - o.x;
        if (o.x > K.nbLine + 0.3 || (o.v > 1 && d < o.v * 6 + 6) || (H.XN.s === 'G' && d < 40)) return false;
      }
      if (o.path === 'NL' && o.x > sim.TURN.NL!.stop + 0.3) return false;
      if (o.path === 'EL' && (o.x > sim.G.elPastStop || (H.ML.s !== 'R' && o.x > sim.G.elApproach))) return false;
    }
  }
  return true;
}

/** Temple right on red under the unified signal: never, unless K.ntor is explicitly false (see rtorOK). */
export function rtorTemple(sim: Sim, v: Vehicle): boolean {
  const S = sim.S;
  const K = sim.K;
  if (K.ntor !== false) return false;
  if (S.heads.TR.s !== 'R' || !fullStop(sim, v, K.trStop ?? K.tStop)) return false;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.path === 'NB' && o.x > K.nbTrkA - 3 && o.x - (sim.B.has('KI-75') ? o.len : 0) < trMergeU(sim) + 2)
      return false;
    if (o.path === 'NB' && o.v > 4 && o.x > K.nbBoxEnd - 6 && o.x <= K.nbTrkA - 3) return false;
    if (o.path === 'TR' && o !== v && o.x > (K.trStop ?? K.tStop) + 0.05) return false;
    if (o.path === 'TL' && o.x > K.tStop + 0.05) return false;
  }
  return true;
}

/** Temple Street under stop control (before the unified signal): is the movement blocked? */
export function templeBlocked(sim: Sim, v: Vehicle, ignoreQueue: boolean): boolean {
  const S = sim.S;
  const K = sim.K;
  // KI-41 (versions that correct it): traffic that could be at the turn before the driver is through it.
  if (sim.B.has('KI-41') && templeInTheWay(sim, v)) return true;
  // A left crosses northbound traffic at the bar. Only a right uses the downstream merge.
  const clearAt = sim.B.has('KI-75') && v.turn !== 'R' ? K.nbTLine : trMergeU(sim);
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (o.path === 'NB' && o.x > K.nbTrkA - 3 && o.x - (sim.B.has('KI-75') ? o.len : 0) < clearAt + 2) return true;
    if (o.path === 'NB' && o.v > 4 && o.x > K.nbBoxEnd - 6 && o.x <= K.nbTrkA - 3) return true;
    if ((o.path === 'TR' || (o.path === 'TL' && o.x > K.tStop + 0.05)) && o !== v) return true;
    if (v.turn !== 'R' && o.path === 'SB') {
      if (o.x > sim.G.templeConflictSB && o.x - o.len < K.tlMerge + 1.5) return true;
      if (o.v > 0.5 && o.x > (ignoreQueue ? sim.G.templeQueueSB : K.tlMerge - 18) && o.x < K.tlMerge + 1.5) return true;
    }
  }
  if (v.turn !== 'R') {
    const sb = nearest(sim, 'SB', K.tlMerge - 1);
    if (sb && !(sb.x - sb.len - v.T.gap - v.T.len >= K.tlMerge + 1 || sb.v > 3)) return true;
  }
  return false;
}

/** Temple Street stop sign: stop for a full second, then wait for a gap. A left turn gives up after a minute. */
export function stopHold(sim: Sim, v: Vehicle): boolean {
  const K = sim.K;
  if (!v.stopDone) {
    if (v.v < 0.05 && K.tStop - v.x < 0.8) {
      v.stopT = (v.stopT || 0) + K.dt;
      if (v.stopT >= 1) v.stopDone = true;
    }
    return true;
  }
  v.headT = (v.headT || 0) + K.dt;
  if (v.turn === 'L' && v.headT >= 60) {
    v.turn = 'R';
    log(
      sim,
      'A Temple Street driver gave up on the left turn after a minute at the stop sign and turned right.',
      'warn',
    );
  }
  return templeBlocked(sim, v, false);
}

/** A queued southbound driver waves in a Temple left turn that has waited 20 s, but only when the turn can actually be made. */
export function courtesy(sim: Sim): boolean {
  const S = sim.S;
  const K = sim.K;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (
      o.path === 'TL' &&
      o.turn !== 'R' &&
      o.stopDone &&
      o.stopped >= 20 &&
      o.x <= K.tStop + 0.05 &&
      K.tStop - o.x < 1
    )
      return !templeBlocked(sim, o, true);
  }
  return false;
}

/**
 * How far ahead a vehicle has to know the ground is free (KI-37): for the rules that ask for room beyond a place
 * before entering it (beyond Temple Street, beyond the track), and, near the stop line of a junction, as far as the
 * vehicle has to go to have left the junction. Zero away from those places.
 */
function groundReach(sim: Sim, v: Vehicle, j: { line: number; clear: number } | null): number {
  const K = sim.K;
  const NEAR = 15;
  const own = v.T.len + v.T.gap + 1;
  const to = (line: number, beyond: number): number =>
    v.x <= line + 0.2 && line - v.x < NEAR ? beyond + own - v.x : 0;
  let reach = j && v.x <= j.line + 0.2 && j.line - v.x < NEAR ? Math.min(90, j.clear + own - v.x) : 0;
  if (v.path === 'SB') {
    reach = Math.max(
      reach,
      sim.S.stage < 4 ? to(sim.G.twReach, sim.G.keepClearTemple) : 0,
      to(K.rrLine, K.trkS),
      to(K.xLine, K.boxS),
    );
    // KI-102: past the railroad stop line it still looks through the junction from the bar.
    if (j && entersAtTrack(sim, v)) reach = Math.max(reach, Math.min(90, to(K.xLine, j.clear)));
  } else if (v.path === 'NB') reach = Math.max(reach, to(K.nbRR, K.nbTrkB));
  // KI-101: from where it waits inside the intersection a left looks through the rest of the junction, as at the bar.
  else if (j && v.waiting) reach = Math.max(reach, Math.min(90, j.clear + own - v.x));
  return reach;
}

/**
 * KI-101. A left from Sweetwater Road at the existing signal turns in a gap in the traffic coming the other way: the
 * southbound one never has an arrow, the northbound one only at the start of its green. The driver used to wait for
 * that gap behind the bar, so in a steady stream none turned at all, and the southbound one held the only southbound
 * lane for as long. Here the first driver in line pulls into the intersection on the green and waits there, short of
 * the oncoming lane, for a gap or for the oncoming traffic to stop when its green ends. The cross street's green waits
 * for it to clear, as for any turning vehicle. One driver at a time in each direction (two in a cycle is common in the
 * field), only with room in the lane turned into, and never where its rear would stand on the track. Never a
 * tractor-trailer: southbound its trailer would stand on the track, and northbound its way out passes over the front
 * of the eastbound left bay, where a truck that pulls up meanwhile would have to leave before it could. A long
 * southbound vehicle already over the track when the green ends does the same rather than stop on it (KI-80).
 */
function pullsIn(sim: Sim, v: Vehicle, left: 'SL' | 'NL'): boolean {
  const { S, K } = sim;
  if (!sim.B.has('KI-101') || S.stage === 4) return false;
  const at = waitingPlace(sim, left);
  if (at === undefined) return false;
  const south = left === 'SL';
  const head = south ? S.heads.XS : S.heads.XN;
  if (head.s !== 'G' && !(south && head.s === 'Y' && overTrack(sim, v) && v.x > K.rrLine + 0.2)) return false;
  if (articulated(v.type) || (south && at - v.len < K.trkS + 0.3)) return false;
  const bar = sim.TURN[left]!.stop;
  if (S.veh.some((o) => o !== v && o.path === left && o.x > bar + 0.3 && o.x - o.len < at)) return false;
  return exitRoom(sim, v, sim.TURN[left]!.lane);
}

/**
 * KI-102: where a southbound vehicle that is not free to go through US 78 is kept once it has left the railroad stop
 * line: one too long to stand beyond the track, short of the rails for as long as it can still stop there; any other,
 * at the bar.
 */
function keptAt(sim: Sim, v: Vehicle): number {
  const { K } = sim;
  const short = K.trkN - 0.3;
  return entersAtTrack(sim, v) && v.x > K.rrLine + 0.2 && hold(sim, v, short) ? short : K.xLine;
}

/**
 * KI-102: may a southbound vehicle too long to stand beyond the track leave the railroad stop line, for the traffic ahead
 * of it (`rear` and `speed` of the vehicle ahead)? It cannot stop at the bar without standing on the track, so it asks
 * here what every driver asks there: is there room to leave US 78, or a vehicle ahead that moves on. A driver who is
 * not cautious no longer follows a slow vehicle over the track with a vehicle this long.
 */
function roomBeyond(sim: Sim, v: Vehicle, lane: string, rear: number, speed: number): boolean {
  if (!entersAtTrack(sim, v)) return true;
  const to = lane === 'S' ? sim.K.boxS : sim.K.trkS;
  return exitRoom(sim, v, lane) && (rear - v.T.gap - v.T.len >= to || speed > 3);
}

/**
 * KI-104: a southbound vehicle turning left at the existing signal whose rear would stand on the track where it waits
 * inside the intersection (KI-101): a tractor-trailer. It can wait for its gap only before the track, and in a peak
 * hour one may never come during its green. Its driver gives up the left after a while first in line there with the
 * crossing open and goes straight ahead, as a Temple Street driver gives up the left at the stop sign (stopHold). The
 * account of movements counts it as diverted.
 */
function givesUpLeft(sim: Sim, v: Vehicle, rear: number, speed: number): void {
  const { K } = sim;
  if (!sim.B.has('KI-104') || v.turn !== 'SL' || !entersAtTrack(sim, v)) return;
  if (v.v >= 0.05 || v.x < K.rrLine - 0.8 || v.x > K.trkN || gateOn(sim)) return;
  const at = waitingPlace(sim, 'SL');
  if (at === undefined || at - v.len >= K.trkS + 0.3) return;
  // Pause the clock while another vehicle has the bar, the exit is full or the truck itself has stalled.
  // Use the lane leader before groundLeader adds cross traffic: waiting for oncoming traffic counts.
  if (v.stall && sim.S.t < v.stall.until && Math.abs(v.x - v.stall.x) <= 0.2) return;
  if (rear <= K.xLine + 0.3 || oneInside(sim, v, 'SL') || !roomBeyond(sim, v, 'E', rear, speed)) return;
  v.leftT = (v.leftT || 0) + K.dt;
  if (v.leftT < lefts.giveUp.value) return;
  v.turn = '';
  giveUp(sim, v, 'SB');
  log(
    sim,
    'A tractor-trailer driver found no gap to turn left, gave up before the tracks and went straight ahead.',
    'warn',
  );
}

/**
 * KI-101: another left from the same approach waits inside the intersection. The next one stays at the bar until it has
 * left, also when there is a gap for a moment: the first may not be under way when that gap closes, and the second
 * would then stand behind it.
 */
const oneInside = (sim: Sim, v: Vehicle, left: 'SL' | 'NL'): boolean =>
  sim.S.veh.some((o) => o !== v && !!o.waiting && o.path === left && o.x > sim.TURN[left]!.stop + 0.3);

/** KI-101: notes whether a left goes into the intersection to wait, and where, while it can still stop at the bar. */
function goesIn(sim: Sim, v: Vehicle, left: 'SL' | 'NL', yes: boolean): void {
  if (!hold(sim, v, sim.TURN[left]!.stop)) return;
  v.waiting = yes;
  v.waitAt = yes ? waitingPlace(sim, left) : undefined;
}

// KI-93. Opposing heavy vehicles can block one another on the curved
// outer end of Temple. Yield before either truck enters the narrow part.
// A truck already inside must clear first. Keep all normal body checks.
// KI-100: at every stage. The bend is the same road in both layouts.
function templeBend(sim: Sim, v: Vehicle) {
  const bend = timing.templeBend;
  const heavyPair = (o: Vehicle) => o.len >= sim.TYPES.su.len && (articulated(v.type) || articulated(o.type));
  if (v.path === 'TL' && v.x <= bend.inbound) {
    if (
      sim.S.veh.some(
        (o) => (o.path === 'TE' || o.path === 'TW') && heavyPair(o) && o.x >= sim.G.pathEnd[o.path] - bend.approach,
      )
    )
      return bend.inbound;
  } else if (v.path === 'TE' || v.path === 'TW') {
    const line = sim.G.pathEnd[v.path] - bend.outbound;
    if (
      v.x <= line &&
      sim.S.veh.some((o) => o.path === 'TL' && heavyPair(o) && o.x > bend.inbound && o.x - o.len < bend.inboundClear)
    )
      return line;
  }
  return undefined;
}

/**
 * Returns the nearest fixed point the vehicle must not pass. The vehicle ahead is reported separately (v._ld, v._lv,
 * v._L) so that car-following can take its speed into account.
 */
export function limitFor(sim: Sim, v: Vehicle): number {
  const S = sim.S;
  const K = sim.K;
  const TURN = sim.TURN;
  const T = v.T;
  const H = S.heads;
  let L: Leader | null = leaderOf(sim, v);
  let lr = L ? L.x - L.len : 1e9;
  let lv = L ? L.v : 99;
  if (v.path === 'SB') givesUpLeft(sim, v, lr, lv);
  let lim = 1e9;
  let canStop: boolean;
  let room: boolean;
  const st4 = S.stage === 4;
  // KI-37: the first vehicle of another path whose body, or whose stopping distance, lies in this one's way on the
  // ground is a vehicle ahead like any other, for car following and for every rule below that asks for room ahead.
  let entry: { line: number; clear: number } | null = null;
  let ground: LeaderStub | null = null;
  let ahead: Leader | null = null;
  // KI-37: whether the vehicle waits this step to give way to traffic with priority (set below where it does). A
  // vehicle waiting to give way does not hold its way through the junction against that traffic (ground.ts).
  const marking = sim.B.has('KI-37');
  if (marking) v.yielding = false;
  if (v.kept) v.kept = false;
  if (sim.B.has('KI-37') && sim.G.ground) {
    // Standing behind a vehicle that is kept at its stop line (below) is being kept there too.
    if (L && 'id' in L && L._held !== undefined && S.t - L._held < 0.3 && L.v < 0.05 && v.v < 0.05) v._held = S.t;
    entry = junctionOf(sim, v);
    // KI-82: a semi waiting at the Temple turn point can block the very bus
    // it needs to let out. Check the entire sweep one following gap before
    // the signal line. Keep the real entry for commitment and late arrivals.
    if (entry && v.path === 'SB' && v.turn === 'TW' && articulated(v.type) && sim.B.has('KI-82')) {
      const wait = K.tLine - T.gap;
      if (v.x <= wait && hold(sim, v, wait)) entry.line = wait;
    }
    ground = groundLeader(sim, v, groundReach(sim, v, entry));
    ahead = L;
    if (ground && ground.x < lr) {
      L = ground;
      lr = ground.x;
      lv = ground.v;
    }
  }
  if (v.path === 'SB' && S.flags.blocked && v.x <= K.blockAt && lr > K.blockAt) {
    lr = K.blockAt;
    lv = 0;
    L = null;
  }
  v._ld = lr < 1e9 ? lr - T.gap : 1e9;
  v._lv = lr < 1e9 && lv < 99 ? lv : 0;
  v._L = L;
  const cap = (x: number): void => {
    if (x < lim) lim = x;
  };
  const follow = (x: number, o: Leader | null): void => {
    if (x < (v._ld as number)) {
      v._ld = x;
      v._lv = o ? o.v : 0;
      v._L = o;
    }
  };
  if (
    (st4 || sim.B.has('KI-100')) &&
    sim.B.has('KI-93') &&
    v.len >= sim.TYPES.su.len &&
    (v.path === 'TL' || v.path === 'TE' || v.path === 'TW')
  ) {
    const line = templeBend(sim, v);
    if (line !== undefined) cap(line);
  }
  if (v.stall && S.t < v.stall.until && v.x <= v.stall.x + 0.2) cap(v.stall.x);
  const ex = sim.SWITCH[v.turn];
  const longV = overTrack(sim, v); // longV: too long for the storage between the tracks and US 78
  // KI-36: the northbound left leaves the through path where its lane opens, which is not a turn to slow for.
  if (ex && ex.from === v.path && (v.path === 'SB' || v.path === 'NB') && v.x <= ex.at && v.turn !== 'NL')
    cap(ex.at + 3.2); // slow to turning speed
  if (v.path === 'SB') {
    const xl = v.turn === 'SR' ? 'W' : v.turn === 'SL' ? 'E' : 'S';
    if (
      st4 &&
      v.x <= K.tLine + 0.2 &&
      (sigStop(dual(sim) && leftFile(v.turn) ? H.TSL! : H.TS, K.tLine, v) ||
        (hold(sim, v, K.tLine) && v.turn !== 'TW' && !exitRoom(sim, v, xl)))
    )
      cap(K.tLine);
    // Left into Temple yields to northbound traffic. Normally the driver pulls forward to the turn and waits there,
    // which under the unified signal is inside the zone. With K.twHold the driver waits for the gap behind the stop
    // line instead. Starting from rest 12 ft further back takes about 3 s longer, so the gap needed is 7.5 s in place
    // of 4.5 s.
    if (!dual(sim) && v.turn === 'TW' && v.x <= sim.G.twTurnPoint) {
      if (st4 && K.twHold && v.x <= K.tLine + 0.2) {
        if (nbNearTemple(sim, 3, v) && hold(sim, v, K.tLine)) {
          cap(K.tLine);
          if (marking) v.yielding = true;
        }
      } else if (nbNearTemple(sim, 0, v) && hold(sim, v, sim.G.twWaitPoint)) {
        cap(sim.G.twWaitPoint);
        if (marking) v.yielding = true;
      }
    }
    // KI-42 (versions that correct it): a driver who leaves the mouth of Temple Street clear stops at the bar painted
    // north of it (K.tLine, the north end of the boxed lane), not at the point where a left into Temple Street begins,
    // which is past that bar. A driver turning left there still pulls up to the turn, and one already past the bar
    // stops where the rule always stopped it.
    // KI-57 (versions that correct it): a driver who can no longer stop at the bar stops where the rule stopped
    // drivers before KI-42, if it still can, rather than at neither.
    const atBar =
      sim.B.has('KI-42') &&
      !st4 &&
      v.turn !== 'TW' &&
      v.x <= K.tLine + 0.2 &&
      (!sim.B.has('KI-57') || hold(sim, v, K.tLine + (sim.B.has('KI-76') ? 0 : 0.2)));
    const kc = atBar ? K.tLine : sim.G.twWaitPoint;
    if (
      !st4 &&
      v.x <= (atBar ? K.tLine + 0.2 : sim.G.twReach) &&
      ((lr - T.gap - T.len < sim.G.keepClearTemple && !(lv > 2)) ||
        turningLeft(sim) ||
        ((v.v < 2 || (H.XS.s !== 'G' && kc - v.x >= (v.v * v.v) / 9)) && courtesy(sim))) &&
      hold(sim, v, kc)
    )
      cap(kc);
    if (!dual(sim) && v.x <= K.rrLine + 0.2) {
      let stop = false;
      canStop = K.rrLine - v.x >= (v.v * v.v) / 13 - 0.05;
      room = lr - T.gap - T.len >= K.trkS;
      if (v.mustStop) stop = true;
      else if (
        canStop &&
        longV &&
        !st4 &&
        (H.XS.s !== 'G' || (v.turn === 'SL' && (nbOncoming(sim) || oneInside(sim, v, 'SL')) && !pullsIn(sim, v, 'SL')))
      )
        stop = true; // a truck that cannot fit past the tracks does not cross on red
      else if (canStop) {
        if (gateOn(sim) || !roomBeyond(sim, v, xl, lr, lv)) stop = true;
        // KI-78. Count only travel to rest under immediate hard braking by a real
        // leader. A ground conflict, red, closed gate or mandatory stop never qualifies.
        else if (
          sim.B.has('KI-78') &&
          (st4 && sim.B.has('KI-79') ? H.TS.s === 'G' && H.M.s === 'R' : H.XS.s === 'G') &&
          v.cautious &&
          !room &&
          L &&
          'id' in L &&
          L.path === 'SB' &&
          lv > 0.5 &&
          lr + (lv * lv) / (2 * K.brake) - T.gap - T.len >= K.trkS &&
          exitRoom(sim, v, xl)
        )
          stop = false;
        else if (st4) stop = !exitRoom(sim, v, xl) || (!room && !(lv > (v.cautious ? 4 : 0.5)));
        else if (H.XS.s === 'G') stop = room ? false : v.cautious ? true : !(lv > 0.5);
        else if (v.cautious) stop = true;
        else {
          if (!v.crept && room && v.stopped >= K.creep) {
            v.crept = true;
            log(sim, 'A waiting driver gave up and pulled across the tracks to reach the loops.', 'warn');
          }
          stop = !v.crept;
        }
      }
      if (stop) cap(K.rrLine);
    }
    if (!dual(sim) && v.x <= K.xLine + 0.2) {
      room = st4 ? exitRoom(sim, v, xl) : xl !== 'S' || lr - T.gap - T.len >= K.boxS || lv > 3;
      const gap = v.turn === 'SL' && (nbOncoming(sim) || oneInside(sim, v, 'SL')) && hold(sim, v, K.xLine);
      // KI-102: one kept before the track holds no way through US 78 either (below), but still its way out of Temple.
      if (gap && marking && !entersAtTrack(sim, v)) v.yielding = true;
      // KI-101: the first one goes in to wait for it.
      const inside = gap && pullsIn(sim, v, 'SL');
      const yl = gap && !inside; // a southbound left waits here for a gap in northbound traffic
      // KI-80: stopping at the inner bar would leave the rear on the tracks. Only a
      // moving vehicle already committed beyond the railroad stop may continue on yellow.
      let clearTracks = false;
      if (!st4 && longV && H.XS.s !== 'G' && sim.B.has('KI-80') && v.x > K.rrLine + 0.2) {
        clearTracks =
          H.XS.s === 'Y' &&
          H.M.s === 'R' &&
          v.v > 0.05 &&
          !v.mustStop &&
          !gateOn(sim) &&
          room &&
          !yl &&
          exitRoom(sim, v, xl);
        // A late start can still leave room to stop short of the rails. Keep that
        // stop through red instead of accelerating to a bar the vehicle cannot reach.
        const beforeTracks = K.trkN - 0.3;
        if (v.x <= beforeTracks && hold(sim, v, beforeTracks) && (!clearTracks || !reachesBar(sim, v))) {
          cap(beforeTracks);
          clearTracks = false;
        }
      }
      const signalStop = st4 ? H.M.s !== 'R' : !clearTracks && sigStop(H.XS, K.xLine, v);
      // KI-102: on its way from the railroad stop line, it holds its way through only while it is free to take it.
      if (
        (signalStop || !room || gap || (L && 'id' in L && L.path === 'SB' && L.x - L.len < K.xLine)) &&
        entersAtTrack(sim, v)
      )
        v.kept = true;
      if (signalStop || yl || (!room && (!st4 || !longV))) cap(keptAt(sim, v));
      if (sim.B.has('KI-101')) goesIn(sim, v, 'SL', inside && !signalStop);
    }
  } else if (v.path === 'NB') {
    // KI-36: heading for the left-turn lane, line up behind the last vehicle in it, as on US 78.
    if (v.turn === 'NL' && ex && ex.from === 'NB' && v.x < ex.at) {
      const bt = nearest(sim, 'NL', v.x);
      if (bt) follow(bt.x - bt.len - T.gap, bt);
    }
    if (v.x <= K.nbLine + 0.2) {
      let rd = sigStop(H.XN, K.nbLine, v);
      if (rd && v.turn === 'NR' && nrOK(sim, v)) rd = false;
      if (
        rd ||
        (hold(sim, v, K.nbLine) && (!exitRoom(sim, v, v.turn === 'NR' ? 'E' : 'N') || southboundLeftTurning(sim)))
      )
        cap(K.nbLine);
    }
    if (!dual(sim) && v.x <= K.nbRR + 0.2) {
      canStop = K.nbRR - v.x >= (v.v * v.v) / 13 - 0.05;
      room = lr - T.gap - T.len >= K.nbTrkB || lv > 2;
      if (canStop && (gateOn(sim) || !room)) cap(K.nbRR);
    }
  } else if (v.path === 'TL') {
    const sb = nearest(sim, 'SB', K.tlMerge - 1);
    const off = K.tlEnd - K.tlMerge;
    const sr = sb ? sb.x - sb.len : 1e9;
    const rt = !st4 && v.turn === 'R';
    // KI-36, unified signal: heading for the proposed right-turn lane, line up behind the last vehicle in it.
    if (st4 && v.turn === 'R' && sim.SWITCH.TR && v.x < sim.SWITCH.TR.at) {
      const bt = nearest(sim, 'TR', v.x);
      if (bt) follow(bt.x - bt.len - T.gap, bt);
    }
    if (sb && !rt) follow(sr - T.gap + off, sb);
    if (v.x <= K.tStop + 0.2) {
      room = rt || !sb || sr - T.gap - T.len >= K.tlMerge + 1 || sb.v > 3;
      // KI-87. Give an adjacent large right room to start before entering
      // Temple together. An articulated left keeps priority under KI-86.
      if (
        dual(sim) &&
        sim.B.has('KI-87') &&
        !articulated(v.type) &&
        H.TR.s === 'G' &&
        hold(sim, v, K.tStop) &&
        S.veh.some(
          (o) =>
            o.path === 'TR' &&
            o.len >= sim.TYPES.su.len &&
            o.x >= (K.trStop ?? K.tStop) - 0.05 &&
            o.x - o.len <= (K.trStop ?? K.tStop),
        )
      ) {
        room = false;
        v.yielding = true;
      }
      // KI-41 (versions that correct it): under stop control, a vehicle too long to stand between the northbound lane
      // and the bar at the track starts the left only when it will not have to stop at that bar.
      if (room && !rt && !st4 && sim.B.has('KI-41') && !templeLeftFits(sim, v)) room = false;
      if (
        (st4 ? sigStop(H.TL, K.tStop, v) || (hold(sim, v, K.tStop) && !exitRoom(sim, v, 'S')) : stopHold(sim, v)) ||
        !room
      )
        cap(K.tStop);
    }
  } else if (v.path === 'TR') {
    const tm = trMergeU(sim);
    const nb = nearest(sim, 'NB', tm - 1);
    const off2 = K.trEnd - tm;
    if (nb) follow(nb.x - nb.len - T.gap + off2, nb);
    const bar = K.trStop ?? K.tStop;
    // KI-86. A Temple right can reach the corner beside a semi that is
    // only just leaving the adjacent bar. Its trailer sweeps the right
    // turn before the ground look-ahead sees a committed left. Yield at
    // the common bar while the combination is within one length of it.
    if (
      st4 &&
      sim.B.has('KI-86') &&
      H.TR.s === 'G' &&
      v.x <= bar &&
      hold(sim, v, bar) &&
      S.veh.some(
        (o) => o.path === 'TL' && articulated(o.type) && o.x >= K.tStop - o.len && o.x >= v.x - (bar - K.tStop),
      )
    ) {
      v.yielding = true;
      cap(bar);
    }
    if (st4 && v.x <= bar + 0.2 && sigStop(H.TR, bar, v) && !rtorTemple(sim, v)) cap(bar);
  } else if (v.path === 'TE' || v.path === 'TW') {
    // leaving along Temple Street: nothing to obey but the vehicle ahead
  } else if (TURN[v.path]) {
    const tc = TURN[v.path]!;
    let tl = nearest(sim, tc.to, tc.at - 1.5);
    let tr2 = tl ? tl.x - tl.len : 1e9;
    if (tc.to === 'SB' && S.flags.blocked && tr2 > K.blockAt) {
      tr2 = K.blockAt;
      tl = null;
    }
    if (tr2 < 1e9) follow(tr2 - T.gap + tc.end - tc.at, tl);
    if (v.x <= tc.stop) cap(tc.stop + 3.2); // slow to turning speed on the approach
    if (v.x <= tc.stop + 0.2) {
      room = exitRoom(sim, v, tc.lane);
      // A green arrow is protected only while it is displayed. Otherwise a left is a permissive turn that needs a gap.
      const prot = arrowProtected(sim, tc);
      const locked = turnLocked(sim, tc);
      let red = sigStop(
        dual(sim) && tc.yieldSB ? H.NLA : tc.head === 'ML' ? highwayHead(S, v.path) : H[tc.head],
        tc.stop,
        v,
      );
      if (red && permissiveOnThroughGreen(sim, tc) && !oppBusy(sim, v)) red = false;
      if (red && tc.rtor && room && !locked && rtorOK(sim, v, tc)) red = false;
      // Whatever the signal shows, nobody turns across a vehicle that is physically in the way.
      let yieldTo =
        (tc.yieldSB
          ? (prot ? inBoxStill(sim, true) : sbOncoming(sim, v)) ||
            occ(sim, 'SR', K.xLine + 0.3, 1e9) ||
            oneInside(sim, v, 'NL')
          : prot && oppInBox(sim, v)) && hold(sim, v, tc.stop);
      // KI-101: the first northbound left goes in to wait for its gap.
      const inside = v.path === 'NL' && yieldTo && !prot && pullsIn(sim, v, 'NL');
      if (inside) {
        yieldTo = false;
        v.yielding = true;
      }
      const tt = (tc.end - v.x) / Math.max(v.v, 3.5);
      // KI-87. A large northbound right swings into the adjacent left's
      // swept path before the ground predictor sees the turn commitment.
      // Yield at the bar when it is already turning or arriving alongside.
      if (
        v.path === 'NL' &&
        dual(sim) &&
        sim.B.has('KI-87') &&
        hold(sim, v, tc.stop) &&
        S.veh.some(
          (o) =>
            o.len >= sim.TYPES.su.len &&
            ((o.path === 'NR' && o.x - o.len <= K.nbLine) ||
              (o.path === 'NB' &&
                o.turn === 'NR' &&
                (H.XN.s === 'G' || (sim.B.has('KI-96') && !hold(sim, o, K.nbLine))) &&
                o.v > 0 &&
                o.x >= K.nbLine - o.len &&
                K.nbLine - o.x <= tc.stop - v.x)),
        )
      )
        yieldTo = true;
      const mate = v.path === 'WR' ? 'EL' : v.path === 'ER' ? 'WL' : '';
      if (
        ((tl && tr2 + tl.v * tt * 0.8 < tc.at + T.gap + 2) || (mate && occ(sim, mate, TURN[mate]!.stop + 0.3, 1e9))) &&
        hold(sim, v, tc.stop)
      )
        yieldTo = true;
      // Option: the northbound left moves on its green arrow only. KI-58 (versions that correct it): a driver who can
      // no longer stop when the arrow ends goes on, as at the end of any green, rather than being stopped dead at the
      // line.
      if (tc.yieldSB && K.nlProt && st4 && !prot && (!sim.B.has('KI-58') || hold(sim, v, tc.stop))) yieldTo = true;
      const noRoom = !room && hold(sim, v, tc.stop);
      if (noRoom && !red && !locked && !yieldTo && v.v < 0.05 && !v.heldCnt) {
        v.heldCnt = true;
        S.counters.held++;
      }
      if (yieldTo && marking) v.yielding = true;
      const stop = red || noRoom || locked || yieldTo;
      if (stop) cap(tc.stop);
      if (v.path === 'NL' && sim.B.has('KI-101')) goesIn(sim, v, 'NL', inside && !stop);
    }
  } else {
    const line = v.path.charAt(0) === 'E' ? K.xEB : K.xWB;
    const bay = sim.SWITCH[v.turn];
    // Heading for a turn bay: line up behind the last vehicle in it. If the bay is full that means waiting in the
    // through lane and holding up the traffic behind, not giving up the turn.
    if (bay && bay.from === v.path && v.x < bay.at) {
      const bt = nearest(sim, v.turn, v.x);
      if (bt) follow(bt.x - bt.len - T.gap, bt);
    }
    if (
      v.x <= line + 0.2 &&
      (sigStop(highwayHead(S, v.path), line, v) || (inBoxStill(sim, false) && hold(sim, v, line)))
    )
      cap(line);
  }
  // KI-101: past the bar it stops where it waits for its gap, and may still stop there until it has left that place. It
  // leaves when the gap is there and, as at a bar, when nothing stands or is committed to pass in the rest of its way.
  if (v.waiting) {
    const at = v.waitAt!;
    const left = v.path === 'NL' ? 'NL' : 'SL';
    let stops = v.x <= TURN[left]!.stop + 0.2;
    v.forGap = false;
    if (v.x > at + 0.2) v.waiting = false;
    else if (!stops && hold(sim, v, at)) {
      const gap = !leftMustWait(sim, v, left);
      const shut =
        !exitRoom(sim, v, TURN[left]!.lane) ||
        (ground?.block !== undefined && !!entry && ground.block < entry.clear + T.gap + 0.5);
      if (!gap || shut) {
        cap(at);
        v.yielding = true;
        stops = true;
      }
      // It stands there for its gap, or has just been given it, and its light has not turned red.
      v.forGap = (left === 'NL' ? H.XN : H.XS).s !== 'R' && (!gap || !shut);
    }
    // What passes beyond that place is what it waits for there, not a vehicle to keep a gap behind.
    if (stops && ground && v._L === ground && ground.x >= at) {
      v._L = ahead;
      v._ld = ahead ? ahead.x - ahead.len - T.gap : 1e9;
      v._lv = ahead ? ahead.v : 0;
    }
  }
  // KI-41 (versions that correct it): nobody drives into a vehicle that is across its path, whatever the signal shows.
  if (sim.B.has('KI-41')) {
    const hp = acrossAhead(sim, v);
    if (hp !== null && hold(sim, v, hp)) cap(hp);
  }
  // KI-74: preserve the moving leader's safe speed and brake for the independent
  // obstruction as well, including after crossing the entry line. If the nearest
  // leader is itself the block, normal following already handles it.
  if (ground?.block !== undefined && sim.B.has('KI-74') && lr < ground.block) cap(ground.block - T.gap);
  // KI-37: a vehicle does not enter a junction while something stands, or is committed to pass, in the way it would
  // have to take through it: it waits at its stop line for the way to be free, as far as its rear leaving the
  // junction. A vehicle ahead that is moving the same way is followed in, as before.
  // KI-102: one that finds its way taken after it has left the railroad stop line is kept short of the rails, or, when
  // it can no longer stop there, at the bar, as before.
  // KI-101: a left going in to wait needs its way free only as far as the place where it waits.
  let line = entry && v.x > entry.line + 0.2 && entersAtTrack(sim, v) ? keptAt(sim, v) : entry?.line;
  // KI-107: one that has started and rolled over its line by no more than what still counts as standing at it (0.2 m) is
  // held there too. It used to be let go from 0.05 m, into a junction whose way through was taken.
  if (line !== undefined && v.x > line && v.x <= line + 0.2 && sim.B.has('KI-107')) line += 0.2;
  if (
    ground?.block !== undefined &&
    entry &&
    line !== undefined &&
    v.x <= line + 0.2 &&
    ground.block < (v.waiting ? v.waitAt! : entry.clear + T.gap + 0.5) &&
    hold(sim, v, line)
  ) {
    cap(line);
    // Said so that a driver who would otherwise wait for this vehicle to go first does not (conflicts.ts).
    v._held = S.t;
  }
  return lim;
}
