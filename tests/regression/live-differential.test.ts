// Live differential test: the migrated engine and the frozen legacy engine run side by side on configurations that
// are not in the captured baselines (other seeds, loads, profiles and event timings), and must agree on the full
// canonical state at every sampled step and on every study output field.
import { describe, expect, it } from 'vitest';
import { createPinnedSim as createSim, pinned } from './support/pinned.ts';
import { runOne } from '../../study/runner/run.ts';
import type { RunOptions } from '../../study/runner/types.ts';
import { canonicalState } from './support/state-digest.mjs';
import { identical, legacyCore } from '../support/legacy.ts';

const legacyEngine = { createSim: legacyCore.createSim };

const CONFIGS: RunOptions[] = [
  {
    stage: 1,
    profile: '2031AM',
    load: 1.1,
    plan: 'placeholder',
    seed: 424242,
    warm: 120,
    dur: 420,
    events: [{ type: 'train', dir: 1, at: 60 }],
  },
  {
    stage: 2,
    profile: '2033PM',
    load: 0.9,
    plan: 'split',
    seed: 9,
    warm: 60,
    dur: 480,
    events: [
      { type: 'fault', on: true, at: 30 },
      { type: 'train', dir: -1, at: 200 },
    ],
  },
  {
    stage: 3,
    profile: 'heavy',
    plan: 'nolefts',
    seed: 1234567,
    warm: 90,
    dur: 420,
    events: [
      { type: 'block', on: true, at: 100 },
      { type: 'block', on: false, at: 160 },
    ],
  },
  {
    stage: 4,
    profile: '2051PM',
    load: 1.3,
    plan: { max: [70, 26, 10, 9, 14], split: false, noSBL: true },
    seed: 77,
    warm: 120,
    dur: 480,
    events: [{ type: 'stall', at: 60, for: 45 }],
  },
  {
    stage: 4,
    profile: '2023AM',
    plan: { max: [60, 24, 30, 8, 18], split: true },
    seed: 31,
    warm: 60,
    dur: 420,
    wlBay: 50,
    trackShift: 1.2,
    trainEvery: 300,
  },
  {
    stage: 4,
    profile: '2053AM',
    plan: { max: [45, 24, 8, 8, 16], split: false, noSL: true, twHold: true, nlProt: true },
    seed: 5,
    warm: 60,
    dur: 420,
    ntor: false,
  },
];

describe('migrated engine against the frozen legacy engine', () => {
  for (const [i, o] of CONFIGS.entries())
    it(`study run ${i + 1}: stage ${o.stage} ${o.profile}`, () => {
      const a = runOne(pinned(structuredClone(o)));
      const b = runOne(structuredClone(o), legacyEngine);
      expect(identical(a, b).diff).toEqual([]);
    });

  for (const stage of [1, 2, 3, 4])
    it(`full canonical state, step by step, stage ${stage} with a train, failures and inserted vehicles`, () => {
      const sims = [createSim(), legacyCore.createSim()];
      for (const s of sims) {
        s.S.seed = 1000 + stage;
        s.setStage(stage);
        s.S.flags.traffic = 2;
      }
      for (let i = 0; i < 9000; i++) {
        for (const s of sims) {
          if (i === 1200) s.addTrain(stage % 2 ? 1 : -1);
          if (i === 2000) s.S.flags.fault = true;
          if (i === 3000) s.add('SB', 'semi', { tracked: true });
          if (i === 3100) s.add('NB', 'bus');
          if (i === 4000) s.S.flags.blocked = true;
          if (i === 5200) s.S.flags.blocked = false;
          if (i === 6000) s.S.flags.fault = false;
          s.step();
        }
        if (i % 50 === 0 || i === 8999) {
          const [a, b] = sims.map((s) => canonicalState(s.S));
          if (a !== b) expect.fail(`stage ${stage}: state differs at step ${i} (t=${sims[0].S.t})`);
        }
      }
    });
});
