// The page's timing-plan menu and watched tests against the study runner and the scorecard's fresh engine. Both
// differences are legacy behaviour kept on purpose (docs/engineering/known-issues.md):
//   KI-17: the page's applyPlan sets K.swMax = max(28, plan Sweetwater max) and leaves K.nbMax as a previous split plan
//          set it; the study runner sets K.swMax = max(K.swMax, plan Sweetwater max) on a fresh engine.
//   KI-20: a watched test runs on the page's engine, which keeps the chosen plan and the demand multiplier S.load
//          (reset() does not touch it), while the scorecard runs each test in a fresh engine.
// These tests pass while the behaviour is preserved; changing it makes them fail, which is intended.
// KI-33 (the page's controls stay live during a watched test) is a criterion run on every behaviour version
// (tests/support/versions.ts): `it.fails` on a version that does not correct it.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { behaviorOf } from '../../src/simulation/version.ts';
import { applyPlan, PLAN_LIST } from '../../src/ui/controls.ts';
import { runOne as runStudy, type EngineFactory } from '../../study/runner/run.ts';
import { legacyCore, type Loose } from '../support/legacy.ts';
import { criterion } from '../support/versions.ts';

describe('KI-17: the page and the study apply timing plans differently', () => {
  it('the page sets K.swMax to max(28, plan Sweetwater max), discarding a raised value', () => {
    const sim = createSim();
    sim.K.swMax = 40;
    applyPlan(sim.K, 'P2023AM');
    expect(PLAN_LIST.find((p) => p.id === 'P2023AM')?.max[1]).toBe(24);
    expect(sim.K.swMax).toBe(28);
  });

  it('the study keeps a raised K.swMax (max(K.swMax, plan Sweetwater max)); on a fresh engine both give 28', () => {
    const swMaxAfter = (preset: number | null): number => {
      let captured: ReturnType<typeof createSim> | null = null;
      const factory: EngineFactory = {
        createSim: () => {
          const s = createSim();
          if (preset != null) s.K.swMax = preset;
          captured = s;
          return s;
        },
      };
      runStudy(
        {
          stage: 4,
          profile: '2023AM',
          plan: { max: [45, 24, 8, 8, 16], split: false, noSBL: true },
          seed: 1,
          warm: 1,
          dur: 1,
        },
        factory,
      );
      return (captured as unknown as ReturnType<typeof createSim>).K.swMax;
    };
    expect(swMaxAfter(40)).toBe(40);
    expect(swMaxAfter(null)).toBe(28);
    const fresh = createSim();
    applyPlan(fresh.K, 'P2023AM');
    expect(fresh.K.swMax).toBe(28);
  });

  it('choosing a non-split plan after a split plan leaves K.nbMax from the split plan', () => {
    const sim = createSim();
    const before = sim.K.nbMax;
    applyPlan(sim.K, 'S2023AM');
    expect(sim.K.nbMax).toBe(32);
    expect(sim.K.split).toBe(true);
    applyPlan(sim.K, 'P2023AM');
    expect(sim.K.split).toBe(false);
    expect(sim.K.nlMax).toBe(8);
    expect(sim.K.nbMax).toBe(32);
    expect(before).not.toBe(32);
  });
});

describe('KI-20: a watched test keeps the demand multiplier the scorecard does not', () => {
  function heavy(engine: Loose, load: number | null): { status: string; load: number } {
    const sim = engine.createSim();
    sim.setStage(4);
    if (load != null) sim.S.load = load;
    sim.startTest('heavy');
    const kept = sim.S.load;
    for (let i = 0; i < 40000 && !sim.S.test.done; i++) sim.step();
    expect(sim.S.test.done).toBe(true);
    return { status: sim.S.test.status, load: kept };
  }

  for (const [name, engine] of [
    ['migrated', { createSim }],
    ['legacy', legacyCore],
  ] as const)
    it(`${name} engine: startTest keeps S.load, and "Sustained heavy traffic" at stage 4 fails fresh and passes at 0.5`, () => {
      expect(heavy(engine, null).status).toBe('fail');
      const half = heavy(engine, 0.5);
      expect(half.load).toBe(0.5);
      expect(half.status).toBe('pass');
    });
});

describe('KI-33: the page stays live while a test is watched', () => {
  criterion(
    'KI-33',
    'a watched test judges the vehicle it started with, whatever the page sends meanwhile',
    (version) => {
      const sim = createSim({ version });
      sim.setStage(4);
      sim.startTest('lone-car');
      for (let i = 0; i < 20 * 5 && !sim.S.tracked; i++) sim.step();
      const own = sim.S.tracked;
      expect(own).toBeTruthy();
      // The page's "send a car" button, pressed 10 s into the test, once the entry is free (src/ui/controls.ts send()).
      for (let i = 0; i < 20 * 10; i++) sim.step();
      expect(sim.S.test!.done).toBe(false);
      const sent = sim.add('SB', 'car', { cautious: true, tracked: true });
      expect(sent).toBeTruthy();
      // The car sent meanwhile breaks down where it is and is never served.
      sent!.stall = { x: sent!.x, until: 1e9 };
      for (let i = 0; i < 20 * 600 && !sim.S.test!.done; i++) sim.step();
      // The test is about the vehicle it sent: that vehicle was served, so the test passes.
      expect(own!.done).toBe(true);
      expect(sim.S.test!.done).toBe(true);
      expect(sim.S.test!.status).toBe('pass');
    },
  );
});

it('KI-77 extends eight-second page plans only in development and leaves the source plan intact', () => {
  const sim = createSim();
  for (const version of ['1.0.0', '2.0.0', '3.0.0', '3.0.1'] as const) {
    applyPlan(sim.K, 'P2023AM', behaviorOf(version));
    expect(sim.K.templeMax).toBe(version === '3.0.1' ? 14 : 8);
  }
  expect(PLAN_LIST.find((p) => p.id === 'P2023AM')!.max[3]).toBe(8);
});
