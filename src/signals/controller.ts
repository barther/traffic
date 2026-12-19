// Controller decisions. Each step the controller reads the calls and returns the heads it wants green (Wants). It does
// not set indications: indications.ts turns the wants into head states, honouring yellow, all-red and occupancy
// interlocks. (Legacy mainDone, setPh, ctl13, go, leaveMain, ctl4.)
import timing from '../../data/timing/path-a.json' with { type: 'json' };
import { dual, leftFile, widenedUS78 } from '../simulation/path-a.ts';
import { clearFor } from './clearance.ts';
import { turnLocked } from './permissions.ts';
import { gateOn } from './crossing.ts';
import { log } from '../simulation/state.ts';
import {
  occ,
  sbWaiting,
  standing,
  standingNorthbound,
  whereOf,
  zoneMoving,
  zoneOcc,
  zoneSouthBusy,
} from '../simulation/occupancy.ts';
import type { Calls, Sim, Vehicle, Wants } from '../simulation/types.ts';

// KI-86 is opt-in. Base AM timing stays unchanged outside recovery.
function revisedPlan(sim: Sim) {
  if (!dual(sim) || !sim.B.has('KI-86')) return;
  const { S } = sim;
  if (S.preEndT !== null && S.t - S.preEndT < timing.revised.recoverySeconds) return timing.revised.recovery;
  if (S.profile === '2023PM') return timing.revised.evening;
}

// Only re-serve the US 78 lefts when the queue extends into the taper and
// through demand is present behind it. Use the existing geometric bay limits.
function spill(sim: Sim, path: 'EL' | 'WL') {
  const bay = sim.SWITCH[path]!;
  return (
    sim.S.veh.some((v) => v.path === path && v.st >= timing.revised.spillSeconds && v.x - v.len < bay.full!) &&
    occ(sim, bay.from, bay.at - timing.revised.approachMetres, bay.full!)
  );
}

// Measure an ordinary cycle from the previous departure from MAIN.
// Reserve time for the next service even when the highway loops stay
// occupied. Clearance, minimum green and rail recovery take precedence.
function ordinaryPlan(sim: Sim, plan: ReturnType<typeof revisedPlan>) {
  return dual(sim) && sim.B.has('KI-91') && plan !== timing.revised.recovery ? timing.ordinary : undefined;
}

// Count only a stopped call at its own bar. A queue far upstream
// cannot tell the controller how long the first vehicle has waited.
function serviceDue(sim: Sim, phase: 'mainCut' | 'sideCut') {
  const { approach, templeAllowance } = timing.ordinary;
  const limits = timing.ordinary[phase === 'mainCut' && sim.S.profile === '2023AM' ? 'mainCutAM' : phase];
  const { S, K, TURN } = sim;
  const temple = S.calls.d || S.calls.e;
  for (const v of S.veh) {
    if (v.out || v.st < Math.min(limits.left, limits.temple)) continue;
    switch (v.path) {
      case 'TL':
      case 'TR':
        if (v.st >= limits.temple && v.x >= (v.path === 'TL' ? K.tStop : (K.trStop ?? K.tStop)) - approach) return true;
        break;
      case 'EL':
      case 'WL':
        if (v.st >= limits.left + (temple ? 0 : templeAllowance) && v.x >= TURN[v.path]!.stop - approach) return true;
        break;
    }
  }
  return false;
}

