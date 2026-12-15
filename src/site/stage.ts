// What the place itself looks like at each plan stage, as far as the stage changes it. Stages 1 to 3 are the existing
// arrangement: the existing signal at US 78, Temple Street under stop control, every stop bar that is painted today.
// Stage 4 is the proposed unified signal: one intersection from the stop line north of Temple Street to US 78, the
// track included.
//
// This is a description of the drawing, read by the scene (the painted stop bars) and by the equipment (the stop sign
// and the proposed signal). It decides nothing a simulation decides: where vehicles stop is the engine's
// (src/simulation/routing.ts, lineOf), and tests/unit/site-signals.test.ts checks that the two agree.

/** The plan stage of the proposed unified signal. */
export const UNIFIED_STAGE = 4;

/**
 * Lanes of data/site/roadway.json whose painted stop bar lies INSIDE the unified intersection and is not a stop line
 * of the proposal: the southbound bar at the track, the southbound bar at US 78 and the northbound bar before the
 * track. Under the unified signal southbound traffic is controlled at the bar north of Temple Street and northbound
 * traffic at US 78, and nobody is meant to stop between: these three bars are not drawn at stage 4.
 *
 * The Temple Street bar stays: the engine stops Temple Street traffic at the same line at every stage (K.tStop), so
 * under the unified signal it is that approach's signal stop line.
 */
export const INTERIOR_STOP_BARS: readonly string[] = ['sww-x-sb-box', 'sww-x-sb-us78', 'sww-x-nb-bar'];

export interface StageArrangement {
  /** The plan stage, 1 to 4. */
  stage: number;
  /** The proposed unified signal's equipment stands (stage 4). */
  unified: boolean;
  /** The Temple Street stop sign stands (stages 1 to 3). */
  stopSign: boolean;
  /** Lanes whose stop bar is not painted at this stage. */
  hiddenStopBars: readonly string[];
}

/** The arrangement at a stage. No stage given (no simulation connected): the existing arrangement. */
export function stageArrangement(stage: number | null | undefined): StageArrangement {
  const unified = stage === UNIFIED_STAGE;
  return {
    stage: stage ?? 1,
    unified,
    stopSign: !unified,
    hiddenStopBars: unified ? INTERIOR_STOP_BARS : [],
  };
}
