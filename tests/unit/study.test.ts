// Study runner building blocks: statistics, plan references, config expansion, CSV, ranking cost.
import { describe, expect, it } from 'vitest';
import { LOS_SIG, LOS_STOP, stat } from '../../study/analysis/stats.ts';
import { canonical, expandConfig, resolvePlanRef, type StudyConfig } from '../../study/runner/config.ts';
import { shortHash, toCsv } from '../../study/runner/output.ts';
import { cost, violations } from '../../study/optimizer/rank.ts';
import { compareRows, rowKey } from '../../study/analysis/compare.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from '../support/legacy.ts';

const config = (name: string): StudyConfig =>
  JSON.parse(readFileSync(resolve(ROOT, 'study/configs', `${name}.json`), 'utf8')) as StudyConfig;

describe('stat', () => {
  it('ignores nulls and gives a Student-t 95 % half-width', () => {
    expect(stat([])).toEqual({ mean: null, ci: null, n: 0 });
    expect(stat([5, null])).toEqual({ mean: 5, ci: null, n: 1 });
    expect(stat([10, 20])).toEqual({ mean: 15, ci: +((12.71 * Math.sqrt(50)) / Math.sqrt(2)).toFixed(1), n: 2 });
  });
  it('level of service boundaries (HCM)', () => {
    expect([10, 10.1, 20, 35, 55, 80, 80.1].map(LOS_SIG).join('')).toBe('ABBCDEF');
    expect([10, 15, 25, 35, 50, 50.1].map(LOS_STOP).join('')).toBe('ABCDEF');
  });
});

describe('plan references', () => {
  it('resolve existing, best, grid names and follow-ups', () => {
    expect(resolvePlanRef('existing', '2053PM')).toEqual([
      { plan: { max: [76, 41, 6, 9, 12], split: false }, planName: 'webster' },
    ]);
    expect(resolvePlanRef('best:P', '2031AM')[0].planName).toBe('P45/24/8/8/16');
    expect(resolvePlanRef('S90/24/24/8/22', '2023AM')[0].plan).toEqual({
      max: [90, 24, 24, 8, 22],
      split: true,
      noSBL: false,
    });
    expect(resolvePlanRef('X-noUS78', '2023PM')[0].plan).toMatchObject({
      max: [90, 24, 8, 8, 12],
      noSL: true,
      nlProt: true,
    });
    expect(resolvePlanRef('grid', '2023AM')).toHaveLength(84);
    expect(() => resolvePlanRef('Q1/2/3/4/5', '2023AM')).toThrow();
  });
});

describe('config expansion', () => {
  it.each([
    ['validate', 8, 40],
    ['baseline', 38, 190],
    ['capacity', 60, 180],
    ['rail', 18, 54],
    ['geometry', 22, 110],
    ['followup', 20, 100],
    ['webster', 20, 0],
    ['grid', 336, 672],
  ])('%s: %i rows, %i runs', (name, rows, runs) => {
    const jobs = expandConfig(config(name), shortHash);
    expect(jobs).toHaveLength(rows);
    expect(new Set(jobs.flatMap((j) => j.units.map((u) => u.id))).size).toBe(runs);
  });
  it('unit ids are deterministic and change with any option', () => {
    const a = expandConfig(config('validate'), shortHash);
    const b = expandConfig(config('validate'), shortHash);
    expect(a.map((j) => j.units.map((u) => u.id))).toEqual(b.map((j) => j.units.map((u) => u.id)));
    const c = expandConfig(config('validate'), shortHash, { dur: 1800 });
    expect(c[0].units[0].id).not.toBe(a[0].units[0].id);
  });
  it('overrides narrow profiles and change seeds', () => {
    const jobs = expandConfig(config('baseline'), shortHash, { profiles: ['2023PM'], seeds: 2 });
    expect(jobs.map((j) => j.key.includes('2023PM'))).not.toContain(false);
    expect(jobs.every((j) => j.units.length === 2)).toBe(true);
  });
  it('a set with scripted events runs as one unit (preserving the legacy shared-event behaviour)', () => {
    const cfg: StudyConfig = {
      name: 't',
      type: 'sets',
      groups: [
        { profiles: ['2023PM'], stages: [4], plans: ['split'], seeds: 3, events: [{ type: 'train', dir: 1, at: 60 }] },
      ],
    };
    const [job] = expandConfig(cfg, shortHash);
    expect(job.units).toHaveLength(1);
    expect(job.units[0].type).toBe('set');
  });
  it('canonical JSON ignores key order', () =>
    expect(canonical({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(canonical({ a: [1, { c: 3, d: 2 }], b: 1 })));
});

describe('outputs and analysis', () => {
  it('CSV flattens nested fields and quotes where needed', () => {
    const csv = toCsv([{ a: 1, d: { EB: { mean: 2 } }, g: [1, 2], s: 'x,"y"' }]);
    expect(csv).toBe('a,d.EB.mean,g,s\n1,2,"[1,2]","x,""y"""\n');
  });
  it('ranking cost counts unserved vehicles as waiting half the run', () => {
    const r = {
      profile: 'p',
      plan: 'P',
      dur: 1800,
      delayAll: { mean: 29.3, ci: 0, n: 2 },
      servedAll: { mean: 811, ci: 0, n: 2 },
      left: { mean: 21, ci: 0, n: 2 },
      lead: 0,
      zoneStops: 44,
      trackStops: 12,
      boxStops: 1,
      protBad: 0,
    };
    expect(cost(r)).toBe(51.3);
    expect(violations(r)).toBe(57);
  });
  it('compareRows matches rows by identity, not position', () => {
    const a = [{ stage: 1, profile: 'x', load: 1, plan: 'p', reps: 1, dur: 1, delayAll: { mean: 1 } }];
    const b = [{ stage: 2, profile: 'x', load: 1, plan: 'p', reps: 1, dur: 1 }, { ...a[0] }];
    const c = compareRows(a, b);
    expect(c).toMatchObject({ matched: 1, identical: 1, onlyB: [rowKey(b[0])] });
  });
});
