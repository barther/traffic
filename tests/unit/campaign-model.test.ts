import { describe, expect, it } from 'vitest';
import { demo, published } from '../../src/campaign/demo.ts';
import { home } from '../../src/campaign/home.ts';
import { scenario } from '../../src/campaign/model.ts';

function restrictedMovements(run: ReturnType<typeof scenario>) {
  const ledger = run.sim.S.mv;
  if (!ledger) throw new Error('Campaign requires movement accounting');
  return Object.values(ledger.restricted).reduce((sum, count) => sum + count, 0);
}

describe('campaign Proposed view (all turns allowed) and copy', () => {
  it('uses S2023AM split phasing with all lefts allowed in AM and concurrent 90/24/8/14/12 with twHold+nlProt in PM', () => {
    const am = scenario(4, '2023AM');
    expect(am.plan).toBe('split · 75/24/32/14/16');
    expect(am.sim.K.split).toBe(true);
    expect(am.sim.K.noSBL).toBe(false);
    expect(am.sim.K.noSL).toBe(false);
    expect(am.sim.K.noTW).toBe(false);
    expect([am.sim.K.mainMax, am.sim.K.entryMax, am.sim.K.nbMax, am.sim.K.templeMax, am.sim.K.leftMax]).toEqual([
      75, 24, 32, 14, 16,
    ]);

    const pm = scenario(4, '2023PM');
    expect(pm.plan).toBe('concurrent · 90/24/8/14/12');
    expect(pm.sim.K.split).toBe(false);
    expect(pm.sim.K.noSBL).toBe(false);
    expect(pm.sim.K.noSL).toBe(false);
    expect(pm.sim.K.noTW).toBe(false);
    expect(pm.sim.K.twHold).toBe(true);
    expect(pm.sim.K.nlProt).toBe(true);
    expect([pm.sim.K.mainMax, pm.sim.K.entryMax, pm.sim.K.nlMax, pm.sim.K.templeMax, pm.sim.K.leftMax]).toEqual([
      90, 24, 8, 14, 12,
    ]);
  });

  it('restricts zero vehicles and records zero track or zone stops over the 5-minute warm-up in AM and PM', () => {
    for (const profile of ['2023AM', '2023PM'] as const) {
      const run = scenario(4, profile);
      run.sim.advance(300);
      expect(run.sim.S.halt).toBeNull();
      expect(run.sim.S.counters.blockages).toBe(0);
      expect(run.sim.S.counters.stood).toBe(0);
      expect(restrictedMovements(run)).toBe(0);
    }
  }, 60000);

  it('detects refused demand when the southbound ban is enabled', () => {
    const run = scenario(4, '2023AM');
    run.sim.K.noSBL = true;
    run.sim.advance(5);
    expect(restrictedMovements(run)).toBeGreaterThan(0);
  });

  it('removes southbound-left-ban copy from live 3.0.1 views and notes the P.I. 0013563 3-lane alternative', () => {
    expect(home).not.toContain('prohibits southbound lefts');
    expect(home).toContain('id="console-caption"');
    expect(home).toContain('Today (existing)');
    expect(home).toContain('3-lane cross-section');
    expect(home).toContain('southbound left-turn pocket');

    expect(demo).not.toContain('southbound lefts prohibited');
    expect(demo).not.toContain('southbound left turns prohibited');
    expect(demo).not.toContain('These are not the same cars');
    expect(demo).toContain('same requested traffic demand');
    expect(demo).toContain('all turns allowed');
    expect(demo).toContain('3-lane cross-section');
    expect(demo).toContain('southbound left-turn pocket');

    // Published 1.0.0 table preserves archived figures with clear split vs lefts-prohibited labels.
    expect(published).toContain('lefts prohibited');
    expect(published).toContain('split, all turns allowed');
    expect(published).toContain('58 s');
    expect(published).toContain('69 s');
    expect(published).toContain('202 s');
  });
});
