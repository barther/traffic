// Study runner building blocks: statistics, plan references, config expansion and its validation, the plans study
// against the legacy plans command, set rows, CSV, row comparison, ranking cost.
import { describe, expect, it } from 'vitest';
import { LOS_SIG, LOS_STOP, stat } from '../../study/analysis/stats.ts';
import {
  bestPlansFromRanking,
  canonical,
  applicableOverrides,
  expandConfig,
  resolvePlanRef,
  validateRunOptions,
  type Job,
  type StudyConfig,
} from '../../study/runner/config.ts';
import { shortHash, toCsv } from '../../study/runner/output.ts';
import {
  aggregateSet,
  DEFAULT_EL_BAY,
  DEFAULT_WL_BAY,
  eventsSignature,
  STALL_STOPPED_X,
  STALL_X,
} from '../../study/runner/run.ts';
import { cost, rankGrid, violations } from '../../study/optimizer/rank.ts';
import { compareRows, isIdentical, rowKey } from '../../study/analysis/compare.ts';
import type {
  CongestionEpisode,
  Plan,
  RunOptions,
  RunResult,
  SetResult,
  TrainRecovery,
} from '../../study/runner/types.ts';
import { dataVersions } from '../../study/runner/output.ts';
import { silentRows, stuckRuns } from '../../study/runner/publish.ts';
import { railAggregate } from '../../study/runner/scenarios.ts';
import { table } from '../../study/analysis/report.ts';
import geometry from '../../data/geometry/model-geometry.json' with { type: 'json' };
import bestPlansData from '../../data/timing/best-plans.json' with { type: 'json' };
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { legacyStudy, ROOT } from '../support/legacy.ts';
import { PLANS, PROFILES as PROFILES_ALL, SEEDS } from '../../study/runner/plans.ts';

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
    ['plans', 30, 150],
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

