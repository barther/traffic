// Engineering criteria for the model's own safety checks and measurements, run on the engine rather than read from a
// published dataset. Each states what the check should do; the model does not do it, so each is `it.fails` with its
// known issue (docs/engineering/known-issues.md). A criterion is never relaxed to make it pass.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { expandConfig } from '../../study/runner/config.ts';
import { shortHash } from '../../study/runner/output.ts';
import { migratedEngine, runOne, type EngineFactory } from '../../study/runner/run.ts';
import type { RunOptions } from '../../study/runner/types.ts';
import rail from '../../study/configs/rail.json' with { type: 'json' };
import type { Loose } from '../support/legacy.ts';

/** The published rail study's run of one scenario at one stage and seed (its options exactly, from the config). */
function railRun(scenario: string, stage: number, rep: number): RunOptions {
  const job = expandConfig(rail as never, shortHash).find(
    (j) => j.kind === 'rail' && j.scenario === scenario && j.stage === stage,
  )!;
  return structuredClone(job.units[rep].options);
}

/** An engine factory that calls `after(sim)` after every step, to watch a study run from outside. */
const watching = (after: (sim: Loose, before: Loose) => void): EngineFactory => ({
  createSim() {
    const sim = migratedEngine.createSim() as Loose;
    const step = sim.step.bind(sim);
    sim.step = () => {
      const before = { st4: sim.S.st4, pre: !!sim.S.pre };
      step();
      after(sim, before);
    };
    return sim as never;
  },
});

describe('the train arrival check', () => {
  it.fails('a vehicle on the tracks while a train is at the crossing stops the run (KI-27)', () => {
    const sim = createSim() as Loose;
    sim.setStage(1);
    sim.addTrain(1);
    const tr = sim.S.trains[0];
    while (!tr.checked) sim.step();
    // The check has run (0.4 s before arrival) and found the tracks empty. Now a vehicle stands on them.
    const K = sim.K;
    const v = sim.add('SB', 'car');
    v.x = (K.trkN + K.trkS) / 2 + v.len / 2;
    v.v = 0;
    v.stall = { x: v.x, until: 1e9 };
    while (sim.S.t < sim.trainClearAt(tr)) sim.step();
    expect(v.x > K.trkN && v.x - v.len < K.trkS).toBe(true);
    expect(sim.S.halt).toBeTruthy();
  });
});

describe('detector failure at stage 4', () => {
  it.fails(
    'every release of Sweetwater with the upstream detection failed is a timed clearance, counted as unverified (KI-28)',
    () => {
      const o = { ...railRun('detector failure, whole hour', 4, 1), dur: 1200 };
      let direct = 0;
      const r = runOne(
        o,
        watching((sim, before) => {
          if (sim.S.flags.fault && before.st4 === 'MAIN' && (sim.S.st4 === 'SW' || sim.S.st4 === 'SWN')) direct++;
        }),
      );
      expect(r.unverified).toBeGreaterThan(0);
      expect(direct).toBe(0);
    },
  );
});

describe('the zone alarm at stage 4', () => {
  it.fails('a northbound vehicle standing on the tracks raises the zone alarm (KI-29)', () => {
    const o = { ...railRun('eastbound train', 4, 0), events: [], dur: 800 };
    let stalled: Loose | null = null;
    let stood = 0;
    let alarm = false;
    runOne(
      o,
      watching((sim) => {
        const S = sim.S;
        const K = sim.K;
        if (!stalled && S.t >= (o.warm ?? 300) + 600) {
          stalled =
            S.veh
              .filter((v: Loose) => v.path === 'NB' && v.x < K.nbTrkA - 5 && v.v > 1)
              .sort((a: Loose, b: Loose) => b.x - a.x)[0] ?? null;
          if (stalled) stalled.stall = { x: (K.nbTrkA + K.nbTrkB) / 2 + stalled.len / 2, until: S.t + 90 };
        }
        if (stalled && stalled.v < 0.1 && stalled.x > K.nbTrkA && stalled.x - stalled.len < K.nbTrkB) stood += K.dt;
        if (S.zoneAlarm) alarm = true;
      }),
    );
    expect(stood).toBeGreaterThan(30);
    expect(alarm).toBe(true);
  });
});

describe('the stalled-vehicle scorecard test', () => {
  it.fails('passes only once both vehicles that waited behind the stall have been served (KI-30)', () => {
    const sim = createSim() as Loose;
    sim.setStage(4);
    sim.startTest('zone-stall');
    const S = sim.S;
    while (!S.test.done && S.t < 600) sim.step();
    expect(S.test.status).toBe('pass');
    expect(S.test.vA.done).toBe(true);
    expect(S.test.vT.done).toBe(true);
  });
});

describe('recovery after a train (study measurement)', () => {
  it.fails(
    "a train's recovery is the same whether or not another train follows before the queue has recovered (KI-31)",
    () => {
      // Existing signal, first seed: the first (eastbound) train is identical in both runs until the second is called.
      const one = runOne({ ...railRun('eastbound train', 1, 0), dur: 1500 });
      const two = runOne({ ...railRun('two trains, 5 min apart', 1, 0), dur: 1500 });
      expect(one.recovery[0]).toBeGreaterThan(400);
      expect(two.recovery[0]).toBeCloseTo(one.recovery[0], 0);
    },
  );
});
