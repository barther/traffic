// Displayed indications: what each signal face shows the driver. Every display (DOM signal panel, overhead canvas,
// 3D scene) reads this one function, so no renderer computes signal logic of its own. The mappings are the legacy
// page's nlaState, mlState and sbArrowState, unchanged, including the known defect described below.
//
// KNOWN DEFECT (preserved for the baseline migration, KI-01 in docs/engineering/known-issues.md): the US 78 left-turn
// faces (ML) show a flashing yellow arrow whenever the US 78 through head is green and the arrow is red. During
// railroad preemption, and during a stage-4 zone hold, US 78 holds green, so the eastbound left face shows a flashing
// yellow arrow while the engine prohibits the movement (permissions.ts, turnLocked). The westbound right is likewise
// held under a green ball (KI-02). Correcting this belongs in a separate, reviewed change.
import type { SignalState, SimState } from '../simulation/types.ts';

export interface DisplayedIndications {
  /** US 78 through ball. */
  M: SignalState;
  /** US 78 left-turn arrow faces (flashing yellow arrow derived from the through ball). */
  ML: SignalState;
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
  const x = sbBall(S);
  return x === 'G' ? 'F' : x === 'Y' ? 'Y' : 'R';
}

/** Northbound left arrow face (legacy nlaState). */
export function nlaFace(S: Pick<SimState, 'heads'>): SignalState {
  return S.heads.NLA.s;
}

export function displayedIndications(S: Pick<SimState, 'heads' | 'stage'>): DisplayedIndications {
  const H = S.heads;
  const st4 = S.stage === 4;
  return {
    M: H.M.s,
    ML: mlFace(S),
    SB: sbBall(S),
    SBL: sbArrowFace(S),
    XN: H.XN.s,
    NLA: nlaFace(S),
    TL: st4 ? H.TL.s : '',
    TR: st4 ? H.TR.s : '',
  };
}