// KI-92. Use continuous stopped time for vehicles now at the bar. Reserve
// less time before highway lefts when Temple has no call. Once Sweetwater
// is running, include approaching Temple traffic in that reservation.
function queuedCall(sim: Sim, duringSide: boolean) {
  const { S, K, TURN } = sim;
  const { templeAllowance, approach } = timing.ordinary;
  const { leftCall, leftDue, templeCall, sweetwaterCall } = timing.actuated;
  const temple =
    S.calls.d ||
    S.calls.e ||
    (duringSide &&
      S.veh.some(
        (v) => !v.out && (v.path === 'TL' || v.path === 'TR') && v.x >= K.tStop - timing.actuated.templeAdvance,
      ));
  const extra = temple ? 0 : templeAllowance;
  return S.veh.some((v) => {
    if (v.out) return false;
    // A slow start or an adjacent wide turn eats into the remaining green.
    const margin = v.type === 'semi' ? timing.actuated.startAllowance : 0;
    if (v.path === 'EL' || v.path === 'WL') {
      if (v.x < TURN[v.path]!.stop - approach) return false;
      // Creep on a permissive gap does not erase the lead vehicle's previous stop.
      if (duringSide) return Math.max(v.st, v.hw) >= leftDue + extra - margin;
      // KI-97. When a protected southbound turn and Temple are
      // both queued, allow for an extra change interval and passage
      // before northbound through can start its minimum green.
      if (
        sim.B.has('KI-97') &&
        temple &&
        S.calls.sl &&
        v.st >= leftCall - margin - K.yellow - K.allRed - timing.actuated.sidePassage
      )
        return true;
      if (v.st < leftCall - margin) return false;
      // Both protected lefts or a long northbound turn can delay through service.
      return (
        v.st >= leftCall + extra - margin ||
        (S.calls.sl && S.calls.nl) ||
        S.veh.some((o) => !o.out && o.path === 'NL' && o.len >= sim.TYPES.su.len && o.x >= TURN.NL!.stop - approach)
      );
    }

    if (v.path === 'TL' || v.path === 'TR') {
      const bar = v.path === 'TL' ? K.tStop : (K.trStop ?? K.tStop);
      const due = duringSide ? templeCall : timing.actuated.templeMain;
      if (v.x < bar - approach) return false;
      // KI-87 holds a Temple left until the adjacent truck's rear
      // passes the right bar. Reserve time for two sequential starts.
      const allowance = timing.actuated.startAllowance;
      if (
        duringSide &&
        v.path === 'TL' &&
        v.type !== 'semi' &&
        v.st >= due - 2 * allowance &&
        S.veh.some(
          (o) =>
            o.path === 'TR' &&
            !o.out &&
            (o.type === 'semi' || (sim.B.has('KI-97') && o.len >= sim.TYPES.su.len && v.st >= due - allowance)) &&
            o.st > 0 &&
            o.x >= (K.trStop ?? K.tStop) - approach,
        )
      )
        return true;
      if (v.st < due - allowance) return false;
      return (
        v.st >= due ||
        S.veh.some(
          (o) =>
            (o.path === 'TR' || o.path === 'TL') &&
            !o.out &&
            o.type === 'semi' &&
            o.x >= K.tStop - timing.actuated.detector,
        )
      );
    }
    if (duringSide) return false;
    if (v.path !== 'SB' && v.path !== 'NB' && v.path !== 'NL') return false;
    const bar = v.path === 'NB' ? K.nbLine : v.path === 'NL' ? TURN.NL!.stop : K.tLine;
    return v.st >= (S.calls.sl ? timing.actuated.sweetwaterWithArrow : sweetwaterCall) && v.x >= bar - approach;
  });
}

// Front-bumper extension detector. A vehicle projected beyond the bar at
// the look-ahead time no longer extends green for its rear axle.
// This only ends green requests. All clearance checks still run.
function approaching(v: Vehicle, bar: number) {
  return !v.out && v.x >= bar - timing.actuated.detector && v.x + v.v * timing.actuated.lookAhead <= bar;
}

// KI-98. When a stopped queue extends past the left bay entrance,
// start the normal phase change sooner. Waiting until the stop-bar
// deadline can leave only the minimum through green before Temple.
function northboundQueue(sim: Sim): boolean {
  const { S } = sim;
  if (S.profile !== '2023PM' || !S.calls.nb) return false;
  const opening = sim.SWITCH.NL?.at;
  if (opening === undefined) return false;
  const { upstreamMetres, stoppedSeconds } = timing.northboundQueue;
  return S.veh.some(
    (v) => v.path === 'NB' && v.st >= stoppedSeconds && v.x - v.len <= opening && v.x >= opening - upstreamMetres,
  );
}

