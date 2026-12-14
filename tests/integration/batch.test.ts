// The batch runner end to end on a small configuration: worker threads, checkpoint, resume, outputs, metadata, and
// that results never depend on thread count or interruption; resume refusals, the shared budget of `all`, and the
// provenance publish records.
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runAll } from '../../study/runner/all.ts';
import { budgetLeft, makeBudget, runBatch } from '../../study/runner/batch.ts';
import { readCheckpoint } from '../../study/runner/output.ts';
import { publish } from '../../study/runner/publish.ts';
import { runSet } from '../../study/runner/run.ts';
import type { StudyConfig } from '../../study/runner/config.ts';
import { SIMULATION_VERSION } from '../../src/simulation/version.ts';

const tmp = mkdtempSync(join(tmpdir(), 'sweetwater-batch-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const CFG: StudyConfig = {
  name: 'tiny',
  type: 'sets',
  defaults: { seeds: 2, dur: 120, warm: 30 },
  groups: [{ profiles: ['2023PM'], stages: [1, 4], plans: ['placeholder'] }],
};
const quiet = (): void => {};
const read = (dir: string, f: string): unknown => JSON.parse(readFileSync(join(dir, f), 'utf8'));
type Manifest = Record<string, unknown> & { invocations: Record<string, unknown>[] };
const manifestOf = (dir: string): Manifest => read(dir, 'manifest.json') as Manifest;
/** Changes a batch's manifest as if it had been started under other conditions. */
function editManifest(dir: string, edit: (m: Manifest) => void): void {
  const m = manifestOf(dir);
  edit(m);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m, null, 1) + '\n');
}
/** Starts a batch and stops it after one run. */
const partial = (dir: string): ReturnType<typeof runBatch> =>
  runBatch(CFG, { command: 'tiny', out: join(tmp, dir), threads: 1, maxRuns: 1, log: quiet });

describe('runBatch', () => {
  it('runs on worker threads and writes results, CSV, summary, checkpoint and manifest', async () => {
    const out = await runBatch(CFG, { command: 'tiny', out: join(tmp, 'a'), threads: 2, log: quiet });
    expect(out.status).toBe('complete');
    for (const f of ['results.json', 'results.csv', 'summary.json', 'checkpoint.jsonl', 'manifest.json', 'config.json'])
      expect(existsSync(join(out.dir, f))).toBe(true);
    const m = read(out.dir, 'manifest.json') as Record<string, unknown>;
    expect(m).toMatchObject({
      status: 'complete',
      simulationVersion: SIMULATION_VERSION,
      unitsTotal: 4,
      unitsDone: 4,
      seeds: [20261212, 71],
    });
    expect(m.configHash).toMatch(/^[0-9a-f]{64}$/);
    expect(m.dataVersions).toHaveProperty('geometry');
    expect(m.dataVersions).toHaveProperty('demand');
    // Each row is exactly what runSet gives in one thread.
    const rows = read(out.dir, 'results.json') as unknown[];
    expect(rows[1]).toEqual(
      runSet({ stage: 4, profile: '2023PM', load: 1, plan: 'placeholder', seeds: 2, dur: 120, warm: 30 }),
    );
  });

  it('never overwrites an existing result directory', async () => {
    await expect(runBatch(CFG, { command: 'tiny', out: join(tmp, 'a'), log: quiet })).rejects.toThrow(
      /never overwritten/,
    );
  });

  it('stops at --max-runs and resumes to the same result on another thread count', async () => {
    const part = await runBatch(CFG, { command: 'tiny', out: join(tmp, 'b'), threads: 1, maxRuns: 1, log: quiet });
    expect(part.status).toBe('incomplete');
    expect(part.unitsDone).toBe(1);
    const done = await runBatch(CFG, { command: 'tiny', resume: join(tmp, 'b'), threads: 3, log: quiet });
    expect(done.status).toBe('complete');
    expect(done.unitsRunNow).toBe(3);
    expect(readFileSync(join(tmp, 'b', 'results.json'), 'utf8')).toBe(
      readFileSync(join(tmp, 'a', 'results.json'), 'utf8'),
    );
    expect((read(join(tmp, 'b'), 'manifest.json') as { invocations: unknown[] }).invocations).toHaveLength(2);
  });

  it('refuses to resume with a different configuration', async () => {
    const other = { ...CFG, defaults: { ...CFG.defaults, dur: 60 } };
    await runBatch(CFG, { command: 'tiny', out: join(tmp, 'c'), maxRuns: 1, threads: 1, log: quiet });
    await expect(runBatch(other, { command: 'tiny', resume: join(tmp, 'c'), log: quiet })).rejects.toThrow(
      /config hash/,
    );
  });
});

