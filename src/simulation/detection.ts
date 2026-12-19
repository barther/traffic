// What the controller's detection reports (legacy seen, readCalls). Calls are recomputed every step from vehicle
// positions over each detector.
import { dual, leftFile } from './path-a.ts';
import { log } from './state.ts';
import { inBox, occ } from './occupancy.ts';
import type { Calls, Sim, Vehicle } from './types.ts';

/**
 * What the zone watch reports. With the upstream detection failed, only the loops past the tracks and the US 78
 * intersection itself still see anything.
 */
export function seen(sim: Sim, o: Pick<Vehicle, 'path' | 'x' | 'len'>): boolean {
  const K = sim.K;
  if (!sim.S.flags.fault) return true;
  if (inBox(sim, o)) return true;
  return o.path === 'SB' && o.x > K.cN && o.x - o.len < K.boxS;
}

/**
 * Reads every detector and returns the calls. c: southbound stop bar at US 78; nb: northbound stop bar; b: advance
 * detector north of the railroad (stages 3 and 4); a: north of Temple (stage 4); d, e: Temple left and right; el, wl:
 * US 78 left-turn bays; nl: northbound left; fb: fallback recall after a detector failure alarm; recall: stage 2
 * southbound recall. Also raises the detector-failure alarm 5 s after the failure.
 */
export function readCalls(sim: Sim): Calls {
  const S = sim.S;
  const K = sim.K;
  const st = S.stage;
  const f = S.flags.fault && st >= 3;
  if (f) {
    if (S.faultSince == null) S.faultSince = S.t;
    if (!S.alarm && S.t - S.faultSince >= 5) {
      S.alarm = true;
      log(sim, 'ALARM: upstream detection offline. Falling back to southbound recall.', 'bad');
    }
  } else {
    S.faultSince = null;
    S.alarm = false;
  }
  const c: Calls = {
    c: occ(sim, 'SB', K.cN, K.xLine + 0.5),
    nb: occ(sim, 'NB', K.nbLoop, K.nbLine + 0.5),
    b: st >= 3 && !f && occ(sim, 'SB', K.bN, K.bS),
    a: st === 4 && !f && occ(sim, 'SB', K.aN, K.aS),
    d: st === 4 && occ(sim, 'TL', K.tStop - 14, K.tStop + 0.5),
    e: st === 4 && occ(sim, 'TR', (K.trStop ?? K.tStop) - 14, (K.trStop ?? K.tStop) + 0.5),
    el: occ(sim, 'EL', sim.G.elLoop[0], sim.G.elLoop[1]),
    wl: occ(sim, 'WL', sim.G.wlLoop[0], sim.G.wlLoop[1]),
    nl: occ(sim, 'NL', sim.G.nlLoop[0], sim.G.nlLoop[1]),
    fb: f && S.alarm,
    recall: st === 2,
  };
  if (dual(sim)) {
    const presence = (left: boolean) =>
      !f && S.veh.some((v) => v.path === 'SB' && leftFile(v.turn) === left && v.x > K.aN && v.x - v.len < K.aS);
    c.a = presence(false);
    c.sl = presence(true);
  }
  if (c.b) S.lastB = S.t;
  S.calls = c;
  return c;
}