/** US 78 keeps its green from the minimum up to the maximum for as long as vehicles keep arriving over its stop-line detectors. */
export function mainDone(sim: Sim): boolean {
  const S = sim.S;
  const K = sim.K;
  const H = S.heads;
  const t = S.t;
  const age = t - H.M.since;
  if (H.M.s !== 'G') return false;
  if (occ(sim, 'EB0', K.xEB - 20, K.xEB + 0.5) || occ(sim, 'WB0', K.xWB - 20, K.xWB + 0.5)) S.lastM = t;
  const plan = revisedPlan(sim);
  const regular = ordinaryPlan(sim, plan);
  if (regular && age >= K.mainMin) {
    if (sim.B.has('KI-92') && !S.flags.fault) {
      if (queuedCall(sim, false) || (sim.B.has('KI-98') && northboundQueue(sim))) return true;
    } else if (t - S.swStart >= regular.cycle || serviceDue(sim, 'mainCut')) return true;
  }
  if (plan) {
    const max = (plan.mainMax ?? K.mainMax) - (S.cyc.interrupt ?? 0);
    return age >= K.mainMin && (t - S.lastM >= plan.mainPassage || age >= max);
  }
  return age >= K.mainMin && (t - S.lastM >= K.gap || age >= K.mainMax);
}

/** Stages 1 to 3: change phase. Returning to MAIN counts an empty Sweetwater service. */
export function setPh(sim: Sim, p: string): void {
  const S = sim.S;
  const K = sim.K;
  if (S.ph === 'SW' || S.ph === 'SWN') S.swEnd = S.t;
  S.ph = p;
  S.phSince = S.t;
  S.lastL = S.t;
  if (p === 'MAIN') {
    S.mainNeed = Math.max(K.mainMin, Math.min(K.mainMax, S.swEnd - S.swStart));
    if (S.sw0 >= 0 && S.counters.served + S.counters.nbServed === S.sw0) S.counters.empty++;
  }
}

/** Stages 1 to 3: the existing two-phase signal at US 78 with protected US 78 and northbound left arrows. */
export function ctl13(sim: Sim, c: Calls): Wants {
  const S = sim.S;
  const K = sim.K;
  const t = S.t;
  const H = S.heads;
  const W: Wants = {};
  const st = S.stage;
  const left = c.el || c.wl;
  let age: number;
  const sbCall = c.c || c.b || c.recall || c.fb;
  S.callSB = sbCall;
  if (S.ph === 'MAIN') {
    W.M = 1;
    if (mainDone(sim)) {
      if (sbCall || c.nb || c.nl) {
        S.ph = 'SW';
        S.phSince = t;
        S.swStart = t;
        S.swEnd = t;
        S.sw0 = S.counters.served + S.counters.nbServed;
        S.lastExt = t;
      } else if (left) {
        S.swStart = t;
        S.swEnd = t;
        S.sw0 = -1;
        setPh(sim, 'ML');
      }
    }
  } else if (S.ph === 'SW') {
    W.XS = 1;
    W.XN = 1;
    if (H.XS.s === 'G') {
      age = t - H.XS.since;
      const ext = c.c || c.nb || c.b || (st === 3 && !S.flags.fault && t - S.lastB < K.carry);
      if (ext) S.lastExt = t;
      const mn = st === 2 ? S.recallMin : c.fb ? K.fbMin : K.swMin;
      if (age >= mn && (t - S.lastExt >= K.gap || age >= K.swMax)) setPh(sim, c.nl ? 'SWN' : left ? 'ML' : 'MAIN');
    } else S.lastExt = t;
  } else if (S.ph === 'SWN') {
    W.XN = 1;
    // The protected interval is timed from the moment the green arrow is actually displayed, not from the phase change.
    if (H.NLA.s === 'G') {
      if (c.nl) S.lastL = t;
      age = t - H.NLA.since;
      if (age >= 4 && (t - S.lastL >= 2 || age >= K.nlMax)) setPh(sim, left ? 'ML' : 'MAIN');
    } else {
      S.lastL = t;
      if (!c.nl) setPh(sim, left ? 'ML' : 'MAIN');
    }
  } else if (S.ph === 'ML') {
    W.ML = 1;
    if (H.ML.s === 'G') {
      if (left) S.lastL = t;
      age = t - H.ML.since;
      if (age >= 4 && (t - S.lastL >= K.gap || age >= K.leftMax)) setPh(sim, 'MAIN');
    } else S.lastL = t;
  }
  return W;
}