describe('config validation', () => {
  const sets = (group: Record<string, unknown>, defaults?: Record<string, unknown>): StudyConfig =>
    ({
      name: 't',
      type: 'sets',
      defaults,
      groups: [{ profiles: ['2023PM'], stages: [4], plans: ['split'], ...group }],
    }) as StudyConfig;
  const rail = (reps: number, profile = '2023PM'): StudyConfig => ({
    name: 'r',
    type: 'rail',
    groups: [{ profile, stages: [1], plans: { '1': 'existing' }, scenarios: 'all', reps }],
  });
  /** The one-rep rail configuration with its group changed (to any values, for the refusals). */
  const railWith = (change: Record<string, unknown>): StudyConfig =>
    ({ ...rail(1), groups: [{ ...rail(1).groups![0], ...change }] }) as StudyConfig;

  it('refuses replications the study has no seeds for, in configs and overrides', () => {
    expect(() => expandConfig(sets({ seeds: 11 }), shortHash)).toThrow(/seeds must be a whole number from 1 to 10/);
    expect(() => expandConfig(sets({ seeds: 0 }), shortHash)).toThrow(/seeds/);
    expect(() => expandConfig(sets({ seeds: 2.5 }), shortHash)).toThrow(/seeds/);
    expect(() => expandConfig(sets({}, { seeds: 12 }), shortHash)).toThrow(/defaults.seeds/);
    expect(() => expandConfig(rail(12), shortHash)).toThrow(/reps must be a whole number from 1 to 10/);
    expect(() => expandConfig(sets({}), shortHash, { seeds: 11 })).toThrow(/seeds/);
    expect(expandConfig(sets({ seeds: 10 }), shortHash)[0].units).toHaveLength(10);
  });
  it('every run of a set has a seed and its own id', () => {
    for (const job of [...expandConfig(sets({ seeds: 10 }), shortHash), ...expandConfig(rail(10), shortHash)]) {
      expect(job.units.every((u) => typeof u.options.seed === 'number')).toBe(true);
      expect(new Set(job.units.map((u) => u.id)).size).toBe(job.units.length);
    }
  });
  it('refuses unknown profiles, in configs and overrides', () => {
    expect(() => expandConfig(sets({ profiles: ['2023pm'] }), shortHash)).toThrow(/Unknown profile '2023pm'/);
    expect(() => expandConfig(rail(1, '2023pm'), shortHash)).toThrow(/Unknown profile '2023pm'/);
    expect(() => expandConfig(config('validate'), shortHash, { profiles: ['2023pm'] })).toThrow(/Unknown profile/);
    expect(() => expandConfig(config('webster'), shortHash, { profiles: ['2023pm'] })).toThrow(/Unknown profile/);
  });
  it('refuses loads, durations and warm-ups that are not positive numbers', () => {
    expect(() => expandConfig(sets({ loads: [0] }), shortHash)).toThrow(/load must be a finite number above 0/);
    expect(() => expandConfig(sets({}), shortHash, { loads: [NaN] })).toThrow(/load/);
    expect(() => expandConfig(sets({}), shortHash, { loads: [-1] })).toThrow(/load/);
    expect(() => expandConfig(sets({ dur: 0 }), shortHash)).toThrow(/dur must be a finite number above 0/);
    expect(() => expandConfig(sets({}, { dur: Infinity }), shortHash)).toThrow(/dur/);
    expect(() => expandConfig(sets({}), shortHash, { dur: 0 })).toThrow(/dur/);
    expect(() => expandConfig(sets({ warm: -1 }), shortHash)).toThrow(/warm must be a finite number of at least 0/);
    expect(expandConfig(sets({ warm: 0 }), shortHash)[0].units[0].options.warm).toBe(0);
  });
  it('a batch that would run nothing is an error, except a Webster calculation', () => {
    // A profile filter that matches no rail group used to give an empty batch marked complete.
    expect(() => expandConfig(config('rail'), shortHash, { profiles: ['2053AM'] })).toThrow(/no rows/);
    expect(() => expandConfig({ name: 'e', type: 'sets', groups: [] }, shortHash)).toThrow(/no rows/);
    expect(() => expandConfig({ ...rail(1), groups: [{ ...rail(1).groups![0], scenarios: [] }] }, shortHash)).toThrow(
      /no rows/,
    );
    const w = expandConfig(config('webster'), shortHash, { profiles: ['2023PM'] });
    expect(w).toHaveLength(2);
    expect(w.every((j) => j.units.length === 0)).toBe(true);
  });
  it('single runs given directly are checked too', () => {
    expect(() => validateRunOptions({ stage: 4, profile: '2023PM', seeds: 11 })).toThrow(/seeds/);
    expect(() => validateRunOptions({ stage: 4, profile: 'x' })).toThrow(/Unknown profile/);
    expect(() => validateRunOptions({ stage: 4, profile: '2023PM', load: 0 })).toThrow(/load/);
    expect(() => validateRunOptions({ stage: 4, profile: '2023PM', dur: 0 })).toThrow(/dur/);
    expect(() => validateRunOptions({ stage: 4, profile: '2023PM', seed: 71, dur: 60 })).not.toThrow();
  });

  // The engine tests the stage with === 4: the string "4" or 7 ran the stage 1 to 3 controller under the label asked.
  const badStages: unknown[] = ['4', 7, 0, 1.5, -1, null, NaN];

  it('refuses stages other than the whole numbers 1 to 4, in single runs', () => {
    for (const stage of badStages)
      expect(() => validateRunOptions({ stage, profile: '2023PM', seed: 71 } as unknown as RunOptions)).toThrow(
        /stage must be a whole number from 1 to 4/,
      );
    expect(() => validateRunOptions({ profile: '2023PM', seed: 71 } as unknown as RunOptions)).toThrow(/stage/);
    for (const stage of [1, 2, 3, 4]) expect(() => validateRunOptions({ stage, profile: '2023PM' })).not.toThrow();
  });

  it('refuses stages other than 1 to 4 in set stages, alternatives and rail groups, whatever profiles are selected', () => {
    for (const stage of badStages) {
      expect(() => expandConfig(sets({ stages: [stage] }), shortHash)).toThrow(/group 1 stage must be a whole number/);
      expect(() =>
        expandConfig(
          sets({ stages: undefined, plans: undefined, alternatives: [{ stage, plan: 'split' }] }),
          shortHash,
        ),
      ).toThrow(/group 1 alternative 1 stage must be a whole number/);
      const g = { stages: [stage], plans: { [String(stage)]: 'existing' } };
      expect(() => expandConfig(railWith(g), shortHash)).toThrow(/rail group 1 stage must be a whole number/);
    }
    // A group the profile filter leaves out is still checked.
    expect(() => expandConfig(sets({ stages: [7] }), shortHash, { profiles: ['2023AM'] })).toThrow(/stage/);
    expect(() => expandConfig(sets({ stages: '4' }), shortHash)).toThrow(/stages must be a non-empty list/);
  });

  it('refuses unknown plan references in run options and configurations', () => {
    for (const plan of ['nonexistent', 'constructor', '__proto__', 'toString', ''])
      expect(() => validateRunOptions({ stage: 4, profile: '2023PM', plan, seed: 71 })).toThrow(/Unknown plan/);
    // Single runs resolve plan names in the plan table only, as the legacy run command did.
    expect(() => validateRunOptions({ stage: 4, profile: '2023PM', plan: 'best:P' })).toThrow(/Unknown plan/);
    const bad = { stage: 4, profile: '2023PM', plan: 5 } as unknown as RunOptions;
    expect(() => validateRunOptions(bad)).toThrow(/plan must be a plan object/);
    expect(() => validateRunOptions({ stage: 4, profile: '2023PM', plan: { max: [30, 24, 14] } })).toThrow(/five/);
    expect(() =>
      validateRunOptions({ stage: 4, profile: '2023PM', plan: { max: [30, 24, 14, 14, 12], nosbl: true } as Plan }),
    ).toThrow(/unknown field\(s\) nosbl/);
    for (const plan of ['placeholder', 'split', 'nolefts', { max: [30, 24, 14, 14, 12], split: true }])
      expect(() => validateRunOptions({ stage: 4, profile: '2023PM', plan })).not.toThrow();
    for (const plan of ['nonexistent', 'constructor', 'best:Q', 'X-unknown', 'X-description', 'Q1/2/3/4/5', 7])
      expect(() => expandConfig(sets({ plans: [plan] }), shortHash)).toThrow(/group 1 plan: unknown plan/);
    expect(() => expandConfig(sets({ plans: [{ max: [30, 24, 14, 14, 12] }] }), shortHash)).toThrow(/needs a name/);
    expect(() =>
      expandConfig(
        sets({ stages: undefined, plans: undefined, alternatives: [{ stage: 4, plan: 'nope' }] }),
        shortHash,
      ),
    ).toThrow(/alternative 1 plan: unknown plan "nope"/);
    expect(() => expandConfig(railWith({ plans: { '1': 'nope' } }), shortHash)).toThrow(
      /rail group 1 plan for stage 1: unknown plan/,
    );
    expect(() => expandConfig(railWith({ plans: { '1': 'grid' } }), shortHash)).toThrow(/runs one plan, not grid/);
    expect(() => expandConfig(sets({ plans: ['nope'] }), shortHash, { profiles: ['2023AM'] })).toThrow(/unknown plan/);
    // Every documented form is accepted.
    const forms = ['placeholder', 'existing', 'best:P', 'best:S', 'best:C', 'P45/24/8/8/16', 'X-noUS78', 'grid'];
    expect(
      expandConfig(sets({ plans: [...forms, { name: 'mine', max: [30, 24, 14, 14, 12] }] }), shortHash),
    ).toHaveLength(forms.length - 1 + 84 + 1);
  });
});