describe('resuming', () => {
  it('records how the batch started and what every invocation ran on; continueWith only while incomplete', async () => {
    const dir = join(tmp, 'b');
    const m = manifestOf(dir);
    expect(m.startedWith).toBe('tiny');
    expect(m).not.toHaveProperty('continueWith');
    for (const inv of m.invocations) {
      expect(inv.simulationVersion).toBe(SIMULATION_VERSION);
      expect(inv.dataVersions).toEqual(m.dataVersions);
      expect(inv.gitCommit).toBe(m.gitCommit);
      expect(inv.gitDirty).toBe(m.gitDirty);
      expect(inv).not.toHaveProperty('allowCommitChange');
    }
    await partial('d');
    expect(manifestOf(join(tmp, 'd')).continueWith).toMatch(/^npm run study -- tiny --resume .*\/d$/);
    await runBatch(CFG, { command: 'tiny', resume: join(tmp, 'd'), threads: 2, log: quiet });
    expect(manifestOf(join(tmp, 'd'))).not.toHaveProperty('continueWith');
    await expect(runBatch(CFG, { command: 'tiny', resume: join(tmp, 'd'), log: quiet })).rejects.toThrow(
      /already complete/,
    );
  });

  it('continues a batch whose manifest does not record how it was started with run --resume', async () => {
    await partial('d-old');
    const dir = join(tmp, 'd-old');
    // As in a batch made before startedWith was recorded (its command is then the config name, not always a command).
    editManifest(dir, (m) => {
      delete m.startedWith;
      m.command = 'custom-elbay';
    });
    await runBatch(CFG, { command: 'tiny', resume: dir, threads: 1, maxRuns: 1, log: quiet });
    expect(manifestOf(dir).continueWith).toMatch(/^npm run study -- run --resume .*\/d-old$/);
  });

  it.each([
    ['simulation version', (m: Manifest) => (m.simulationVersion = '0.9.0'), /simulationVersion 0\.9\.0/],
    ['legacy core hash', (m: Manifest) => (m.legacyCoreSha256 = 'ab'.repeat(32)), /legacyCoreSha256/],
    [
      'data version',
      (m: Manifest) => ((m.dataVersions as Record<string, string>).geometry = 'sweetwater-model-geometry@0.9.0#00'),
      /data versions differ .*geometry: sweetwater-model-geometry@0\.9\.0#00 ->/,
    ],
    [
      'set of data files',
      (m: Manifest) => delete (m.dataVersions as Record<string, string>).railScenarios,
      /railScenarios: none ->/,
    ],
  ])('refuses to resume with a different %s, even with --allow-commit-change', async (what, edit, message) => {
    const name = `v-${what.replace(/\W+/g, '-')}`;
    await partial(name);
    editManifest(join(tmp, name), edit);
    for (const allowCommitChange of [false, true])
      await expect(
        runBatch(CFG, { command: 'tiny', resume: join(tmp, name), allowCommitChange, log: quiet }),
      ).rejects.toThrow(message);
    expect(readCheckpoint(join(tmp, name, 'checkpoint.jsonl')).size).toBe(1);
  });

  it('refuses another commit or clean/dirty state unless allowed, and records it when allowed', async () => {
    await partial('e');
    const other = '0'.repeat(40);
    editManifest(join(tmp, 'e'), (m) => (m.gitCommit = other));
    await expect(runBatch(CFG, { command: 'tiny', resume: join(tmp, 'e'), log: quiet })).rejects.toThrow(
      /started at 000000000000 .*--allow-commit-change/,
    );
    editManifest(join(tmp, 'e'), (m) => (m.gitDirty = !m.gitDirty));
    await expect(runBatch(CFG, { command: 'tiny', resume: join(tmp, 'e'), log: quiet })).rejects.toThrow(
      /--allow-commit-change/,
    );
    const done = await runBatch(CFG, { command: 'tiny', resume: join(tmp, 'e'), allowCommitChange: true, log: quiet });
    expect(done.status).toBe('complete');
    const m = manifestOf(join(tmp, 'e'));
    expect(m.gitCommit).toBe(other);
    expect(m.invocations[1]).toMatchObject({ allowCommitChange: true });
    expect(m.invocations[1].gitCommit).not.toBe(other);
    // Results are the same: only the provenance is in question, and publish refuses it without --allow-dirty.
    expect(readFileSync(join(tmp, 'e', 'results.json'), 'utf8')).toBe(
      readFileSync(join(tmp, 'a', 'results.json'), 'utf8'),
    );
    expect(() => publish(join(tmp, 'e'), { publishedDir: join(tmp, 'pub-e') })).toThrow(/--allow-commit-change/);
  });

  it('removes a checkpoint line cut short by an interruption, so only that run repeats', async () => {
    await partial('f');
    const ckpt = join(tmp, 'f', 'checkpoint.jsonl');
    appendFileSync(ckpt, '{"id":"interrupted","ms":1,"resu');
    const next = await runBatch(CFG, { command: 'tiny', resume: join(tmp, 'f'), threads: 1, maxRuns: 1, log: quiet });
    expect(next.unitsDone).toBe(2);
    expect(readCheckpoint(ckpt).size).toBe(2);
    expect(manifestOf(join(tmp, 'f')).invocations[1]).toMatchObject({ repairedCheckpoint: true });
    const done = await runBatch(CFG, { command: 'tiny', resume: join(tmp, 'f'), log: quiet });
    expect(done.unitsRunNow).toBe(2);
    expect(readFileSync(join(tmp, 'f', 'results.json'), 'utf8')).toBe(
      readFileSync(join(tmp, 'a', 'results.json'), 'utf8'),
    );
  });
});

