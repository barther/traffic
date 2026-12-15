// Railroad crossing state queries (legacy gateOn, trainClearAt) and the crossing's timing (data/timing/railroad.json).
//
// gateOn() is the one thing the engine knows about the crossing's warning devices: from that moment a road vehicle
// that can still stop does not pass the gate line (src/simulation/behavior.ts, occupancy.ts), and the unified signal
// stops waiting for the approach to empty (preemption.ts). The legacy engine calls it "the gates are down". Nothing in
// the engine needs the arms to be horizontal then, and they cannot be: at stages 1 to 3 it comes 3 s after the call.
// The crossing sequence (crossing-sequence.ts) therefore takes it for what the engine uses it as, the moment the
// crossing closes to road vehicles, which is when the arms start to come down (KI-44).
import railroad from '../../data/timing/railroad.json' with { type: 'json' };
import type { Sim, SimState, Train } from '../simulation/types.ts';

const P = railroad.parameters;

/**
 * Times of the crossing sequence, seconds (data/timing/railroad.json, every one an assumption). closeDelay and
 * unifiedCloseDelay are the engine's gate delays (RAIL.gateDelay, RAIL.unifiedGateDelay in parameters.ts), read here
 * from the same file.
 */
export const CROSSING_TIMING = Object.freeze({
  /** Stages 1 to 3: the crossing closes to road vehicles (the arms start down) this long after preemption starts. */
  closeDelay: P.gateDelay.value,
  /** The same under the unified signal (stage 4). */
  unifiedCloseDelay: P.unifiedGateDelay.value,
  /** The flashers operate this long before the arms start to come down. */
  lightsLead: P.lightsLead.value,
  /** The arms take this long to come down. */
  gateDescent: P.gateDescent.value,
  /** The arms take this long to go up, from the release of preemption. */
  gateRise: P.gateRise.value,
});

/** When the train's last unit plus 8 m has passed the crossing. */
export function trainClearAt(tr: Train): number {
  return tr.arriveAt + (tr.len + 8) / tr.speed;
}

/** The stage's gate delay: the crossing closes to road vehicles this long after preemption starts. */
function closeDelay(S: Pick<SimState, 'stage'>): number {
  return S.stage === 4 ? CROSSING_TIMING.unifiedCloseDelay : CROSSING_TIMING.closeDelay;
}

/**
 * Whether the arms are still on their way up at time t after the last release (S.preEndT): for gateRise seconds from
 * it. The flashers run until they are up.
 */
export function armsRising(S: Pick<SimState, 'preEndT'>, t: number): boolean {
  return S.preEndT != null && t >= S.preEndT && t < S.preEndT + CROSSING_TIMING.gateRise;
}

/**
 * When the arms start to come down in the present preemption, as the crossing sequence has it: the start of
 * preemption plus the stage's gate delay; or, for a train called while the arms were still going up after the train
 * before, the start of preemption itself: the flashers never stopped, so the arms turn back at once.
 */
export function closeAt(S: Pick<SimState, 'pre' | 'stage' | 'preEndT'>): number {
  const start = S.pre!.start;
  return armsRising(S, start) ? start : start + closeDelay(S);
}

/**
 * The crossing is closed to road vehicles. The legacy rule ("gates down"): preemption has run for the stage's gate
 * delay. With KI-44 it is what the crossing sequence shows: closed from the moment the arms start down (closeAt)
 * until they are up again after the release. Until then the engine let a vehicle standing at the gate line start the
 * moment preemption ended, under arms that had not moved yet.
 */
export function gateOn(sim: Sim): boolean {
  const S = sim.S;
  if (!sim.B.has('KI-44')) return !!S.pre && S.t >= S.pre.start + closeDelay(S);
  return S.pre ? S.t >= closeAt(S) : armsRising(S, S.t);
}
