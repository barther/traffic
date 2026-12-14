// The study command line end to end (node study/cli.ts in a child process): usage errors and their exit code, the
// shared budget of all, compare --expect-identical, and continuing a batch started with run --config.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ROOT } from '../support/legacy.ts';

const tmp = mkdtempSync(join(tmpdir(), 'sweetwater-cli-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function cli(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ['study/cli.ts', ...args], { cwd: ROOT, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe('usage errors exit with code 2 and run nothing', () => {
  it.each([
    [['validate', '--profile', '2023PM', '--dry-run'], /Unknown option --profile/],
    [['validate', '--seeds'], /--seeds needs a value/],
    [['validate', '--dry-run=yes'], /--dry-run takes no value/],
    [['validate', '--seeds', '11', '--dry-run'], /--seeds must be a whole number from 1 to 10/],
    [['validate', '--profiles', '2023pm', '--dry-run'], /Unknown profile\(s\) 2023pm/],
    [['capacity', '--loads', '0,abc', '--dry-run'], /--loads value '0' must be a finite number above 0/],
    [['validate', '--dur', '0', '--dry-run'], /--dur must be a finite number above 0/],
    [['validate', '--warm', '-5', '--dry-run'], /--warm must be a finite number of at least 0/],
    [['validate', '--threads', '1.5', '--dry-run'], /--threads must be a whole number/],
    [['all', '--max-runs', '0'], /--max-runs must be a whole number of at least 1/],
    [['validate', '--time-limit', 'soon', '--dry-run'], /--time-limit needs a number/],
    [['compare', '--seeds', '3'], /--seeds does not apply to compare/],
    [['compare', '--allow-added-fields'], /qualifies --expect-identical/],
    [['validate', 'extra', '--dry-run'], /validate takes no arguments/],
    [['validate', '--resume', 'somewhere', '--seeds', '2'], /--seeds cannot be combined with --resume/],
    [['run', '--options', '{"stage":4,"profile":"2023PM","seeds":12}'], /seeds must be a whole number/],
    [['run', '--options', '{"stage":4,"profile":"2023PM","seed":71}', '--seeds', '2'], /applies to run --config/],
    [['run'], /run needs --config <file>, --resume <dir> or --options/],
    [['run', '--options', '{"stage":"4","profile":"2023PM","seed":71,"dur":60}'], /stage must be a whole number/],
    [['run', '--options', '{"stage":7,"profile":"2023PM","seed":71,"dur":60}'], /stage must be a whole number/],
    [
      ['run', '--options', '{"stage":4,"profile":"2023PM","plan":"nonexistent","seed":71}'],
      /Unknown plan 'nonexistent'/,
    ],
  ])('%j', (args, message) => {
    const r = cli(...args);
    expect(r.stderr).toMatch(message);
    expect(r.status).toBe(2);
  });

  it('a configuration with a bad stage or plan is a usage error, found before any directory is made', () => {
    const cfg = (name: string, group: Record<string, unknown>): string => {
      const f = join(tmp, `${name}.json`);
      const base = { profiles: ['2023PM'], stages: [4], plans: ['split'] };
      writeFileSync(
        f,
        JSON.stringify({ name, type: 'sets', defaults: { seeds: 1, dur: 60 }, groups: [{ ...base, ...group }] }),
      );
      return f;
    };
    for (const [name, group, message] of [
      ['stage7', { stages: [7] }, /group 1 stage must be a whole number from 1 to 4 \(got 7\)/],
      ['stage-string', { stages: ['4'] }, /group 1 stage must be a whole number from 1 to 4 \(got "4"\)/],
      ['unknown-plan', { plans: ['nonexistent'] }, /group 1 plan: unknown plan "nonexistent"/],
    ] as const) {
      const file = cfg(name, group);
      const out = join(tmp, `${name}-batch`);
      for (const extra of [['--dry-run'], ['--out', out]]) {
        const r = cli('run', '--config', file, ...extra);
        expect(r.stderr).toMatch(message);
        expect(r.status).toBe(2);
      }
      expect(existsSync(out)).toBe(false);
    }
  });

  it('an unknown command prints the help with code 2', () => {
    const r = cli('nonsense');
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/Usage: node study\/cli.ts/);
  });
});