describe('the plans study', () => {
  // The legacy script's plans command and its defaults, read from the script itself (legacy/sweetwater-study.js,
  // preserved byte for byte): the profile list, the default replications and the command's line.
  const legacy = readFileSync(resolve(ROOT, 'legacy/sweetwater-study.js'), 'utf8');
  const profs = JSON.parse(legacy.match(/const profs=(\[[^\]]*\]);/)![1].replace(/'/g, '"')) as string[];
  const seeds = Number(legacy.match(/const seeds=\+\(process\.env\.SEEDS\|\|(\d+)\);/)![1]);

  /** The options of a set row (every job of the plans study is one). */
  const optionsOf = (j: Job): RunOptions => {
    if (j.kind !== 'set') throw new Error(`${j.key} is not a set`);
    return j.options;
  };

  /** What runOne and runSet read from a set's options, with their defaults applied (legacy runOne / runSet). */
  const effective = (o: RunOptions, plans: Record<string, Plan>): Record<string, unknown> => ({
    stage: o.stage,
    profile: o.profile,
    load: o.load || 1,
    plan: typeof o.plan === 'string' ? plans[o.plan] : o.plan || plans.placeholder,
    label: o.planName || o.plan || 'placeholder',
    variant: o.stage === 4 && o.planName && 'CSP'.includes(o.planName[0]) ? o.planName[0] : null,
    seeds: SEEDS.slice(0, o.seeds || 5),
    warm: o.warm == null ? 300 : o.warm,
    dur: o.dur || 3600,
    other: [o.tag, o.wlBay, o.elBay, o.trackShift, o.ntor, o.trainEvery, o.events, o.seed],
  });

  it('the legacy command is the one reproduced: every PLANS entry at stage 4 for every profile, SEEDS=5', () => {
    expect(legacy).toContain(
      "else if(cmd==='plans'){ const P=JSON.parse(process.env.PLANLIST||'null')||PLANS; for(const profile of (process.env.PROFILES?process.env.PROFILES.split(','):profs)) for(const name in P) emit(runSet(mod,{stage:4,profile,plan:P[name],planName:name,seeds})); }",
    );
    expect(profs).toEqual([...PROFILES_ALL]);
    expect(seeds).toBe(5);
    // The plan table and the seeds are the legacy ones.
    expect(PLANS).toEqual(legacyStudy.PLANS);
    expect(Object.keys(PLANS)).toEqual(Object.keys(legacyStudy.PLANS));
    expect(SEEDS).toEqual(legacyStudy.SEEDS);
  });

  it('expands to the runs the legacy plans command makes with its defaults, in its order', () => {
    const legacyJobs: RunOptions[] = [];
    for (const profile of profs)
      for (const name in legacyStudy.PLANS)
        legacyJobs.push({ stage: 4, profile, plan: legacyStudy.PLANS[name] as Plan, planName: name, seeds });
    const jobs = expandConfig(config('plans'), shortHash);
    expect(jobs.map((j) => effective(optionsOf(j), PLANS))).toEqual(
      legacyJobs.map((o) => effective(o, legacyStudy.PLANS as Record<string, Plan>)),
    );
    // Each row's runs use the seeds the legacy runSet uses, one run per seed.
    for (const j of jobs) expect(j.units.map((u) => u.options.seed)).toEqual(legacyStudy.SEEDS.slice(0, seeds));
    // The configuration names every plan of the table, so it runs every PLANS entry as the legacy command did.
    expect(config('plans').groups![0]).toMatchObject({ profiles: 'all', stages: [4], plans: Object.keys(PLANS) });
  });

  it('--profiles and --seeds narrow it as PROFILES and SEEDS did', () => {
    const jobs = expandConfig(config('plans'), shortHash, { profiles: ['2023PM'], seeds: 1 });
    expect(jobs.map((j) => [optionsOf(j).profile, optionsOf(j).plan, j.units.length])).toEqual([
      ['2023PM', 'placeholder', 1],
      ['2023PM', 'split', 1],
      ['2023PM', 'nolefts', 1],
    ]);
  });
});

describe('turn-bay geometry of the study runner', () => {
  it('comes from the model geometry data, not literals', () => {
    expect(DEFAULT_WL_BAY).toBe(geometry.turns.WL.stop - geometry.switches.WL.at);
    expect(DEFAULT_EL_BAY).toBe(geometry.turns.EL.stop - geometry.switches.EL.at);
    // The values the legacy script wrote as literals (94 - 31.5 and 54 - 30): results stay bit-identical.
    expect([DEFAULT_WL_BAY, DEFAULT_EL_BAY]).toEqual([31.5, 30]);
  });

  it('takes the stall point, and the position from which a stall counts as stopped, from the data', () => {
    expect(STALL_X).toBe(geometry.fixedPoints.zoneStallPoint.value);
    expect(STALL_STOPPED_X).toBe(STALL_X - 0.3);
    // The legacy script's literals 78 and 77.7, bit for bit: results stay identical.
    expect([STALL_X, STALL_STOPPED_X]).toEqual([78, 77.7]);
  });
});

/** A run result with the fields aggregateSet reads. */
function fakeRun(seed: number, delayAll: number): RunResult {
  const by = (v: number): Record<string, number> => ({ EB: v, WB: v, NB: v, SB: v, Temple: v });
  return {
    stage: 4,
    profile: '2023PM',
    load: 1,
    plan: 'split',
    seed,
    halt: false,
    conflict: false,
    delay: by(delayAll),
    served: by(10),
    delayInt: delayAll,
    delayAll,
    servedAll: 50,
    trip: by(30),
    tripAll: 30,
    tripN: 50,
    left: 1,
    leftBy: {},
    qMax: by(2),
    qMean: by(1),
    growth: [1, 2],
    lead: 5,
    leadGrp: 'EB',
    longest: 9,
    p95: 8,
    zoneStops: 0,
    zoneSec: 0,
    boxStops: 0,
    trackStops: 0,
    protBad: 0,
    unverified: 0,
    falseClear: 0,
    hard: 0,
    empty: 0,
    recovery: [],
    cycles: 3,
    stalls: 0,
    holdSec: 0,
  };
}

describe('set rows', () => {
  const base: RunOptions = { stage: 4, profile: '2023PM', load: 1, plan: 'split', seeds: 2, dur: 60 };
  const runs = [fakeRun(1, 10), fakeRun(2, 12)];
  const legacyKeys = ['tag', 'wlBay', 'trackShift', 'stage', 'profile', 'load', 'plan', 'reps', 'dur', 'variant'];

  it('rows without the extra options keep the legacy fields and order', () => {
    expect(Object.keys(aggregateSet(base, runs)).slice(0, legacyKeys.length)).toEqual(legacyKeys);
    expect(aggregateSet({ ...base, ntor: true, elBay: 0, events: [] }, runs)).toEqual(aggregateSet(base, runs));
  });

  it('carry elBay, ntor, trainEvery and events after trackShift when set', () => {
    const events = [{ type: 'train' as const, dir: 1, at: 60 }];
    const row = aggregateSet({ ...base, elBay: 45, ntor: false, trainEvery: 600, events }, runs);
    expect(Object.keys(row).slice(0, 8)).toEqual([
      'tag',
      'wlBay',
      'trackShift',
      'elBay',
      'ntor',
      'trainEvery',
      'events',
      'stage',
    ]);
    expect(row).toMatchObject({
      elBay: 45,
      ntor: false,
      trainEvery: 600,
      events: '[{"at":60,"dir":1,"type":"train"}]',
    });
  });

  it('the events signature ignores the done marks runs leave on shared events', () => {
    expect(eventsSignature([{ type: 'train', dir: -1, at: 60, done: true }])).toBe(
      eventsSignature([{ at: 60, dir: -1, type: 'train' }]),
    );
    expect(eventsSignature([{ type: 'train', at: 60 }])).not.toBe(eventsSignature([{ type: 'train', at: 90 }]));
  });

  it('rows that differ only in these options get different row keys', () => {
    const rows = [
      aggregateSet(base, runs),
      aggregateSet({ ...base, elBay: 45 }, runs),
      aggregateSet({ ...base, elBay: 60 }, runs),
      aggregateSet({ ...base, ntor: false }, runs),
      aggregateSet({ ...base, trainEvery: 600 }, runs),
      aggregateSet({ ...base, events: [{ type: 'train', at: 60 }] }, runs),
      aggregateSet({ ...base, events: [{ type: 'train', at: 90 }] }, runs),
    ] as unknown as Record<string, unknown>[];
    expect(new Set(rows.map(rowKey)).size).toBe(rows.length);
    expect(compareRows(rows, rows).identical).toBe(rows.length);
  });

  it('a group varying elBay gives distinguishable rows', () => {
    const cfg: StudyConfig = {
      name: 'e',
      type: 'sets',
      groups: [{ profiles: ['2023PM'], stages: [4], plans: ['split'], seeds: 1, elBay: [30, 60], ntor: false }],
    };
    const rows = expandConfig(cfg, shortHash).map((j) => aggregateSet(j.units[0].options, [fakeRun(1, 10)]));
    expect(rows.map((r) => [r.elBay, r.ntor])).toEqual([
      [30, false],
      [60, false],
    ]);
    expect(rowKey(rows[0] as unknown as Record<string, unknown>)).not.toBe(
      rowKey(rows[1] as unknown as Record<string, unknown>),
    );
  });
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
  it('compareRows refuses a result set with two rows of the same identity, on either side', () => {
    const r = { stage: 1, profile: 'x', load: 1, plan: 'p', reps: 1, dur: 1, delayAll: { mean: 1 } };
    const twice = [r, { ...r, delayAll: { mean: 2 } }];
    expect(() => compareRows(twice, [r], ['new', 'archive'])).toThrow(/new has more than one row identified as set\|/);
    expect(() => compareRows([r], twice, ['new', 'archive'])).toThrow(/archive has more than one row/);
  });
  it('a rail row at stages 1 to 3 is labelled existing only when it runs the existing timing', () => {
    const rail = (plans: Record<string, string>) =>
      expandConfig(
        {
          name: 'rail-labels',
          type: 'rail',
          defaults: { dur: 60, warm: 0 },
          groups: [{ profile: '2023PM', stages: [1, 4], plans, scenarios: ['eastbound train'], reps: 1 }],
        } as unknown as StudyConfig,
        shortHash,
      ).map((j) => j.key);
    expect(rail({ '1': 'existing', '4': 'nolefts' })).toEqual([
      'rail|eastbound train|1|2023PM|existing',
      'rail|eastbound train|4|2023PM|nolefts',
    ]);
    expect(rail({ '1': 'split', '4': 'nolefts' })[0]).toBe('rail|eastbound train|1|2023PM|split');
  });
});

describe('compareRows: added and missing fields', () => {
  const ref = { stage: 1, profile: 'x', load: 1, plan: 'p', reps: 1, dur: 1, left: { mean: 3 }, halts: 0 };

  it('a field in A (new) and not in B (reference) is an added field', () => {
    const c = compareRows([{ ...ref, leadGrp: 'EB' }], [ref]);
    expect(c).toMatchObject({ matched: 1, identical: 0, identicalExceptAddedFields: 1, differing: [] });
    expect(isIdentical(c)).toBe(false);
    expect(isIdentical(c, true)).toBe(true);
  });

  it('a field in B and missing from A is a difference, never an added field', () => {
    const { left: _left, halts: _halts, ...lost } = ref;
    const c = compareRows([lost], [ref]);
    expect(c.identicalExceptAddedFields).toBe(0);
    expect(c.differing).toHaveLength(1);
    expect(c.differing[0].fields.map((f) => f.path)).toEqual(['left', 'halts']);
    expect(isIdentical(c, true)).toBe(false);
  });

  it('a nested field lost from A is a difference too', () => {
    const c = compareRows([{ ...ref, left: {} }], [ref]);
    expect(c.differing[0].fields).toEqual([{ path: 'left.mean', a: undefined, b: 3 }]);
  });

  it('an extra element of a list is a difference, never an added field, whichever side has it', () => {
    const t = (n: number): { id: number } => ({ id: n });
    const more = compareRows([{ ...ref, trains: [t(1), t(2), t(3)] }], [{ ...ref, trains: [t(1), t(2)] }]);
    expect(more.identicalExceptAddedFields).toBe(0);
    expect(more.differing[0].fields).toEqual([{ path: 'trains.length', a: 3, b: 2 }]);
    expect(isIdentical(more, true)).toBe(false);
    const fewer = compareRows([{ ...ref, trains: [t(1)] }], [{ ...ref, trains: [t(1), t(9)] }]);
    expect(fewer.differing[0].fields).toEqual([{ path: 'trains.length', a: 1, b: 2 }]);
    // Elements both lists have are compared field by field.
    const changed = compareRows([{ ...ref, trains: [t(1), t(5)] }], [{ ...ref, trains: [t(1), t(2)] }]);
    expect(changed.differing[0].fields).toEqual([{ path: 'trains.1.id', a: 5, b: 2 }]);
  });

  it('a list and an object with the same entries differ', () => {
    const c = compareRows([{ ...ref, trains: [] }], [{ ...ref, trains: {} }]);
    expect(c.differing[0].fields).toEqual([{ path: 'trains', a: [], b: {} }]);
    expect(isIdentical(c, true)).toBe(false);
  });

  it('identical rows pass; a row only in A fails', () => {
    expect(isIdentical(compareRows([ref], [ref]))).toBe(true);
    expect(isIdentical(compareRows([ref, { ...ref, stage: 2 }], [ref]))).toBe(false);
    expect(isIdentical(compareRows([ref], [ref, { ...ref, stage: 2 }]))).toBe(true);
  });
});

describe('best plans from a timing-search ranking (--best)', () => {
  const planOf = (jobs: Job[], profile: string): unknown =>
    jobs.map((j) => (j.kind === 'set' ? j.options : null)).find((o) => o?.profile === profile)?.planName;
  const cfg: StudyConfig = {
    name: 'best-check',
    type: 'sets',
    defaults: { seeds: 1, dur: 60, warm: 0 },
    groups: [{ profiles: ['2023AM', '2031AM', '2033AM'], stages: [4], plans: ['best:P'] }],
  };

  it('an hour the ranking searched uses its own plan; an hour it did not search keeps the archived alias', () => {
    const best = bestPlansFromRanking({
      '2023AM': { P: { name: 'P45/24/8/8/16' } },
      '2031AM': { P: { name: 'P30/20/8/8/10' } },
    });
    expect(best.profileMap).toMatchObject({ '2023AM': '2023AM', '2031AM': '2031AM', '2033AM': '2023AM' });
    const jobs = expandConfig(cfg, shortHash, { bestPlans: best });
    expect([planOf(jobs, '2023AM'), planOf(jobs, '2031AM'), planOf(jobs, '2033AM')]).toEqual([
      'P45/24/8/8/16',
      'P30/20/8/8/10',
      'P45/24/8/8/16',
    ]);
  });

  it('the archived ranking gives exactly the archived best plans, so earlier --best runs are unchanged', () => {
    const archived = JSON.parse(
      readFileSync(resolve(ROOT, 'study/results/archive/2026-12-december-study/best.json'), 'utf8'),
    ) as { byProfile: Record<string, Record<string, { name: string }>> };
    const best = bestPlansFromRanking(archived.byProfile);
    expect(best).toEqual({ searched: bestPlansData.searched, profileMap: bestPlansData.profileMap });
  });
});

describe('ranking a timing search', () => {
  const row = (plan: string, delay: number, extra: Record<string, unknown> = {}) =>
    ({
      stage: 4,
      profile: '2023AM',
      load: 1,
      plan,
      reps: 2,
      dur: 1800,
      variant: 'P',
      delayAll: { mean: delay },
      servedAll: { mean: 1000 },
      left: { mean: 0 },
      lead: 60,
      zoneStops: 0,
      trackStops: 0,
      boxStops: 0,
      protBad: 0,
      ...extra,
    }) as unknown as SetResult;

  it('ranks plans run under the same conditions', () => {
    const r = rankGrid([row('P45/24/8/8/12', 40), row('P30/20/8/8/10', 30)]);
    expect(r.byProfile['2023AM'].P.name).toBe('P30/20/8/8/10');
  });

  it('refuses a group whose rows were run at different demand levels or bay lengths', () => {
    expect(() => rankGrid([row('P45/24/8/8/12', 40), row('P30/20/8/8/10', 10, { load: 0.5 })])).toThrow(
      /Cannot rank 2023AM arrangement P: its rows were run under different conditions/,
    );
    expect(() => rankGrid([row('P45/24/8/8/12', 40), row('P30/20/8/8/10', 10, { wlBay: 60 })])).toThrow(
      /different conditions/,
    );
  });

  it('a halted run, a green toward a coming train or a false clearance takes a plan out of the clean group', () => {
    for (const k of ['halts', 'conflicts', 'falseClear']) {
      const dirty = row('P30/20/8/8/10', 10, { [k]: 1 });
      expect(violations(dirty)).toBe(1);
      expect(rankGrid([row('P45/24/8/8/12', 40), dirty]).byProfile['2023AM'].P.name).toBe('P45/24/8/8/12');
    }
  });

  it('refuses to rank a row with no arriving vehicles, whose cost would be NaN', () => {
    const empty = row('P30/20/8/8/10', 0, { servedAll: { mean: 0 }, left: { mean: 0 } });
    expect(() => cost(empty)).toThrow(/has no arriving vehicles to rank/);
  });

  it('refuses a plan that appears twice in a group', () => {
    expect(() => rankGrid([row('P45/24/8/8/12', 40), row('P45/24/8/8/12', 30)])).toThrow(
      /plan P45\/24\/8\/8\/12 appears more than once/,
    );
  });
});

describe('overrides a configuration of each type takes', () => {
  const o = { seeds: 2, dur: 600, warm: 60, loads: [1.1], profiles: ['2023PM'], simulation: '3.0.1' as const };
  it('a set configuration takes them all', () => {
    expect(applicableOverrides({ name: 'x', type: 'sets' } as never, o)).toEqual({ applied: o, ignored: [] });
  });
  it('a rail row has no load', () => {
    const { applied, ignored } = applicableOverrides({ name: 'x', type: 'rail' } as never, o);
    expect(ignored).toEqual(['loads']);
    expect(applied).toEqual({ seeds: 2, dur: 600, warm: 60, profiles: ['2023PM'], simulation: '3.0.1' });
  });
  it('a Webster row is a calculation: only the profiles (and the version, recorded with the engine) remain', () => {
    const { applied, ignored } = applicableOverrides({ name: 'x', type: 'webster' } as never, o);
    expect(ignored).toEqual(['seeds', 'dur', 'warm', 'loads']);
    expect(applied).toEqual({ profiles: ['2023PM'], simulation: '3.0.1' });
  });
});

describe('scenario options and events are validated before anything runs', () => {
  const run = (extra: Record<string, unknown>) => () =>
    validateRunOptions({ stage: 4, profile: '2023PM', ...extra } as RunOptions);

  it('refuses geometry overrides, intervals, flags and seeds of the wrong kind', () => {
    expect(run({ trackShift: '2.1' })).toThrow(/run trackShift must be a finite number/);
    expect(run({ wlBay: -5 })).toThrow(/run wlBay must be a finite number of at least 0/);
    expect(run({ elBay: Number.NaN })).toThrow(/run elBay/);
    expect(run({ trainEvery: 0 })).toThrow(/run trainEvery must be a finite number above 0/);
    expect(run({ ntor: 'false' })).toThrow(/ntor must be true or false/);
    expect(run({ tag: 3 })).toThrow(/tag must be a string/);
    expect(run({ seed: 1.5 })).toThrow(/seed must be a whole number/);
    expect(
      run({ trackShift: 2.1, wlBay: 0, elBay: 60, trainEvery: 1200, ntor: false, tag: 'x', seed: 7 }),
    ).not.toThrow();
  });

  it('refuses events of an unknown type, with missing, unknown or wrongly typed fields, or already done', () => {
    expect(run({ events: [{ type: 'derail', at: 10 }] })).toThrow(
      /event 1 type must be one of train, block, fault, stall/,
    );
    expect(run({ events: [{ type: 'block', at: 10 }] })).toThrow(/event 1 \(block\) needs 'on'/);
    expect(run({ events: [{ type: 'block', at: 10, on: 'yes' }] })).toThrow(/on must be true or false/);
    expect(run({ events: [{ type: 'train', at: -1 }] })).toThrow(/event 1 at must be a finite number of at least 0/);
    expect(run({ events: [{ type: 'train', at: 5, dir: 2 }] })).toThrow(/dir must be 1 \(eastbound\) or -1/);
    expect(run({ events: [{ type: 'train', at: 5, done: true }] })).toThrow(/unknown field 'done'/);
    expect(run({ events: [{ type: 'stall', at: 5, for: 0 }] })).toThrow(/for must be a finite number above 0/);
    expect(run({ events: 'train' })).toThrow(/events must be a list/);
    expect(
      run({
        events: [
          { type: 'train', at: 5, dir: -1 },
          { type: 'block', at: 6, on: true },
          { type: 'fault', at: 0, on: false },
          { type: 'stall', at: 9, for: 60 },
        ],
      }),
    ).not.toThrow();
  });

  it('refuses the same in a set group of a configuration', () => {
    const cfg = (g: Record<string, unknown>): StudyConfig =>
      ({
        name: 'checks',
        type: 'sets',
        groups: [{ profiles: ['2023PM'], stages: [4], plans: ['nolefts'], ...g }],
      }) as unknown as StudyConfig;
    expect(() => expandConfig(cfg({ trackShift: ['2.1'] }), shortHash)).toThrow(
      /group 1 trackShift must be a finite number/,
    );
    expect(() => expandConfig(cfg({ wlBay: 30 }), shortHash)).toThrow(/wlBay must be a non-empty list of numbers/);
    expect(() => expandConfig(cfg({ events: [{ type: 'fault', at: 0 }] }), shortHash)).toThrow(/needs 'on'/);
    expect(() =>
      expandConfig(cfg({ wlBay: [30, 60], events: [{ type: 'fault', at: 0, on: true }] }), shortHash),
    ).not.toThrow();
  });
});

describe('recovery reporting (KI-31)', () => {
  const train = (o: Partial<TrainRecovery>): TrainRecovery => ({
    called: 0,
    cleared: 60,
    queueAtCall: 10,
    recovery: null,
    censored: null,
    ...o,
  });
  const runs = [
    {
      ...fakeRun(1, 10),
      recovery: undefined,
      trains: [train({ recovery: 165 }), train({ censored: 'next-train', atLeast: 140 }), train({ recovery: 300 })],
      episodes: [
        { trains: 2, called: 0, cleared: 420, queueAtCall: 10, recovery: 300, duration: 720, censored: null },
      ] as CongestionEpisode[],
    },
    { ...fakeRun(2, 12), recovery: undefined, trains: [train({ censored: 'end', atLeast: 95 })], episodes: [] },
  ];

  it('a set row carries each run’s trains and episodes, and no legacy recovery list', () => {
    const row = aggregateSet({ stage: 1, profile: '2023PM', plan: 'existing', seeds: 2, dur: 60 }, runs);
    expect(row.recovery).toBeUndefined();
    expect(row.trains).toEqual([runs[0].trains, runs[1].trains]);
    expect(row.episodes).toEqual([runs[0].episodes, []]);
  });

  it('preserves train requests by replication when aggregating a rail scenario', () => {
    const trainCalls = { asked: 2, called: 1, deferred: 0, deferredSec: 0, waitingAtEnd: 1 };
    const row = railAggregate('two trains', 1, '2023PM', 'existing', [{ ...runs[0], trainCalls }, runs[1]]);
    expect(row.trainCalls).toEqual([trainCalls, null]);
  });

  it('KI-104: a row gives the drivers of each run who gave up a turn, and none on a version that does not report them', () => {
    const with104: RunResult[] = [
      { ...runs[0], gaveUp: { TL: 3, SL: 1 } },
      { ...runs[1], gaveUp: {} },
    ];
    const set = { stage: 1, profile: '2023PM', plan: 'existing', seeds: 2, dur: 60 } as const;
    expect(aggregateSet(set, with104).gaveUp).toEqual([{ TL: 3, SL: 1 }, {}]);
    expect(railAggregate('two trains', 1, '2023PM', 'existing', with104).gaveUp).toEqual([{ TL: 3, SL: 1 }, {}]);
    expect(aggregateSet(set, runs)).not.toHaveProperty('gaveUp');
    expect(railAggregate('two trains', 1, '2023PM', 'existing', runs)).not.toHaveProperty('gaveUp');
  });

  it('KI-103: every replication needs a complete, finite standstill report', () => {
    const stopped = { seconds: 621.8, from: 33.5, vehicle: '#2 car on SB at 332.5 m' };
    const none = { seconds: 0, from: 0, vehicle: '' };
    const complete = { reps: 2, standstill: [none, stopped] };
    const malformed = [
      null,
      {},
      { ...stopped, seconds: '621.8' },
      { ...stopped, seconds: NaN },
      { ...stopped, seconds: -1 },
      { ...stopped, from: Infinity },
      { ...stopped, from: -1 },
      { ...stopped, vehicle: '' },
      { ...stopped, vehicle: ' ' },
      { ...stopped, vehicle: 2 },
    ];
    const invalid = [[], [none], [none, stopped, none], ...malformed.map((s) => [none, s])];
    const rows = invalid.map((standstill) => ({ reps: 2, standstill }));
    expect(silentRows([complete, ...rows])).toEqual(rows.map((_, i) => i + 2));
    expect(
      silentRows([
        { reps: 1, standstill: [none] },
        { reps: 1, standstill: none },
      ]),
    ).toEqual([2]);
    const options = { stage: 1, profile: '2023PM', seeds: 2 };
    const jobs = [{ units: [{ id: 'scripted', type: 'set' as const, options }] }];
    expect(silentRows([complete], jobs)).toEqual([]);
    expect(silentRows([{ reps: 1, standstill: [none] }], jobs)).toEqual([1]);
  });

  it('KI-103: a rail row gives the longest standstill of each run, and a stuck vehicle in it is seen', () => {
    const standstill = { seconds: 621.8, from: 310, vehicle: '#112 semi on SB, turning SL, at 337.3 m' };
    const row = railAggregate('two trains', 1, '2023PM', 'existing', [{ ...runs[0], standstill }, runs[1]]);
    expect(row.standstill).toEqual([standstill, null]);
    expect(silentRows([row])).toEqual([1]);
    const complete = runs.map((r) => ({ ...r, standstill }));
    expect(silentRows([railAggregate('two trains', 1, '2023PM', 'existing', complete)])).toEqual([]);
    expect(stuckRuns([row])).toEqual([
      'row 1 (two trains, 2023PM, stage 1), run 1: #112 semi on SB, turning SL, at 337.3 m stood 622 s from 310 s',
    ]);
    // Runs of a version without the correction report none, and their row is the row it was.
    expect(railAggregate('two trains', 1, '2023PM', 'existing', runs)).not.toHaveProperty('standstill');
  });

  it('the rail table reports recovered, interrupted and unrecovered trains and episodes in separate columns', () => {
    const row = { ...railAggregate('two trains', 1, '2023PM', 'existing', runs) } as Record<string, unknown>;
    const [head, line] = table([row]).split('\n');
    expect(head.trim().split(/\s+/).slice(-4)).toEqual(['recovered', 'interrupted', 'unrecovered', 'episodes']);
    expect(head).not.toContain('recovery');
    expect(line).toContain('[165,300][]');
    expect(line).toContain('[≥140][]');
    expect(line).toContain('[][≥95]');
    expect(line).toContain('[2 trains 720][]');
  });
});

it('hashes the occupancy, synthetic movement and rail inputs before resume', () => {
  const versions = dataVersions(['3.0.1']);
  for (const key of ['siteGround', 'vehicleBodies', 'syntheticMovements', 'railEquipment'])
    expect(versions[key]).toMatch(/^[a-f0-9]{16}$/);
  expect(dataVersions(['3.0.0']).siteGround).toBeUndefined();
});

it('hashes the files of the redesign and of the lefts at the existing signal for the versions that read them', () => {
  const redesign = ['pathATiming', 'pathAGeometry', 'pathAStorage', 'templeStagger'];
  for (const key of redesign) {
    expect(dataVersions(['3.1.8'])[key]).toMatch(/^[a-f0-9]{16}$/);
    expect(dataVersions(['3.0.1'])[key]).toBeUndefined();
  }
  expect(dataVersions(['3.1.9']).sweetwaterLefts).toMatch(/^[a-f0-9]{16}$/);
  expect(dataVersions(['3.1.8']).sweetwaterLefts).toBeUndefined();
});
