// Scripted interactive sessions (the page's controls: stage, plan, traffic, load, trains, failures, insertions,
// scorecard tests) recorded step by step from the legacy engine: the full canonical state, the observable state, head
// and displayed-indication transitions and the event log must be identical at every sample.
import { describe, expect, it } from 'vitest';
import { createPinnedSim } from './support/pinned.ts';
import { runTrace } from './support/scenario-driver.mjs';
import { baseline, identical, type Loose } from '../support/legacy.ts';

const traces = baseline<{ id: string; options: Loose; result: Loose }[]>('traces.json');

describe('interactive traces match the legacy engine', () => {
  for (const t of traces)
    it(t.id, () => {
      const r = runTrace(createPinnedSim, structuredClone(t.options));
      if (JSON.stringify(r) !== JSON.stringify(t.result)) {
        const i = r.digests.findIndex(
          (d: unknown, k: number) => JSON.stringify(d) !== JSON.stringify(t.result.digests[k]),
        );
        expect.fail(
          `${t.id}: first differing sample ${i}: ${JSON.stringify(r.digests[i])} != ${JSON.stringify(t.result.digests[i])}; ${identical(r, t.result).diff.join('; ')}`,
        );
      }
    });
});
