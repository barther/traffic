// Model validation that needs no field data: determinism, independent random streams, conservation of vehicles
// (no arrival is ever discarded), and the documented handling of prohibited movements.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { rgen } from '../../src/simulation/random.ts';
import { canonicalState } from '../regression/support/state-digest.mjs';

function run(
  seed: number,
  stage: number,
  profile: string,
  steps: number,
  setup?: (sim: ReturnType<typeof createSim>) => void,
): ReturnType<typeof createSim> {
  const sim = createSim();
  sim.S.seed = seed;
  sim.S.profile = profile;
  sim.S.flags.traffic = 3;
  sim.setStage(stage);
  setup?.(sim);
  for (let i = 0; i < steps; i++) sim.step();
  return sim;
}

describe('determinism', () => {
  it('the same seed and configuration give a bit-identical state', () => {
    expect(canonicalState(run(5, 4, '2023PM', 6000).S)).toBe(canonicalState(run(5, 4, '2023PM', 6000).S));
  });
  it('a different seed gives a different run', () => {
    expect(canonicalState(run(5, 4, '2023PM', 6000).S)).not.toBe(canonicalState(run(6, 4, '2023PM', 6000).S));
  });
  it('each arrival stream draws independently of the others', () => {
    const a = createSim();
    const b = createSim();
    const xs = Array.from({ length: 50 }, () => rgen(a.context, 'EB0'));
    const ys = Array.from({ length: 50 }, () => {
      rgen(b.context, 'SB');
      rgen(b.context, 'D');
      return rgen(b.context, 'EB0');
    });
    expect(ys).toEqual(xs);
  });
  it('signal timing does not change the arrivals (the same vehicles arrive under any plan)', () => {
    const ids = (sim: ReturnType<typeof createSim>): string[] => {
      const seen: string[] = [];
      for (let i = 0; i < 12000; i++) {
        sim.step();
        for (const e of sim.S.pend) if (!seen.includes(`${e.path}@${e.t}`)) seen.push(`${e.path}@${e.t}`);
        for (const v of sim.S.veh)
          if (v.t0 != null && !seen.includes(`${v.origin}@${v.t0}`)) seen.push(`${v.origin}@${v.t0}`);
      }
      return seen;
    };
    const a = createSim();
    const b = createSim();
    for (const s of [a, b]) {
      s.S.profile = '2023AM';
      s.S.flags.traffic = 3;
      s.setStage(4);
    }
    b.K.mainMax = 80;
    b.K.entryMax = 16;
    const arrivalsA = ids(a);
    const arrivalsB = ids(b);
    // Compare the arrival schedule generated so far by both (it can only differ if timing leaked into demand).
    const n = Math.min(arrivalsA.length, arrivalsB.length);
    expect(n).toBeGreaterThan(100);
    expect(new Set(arrivalsA.slice(0, n))).toEqual(new Set(arrivalsB.slice(0, n)));
  });
});

describe('conservation of vehicles', () => {
  for (const [stage, profile] of [
    [1, '2023PM'],
    [3, '2053AM'],
    [4, '2053PM'],
  ] as const)
    it(`stage ${stage}, ${profile}: every vehicle created either finished its trip or is still in the network`, () => {
      const sim = run(71, stage, profile, 24000);
      const S = sim.S;
      const finished = Object.values(S.perf.trip as Record<string, { n: number }>).reduce((a, d) => a + d.n, 0);
      expect(S.nid).toBe(finished + S.veh.length);
      // Arrivals that could not enter yet are kept, in order, not dropped.
      for (let i = 1; i < S.pend.length; i++)
        if (S.pend[i].path === S.pend[i - 1].path) expect(S.pend[i].t).toBeGreaterThanOrEqual(S.pend[i - 1].t);
    });
});

describe('KI-05: prohibited movements are removed from demand, not rerouted', () => {
  it('with southbound lefts prohibited, fewer southbound vehicles arrive on the same seed', () => {
    const count = (noSBL: boolean): number => {
      const sim = createSim();
      sim.S.seed = 71;
      sim.S.profile = '2023AM';
      sim.S.flags.traffic = 3;
      sim.setStage(4);
      sim.K.noSBL = noSBL;
      const seen = new Set<number>();
      for (let i = 0; i < 36000; i++) {
        sim.step();
        for (const v of sim.S.veh) if (v.origin === 'SB') seen.add(v.id);
      }
      return seen.size + sim.S.pend.filter((e) => e.path === 'SB').length;
    };
    const all = count(false);
    const prohibited = count(true);
    // The drivers who would have turned left are not sent another way: they never arrive.
    expect(prohibited).toBeLessThan(all);
  });
});
