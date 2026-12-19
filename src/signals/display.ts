// Displayed indications: what each signal face shows the driver. Every display (DOM signal panel, overhead canvas,
// 3D scene) reads this one function, so no renderer computes signal logic of its own. The mappings are the legacy
// page's nlaState, mlState and sbArrowState, unchanged, including the known defect described below. The railroad
// crossing's gate arms and flashers, as drawn, are at the end of this file (gateArmTarget, flasherPhase).
//
// KNOWN DEFECT (preserved for the baseline migration, KI-01 in docs/engineering/known-issues.md): the US 78 left-turn
// faces (ML) show a flashing yellow arrow whenever the US 78 through head is green and the arrow is red. During
// railroad preemption, and during a stage-4 zone hold, US 78 holds green, so the eastbound left face shows a flashing
// yellow arrow while the engine prohibits the movement (permissions.ts, turnLocked). The westbound right is likewise
// held under a green ball (KI-02). Correcting this belongs in a separate, reviewed change.
//
// KNOWN DEFECT (preserved, KI-24): sbArrowFace and the northbound arrow ignore the plan's options. Under a stage-4 plan
// that prohibits lefts the southbound left face still flashes yellow for the left onto US 78 that K.noSBL or K.noSL
// removes from demand, and the northbound left face flashes yellow while K.nlProt lets that left turn only on its green
// arrow (permissions.ts, heldByPlan).
//
// CORRECTED in versions with KI-40 (3.0.1), for the faces each driver reads (EBL, WBL, WBR, SBL, NLA below): a face
// never shows "go" for a movement the engine holds. The engine writes what it holds beside the head states
// (S.held, src/signals/indications.ts) and this function shows it: red on the eastbound left's face and on the face
// over the westbound right-turn lane while the turn lock holds them, a red arrow in place of the flashing one for a
// left a plan of the unified signal prohibits or protects. In every other version S.held is absent and the faces are
// the legacy mapping, defects included. ML and M themselves are never changed. With KI-64 a held face clears through
// its yellow when the hold begins and then stays red (S.held.clear).
import { highwayHead } from './permissions.ts';
import type { SignalState, SimState } from '../simulation/types.ts';

export interface DisplayedIndications {
  /** Through lanes can start separately. M is the shared phase and the eastbound right. */
  EBT: SignalState;
  WBT: SignalState;
  M: SignalState;
  /**
   * US 78 left-turn arrow face as the legacy page drew it, one state for both directions (flashing yellow arrow
   * derived from the through ball). The earlier page's panel and views read this; a head over a lane reads EBL or WBL.
   */
  ML: SignalState;
  /**
   * The left-turn arrow face over the eastbound left lane (toward the railroad) and over the westbound left lane.
   * Either can end independently with KI-94. KI-40 also holds the eastbound face on a rail lock.
   */
  EBL: SignalState;
  WBL: SignalState;
  /**
   * The face over the westbound right-turn lane (toward the railroad). M, except that with KI-40 it shows red while
   * the engine holds that turn: the model's way of displaying the hold, standing for whatever a field design would
   * use (a red right-turn face, or a blank-out NO RIGHT TURN sign). Assumed equipment, not an observed one.
   */
  WBR: SignalState;
  /** Southbound ball: XS at stages 1 to 3, TS at stage 4. */
  SB: SignalState;
  /** Southbound left arrow face: flashing yellow arrow while the southbound ball is green. */
  SBL: SignalState;
  /** Northbound ball. */
  XN: SignalState;
  /** Northbound left arrow. */
  NLA: SignalState;
  /** Temple left and right (stage 4 only; empty otherwise). */
  TL: SignalState | '';
  TR: SignalState | '';
}

/** US 78 left-turn arrow face (legacy mlState). */
export function mlFace(S: Pick<SimState, 'heads'>): SignalState {
  const a = S.heads.ML.s;
  const b = S.heads.M.s;
  if (a === 'G') return 'G';
  if (a === 'Y' || b === 'Y') return 'Y';
  return b === 'G' ? 'F' : 'R';
}

/** Southbound ball (TS under the unified signal, XS otherwise). */
export function sbBall(S: Pick<SimState, 'heads' | 'stage'>): SignalState {
  return S.heads[S.stage === 4 ? 'TS' : 'XS'].s;
}

