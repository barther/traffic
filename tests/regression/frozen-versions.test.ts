// The frozen 3.1.x versions against their recorded runs. See support/frozen-cases.ts.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runOne } from '../../study/runner/run.ts';
import { identical, ROOT } from '../support/legacy.ts';
import { frozenCases, type FrozenCase } from './support/frozen-cases.ts';

const recorded = JSON.parse(
  readFileSync(resolve(ROOT, 'tests/regression/frozen/path-a.json'), 'utf8'),
) as (FrozenCase & {
  result: unknown;
})[];

describe('the frozen versions of the redesign study compute what they did when they were published', () => {
  const cases = frozenCases();
  it('every case is on record, with the options it was recorded with', () => {
    expect(recorded.map(({ id, options }) => ({ id, options }))).toEqual(cases);
  });

  it.each(cases)(
    '$id',
    ({ id, options }) => {
      const { ok, diff } = identical(runOne(structuredClone(options)), recorded.find((r) => r.id === id)!.result);
      expect(diff, `${id} differs from the recorded run`).toEqual([]);
      expect(ok).toBe(true);
    },
    300_000,
  );
});
