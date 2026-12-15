// The end of the northbound left's protected arrow under the unified signal, with the left on its green arrow only
// (K.nlProt), on 3.0.1 with and without the correction:
//
//   KI-58  a driver who can no longer stop when the arrow ends goes on, as at the end of any green, rather than being
//          brought to rest at the line in one step.
import { describe, expect, it } from 'vitest';
import type { CorrectionId } from '../../src/simulation/version.ts';
import { engineWith } from '../site/support/behavior.ts';

/** Ten minutes of northbound lefts every 2.5 s and southbound cars every 6 s at stage 4, the left protected only. */
function arrowEnds(remove: CorrectionId[]) {
  const sim = engineWith('3.0.1', { remove });
  sim.setStage(4);
  sim.K.nlProt = true;
  const late: string[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < 20 * 600; i++) {
    if (i % 50 === 0) sim.add('NL', 'car');
    if (i % 120 === 0) sim.add('SB', 'car');
    sim.step();
    for (const v of sim.S.veh)
      if (v.path === 'NL' && v.x > sim.TURN.NL!.stop + 1 && !seen.has(v.id)) {
        seen.add(v.id);
        if (sim.S.heads.NLA.s !== 'G') late.push(sim.S.heads.NLA.s);
      }
  }
  return { hard: sim.S.counters.hard, late };
}

describe('KI-58: the end of a protected-only northbound left arrow', () => {
  it('without KI-58: drivers in the last metres are brought to rest at the line in one step', () => {
    const r = arrowEnds(['KI-58']);
    expect(r.hard).toBeGreaterThan(0);
    expect(r.late).toEqual([]);
  });

  it('with KI-58: no driver is, and those too close to stop go on under the yellow arrow', () => {
    const r = arrowEnds([]);
    expect(r.hard).toBe(0);
    expect(r.late.length).toBeGreaterThan(0);
    for (const s of r.late) expect(s).toBe('Y');
  });
});
