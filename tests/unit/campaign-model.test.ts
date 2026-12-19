import study from '../../study/results/corrected/3.1.5/path-a.json' with { type: 'json' };
import config from '../../study/configs/path-a.json' with { type: 'json' };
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
  it('uses the frozen Path A maxima and protection for each peak', () => {
    const am = scenario(4, '2023AM');
    expect(am.sim.version).toBe('3.1.5');
    expect(am.plan).toBe('Path A · 62/30/12/18/16');
    expect(am.sim.K.split).toBe(false);
    expect(am.sim.K.noSBL).toBe(false);
    expect(am.sim.K.noSL).toBe(false);
    expect(am.sim.K.noTW).toBe(false);
    expect([am.sim.K.mainMax, am.sim.K.entryMax, am.sim.K.nlMax, am.sim.K.templeMax, am.sim.K.leftMax]).toEqual([
      62, 30, 12, 18, 16,
    ]);

    const pm = scenario(4, '2023PM');
    expect(pm.plan).toBe('Path A · 72/24/9/17/16');
    expect(pm.sim.K.split).toBe(false);
    expect(pm.sim.K.noSBL).toBe(false);
    expect(pm.sim.K.noSL).toBe(false);
    expect(pm.sim.K.noTW).toBe(false);
    expect(pm.sim.K.twHold).toBe(true);
    expect(pm.sim.K.nlProt).toBe(true);
    expect([pm.sim.K.mainMax, pm.sim.K.entryMax, pm.sim.K.nlMax, pm.sim.K.templeMax, pm.sim.K.leftMax]).toEqual([
      72, 24, 9, 17, 16,
    ]);
  });

  it('publishes all four matched cells from a clean release build', () => {
    expect(study.provenance).toMatchObject({
      simulationVersion: '3.1.5',
      gitDirty: false,
      allowDirty: false,
      config: 'study/configs/path-a.json',
    });
    expect(study.rows.map((r) => [r.profile, r.stage]).sort()).toEqual([
      ['2023AM', 1],
      ['2023AM', 4],
      ['2023PM', 1],
      ['2023PM', 4],
    ]);
    for (const row of study.rows) {
      expect(row).toMatchObject({ load: 1, reps: 5, dur: 3600, delayAll: { n: 5 }, left: { n: 5 } });
      expect(published).toContain(row.delayAll.mean + ' ± ' + row.delayAll.ci);
    }
  });
  it('matches the headless study plans to both live peaks', () => {
    for (const profile of ['2023AM', '2023PM'] as const) {
      const { K } = scenario(4, profile).sim;
      expect(config.groups.find((g) => g.profiles.includes(profile))?.alternatives).toEqual([
        { stage: 1, plan: 'placeholder' },
        {
          stage: 4,
          plan: {
            name: 'Path A ' + profile.slice(4),
            max: [K.mainMax, K.entryMax, K.nlMax, K.templeMax, K.leftMax],
            split: K.split,
            twHold: K.twHold,
            nlProt: K.nlProt,
          },
        },
      ]);
    }
  });

  it('restricts zero vehicles and records zero track or zone stops over the 5-minute warm-up in AM and PM', () => {
    for (const profile of ['2023AM', '2023PM'] as const) {
      const run = scenario(4, profile);
      run.sim.advance(300);
      // 3.1.5, seed 20261212, with the campaign's tracked starter car.
      const { veh, counters } = run.sim.S;
      expect({ active: veh.length, stopped: veh.filter((v) => v.v < 0.5).length, turns: counters.turns }).toEqual(
        profile === '2023AM' ? { active: 53, stopped: 17, turns: 51 } : { active: 69, stopped: 35, turns: 48 },
      );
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

  it('identifies the widened alternative and all-turn service on the frozen site', () => {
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

    expect(published).toContain('3.1.5');
    expect(demo).toContain('150 m');
    expect(home).toContain('3.6 metres');
  });
});
