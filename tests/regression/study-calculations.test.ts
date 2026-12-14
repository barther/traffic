// Study calculations that need no simulation: Webster's method, the timing-search grid, and the ranking that chose
// each hour's best plan in the December 2026 study.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROFILES as VOLUMES } from '../../src/simulation/demand.ts';
import { webster } from '../../study/analysis/stats.ts';
import { gridPlans } from '../../study/runner/plans.ts';
import { rankGrid } from '../../study/optimizer/rank.ts';
import bestPlans from '../../data/timing/best-plans.json' with { type: 'json' };
import { baseline, identical, ROOT, type Loose } from '../support/legacy.ts';

const ARCHIVE = resolve(ROOT, 'study/results/archive/2026-12-december-study');
const jsonl = (f: string): Loose[] =>
  readFileSync(resolve(ARCHIVE, f), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

describe('study calculations', () => {
  it("Webster's method matches the legacy study for every profile, together and split", () => {
    const got = Object.keys(VOLUMES).flatMap((p) =>
      [false, true].map((split) => Object.assign({ profile: p, split }, webster(VOLUMES[p], { split }))),
    );
    expect(identical(got, baseline('webster.json')).diff).toEqual([]);
  });

  it('the timing-search grid is the legacy grid, in the legacy order', () => {
    expect(identical(gridPlans(), baseline('grid-plans.json')).diff).toEqual([]);
  });

  it('ranking the archived grid reproduces the archived best plans exactly', () => {
    const archived = JSON.parse(readFileSync(resolve(ARCHIVE, 'best.json'), 'utf8'));
    const r = rankGrid(jsonl('grid.jsonl'));
    expect(identical(r.grid, archived.grid).diff).toEqual([]);
    expect(identical(r.byProfile, archived.byProfile).diff).toEqual([]);
  });

  it('data/timing/best-plans.json holds the archived best plans', () => {
    const archived = JSON.parse(readFileSync(resolve(ARCHIVE, 'best.json'), 'utf8'));
    for (const p of Object.keys(archived.byProfile))
      for (const v of ['C', 'S', 'P'])
        expect(bestPlans.searched[p as keyof typeof bestPlans.searched][v as 'C']).toBe(archived.byProfile[p][v].name);
  });
});
