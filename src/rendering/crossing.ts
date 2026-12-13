// What the railroad crossing hardware shows (legacy draw and render3d, which each carried a copy of these two rules):
// where the gate arms are heading and which crossing flasher is lit. Both renderers read them from here; each keeps
// only its own easing of the arms toward the target (0.12 per frame on the overhead map, 0.06 in the 3D scene).
//
// This is the page's visual timing, not the engine's. The engine counts the gates as down at gateOn()
// (src/signals/crossing.ts: 12 s after preemption starts under the unified signal, 3 s otherwise, from
// data/timing/railroad.json). The arms here start down at the legacy page's literals, 14 s and 5 s, which is 2 s
// later with the current data. Neither rule affects the simulation. Their natural home is next to gateOn() in
// src/signals/crossing.ts; they are kept here for now because this change does not touch src/signals.
import type { SimState } from '../simulation/types.ts';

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