describe('all', () => {
  it('checks every configuration first and skips, with a message, one the profile filter leaves empty', () => {
    const r = cli('all', '--dry-run', '--profiles', '2053AM');
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/all: skipping rail: Configuration 'rail' expands to no rows/);
    expect(r.stdout).toMatch(/^validate: 2 rows/m);
    expect(r.stdout).toMatch(/^plans: 3 rows, 15 simulation runs/m);
    expect(r.stdout).not.toMatch(/^rail:/m);
    expect(r.stdout).toMatch(/^grid: 84 rows/m);
  });

  it('gives every batch one --max-runs budget for the whole invocation', () => {
    // With these options validate has 2 runs and plans 3: --max-runs 3 completes validate and then runs 1 run of
    // plans (a budget per batch would run 3). `all` writes to the default result directories; removed afterwards.
    const r = cli(
      ...['all', '--profiles', '2023PM', '--seeds', '1', '--dur', '1', '--warm', '0'],
      ...['--max-runs', '3', '--threads', '1', '--quiet'],
    );
    const runs = join(ROOT, 'study/results/runs');
    const dirs = [...r.stderr.matchAll(/already checkpointed\) on \d+ thread\(s\) -> (\S+)$/gm)]
      .map((m) => m[1])
      .filter((d) => d.startsWith(runs + sep));
    try {
      expect(r.status).toBe(0);
      expect(dirs).toHaveLength(2);
      const [validate, plans] = dirs.map(
        (d) => JSON.parse(readFileSync(join(d, 'manifest.json'), 'utf8')) as Record<string, unknown>,
      );
      expect(validate).toMatchObject({ command: 'validate', status: 'complete', unitsDone: 2 });
      expect(plans).toMatchObject({ command: 'plans', status: 'incomplete', unitsDone: 1 });
      expect((plans.invocations as unknown[])[0]).toMatchObject({ unitsRun: 1, maxRuns: 3, sharedLimits: true });
      expect(r.stderr).toMatch(/all: stopped at plans \(incomplete\)/);
      expect(r.stderr).not.toMatch(/^baseline:/m);
    } finally {
      for (const d of dirs) rmSync(d, { recursive: true, force: true });
    }
  });
});

describe('compare --expect-identical', () => {
  const ref = { stage: 1, profile: '2023PM', load: 1, plan: 'p', reps: 1, dur: 60, left: { mean: 3 }, halts: 0 };
  const file = (name: string, rows: unknown[]): string => {
    const f = join(tmp, name);
    writeFileSync(f, JSON.stringify(rows));
    return f;
  };
  const b = file('b.json', [ref]);

  it('passes identical rows', () =>
    expect(cli('compare', file('same.json', [ref]), b, '--expect-identical').status).toBe(0));

  it('fails rows that lost fields, with or without --allow-added-fields', () => {
    const { left: _left, halts: _halts, ...lost } = ref;
    const a = file('lost.json', [lost]);
    const r = cli('compare', '--expect-identical', a, b);
    expect(r.stderr).toMatch(/0 identical except added fields, 1 differing/);
    expect(r.status).toBe(1);
    expect(cli('compare', '--expect-identical', '--allow-added-fields', a, b).status).toBe(1);
  });

  it('accepts added fields only with --allow-added-fields', () => {
    const a = file('added.json', [{ ...ref, leadGrp: 'EB' }]);
    expect(cli('compare', a, b, '--expect-identical').status).toBe(1);
    expect(cli('compare', a, b, '--expect-identical', '--allow-added-fields').status).toBe(0);
  });

  it('a boolean flag before the files no longer swallows the first file', () => {
    const r = cli('compare', '--expect-identical', join(tmp, 'missing.json'), b);
    expect(r.stderr).toMatch(/missing\.json/);
    expect(r.status).toBe(1);
  });

  it('accepts a published dataset (rows under "rows") on either side', () => {
    const published = join(tmp, 'published.json');
    writeFileSync(published, JSON.stringify({ id: 'x', title: 'x', provenance: {}, rows: [ref] }));
    expect(cli('compare', published, b, '--expect-identical').status).toBe(0);
    expect(cli('compare', b, published, '--expect-identical').status).toBe(0);
    // A real published dataset against the archived file it was compared with when it was published.
    const r = cli(
      'compare',
      'study/results/published/rail.json',
      'study/results/archive/2026-12-december-study/rail.json',
      '--expect-identical',
    );
    expect(r.stderr).toMatch(/18 matched rows, 18 identical/);
    expect(r.status).toBe(0);
  });

  it('refuses, with a clear error, anything that is not a result set', () => {
    const r = cli('compare', 'study/results/published/index.json', b);
    expect(r.stderr).toMatch(/index\.json is not a result set .*published dataset/);
    expect(r.stderr).not.toMatch(/is not a function/);
    expect(r.status).toBe(1);
    expect(cli('compare', file('numbers.json', [1, 2]), b).stderr).toMatch(/row 1 is not an object/);
  });
});

