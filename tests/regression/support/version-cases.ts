// Regression baselines of the behaviour versions later than 1.0.0 (tests/regression/baselines/<version>/, captured
// deliberately by scripts/regression/capture-version-baselines.ts when the version was released). Version 1.0.0 is
// judged against the legacy engine by the rest of this suite; a later version against its own captured results, so
// that any change to what it computes fails. A behaviour change is a new version, never a re-capture.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { runOne as runTest } from '../../../src/simulation/matrix.ts';
import { TESTS } from '../../../src/simulation/scorecard.ts';
import type { SimulationVersion } from '../../../src/simulation/version.ts';
import { runOne, runSet } from '../../../study/runner/run.ts';
import type { RunOptions } from '../../../study/runner/types.ts';
import { identical, ROOT, type Loose } from '../../support/legacy.ts';

export const BASELINES = resolve(ROOT, 'tests/regression/baselines');

/** The versions with captured baselines of their own (every directory but legacy). */
export const VERSIONS = readdirSync(BASELINES).filter((d) => d !== 'legacy') as SimulationVersion[];

export const readBaseline = (v: string, name: string): Loose =>
  JSON.parse(readFileSync(resolve(BASELINES, v, name), 'utf8'));

/** One test per case of a version's runs.json or sets.json, for shard `shard` of `shards`. */
export function versionCases(v: SimulationVersion, file: 'runs.json' | 'sets.json', shard = 0, shards = 1): void {
  const cases = (readBaseline(v, file) as { id: string; options: RunOptions; result: unknown }[]).filter(
    (_, i) => i % shards === shard,
  );
  for (const c of cases)
    it(c.id, () => {
      const o = { ...structuredClone(c.options), simulation: v };
      const r = file === 'sets.json' ? runSet(o) : runOne(o);
      const { ok, diff } = identical(r, c.result);
      expect(diff, `${c.id} differs from the ${v} baseline`).toEqual([]);
      expect(ok).toBe(true);
    });
}

/** The whole scorecard of a version: every test at every stage, and stage 2 at every recall setting. */
export function versionScorecard(v: SimulationVersion): void {
  it('scorecard: every test at every stage, and stage 2 at every recall setting', () => {
    const m = readBaseline(v, 'matrix.json');
    const got: Loose = { recall: m.recall, matrix: {}, stage2ByRecall: {} };
    for (const s of [1, 2, 3, 4])
      got.matrix[s] = Object.fromEntries(TESTS.map((t) => [t.id, runTest(s, t.id, m.recall, v)]));
    for (const r of Object.keys(m.stage2ByRecall))
      got.stage2ByRecall[r] = Object.fromEntries(TESTS.map((t) => [t.id, runTest(2, t.id, +r, v)]));
    const { ok, diff } = identical(got, m);
    expect(diff).toEqual([]);
    expect(ok).toBe(true);
  }, 300_000);
}