describe('limits and validation', () => {
  it('a shared budget counts runs across batches (all --max-runs)', async () => {
    const budget = makeBudget(5);
    const one = await runBatch(CFG, {
      command: 'tiny',
      out: join(tmp, 'g'),
      threads: 2,
      maxRuns: 5,
      budget,
      log: quiet,
    });
    expect(one.status).toBe('complete');
    expect(budget.runsLeft).toBe(1);
    const two = await runBatch(CFG, {
      command: 'tiny',
      out: join(tmp, 'h'),
      threads: 2,
      maxRuns: 5,
      budget,
      log: quiet,
    });
    expect(two).toMatchObject({ status: 'incomplete', unitsRunNow: 1 });
    expect(budgetLeft(budget)).toBe(false);
    expect(manifestOf(join(tmp, 'h')).invocations[0]).toMatchObject({ maxRuns: 5, sharedLimits: true });
  });

  it('runAll gives its batches one budget: --max-runs 6 runs 4 + 2 of three 4-run batches', async () => {
    const outcomes: Awaited<ReturnType<typeof runBatch>>[] = [];
    const all = await runAll(
      ['x1', 'x2', 'x3'],
      { maxRuns: 6 },
      async (c, budget) => {
        const o = await runBatch(CFG, { command: c, out: join(tmp, `all-${c}`), maxRuns: 6, budget, log: quiet });
        outcomes.push(o);
        return o.status;
      },
      { log: quiet },
    );
    expect(outcomes.map((o) => [o.status, o.unitsRunNow])).toEqual([
      ['complete', 4],
      ['incomplete', 2],
    ]);
    expect(all).toEqual({ status: 'incomplete', stoppedAt: 'x2', notStarted: ['x3'] });
    expect(existsSync(join(tmp, 'all-x3'))).toBe(false);
  });

  it('a shared deadline that has passed starts no run', async () => {
    const out = await runBatch(CFG, {
      command: 'tiny',
      out: join(tmp, 'i'),
      budget: { deadline: performance.now() - 1 },
      log: quiet,
    });
    expect(out).toMatchObject({ status: 'incomplete', unitsRunNow: 0 });
  });

  it('refuses a batch that would run nothing, and invalid limits, before creating a directory', async () => {
    await expect(
      runBatch(CFG, { command: 'tiny', out: join(tmp, 'j'), overrides: { profiles: ['2053AM'] }, log: quiet }),
    ).rejects.toThrow(/no rows/);
    await expect(runBatch(CFG, { command: 'tiny', out: join(tmp, 'j'), threads: 0, log: quiet })).rejects.toThrow(
      /threads/,
    );
    await expect(runBatch(CFG, { command: 'tiny', out: join(tmp, 'j'), maxRuns: 0, log: quiet })).rejects.toThrow(
      /max-runs/,
    );
    expect(existsSync(join(tmp, 'j'))).toBe(false);
  });
});

