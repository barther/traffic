// KI-19: a replicated set with scripted events applies the events to its first seed only. The legacy runSet gave
// every seed a shallow copy of the options, so all runs shared the same event objects, and runOne marks an event done
// on its object when it fires: by the second seed every event that fired in the first seed is done and is skipped
// (a 'stall' event that found no southbound vehicle resets its mark and can still fire later; the sets here use none). The migrated runner
// keeps this for exact reproduction (docs/engineering/known-issues.md). These sets with events are not in the captured
// baselines, so they run live on the migrated runner and on the legacy study script, and must agree exactly; the
// quirk itself is then shown by rebuilding the set from single runs.
import { describe, expect, it } from 'vitest';
import { SEEDS } from '../../study/runner/plans.ts';
import { aggregateSet, runOne, runSet } from '../../study/runner/run.ts';
import type { RunOptions, SetResult, StudyEvent } from '../../study/runner/types.ts';
import { pinned } from './support/pinned.ts';
import { identical, legacyCore, legacyStudy, type Loose } from '../support/legacy.ts';

const legacyEngine = { createSim: legacyCore.createSim };

/** Sets with scripted events (a train and a detector failure; a train and a blocked exit), two and three seeds. */
const CONFIGS: RunOptions[] = [
  {
    stage: 4,
    profile: '2023PM',
    plan: { max: [60, 24, 8, 8, 16], split: false, noSBL: true },
    planName: 'P60/24/8/8/16',
    seeds: 3,
    warm: 60,
    dur: 360,
    events: [
      { type: 'fault', on: true, at: 30 },
      { type: 'train', dir: 1, at: 60 },
      { type: 'fault', on: false, at: 240 },
    ],
  },
  {
    stage: 1,
    profile: '2053AM',
    plan: 'placeholder',
    seeds: 2,
    warm: 60,
    dur: 300,
    events: [
      { type: 'train', dir: -1, at: 45 },
      { type: 'block', on: true, at: 100 },
      { type: 'block', on: false, at: 160 },
    ],
  },
];

/**
 * A migrated set row without the identifying fields the migrated runner adds only when they are set (elBay, ntor,
 * trainEvery, events): the legacy rows never carry them.
 */
function legacyFields(row: SetResult): Loose {
  const { elBay: _elBay, ntor: _ntor, trainEvery: _trainEvery, events: _events, ...rest } = row;
  return rest;
}

const label = (o: RunOptions): string => `stage ${o.stage} ${o.profile}, ${o.seeds} seeds`;

describe('KI-19: replicated sets with scripted events', () => {
  for (const o of CONFIGS) {
    it(`${label(o)}: the migrated runner gives the legacy study script's result exactly`, () => {
      const migrated = structuredClone(o);
      const legacy = structuredClone(o);
      const a = runSet(pinned(migrated));
      const b = legacyStudy.runSet(legacyEngine, legacy);
      expect(legacyStudy.SEEDS.slice(0, o.seeds)).toEqual(SEEDS.slice(0, o.seeds));
      expect(identical(legacyFields(a), b).diff).toEqual([]);
      // Both runners leave the done marks on the caller's event objects, shared by every seed of the set.
      const marks = (evs: StudyEvent[] | undefined): unknown[] => (evs ?? []).map((e) => e.done);
      expect(marks(migrated.events)).toEqual(o.events!.map(() => true));
      expect(marks(legacy.events)).toEqual(marks(migrated.events));
    });

    it(`${label(o)}: the events reach the first seed only`, () => {
      const set = runSet(pinned(structuredClone(o)));
      const seeds = SEEDS.slice(0, o.seeds);
      const run = (seed: number, withEvents: boolean): ReturnType<typeof runOne> =>
        runOne(pinned({ ...structuredClone(o), seed, events: withEvents ? structuredClone(o.events) : undefined }));
      // The set is the first seed with its events and every other seed without them...
      const firstOnly = aggregateSet(
        structuredClone(o),
        seeds.map((seed, i) => run(seed, i === 0)),
      );
      expect(identical(set, firstOnly).diff).toEqual([]);
      // ...and not what every seed with the events would give.
      const everySeed = aggregateSet(
        structuredClone(o),
        seeds.map((seed) => run(seed, true)),
      );
      expect(identical(set, everySeed).ok).toBe(false);
    });
  }
});