describe('resuming with a study command', () => {
  it('refuses a batch another command started, pointing to run --resume, and changes nothing', () => {
    const out = join(tmp, 'validate-batch');
    const tiny = ['--profiles', '2023PM', '--seeds', '1', '--dur', '1', '--warm', '0', '--threads', '1', '--quiet'];
    expect(cli('validate', ...tiny, '--out', out, '--max-runs', '1').status).toBe(0);
    const before = readFileSync(join(out, 'checkpoint.jsonl'), 'utf8');
    for (const other of ['rail', 'baseline']) {
      const r = cli(other, '--resume', out, '--max-runs', '1');
      expect(r.stderr).toMatch(
        new RegExp(
          `is a batch started by 'validate', not '${other}'\\. Continue it with: npm run study -- run --resume `,
        ),
      );
      expect(r.status).toBe(2);
    }
    expect(readFileSync(join(out, 'checkpoint.jsonl'), 'utf8')).toBe(before);
    const r = cli('validate', '--resume', out, '--quiet');
    expect(r.stderr).toMatch(/validate: complete, 2 rows/);
    expect(r.status).toBe(0);
  });
});

describe('a batch started with run --config', () => {
  it('continues with run --resume <dir>, from the configuration saved in it', () => {
    const cfg = join(tmp, 'custom.json');
    writeFileSync(
      cfg,
      JSON.stringify({
        name: 'custom-elbay',
        type: 'sets',
        defaults: { seeds: 1, dur: 60, warm: 0 },
        groups: [{ profiles: ['2023PM'], stages: [4], plans: ['split'], elBay: [30, 60] }],
      }),
    );
    const out = join(tmp, 'custom-batch');
    expect(cli('run', '--config', cfg, '--out', out, '--max-runs', '1', '--threads', '1', '--quiet').status).toBe(0);
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(m).toMatchObject({ status: 'incomplete', command: 'custom-elbay', startedWith: `run --config ${cfg}` });
    expect(m.continueWith).toBe(`npm run study -- run --resume ${out}`);
    // A study command does not continue it: the batch was started with run --config.
    const wrong = cli('validate', '--resume', out, '--quiet');
    expect(wrong.stderr).toMatch(/started by 'run', not 'validate'.*run --resume/);
    expect(wrong.status).toBe(2);
    // The configuration file is not needed to continue.
    rmSync(cfg);
    const r = cli('run', '--resume', out, '--quiet');
    expect(r.stderr).toMatch(/complete, 2 rows/);
    expect(r.status).toBe(0);
    const done = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(done.status).toBe('complete');
    expect(done).not.toHaveProperty('continueWith');
    const rows = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8')) as Record<string, unknown>[];
    expect(rows.map((row) => row.elBay)).toEqual([30, 60]);
    expect(readFileSync(join(out, 'results.csv'), 'utf8').split('\n')[0]).toMatch(/^tag,wlBay,trackShift,elBay,stage,/);
  });
});

describe('--best with a ranking', () => {
  it('runs an hour the ranking searched on the plan found for that hour (dry run)', () => {
    const cfg = join(tmp, 'best-check.json');
    const ranking = join(tmp, 'ranking.json');
    writeFileSync(
      cfg,
      JSON.stringify({
        name: 'best-check',
        type: 'sets',
        defaults: { seeds: 1, dur: 60, warm: 0 },
        groups: [{ profiles: ['2031AM', '2033AM'], stages: [4], plans: ['best:P'] }],
      }),
    );
    writeFileSync(
      ranking,
      JSON.stringify({
        byProfile: { '2023AM': { P: { name: 'P45/24/8/8/16' } }, '2031AM': { P: { name: 'P30/20/8/8/10' } } },
        grid: {},
      }),
    );
    const r = cli('run', '--config', cfg, '--best', ranking, '--dry-run');
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).toMatch(/"planName":"P30\/20\/8\/8\/10","profile":"2031AM"/);
    expect(r.stdout + r.stderr).toMatch(/"planName":"P45\/24\/8\/8\/16","profile":"2033AM"/);
  });
});