describe('publish provenance', () => {
  /** Marks a batch as run on one clean commit (whatever the state of this checkout). */
  const clean = (dir: string): void =>
    editManifest(dir, (m) => {
      m.gitCommit = 'c'.repeat(40);
      m.gitDirty = false;
      for (const inv of m.invocations) Object.assign(inv, { gitCommit: m.gitCommit, gitDirty: false });
    });

  it('a Webster batch is published as a calculation, not a simulation', async () => {
    const w: StudyConfig = { name: 'webster', description: 'A calculation, not a simulation.', type: 'webster' };
    const out = await runBatch(w, {
      command: 'webster',
      out: join(tmp, 'w'),
      overrides: { profiles: ['2023PM'] },
      log: quiet,
    });
    expect(out.rows).toHaveLength(2);
    clean(out.dir);
    const pub = join(tmp, 'pub');
    const ds = JSON.parse(readFileSync(publish(out.dir, { publishedDir: pub }), 'utf8')) as {
      provenance: Record<string, unknown>;
    };
    expect(ds.provenance).toMatchObject({
      engine: 'Webster formula (study/analysis/stats.ts)',
      gitDirty: false,
      allowDirty: false,
    });
    expect(ds.provenance.note).toMatch(
      /Webster's method from the documented GDOT design-hour volumes.*not a simulation/,
    );
    expect(ds.provenance.note).not.toMatch(/Simulated results/);
    expect(ds.provenance).not.toHaveProperty('provenanceIssues');
  });

  it('a simulation batch names the engine; a dirty one needs --allow-dirty, recorded in provenance and index', async () => {
    const dir = join(tmp, 'a');
    const pub = join(tmp, 'pub');
    clean(dir);
    const sim = JSON.parse(readFileSync(publish(dir, { publishedDir: pub, id: 'tiny' }), 'utf8')) as {
      provenance: Record<string, unknown>;
    };
    expect(sim.provenance).toMatchObject({ engine: 'migrated TypeScript engine (src/simulation)', allowDirty: false });
    expect(sim.provenance.note).toMatch(/^Simulated results from a model/);
    editManifest(dir, (m) => (m.gitDirty = true));
    expect(() => publish(dir, { publishedDir: pub, id: 'tiny', replace: true })).toThrow(
      /uncommitted or untracked changes.*--allow-dirty/,
    );
    const dirty = JSON.parse(
      readFileSync(publish(dir, { publishedDir: pub, id: 'tiny', replace: true, allowDirty: true }), 'utf8'),
    ) as { provenance: Record<string, unknown> };
    expect(dirty.provenance).toMatchObject({
      gitDirty: true,
      allowDirty: true,
      provenanceIssues: ['the working tree had uncommitted or untracked changes when the batch started'],
    });
    const index = JSON.parse(readFileSync(join(pub, 'index.json'), 'utf8')) as {
      datasets: Record<string, unknown>[];
    };
    expect(index.datasets.map((d) => [d.id, d.engine, d.gitDirty, d.allowDirty])).toEqual([
      ['tiny', 'migrated TypeScript engine (src/simulation)', true, true],
      ['webster', 'Webster formula (study/analysis/stats.ts)', false, false],
    ]);
  });
});

describe('publish refuses rows that are not the batch output, and reserved ids', () => {
  /** A fresh copy of the complete batch 'a', marked as run on one clean commit. */
  const copyOfA = (name: string): string => {
    const dir = join(tmp, name);
    cpSync(join(tmp, 'a'), dir, { recursive: true });
    editManifest(dir, (m) => {
      m.gitCommit = 'c'.repeat(40);
      m.gitDirty = false;
      for (const inv of m.invocations) Object.assign(inv, { gitCommit: m.gitCommit, gitDirty: false });
    });
    return dir;
  };
  const rowsOf = (dir: string): Record<string, Record<string, unknown>>[] =>
    read(dir, 'results.json') as Record<string, Record<string, unknown>>[];
  const writeRows = (dir: string, rows: unknown[]): void =>
    writeFileSync(join(dir, 'results.json'), JSON.stringify(rows, null, 1) + '\n');

  it('an edited results.json does not hash to the manifest and is refused, even with --allow-dirty', () => {
    const dir = copyOfA('tampered');
    const pub = join(tmp, 'pub-tampered');
    // The batch as written publishes: the check passes on untouched rows.
    expect(existsSync(publish(dir, { publishedDir: pub }))).toBe(true);
    const rows = rowsOf(dir);
    rows[0].left = { ...rows[0].left, mean: 0 };
    writeRows(dir, rows);
    for (const allowDirty of [false, true])
      expect(() => publish(dir, { publishedDir: pub, replace: true, allowDirty })).toThrow(
        /results\.json does not match the batch: its rows hash to [0-9a-f]{12}, the manifest records [0-9a-f]{12}/,
      );
  });

  it('a results.json with rows removed is refused for its row count', () => {
    const dir = copyOfA('short');
    writeRows(dir, rowsOf(dir).slice(1));
    expect(() => publish(dir, { publishedDir: join(tmp, 'pub-short') })).toThrow(/has 1 rows but the batch has 2 jobs/);
    expect(existsSync(join(tmp, 'pub-short'))).toBe(false);
  });

  it("the id 'index' is reserved and refused before anything is written, with or without --replace", () => {
    const dir = copyOfA('as-index');
    const pub = join(tmp, 'pub-index');
    for (const replace of [false, true])
      expect(() => publish(dir, { publishedDir: pub, id: 'index', replace })).toThrow(/Dataset id 'index' is reserved/);
    expect(existsSync(pub)).toBe(false);
  });
});
