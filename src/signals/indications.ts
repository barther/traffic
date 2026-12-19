// Signal indications: the state of every head, advanced each step from the controller's wants (legacy updateHeads,
// updateArrows). This is the single authoritative signal state; displays read it through display.ts.
import timing from '../../data/timing/path-a.json' with { type: 'json' };
import { dual, leftFile } from '../simulation/path-a.ts';
import { DUAL_CONFLICTS, DUAL_HEADS, CONF, CONF4, STAGE_HEADS, UNIFIED_HEADS } from './phases.ts';
import { boxBusy, mainBusy, sbDir, turnBusy } from '../simulation/occupancy.ts';
import { arrowFoul, sbConflict, sweetwaterInTheWay } from '../simulation/conflicts.ts';
import { mlFace } from './display.ts';
import { highwayHead, heldMovements } from './permissions.ts';
import type { Sim, SignalState, Wants } from '../simulation/types.ts';

// KI-94. No new left starts here. Both were admitted together by
// updateHeads, including every KI-91 occupancy check. End just one,
// complete its change interval and verify that the turn is clear.
function advanceHighway(sim: Sim, W: Wants, force: boolean) {
  const { S, K } = sim;
  const { t, heads: H } = S;
  if (
    W.advance &&
    W.ML &&
    !force &&
    H.ML.s === 'G' &&
    t - H.ML.since >= timing.highway.minimumArrow &&
    H.M.s === 'R' &&
    !S.highway
  ) {
    S.highway = {
      through: W.advance,
      opposing: W.advance === 'WB0' ? 'EL' : 'WL',
      arrow: { s: 'Y', since: t },
      ball: { s: 'R', since: H.M.since },
    };
  }
  const h = S.highway;
  if (!h) return;
  const { arrow, ball, opposing } = h;
  if (arrow.s === 'Y' && t - arrow.since >= K.yellow) {
    arrow.s = 'R';
    arrow.since = t;
  }
  const interrupted = force || (!W.ML && !W.M) || S.zoneHold || S.flags.fault;
  if (ball.s === 'G' && interrupted && (force || t - ball.since >= 3)) {
    ball.s = 'Y';
    ball.since = t;
  }
  if (ball.s === 'Y' && t - ball.since >= K.yellow) {
    ball.s = 'R';
    ball.since = t;
  }
  if (arrow.s !== 'R' || t - arrow.since < K.allRed || ball.s !== 'R' || t - ball.since < K.allRed) return;
  if (interrupted) {
    // Never re-light the terminated arrow if a detector fails mid-phase.
    if (H.ML.s === 'R') delete S.highway;
    return;
  }
  if (sweetwaterInTheWay(sim) || S.veh.some((v) => v.path === opposing && v.x > sim.TURN[opposing]!.stop + 0.2)) return;
  ball.s = 'G';
  ball.since = t;
}

/**
 * A green head not wanted turns yellow after at least 3 s of green (at once when force is set, during preemption);
 * yellow turns red after the yellow time; a wanted red head turns green once every conflicting head has been red for
 * the all-red time and the intersection is clear of conflicting vehicles.
 */