/** Southbound left arrow face (legacy sbArrowState). */
export function sbArrowFace(S: Pick<SimState, 'heads' | 'stage'>): SignalState {
  if (S.stage === 4 && S.heads.TSL) return S.heads.TSL.s;
  const x = sbBall(S);
  return x === 'G' ? 'F' : x === 'Y' ? 'Y' : 'R';
}

/** Northbound left arrow face (legacy nlaState). */
export function nlaFace(S: Pick<SimState, 'heads'>): SignalState {
  return S.heads.NLA.s;
}

/** What a face shows for a movement the engine holds: red, or the yellow that is clearing it. */
const heldFace = (shown: SignalState): SignalState => (shown === 'Y' ? 'Y' : 'R');

/**
 * What every face shows. `S.held` and `S.t` are read when the state has them (a simulation that corrects KI-40
 * writes S.held each step); a state without them, or with a record from another instant (just after a reset), gets
 * the legacy mapping.
 */
export function displayedIndications(
  S: Pick<SimState, 'heads' | 'stage'> & Partial<Pick<SimState, 'held' | 't' | 'highway'>>,
): DisplayedIndications {
  const H = S.heads;
  const st4 = S.stage === 4;
  const held = S.held && S.held.t === S.t ? S.held : null;
  const ml = mlFace(S);
  const sbl = sbArrowFace(S);
  const nla = nlaFace(S);
  // KI-64 (versions that correct it, which record the clearance): a held movement's face shows the yellow that clears
  // it when the hold began, then red for the whole hold; without the record, red or whatever yellow the face's own
  // heads show (KI-40), which flashed red, yellow, red when US 78 cleared during a hold.
  const clear = held?.clear;
  const heldAt = (key: 'EL' | 'WR', shown: SignalState): SignalState =>
    clear ? (S.t! < (clear[key] ?? -Infinity) ? 'Y' : 'R') : heldFace(shown);
  return {
    M: H.M.s,
    EBT: highwayHead(S, 'EB0').s,
    WBT: highwayHead(S, 'WB0').s,
    ML: ml,
    EBL: held?.EL ? heldAt('EL', ml) : S.highway?.opposing === 'EL' ? S.highway.arrow.s : ml,
    WBL: S.highway?.opposing === 'WL' ? S.highway.arrow.s : ml,
    WBR: held?.WR ? heldAt('WR', H.M.s) : H.M.s,
    SB: sbBall(S),
    // A left the plan prohibits has a red arrow; one it protects has no flashing arrow, only its green and yellow.
    SBL: held?.SL ? 'R' : sbl,
    XN: H.XN.s,
    NLA: held?.NL && (nla === 'F' || (nla === 'Y' && clear && !clear.NL)) ? 'R' : nla,
    TL: st4 ? H.TL.s : '',
    TR: st4 ? H.TR.s : '',
  };
}

// Railroad crossing hardware as the page draws it (legacy draw and render3d each carried a copy of these two rules).
// Renderers read them here and keep only their own easing of the arms toward the target.
//
// KNOWN DISCREPANCY (preserved, KI-22 in docs/engineering/known-issues.md): the arms start down 14 s (unified signal)
// or 5 s (stages 1 to 3) after preemption starts, the legacy page's literals. The engine counts the gates as down at
// gateOn() (src/signals/crossing.ts), 12 s or 3 s from data/timing/railroad.json, so for about 2 s the picture shows
// the arms up while vehicles respond to lowered gates; the drawn timing also does not follow the data file. Display
// only: no simulated result depends on it.

/** Gate-arm target: 1 (down) once preemption has run 14 s (unified signal) or 5 s (stages 1 to 3), otherwise 0. */
export function gateArmTarget(S: Pick<SimState, 'pre' | 't' | 'stage'>): 0 | 1 {
  return S.pre && S.t >= S.pre.start + (S.stage === 4 ? 14 : 5) ? 1 : 0;
}

/**
 * Crossing flashers during preemption: 0 or 1, the flasher that is lit, alternating every 0.5 s of simulated time;
 * -1 when there is no preemption (both dark).
 */
export function flasherPhase(S: Pick<SimState, 'pre' | 't'>): number {
  return S.pre ? Math.floor(S.t * 2) % 2 : -1;
}
