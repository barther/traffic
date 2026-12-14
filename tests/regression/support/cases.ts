// Shared runner for the baseline cases: every case is re-executed on the migrated engine and must equal the result
// captured from the legacy engine exactly (full precision, key order included).
import { expect, it } from 'vitest';
import { runOne, runSet } from '../../../study/runner/run.ts';
import type { RunOptions } from '../../../study/runner/types.ts';
import { baseline, identical, type Loose } from '../../support/legacy.ts';
import { pinned } from './pinned.ts';

interface Case {
  id: string;
  options: RunOptions;
  result: Loose;
}

/** Defines one test per case of a baseline file, for shard `shard` of `shards` (spreads long files over workers). */
export function studyCases(file: 'runs.json' | 'sets.json', shard = 0, shards = 1): void {
  const cases = baseline<Case[]>(file).filter((_, i) => i % shards === shard);
  for (const c of cases)
    it(c.id, () => {
      const o = pinned(structuredClone(c.options));
      const r = file === 'sets.json' ? runSet(o) : runOne(o);
      const { ok, diff } = identical(r, c.result);
      expect(diff, `${c.id} differs from the legacy baseline`).toEqual([]);
      expect(ok).toBe(true);
    });
}
