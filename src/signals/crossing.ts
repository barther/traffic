// Railroad crossing state queries (legacy gateOn, trainClearAt).
import { RAIL } from '../simulation/parameters.ts';
import type { Sim, Train } from '../simulation/types.ts';

/** When the train's last unit plus 8 m has passed the crossing. */
export function trainClearAt(tr: Train): number {
  return tr.arriveAt + (tr.len + 8) / tr.speed;
}

/** Gates are down: preemption has run long enough for the gate arms to have descended. */
export function gateOn(sim: Sim): boolean {
  const S = sim.S;
  return !!S.pre && S.t >= S.pre.start + (S.stage === 4 ? RAIL.unifiedGateDelay : RAIL.gateDelay);
}
