// Clearance by conflict area (legacy clearFor). Each movement waits for the vehicles that cross its own path, and for
// nothing else. Time never clears anything.
//   Temple: northbound traffic still short of Temple, and southbound traffic not yet past the Temple merge.
//   Sweetwater: vehicles still turning out of Temple.
//   US 78: every southbound-direction vehicle in the zone, because it would otherwise have to stand short of US 78.
// truth=true reads actual positions; truth=false reads what the detection can see.
import { seen } from '../simulation/detection.ts';
import { boxBusy, nbDir, sbDir, turnBusy } from '../simulation/occupancy.ts';
import type { Sim } from '../simulation/types.ts';

export function clearFor(sim: Sim, nx: string, truth: boolean): boolean {
  const S = sim.S;
  const K = sim.K;
  if (boxBusy(sim) || turnBusy(sim, '')) return false;
  for (let i = 0; i < S.veh.length; i++) {
    const o = S.veh[i];
    if (!truth && !seen(sim, o)) continue;
    if (nx === 'TEMPLE') {
      if (o.path === 'NB' && o.origin !== 'TR' && nbDir(sim, o)) return false;
      if (o.path === 'SB' && o.x > K.tLine + 0.5 && o.x - o.len < K.tlMerge + 2) return false;
    } else if (nx === 'SW' || nx === 'SWN') {
      if (o.path === 'TL' && o.x > K.tStop + 0.3) return false;
      if (K.split && nx === 'SWN' && sbDir(sim, o)) return false; // split: northbound waits for the last southbound vehicle to leave
    } else if (sbDir(sim, o)) return false;
  }
  return true;
}
