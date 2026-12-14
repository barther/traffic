// Speed choice for one vehicle over one step: start-up reaction from rest, acceleration toward the limit set by
// behaviour (limitFor) and car following (safeV), and braking (legacy moveVehicles, first half of the loop body).
import { limitFor, safeV } from './behavior.ts';
import { rgen } from './random.ts';
import type { Sim, Vehicle } from './types.ts';

/** Updates v.v (and the reaction timer) for this step. Returns the position limit and the distance to it. */
export function behaviorStep(sim: Sim, v: Vehicle): { lim: number; d: number } {
  const S = sim.S;
  const K = sim.K;
  const t = S.t;
  const dt = K.dt;
  const T = v.T;
  const ls = limitFor(sim, v);
  const ld = v._ld as number;
  const lim = Math.min(ls, ld);
  const d = lim - v.x;
  const L = v._L;
  if (v.v < 0.05) {
    // First in line reacts to whatever was holding it. A queued driver reacts to the vehicle ahead starting to move, a
    // little faster.
    const lead = !L || ls <= ld;
    v._lead = lead;
    if (d > 0.6 || (d > 0.03 && !lead && L!.v > 0.05)) {
      if (v.goAt == null) v.goAt = t + (lead ? T.react : T.follow) * v.rf * (0.9 + 0.2 * rgen(sim, 'D'));
      if (t >= v.goAt) {
        v.v = 0.06;
        v.mt = 0;
      } else v.v = 0;
    } else {
      v.goAt = null;
      v.v = 0;
    }
  }
  if (v.v >= 0.05) {
    v.goAt = null;
    v.mt += dt;
    const vs = Math.min(Math.sqrt(6.4 * Math.max(0, ls - v.x)), safeV(sim, ld - v.x, v._lv as number, T));
    const r = v.v / T.vmax;
    let nv = Math.min(v.v + T.a * (1 - 0.5 * r * r) * (v.mt < 0.6 ? 0.5 + v.mt / 1.2 : 1) * dt, T.vmax, vs);
    if (nv < v.v - K.brake * dt) nv = v.v - K.brake * dt;
    v.v = Math.max(0, nv);
  }
  return { lim, d };
}