/** Stage 4: change state, and optionally the state to go to after the clearance. */
export function go(sim: Sim, s: string, next?: string): void {
  const S = sim.S;
  const K = sim.K;
  if (S.st4 === 'SW' || S.st4 === 'SWN' || S.st4 === 'TEMPLE') S.swEnd = S.t;
  delete S.rings;
  if (s === 'ML') delete S.cyc.lastOpposing;
  S.st4 = s;
  S.stSince = S.t;
  if (next) S.next4 = next;
  if (s === 'MAIN') {
    S.mainNeed = Math.max(K.mainMin, Math.min(K.mainMax, S.swEnd - S.swStart));
    if (S.sw0 >= 0 && S.counters.served + S.counters.nbServed === S.sw0) S.counters.empty++;
  }
}

export function leaveMain(sim: Sim, noCount?: boolean): void {
  const S = sim.S;
  S.swStart = S.t;
  S.swEnd = S.t;
  S.sw0 = noCount ? -1 : S.counters.served + S.counters.nbServed;
}

/** Reports a vehicle standing in the zone and locks out Sweetwater and Temple until the zone is empty. */
function raiseZoneHold(sim: Sim, who: Vehicle): void {
  const S = sim.S;
  S.zoneHold = { where: whereOf(sim, who), since: S.t };
  S.zoneAlarm = true;
  log(
    sim,
    'ALARM: a vehicle is standing ' +
      whereOf(sim, who) +
      '. Sweetwater and Temple are locked out until the zone is empty.',
    'bad',
  );
}

/**
 * Stage 4: the unified signal. One controller runs Sweetwater from north of Temple through US 78 as a single clear
 * zone, with Temple Street as its own phase, a zone watch that reports a standing vehicle, and fixed-time clearance
 * when the detection has failed.
 */