export function updateHeads(sim: Sim, W: Wants, force: boolean): void {
  const S = sim.S;
  const K = sim.K;
  const t = S.t;
  const H = S.heads;
  advanceHighway(sim, W, force);
  const keys = dual(sim) ? DUAL_HEADS : S.stage === 4 ? UNIFIED_HEADS : STAGE_HEADS;
  const CF: typeof DUAL_CONFLICTS = dual(sim) ? DUAL_CONFLICTS : S.stage === 4 ? CONF4 : CONF;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const h = H[k]!;
    if (h.s === 'G') {
      if (!W[k] && (force || t - h.since >= 3)) {
        h.s = 'Y';
        h.since = t;
      }
    } else if (h.s === 'Y') {
      if (t - h.since >= K.yellow) {
        h.s = 'R';
        h.since = t;
      }
    } else if (W[k]) {
      // A through green can join the common ball without a colour
      // change. Any other release waits for the transition to clear.
      if (
        S.highway &&
        (k !== 'M' || S.highway.ball.s === 'Y' || (S.highway.ball.s === 'R' && t - S.highway.ball.since < K.allRed))
      )
        continue;
      let ok = true;
      const cf = CF[k]!;
      for (let j = 0; j < cf.length; j++) {
        const o = H[cf[j]]!;
        if (o.s !== 'R' || t - o.since < K.allRed) {
          ok = false;
          break;
        }
      }
      // KI-41 (versions that correct it): US 78 waits for Sweetwater traffic that is still in the way of it, not for
      // the whole junction outline to be empty (a car waiting for the gates stands with its rear inside the outline).
      if (ok && (k === 'M' || k === 'ML') && (sim.B.has('KI-41') ? sweetwaterInTheWay(sim) : boxBusy(sim))) ok = false;
      if (ok && k !== 'M' && mainBusy(sim)) ok = false;
      if (ok && dual(sim) && sim.B.has('KI-91')) {
        // A Temple left becomes a southbound through vehicle before it
        // reaches US 78. Wait for its rear, even between the two boxes.
        if (k === 'NLA' && S.veh.some((v) => sbDir(sim, v) && !(v.path === 'SB' && leftFile(v.turn)))) ok = false;
        // Give a long left-turning vehicle room to start. A moving
        // through queue can repeatedly interrupt its start-up reaction.
        if (
          k === 'XN' &&
          W.NLA &&
          S.veh.some(
            (v) =>
              v.path === 'NL' &&
              v.len >= sim.TYPES.su.len &&
              v.x >= sim.TURN.NL!.stop - timing.ordinary.approach &&
              v.x <= sim.TURN.NL!.stop + timing.ordinary.headStart,
          )
        )
          ok = false;
        if (k === 'ML' && arrowFoul(sim, 'ML')) ok = false;
      }
      // A left already past the remote head must be through the conflict
      // before its opposing through head can open, even after all-red.
      if (ok && dual(sim)) {
        if (
          k === 'XN' &&
          S.veh.some(
            (v) =>
              (v.path === 'SB' && leftFile(v.turn) && v.x > K.tLine + 0.2) ||
              v.path === 'SL' ||
              (v.path === 'TW' && v.x - v.len < (sim.G.twJunctionEnd ?? 0)),
          )
        )
          ok = false;
        if (k === 'TS' && S.veh.some((v) => v.path === 'NL' && v.x > sim.TURN.NL!.stop + 0.2)) ok = false;
      }
      if (ok && turnBusy(sim, k)) ok = false;
      if (ok) {
        if (k === 'M') delete S.highway;
        h.s = 'G';
        h.since = t;
      }
    }
  }
}

/**
 * Northbound left-turn arrow. Flashing yellow (yield) whenever northbound has a green ball. Green (protected) only in
 * its own interval and only once the southbound signal has been red through the all-red time and every southbound
 * vehicle that entered has actually left the conflict area.
 */
export function updateArrows(sim: Sim): void {
  const S = sim.S;
  const K = sim.K;
  const H = S.heads;
  const t = S.t;
  const a = H.NLA;
  const sbH = S.stage === 4 ? H.TS : H.XS;
  let s: SignalState;
  if (dual(sim)) s = a.s;
  else if (H.XN.s === 'G') {
    const prot = (S.stage === 4 ? S.st4 : S.ph) === 'SWN' && !S.pre;
    s = prot && (a.s === 'G' || (sbH.s === 'R' && t - sbH.since >= K.allRed && !sbConflict(sim))) ? 'G' : 'F';
    // KI-59 (versions that correct it): a protected arrow that ends clears through its yellow, even while the through
    // green it runs beside is still up (on the step the controller leaves the protected phase, or for longer), and
    // only then turns permissive. The legacy arrow went from green straight to flashing yellow for that time.
    if (s === 'F' && sim.B.has('KI-59') && (a.s === 'G' || (a.s === 'Y' && t - a.since < K.yellow))) s = 'Y';
  } else s = H.XN.s === 'Y' ? 'Y' : 'R';
  const arrowWas = a.s;
  if (a.s !== s) {
    a.s = s;
    a.since = t;
  }
  // KI-40 (versions that correct it): what the engine holds whatever the heads show is state too, written here with
  // the heads so that the displayed indications can show it (src/signals/display.ts).
  if (sim.B.has('KI-40')) {
    const prev = S.held && Math.abs(S.held.t - (t - K.dt)) < 1e-6 ? S.held : null;
    const held = heldMovements(sim);
    // KI-64 (versions that correct it): a face that showed "go" when its movement came to be held clears through its
    // yellow before it shows red, and stays red while the hold lasts, whatever US 78 does meanwhile; the northbound
    // left arrow's yellow is shown under a plan that holds that left only when it ends a green arrow.
    if (sim.B.has('KI-64')) {
      const until = (key: 'EL' | 'WR', face: SignalState, yellowSince: number): number | null => {
        if (!held[key]) return null;
        if (prev?.[key]) return prev.clear?.[key] ?? null;
        if (face === 'G' || face === 'F') return t + K.yellow;
        return face === 'Y' ? yellowSince + K.yellow : null;
      };
      const eastLeft = highwayHead(S, 'EL');
      held.clear = {
        EL: until(
          'EL',
          S.highway?.opposing === 'EL' ? eastLeft.s : mlFace(S),
          eastLeft.s === 'Y' ? eastLeft.since : H.M.since,
        ),
        WR: until('WR', H.M.s, H.M.since),
        NL: a.s === 'Y' && (a.since === t ? arrowWas === 'G' : !!prev?.clear?.NL),
      };
    }
    S.held = held;
  }
}