export function ctl4(sim: Sim, c: Calls): Wants {
  const S = sim.S;
  const K = sim.K;
  const t = S.t;
  const H = S.heads;
  const W: Wants = {};
  const plan = revisedPlan(sim);
  const regular = ordinaryPlan(sim, plan);
  const actuated = regular && sim.B.has('KI-92') && !S.flags.fault ? timing.actuated : undefined;
  const gap = actuated?.sidePassage ?? plan?.sidePassage ?? K.gap;
  // The longer pockets can hold more than a normal left phase discharges.
  // Keep the gap-outs and emergency interlocks, raising only the PM recovery caps.
  const caps =
    plan === timing.revised.recovery && S.profile === '2023PM' && widenedUS78(sim.B)
      ? timing.storageRecovery
      : regular
        ? {
            entryMax: actuated ? K.entryMax : Math.min(K.entryMax, regular.entryMax),
            leftMax: Math.min(
              K.leftMax,
              S.profile === '2023AM' ? (actuated ?? regular).leftAM : (actuated ?? regular).leftPM,
            ),
            nlMax: actuated ? K.nlMax : Math.min(K.nlMax, regular.nlMax),
          }
        : K;
  const blk = S.flags.blocked;
  const el = t - S.stSince;
  let age: number;
  let g;
  const C = S.counters;
  const sb = (c.a || c.sl || c.fb) && !blk;
  const tem = (c.d && !blk) || c.e;
  const sw = sb || c.nb || c.nl;
  const left = c.wl || (c.el && (!sim.B.has('KI-71') || !turnLocked(sim, sim.TURN.EL!)));
  S.callSB = c.a || !!c.sl || c.fb || c.d;
  if (!sw) S.swSince = null;
  else if (S.swSince == null) S.swSince = t;
  if (!tem) S.temSince = null;
  else if (S.temSince == null) S.temSince = t;
  // Reversing the two side phases in consecutive busy cycles can
  // leave one approach waiting through two services of the other.
  const temFirst = tem && (!sw || (!regular && (S.temSince as number) < (S.swSince as number)));
  if (S.zoneHold && !zoneOcc(sim, false)) {
    S.zoneHold = null;
    S.zoneAlarm = false;
    log(sim, 'The clear zone is empty again. Sweetwater and Temple are back in service.', 'ok');
  }
  // KI-29 (versions that correct it): a northbound vehicle standing in the zone raises the alarm at once. The legacy
  // controller looks for a standing vehicle only in the clearance state when the next movement's path is not clear. A
  // southbound vehicle blocks US 78's clearance and ends its green when it waits, so it reaches that check; a
  // northbound one blocks only Temple's, so unless Temple is next it went unreported, even standing on the tracks.
  if (sim.B.has('KI-29') && !S.zoneHold) {
    const who = standingNorthbound(sim);
    if (who) raiseZoneHold(sim, who);
  }
  const hz = S.zoneHold;
  // KI-55 (versions that correct it): the alarm locks Sweetwater and Temple out at once. Raised at any step since
  // KI-29, it can come while one of their greens runs, which the legacy controller let run its course (the states
  // below never read the alarm): the green ends now, through the ordinary clearance, and the clearance goes to US 78.
  if (hz && sim.B.has('KI-55') && (S.st4 === 'SW' || S.st4 === 'SWN' || S.st4 === 'TEMPLE')) go(sim, 'CLR', 'MAIN');
  switch (S.st4) {
    case 'MAIN':
      W.M = 1;
      // A vehicle is standing in the zone. US 78 runs only while that vehicle stays clear of the tracks, the storage
      // past them and the intersection.
      if (hz) {
        if (H.M.s === 'G' && t - H.M.since >= 5 && (zoneSouthBusy(sim) || zoneMoving(sim))) {
          leaveMain(sim, true);
          go(sim, 'CLR', 'MAIN');
        }
        break;
      }
      if (H.M.s === 'G' && t - H.M.since >= 5 && sbWaiting(sim)) {
        leaveMain(sim, true);
        go(sim, 'CLR', 'MAIN');
        break;
      }
      // A stationary left spilling into its taper can shut down the
      // through lane even with a green ball. Re-service it at most once
      // before the next side service and charge it to the US 78 budget.
      if (!regular && plan && left && !S.cyc.interrupt && H.M.s === 'G' && !S.flags.fault && !gateOn(sim)) {
        const age = t - H.M.since;
        const spent = age + caps.leftMax + K.yellow + K.allRed;
        if (
          age >= K.mainMin &&
          spent + K.mainMin <= (plan.mainMax ?? K.mainMax) &&
          ((c.el && spill(sim, 'EL')) || (c.wl && spill(sim, 'WL')))
        ) {
          S.cyc.interrupt = spent;
          leaveMain(sim, true);
          S.lastL = t;
          go(sim, 'ML');
          break;
        }
      }
      if (mainDone(sim)) {
        S.cyc = {};
        if (temFirst) {
          leaveMain(sim);
          go(sim, 'CLR', 'TEMPLE');
        } else if (sw) {
          leaveMain(sim);
          const f1 = K.split && !sb ? 'SWN' : 'SW';
          // KI-28 (versions that correct it): with the upstream detection failed, the path cannot be verified, so every
          // release of Sweetwater goes through the timed, counted clearance (CLR).
          const verifiable = !(sim.B.has('KI-28') && S.flags.fault);
          go(sim, verifiable && clearFor(sim, f1, false) ? f1 : 'CLR', f1);
        } else if (left) {
          leaveMain(sim, true);
          S.lastL = t;
          go(sim, 'ML');
        }
      }
      break;
    case 'SW':
      if (dual(sim)) {
        const r = (S.rings ??= { south: !!(c.sl || c.fb) && !blk, north: c.nl, lastSouth: t, lastNorth: t });
        // Latch calls at the barrier. Each green arrow gaps independently.
        const southCall = actuated
          ? S.veh.some((v) => !v.out && v.path === 'SB' && leftFile(v.turn) && v.x >= K.aN)
          : c.sl;
        const northCall = actuated
          ? S.veh.some((v) => !v.out && v.path === 'NL' && v.x >= sim.TURN.NL!.stop - actuated.northLeftDetector)
          : c.nl;
        if (southCall || H.TSL!.s !== 'G') r.lastSouth = t;
        if (northCall || H.NLA.s !== 'G') r.lastNorth = t;
        const done = (k: 'NLA' | 'TSL', last: number) => {
          const h = H[k]!,
            age = t - h.since;
          if (h.s !== 'G' || age < 4) return false;
          if (
            regular &&
            age < K.nlMax &&
            S.veh.some(
              (v) =>
                v.v < regular.startSpeed &&
                (k === 'NLA'
                  ? v.path === 'NL' && Math.abs(v.x - sim.TURN.NL!.stop) < regular.barTolerance
                  : v.path === 'SB' && leftFile(v.turn) && Math.abs(v.x - K.tLine) < regular.barTolerance),
            )
          )
            return false;
          // If a highway left will already be due when through service
          // can first end, reserve the remaining time for Temple. Keep
          // the regular protected minimum and slow-start check above.
          if (
            actuated &&
            tem &&
            caps.nlMax > actuated.arrowExtension &&
            age >= actuated.arrowExtension &&
            S.veh.some(
              (v) =>
                !v.out &&
                (v.path === 'WL' || v.path === 'EL') &&
                v.x >= sim.TURN[v.path]!.stop - timing.ordinary.approach &&
                Math.max(v.hw, v.st) + K.yellow + K.allRed + K.entryMin >= actuated.leftDue,
            )
          )
            return true;
          return age >= caps.nlMax || t - last >= gap;
        };
        if (blk || done('TSL', r.lastSouth)) r.south = false;
        if (done('NLA', r.lastNorth)) r.north = false;
        if (r.south) W.TSL = 1;
        else W.XN = 1;
        if (r.north) W.NLA = 1;
        else if (!blk) W.TS = 1;
        if (r.south || r.north) break;
        if (H.XN.s !== 'G' || (!blk && H.TS.s !== 'G')) break;
        r.through ??= t;
        const throughCall = actuated
          ? S.veh.some(
              (v) =>
                (v.path === 'NB' && approaching(v, K.nbLine)) ||
                (v.path === 'SB' && !leftFile(v.turn) && approaching(v, K.tLine)),
            )
          : c.a || c.nb;
        if (throughCall) S.lastA = t;
        age = t - r.through;
        if (
          age >= (c.fb ? K.fbMin : K.entryMin) &&
          ((actuated ? queuedCall(sim, true) : regular && serviceDue(sim, 'sideCut')) ||
            (age >= caps.entryMax &&
              (!regular || age >= K.entryMax || !c.nb || t - H.XN.since >= regular.northThrough)) ||
            t - S.lastA >= gap)
        ) {
          S.cyc.sw = 1;
          S.swSince = null;
          go(sim, 'CLR', tem && !S.cyc.tem ? 'TEMPLE' : 'MAIN');
        }
        break;
      }
      if (!blk) W.TS = 1;
      if (!K.split) W.XN = 1; // split: southbound runs alone, so its left turns are protected
      if (K.split && blk) {
        go(sim, 'CLR', c.nb || c.nl ? 'SWN' : tem && !S.cyc.tem ? 'TEMPLE' : 'MAIN');
        break;
      }
      g = H.TS.s === 'G' ? H.TS : H.XN.s === 'G' ? H.XN : null;
      if (g) {
        if ((c.a && !blk) || c.nb) S.lastA = t;
        age = t - g.since;
        if (age >= (c.fb ? K.fbMin : K.entryMin) && (t - S.lastA >= gap || age >= K.entryMax)) {
          S.lastL = t;
          S.cyc.sw = 1;
          S.swSince = null;
          if (K.split) go(sim, 'CLR', c.nb || c.nl ? 'SWN' : tem && !S.cyc.tem ? 'TEMPLE' : 'MAIN');
          else go(sim, c.nl ? 'SWN' : 'CLR', tem && !S.cyc.tem ? 'TEMPLE' : 'MAIN');
        }
      } else S.lastA = t;
      break;
    case 'SWN':
      W.XN = 1;
      if (K.split) {
        if (H.XN.s === 'G') {
          if (c.nb || c.nl) S.lastL = t;
          age = t - H.XN.since;
          if (age >= 4 && (t - S.lastL >= gap || age >= K.nbMax)) {
            S.cyc.sw = 1;
            S.swSince = null;
            go(sim, 'CLR', tem && !S.cyc.tem ? 'TEMPLE' : 'MAIN');
          }
        } else S.lastL = t;
        break;
      }
      if (H.NLA.s === 'G') {
        if (c.nl) S.lastL = t;
        age = t - H.NLA.since;
        if (age >= 4 && (t - S.lastL >= 2 || age >= K.nlMax)) go(sim, 'CLR');
      } else {
        S.lastL = t;
        if (!c.nl || standing(sim)) go(sim, 'CLR');
      }
      break;
    case 'CLR':
      if (
        (!dual(sim) || (H.NLA.s === 'R' && H.TSL!.s === 'R')) &&
        H.M.s === 'R' &&
        H.ML.s === 'R' &&
        H.TS.s === 'R' &&
        H.XN.s === 'R' &&
        H.TL.s === 'R' &&
        H.TR.s === 'R'
      ) {
        let nx = S.next4;
        const f = S.flags.fault;
        let who;
        if (nx === 'SW' && K.split && !sb) nx = 'SWN';
        if (nx === 'SWN' && !(c.nb || c.nl)) nx = tem ? 'TEMPLE' : 'MAIN';
        if (nx === 'SW' && !sw) nx = tem ? 'TEMPLE' : 'MAIN';
        if (nx === 'TEMPLE' && !tem) nx = 'MAIN';
        if (hz) nx = 'MAIN';
        // KI-61 (versions that correct it): after a train, the phases that send traffic over the track (Sweetwater
        // both ways, and the Temple Street left) wait in the all-red until the arms are up, as the turns from US 78
        // toward it do (turnLocked, KI-44). The legacy controller released them
        // as soon as US 78 had cleared, 3 to 6 s before the arms were up, with the flashers still running.
        const forArms = nx !== 'MAIN' && sim.B.has('KI-61') && gateOn(sim);
        if (!forArms && clearFor(sim, nx, false) && (!f || el >= K.faultClear)) {
          if (f) C.unverified++;
          if (!clearFor(sim, nx, true)) {
            C.falseClear++;
            log(
              sim,
              'A movement was released on a timed clearance while a vehicle the failed detection could not see was still in its path.',
              'bad',
            );
          }
          if (nx === 'MAIN' && left && !hz) {
            nx = 'ML';
            S.lastL = t;
          }
          go(sim, nx);
        } else if (!forArms && (who = standing(sim))) {
          if (!hz) raiseZoneHold(sim, who);
          else hz.where = whereOf(sim, who);
          if (!zoneSouthBusy(sim)) go(sim, 'MAIN');
        }
      }
      break;
    case 'ML':
      W.ML = 1;
      if (H.ML.s === 'G') {
        // A new arrival at the terminated arrow waits for its next
        // opportunity. It cannot extend the continuing protected turn.
        const leftCall = actuated
          ? S.veh.some(
              (v) =>
                (v.path === 'WL' || v.path === 'EL') &&
                v.path !== S.highway?.opposing &&
                approaching(v, sim.TURN[v.path]!.stop),
            )
          : left;
        if (leftCall) S.lastL = t;
        age = t - H.ML.since;
        // KI-94. End the opposing arrow once its own detector gaps.
        // The other left retains the existing cap and service deadlines.
        if (
          actuated &&
          sim.B.has('KI-94') &&
          !S.highway &&
          !hz &&
          !gateOn(sim) &&
          (S.profile === '2023PM' || S.profile === '2023AM')
        ) {
          const through = timing.highway[S.profile];
          const opposing = through === 'WB0' ? 'EL' : 'WL';
          if (
            S.cyc.lastOpposing === undefined ||
            S.veh.some((v) => v.path === opposing && approaching(v, sim.TURN[opposing]!.stop))
          )
            S.cyc.lastOpposing = t;
          if (
            age >= timing.highway.minimumArrow &&
            t - S.cyc.lastOpposing >= gap &&
            (through === 'WB0' || through === 'EB0')
          )
            W.advance = through;
        }
        // A protected left arriving just after its arrow must wait through
        // MAIN and both change intervals before its next opportunity.
        const reserve =
          actuated &&
          S.veh.some(
            (v) =>
              !v.out &&
              v.st + K.mainMin + 2 * (K.yellow + K.allRed) + actuated.startAllowance >= K.maxWait &&
              ((v.path === 'SB' && leftFile(v.turn) && v.x >= K.tLine - actuated.barWindow) ||
                (v.path === 'NL' && v.x >= sim.TURN.NL!.stop - actuated.barWindow)),
          );
        if (age >= 4 && (reserve || t - S.lastL >= gap || age >= caps.leftMax)) go(sim, 'MAIN');
      } else S.lastL = t;
      break;
    case 'TEMPLE':
      if (!blk) W.TL = 1;
      W.TR = 1;
      g = H.TL.s === 'G' ? H.TL : H.TR.s === 'G' ? H.TR : null;
      if (g) {
        if (tem) S.lastD = t;
        age = t - g.since;
        // A large turn can hold its neighbour at the staggered bar.
        // Give a slow starter the remainder of the existing green budget.
        const templeCap =
          regular && !actuated
            ? Math.min(K.templeMax, S.profile === '2023AM' ? regular.templeAM : regular.templeMax)
            : K.templeMax;
        const held =
          regular &&
          age >= (actuated ? 5 : templeCap) &&
          S.veh.some(
            (v) =>
              (v.path === 'TR' || v.path === 'TL') &&
              v.v < regular.startSpeed &&
              Math.abs(v.x - (v.path === 'TR' ? (K.trStop ?? K.tStop) : K.tStop)) < regular.barTolerance,
          );
        if (
          age >= 5 &&
          ((actuated && !held && queuedCall(sim, true)) ||
            t - S.lastD >= gap ||
            age >= (held ? K.templeMax : templeCap))
        ) {
          S.cyc.tem = 1;
          S.temSince = null;
          go(sim, 'CLR', sw && !S.cyc.sw ? 'SW' : 'MAIN');
        }
      } else S.lastD = t;
      break;
  }
  return W;
}
