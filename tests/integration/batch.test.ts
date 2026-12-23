// The batch runner end to end on a small configuration: worker threads, checkpoint, resume, outputs, metadata, and
// that results never depend on thread count or interruption; resume refusals, the shared budget of `all`, the
// provenance publish records, invocations recorded before they run (also when killed) and the directory lock.
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runAll } from '../../study/runner/all.ts';
import { budgetLeft, makeBudget, runBatch } from '../../study/runner/batch.ts';
import { LOCK_FILE } from '../../study/runner/lock.ts';
import { readCheckpoint, readCheckpointLines, resultsHash } from '../../study/runner/output.ts';
import { publish } from '../../study/runner/publish.ts';
import { runSet } from '../../study/runner/run.ts';
import { STANDSTILL_LIMIT } from '../../study/runner/standstill.ts';
import type { StudyConfig } from '../../study/runner/config.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { IN_DEVELOPMENT, SIMULATION_VERSION } from '../../src/simulation/version.ts';
import { ROOT } from '../support/legacy.ts';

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
    expect((m.dataVersions as Record<string, string>).demandMix).toMatch(/^demand-mix@\d+\.\d+\.\d+#[0-9a-f]{16}$/);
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

  it.each(['3.0.0', '3.0.1'] as const)(
    'records and enforces the site inputs used by %s on resume',
    async (simulation) => {
      const usual = manifestOf(join(tmp, 'a')).dataVersions as Record<string, string>;
      const hashes = ['railEquipment'];
      if (simulation === '3.0.1') hashes.push('siteGround', 'vehicleBodies', 'syntheticMovements', 'semiLeftTurns');
      const inputs = ['siteGeometry', 'trainObservations', ...hashes];
      for (const key of inputs) expect(usual).not.toHaveProperty(key);
      expect(usual.geometry).toMatch(/^sweetwater-model-geometry@\d+\.\d+\.\d+#[0-9a-f]{16}$/);
      const out = await runBatch(CFG, {
        command: 'tiny',
        out: join(tmp, 'site-' + simulation),
        threads: 1,
        maxRuns: 1,
        overrides: { simulation },
        log: quiet,
      });
      const m = manifestOf(out.dir);
      const data = m.dataVersions as Record<string, string>;
      expect(m.simulationVersion).toBe(simulation);
      expect(data.siteGeometry).toMatch(/^sweetwater-site-geometry@\d+\.\d+\.\d+#[0-9a-f]{16}$/);
      expect(data.siteGeometry.split('#')[0]).toBe(createSim({ version: simulation }).G.data);
      expect(data.trainObservations).toMatch(/^train-observations@\d+\.\d+\.\d+#[0-9a-f]{16}$/);
      expect(data).toStrictEqual({
        ...usual,
        siteGeometry: data.siteGeometry,
        trainObservations: data.trainObservations,
        ...Object.fromEntries(hashes.map((key) => [key, expect.stringMatching(/^[0-9a-f]{16}$/)])),
      });
      expect(m.invocations[0].dataVersions).toEqual(data);
      // Change only the digest, including for inputs recorded without an id/version prefix.
      for (const key of inputs) {
        const was = data[key];
        const changed = was.slice(0, -1) + (was.endsWith('0') ? '1' : '0');
        editManifest(out.dir, (x) => ((x.dataVersions as Record<string, string>)[key] = changed));
        for (const allowCommitChange of [false, true])
          await expect(
            runBatch(CFG, {
              command: 'tiny',
              resume: out.dir,
              overrides: { simulation },
              allowCommitChange,
              log: quiet,
            }),
          ).rejects.toThrow(new RegExp(`data versions differ .*${key}: ${changed} ->`));
        editManifest(out.dir, (x) => ((x.dataVersions as Record<string, string>)[key] = was));
      }
      expect(readCheckpoint(join(out.dir, 'checkpoint.jsonl')).size).toBe(1);
    },
  );

  it.each([
    ['simulation version', (m: Manifest) => (m.simulationVersion = '0.9.0'), /simulationVersion 0\.9\.0/],
    ['legacy core hash', (m: Manifest) => (m.legacyCoreSha256 = 'ab'.repeat(32)), /legacyCoreSha256/],
    [
      'data version',
      (m: Manifest) => ((m.dataVersions as Record<string, string>).geometry = 'sweetwater-model-geometry@0.9.0#00'),
      /data versions differ .*geometry: sweetwater-model-geometry@0\.9\.0#00 ->/,
    ],
    [
      'set of corrections (a version in development gains them)',
      (m: Manifest) => (m.corrections = (m.corrections as string[]).slice(0, -1)),
      /applied the corrections .* \(added: KI-\d+; removed: none\)/,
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

  it('--corrected publishes into the corrected result set of the batch version, and refuses a 1.0.0 batch', () => {
    const dir = join(tmp, 'corrected');
    cpSync(join(tmp, 'a'), dir, { recursive: true });
    clean(dir);
    const pub = join(tmp, 'pub-corrected');
    expect(manifestOf(dir).simulationVersion).toBe(SIMULATION_VERSION);
    const file = publish(dir, { publishedDir: pub, corrected: true });
    expect(file).toBe(join(pub, SIMULATION_VERSION, 'tiny.json'));
    const ds = JSON.parse(readFileSync(file, 'utf8')) as { provenance: Record<string, unknown> };
    expect(ds.provenance).toMatchObject({ simulationVersion: SIMULATION_VERSION, allowDirty: false });
    const index = JSON.parse(readFileSync(join(pub, SIMULATION_VERSION, 'index.json'), 'utf8')) as {
      description: string;
      datasets: Record<string, unknown>[];
    };
    expect(index.description).toMatch(/^Corrected result set.*Separate from the legacy study API/);
    expect(index.datasets.map((d) => d.id)).toEqual(['tiny']);
    // Nothing is written beside the version's directory: the published results are not touched.
    expect(existsSync(join(pub, 'tiny.json'))).toBe(false);
    // Results of the legacy version are the published ones: a corrected result set of 1.0.0 is refused.
    editManifest(dir, (m) => (m.simulationVersion = '1.0.0'));
    for (const allowDirty of [false, true])
      expect(() =>
        publish(dir, { publishedDir: join(tmp, 'pub-corrected-legacy'), corrected: true, allowDirty }),
      ).toThrow(/ran on simulation version 1\.0\.0: a corrected result set is for a later version/);
    expect(existsSync(join(tmp, 'pub-corrected-legacy'))).toBe(false);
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

  it('an edited config.json does not hash to the manifest and is refused, even with --allow-dirty', () => {
    const dir = copyOfA('config-edited');
    const pub = join(tmp, 'pub-config-edited');
    const saved = read(dir, 'config.json') as { config: Record<string, unknown> };
    // The description and the type are what a published dataset says about its rows (simulated or calculated).
    for (const edit of [{ description: 'something else' }, { type: 'webster' }]) {
      writeFileSync(
        join(dir, 'config.json'),
        JSON.stringify({ ...saved, config: { ...saved.config, ...edit } }, null, 1) + '\n',
      );
      for (const allowDirty of [false, true])
        expect(() => publish(dir, { publishedDir: pub, allowDirty })).toThrow(
          /config\.json does not match the batch: it hashes to [0-9a-f]{12}, the manifest records [0-9a-f]{12}/,
        );
    }
    expect(existsSync(pub)).toBe(false);
  });

  it('a batch on a simulation version still in development is refused, even with --allow-dirty', () => {
    // No version is in development once 2.0.0 is released (tests/unit/version.test.ts); the check runs again for the
    // next version that is.
    for (const v of IN_DEVELOPMENT) {
      const dir = copyOfA(`dev-${v}`);
      editManifest(dir, (m) => (m.simulationVersion = v));
      for (const allowDirty of [false, true])
        expect(() => publish(dir, { publishedDir: join(tmp, 'pub-dev'), allowDirty })).toThrow(
          new RegExp(`simulation version ${v.replace(/\./g, '\\.')}, which is still in development`),
        );
    }
    expect(existsSync(join(tmp, 'pub-dev'))).toBe(false);
  });

  it('KI-103: a batch with a stuck vehicle is refused, unless --allow-standstill lists it in the provenance', () => {
    const dir = copyOfA('standstill');
    const pub = join(tmp, 'pub-standstill');
    /** The batch as if its first row's runs had reported these standstills. */
    const reported = (...seconds: number[]): void => {
      const rows: Record<string, unknown>[] = rowsOf(dir);
      rows[0].standstill = seconds.map((s, i) => ({ seconds: s, from: 310, vehicle: `#${i} semi on SB at 337.3 m` }));
      writeRows(dir, rows);
      editManifest(dir, (m) => (m.resultsSha256 = resultsHash(rows)));
    };
    reported(120, STANDSTILL_LIMIT);
    for (const allowDirty of [false, true])
      expect(() => publish(dir, { publishedDir: pub, allowDirty })).toThrow(
        /has 1 run\(s\) in which a vehicle stood still for 600 s or more.*run 2: #1 semi on SB at 337\.3 m stood 600 s from 310 s.*--allow-standstill/,
      );
    expect(existsSync(pub)).toBe(false);
    const published = (o: object): { provenance: Record<string, unknown> } =>
      JSON.parse(readFileSync(publish(dir, { publishedDir: pub, replace: true, ...o }), 'utf8')) as never;
    expect(published({ allowStandstill: true }).provenance.standstills).toEqual([
      expect.stringMatching(/^row 1 \(.+\), run 2: #1 semi on SB at 337\.3 m stood 600 s from 310 s$/),
    ]);
    // Nothing is said about a batch in which every vehicle that stopped moved again.
    reported(120, STANDSTILL_LIMIT - 1);
    expect(published({}).provenance).not.toHaveProperty('standstills');
  });

  it('KI-103: a batch whose rows should report standstills and do not is refused, whatever the flags', () => {
    const dir = copyOfA('silent');
    const o = { publishedDir: join(tmp, 'pub-silent'), allowDirty: true, allowStandstill: true, replace: true };
    const write = (standstill: (i: number) => unknown, secondReps = 2): void => {
      const rows: Record<string, unknown>[] = rowsOf(dir);
      rows.forEach((row, i) => (row.standstill = standstill(i)));
      rows[1].reps = secondReps;
      writeRows(dir, rows);
      editManifest(dir, (m) => (m.resultsSha256 = resultsHash(rows)));
    };
    const stood = { seconds: 120, from: 310, vehicle: '#1 car on SB at 337.3 m' };
    // A version that does not report them: nothing to miss.
    expect(existsSync(publish(dir, o))).toBe(true);
    editManifest(dir, (m) => (m.corrections = [...(m.corrections as string[]), 'KI-103']));
    expect(() => publish(dir, o)).toThrow(/row\(s\) 1, 2 of its results do not give it for every run/);
    for (const invalid of [[stood, null], [stood], [stood, {}], [stood, { ...stood, seconds: '620' }]]) {
      write((i) => (i ? invalid : [stood, stood]));
      expect(() => publish(dir, o)).toThrow(/row\(s\) 2 of its results do not give it for every run/);
    }
    // A truncated row cannot pass by shrinking its own count below the saved job's two replications.
    write((i) => (i ? [stood] : [stood, stood]), 1);
    expect(() => publish(dir, o)).toThrow(/row\(s\) 2 of its results do not give it for every run/);
    write(() => [stood, stood]);
    expect(existsSync(publish(dir, o))).toBe(true);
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

describe('invocations on record, interruption and the lock', () => {
  const lockOf = (dir: string): string => join(dir, LOCK_FILE);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  /** Runs long enough (most of a second each) that a child process can be stopped between two of them. */
  const SLOW: StudyConfig = { ...CFG, name: 'slow', defaults: { seeds: 2, dur: 600, warm: 0 } };
  const slowFile = join(tmp, 'slow.json');
  writeFileSync(slowFile, JSON.stringify(SLOW));
  /** Marks a batch as run on one clean commit, except the invocations listed, which keep what they recorded. */
  const cleanExcept = (dir: string, keep: number[] = []): void =>
    editManifest(dir, (m) => {
      m.gitCommit = 'c'.repeat(40);
      m.gitDirty = false;
      m.invocations.forEach((inv, i) => {
        if (!keep.includes(i)) Object.assign(inv, { gitCommit: m.gitCommit, gitDirty: false });
      });
    });

  /**
   * Runs the study CLI in a child process and kills it (SIGKILL: no cleanup of any kind, like a crash or a job killed
   * at its timeout) once the batch's checkpoint has `lines` lines. Returns the child's process id.
   */
  async function killMidRun(dir: string, args: string[], lines: number): Promise<number> {
    const child = spawn(process.execPath, ['study/cli.ts', ...args, '--threads', '1', '--quiet'], {
      cwd: ROOT,
      stdio: 'ignore',
    });
    const exited = new Promise((r) => child.once('exit', r));
    const ckpt = join(dir, 'checkpoint.jsonl');
    const deadline = Date.now() + 60_000;
    for (;;) {
      if (existsSync(ckpt) && readCheckpointLines(ckpt).length >= lines) break;
      if (child.exitCode !== null) throw new Error('the child finished before it could be interrupted');
      if (Date.now() > deadline) throw new Error('the child wrote no checkpoint line in time');
      await new Promise((r) => setTimeout(r, 10));
    }
    child.kill('SIGKILL');
    await exited;
    return child.pid!;
  }

  it('records an invocation before it runs anything and completes the record at the end', async () => {
    const dir = join(tmp, 'rec');
    const running = runBatch(CFG, {
      command: 'tiny',
      out: dir,
      threads: 1,
      argv: ['tiny', '--threads', '1'],
      log: quiet,
    });
    // runBatch has locked the directory and written the record before it returns: before any run has finished.
    const m0 = manifestOf(dir);
    expect(m0).toMatchObject({ schema: 2, status: 'running', invocations: [expect.anything()] });
    expect(m0.continueWith).toMatch(/tiny --resume .*\/rec$/);
    const inv = m0.invocations[0];
    expect(inv).toMatchObject({
      pid: process.pid,
      argv: ['tiny', '--threads', '1'],
      resumed: false,
      threads: 1,
      unitsPending: 4,
      gitCommit: m0.gitCommit,
      gitDirty: m0.gitDirty,
      simulationVersion: SIMULATION_VERSION,
    });
    expect(inv.id).toMatch(UUID);
    expect(inv).not.toHaveProperty('finishedAt');
    expect(inv).not.toHaveProperty('unitsRun');
    expect(JSON.parse(readFileSync(lockOf(dir), 'utf8'))).toMatchObject({ pid: process.pid });
    await running;
    const m1 = manifestOf(dir);
    expect(m1.invocations[0]).toMatchObject({ id: inv.id, unitsRun: 4, outcome: 'complete' });
    expect(m1.invocations[0].finishedAt).toEqual(expect.any(String));
    // Every checkpoint line names the invocation that ran it.
    expect(readCheckpointLines(join(dir, 'checkpoint.jsonl')).map((l) => l.inv)).toEqual(Array(4).fill(inv.id));
    expect(existsSync(lockOf(dir))).toBe(false);
    expect(readFileSync(join(dir, 'results.json'), 'utf8')).toBe(readFileSync(join(tmp, 'a', 'results.json'), 'utf8'));
  });

  it('refuses a second invocation of a batch while one runs, without recording it', async () => {
    await partial('busy');
    const dir = join(tmp, 'busy');
    const first = runBatch(CFG, { command: 'tiny', resume: dir, threads: 1, log: quiet });
    await expect(runBatch(CFG, { command: 'tiny', resume: dir, log: quiet })).rejects.toThrow(
      /is in use by another invocation \(process \d+ on .*\): two invocations must not run one batch at once/,
    );
    expect((await first).status).toBe('complete');
    expect(manifestOf(dir).invocations).toHaveLength(2);
    expect(existsSync(lockOf(dir))).toBe(false);
  });

  it('takes over a stale lock (its process has ended, or written on another machine) and records it', async () => {
    await partial('stale');
    const dir = join(tmp, 'stale');
    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    const dead = { pid: ended, hostname: hostname(), startedAt: '2026-01-01T00:00:00.000Z' };
    writeFileSync(lockOf(dir), JSON.stringify(dead));
    await runBatch(CFG, { command: 'tiny', resume: dir, threads: 1, maxRuns: 1, log: quiet });
    expect(manifestOf(dir).invocations[1].tookOverLock).toEqual(dead);
    // A process id from another machine cannot be checked here, even one that happens to be running on this one.
    const foreign = { pid: process.pid, hostname: 'elsewhere.invalid', startedAt: '2026-01-02T00:00:00.000Z' };
    writeFileSync(lockOf(dir), JSON.stringify(foreign));
    await runBatch(CFG, { command: 'tiny', resume: dir, threads: 1, maxRuns: 1, log: quiet });
    expect(manifestOf(dir).invocations[2].tookOverLock).toEqual(foreign);
    expect(existsSync(lockOf(dir))).toBe(false);
    // A lock held by a running process of this machine is not stale.
    const live = { pid: process.pid, hostname: hostname(), startedAt: '2026-01-03T00:00:00.000Z' };
    writeFileSync(lockOf(dir), JSON.stringify(live));
    await expect(runBatch(CFG, { command: 'tiny', resume: dir, log: quiet })).rejects.toThrow(/in use/);
    expect(manifestOf(dir).invocations).toHaveLength(3);
    // A lock file that names no process may still be being written for a few seconds; after that it holds nothing.
    writeFileSync(lockOf(dir), 'not a lock');
    await expect(runBatch(CFG, { command: 'tiny', resume: dir, log: quiet })).rejects.toThrow(
      /its lock is being written/,
    );
    const past = new Date(Date.now() - 60_000);
    utimesSync(lockOf(dir), past, past);
    await runBatch(CFG, { command: 'tiny', resume: dir, threads: 1, maxRuns: 1, log: quiet });
    expect(manifestOf(dir).invocations[3].tookOverLock).toEqual({ unreadable: true });
    expect(existsSync(lockOf(dir))).toBe(false);
  });

  it('removes a stale lock only under the takeover file, and leaves a takeover file left behind to a person', async () => {
    await partial('takeover');
    const dir = join(tmp, 'takeover');
    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    const dead = { pid: ended, hostname: hostname(), startedAt: '2026-01-01T00:00:00.000Z' };
    const live = { pid: process.pid, hostname: hostname(), startedAt: '2026-01-03T00:00:00.000Z' };
    const takeover = `${lockOf(dir)}.takeover`;
    // While a running process holds the takeover file, another invocation gives way.
    writeFileSync(lockOf(dir), JSON.stringify(dead));
    writeFileSync(takeover, JSON.stringify(live));
    await expect(runBatch(CFG, { command: 'tiny', resume: dir, log: quiet })).rejects.toThrow(
      /in use by another invocation \(its lock is being written or taken over\)/,
    );
    // One left by a process that has ended is reported for a person to check; nothing is taken over or recorded.
    writeFileSync(takeover, JSON.stringify(dead));
    await expect(runBatch(CFG, { command: 'tiny', resume: dir, log: quiet })).rejects.toThrow(
      /batch\.lock\.takeover was left by an invocation that stopped while it was taking over a stale lock/,
    );
    expect(JSON.parse(readFileSync(lockOf(dir), 'utf8'))).toEqual(dead);
    expect(manifestOf(dir).invocations).toHaveLength(1);
    unlinkSync(takeover);
    await runBatch(CFG, { command: 'tiny', resume: dir, threads: 1, maxRuns: 1, log: quiet });
    expect(manifestOf(dir).invocations[1].tookOverLock).toEqual(dead);
    expect(existsSync(lockOf(dir))).toBe(false);
    expect(existsSync(takeover)).toBe(false);
  });

  it('keeps a killed invocation on record; the next counts its runs, and the results are the same', async () => {
    const dir = join(tmp, 'killed');
    const pid = await killMidRun(dir, ['run', '--config', slowFile, '--out', dir], 1);
    const m = manifestOf(dir);
    expect(m.status).toBe('running');
    expect(m.continueWith).toMatch(/run --resume .*\/killed$/);
    expect(m.invocations).toHaveLength(1);
    const killed = m.invocations[0];
    expect(killed).toMatchObject({ pid, resumed: false, gitCommit: m.gitCommit, gitDirty: m.gitDirty });
    expect(killed).not.toHaveProperty('finishedAt');
    const runsBefore = readCheckpointLines(join(dir, 'checkpoint.jsonl'));
    expect(runsBefore.length).toBeGreaterThanOrEqual(1);
    expect(runsBefore.every((l) => l.inv === killed.id)).toBe(true);
    // Its lock is left behind, naming a process that no longer runs.
    expect(JSON.parse(readFileSync(lockOf(dir), 'utf8'))).toMatchObject({ pid, hostname: hostname() });

    const done = await runBatch(SLOW, { command: 'slow', resume: dir, threads: 3, log: quiet });
    expect(done.status).toBe('complete');
    const after = manifestOf(dir);
    expect(after.invocations[0]).toMatchObject({ id: killed.id, interrupted: true, unitsRun: runsBefore.length });
    expect(after.invocations[1]).toMatchObject({
      tookOverLock: { pid, hostname: hostname() },
      unitsRun: 4 - runsBefore.length,
    });
    const ref = await runBatch(SLOW, { command: 'slow', out: join(tmp, 'killed-ref'), threads: 3, log: quiet });
    expect(readFileSync(join(dir, 'results.json'), 'utf8')).toBe(readFileSync(join(ref.dir, 'results.json'), 'utf8'));
    // Every run is accounted for by a recorded invocation on one commit: it publishes without --allow-dirty.
    cleanExcept(dir);
    const ds = JSON.parse(readFileSync(publish(dir, { publishedDir: join(tmp, 'pub-killed') }), 'utf8')) as {
      provenance: Record<string, unknown>;
    };
    expect(ds.provenance).not.toHaveProperty('provenanceIssues');
  });

  it('publish refuses a batch whose killed invocation ran at another commit with --allow-commit-change', async () => {
    // The review's scenario: a resume at another commit with --allow-commit-change is stopped part way, and a later
    // invocation at the batch's own commit completes the batch. The killed invocation's record is what publish checks.
    const run = await runBatch(SLOW, { command: 'slow', out: join(tmp, 'moved'), threads: 1, maxRuns: 1, log: quiet });
    const dir = run.dir;
    await killMidRun(dir, ['run', '--resume', dir], 2);
    // This test cannot check out another commit: give the killed invocation's record the commit and flag it would have.
    editManifest(dir, (m) =>
      Object.assign(m.invocations[1], { gitCommit: 'b'.repeat(40), gitDirty: false, allowCommitChange: true }),
    );
    await runBatch(SLOW, { command: 'slow', resume: dir, threads: 3, log: quiet });
    cleanExcept(dir, [1]);
    const pub = join(tmp, 'pub-moved');
    expect(() => publish(dir, { publishedDir: pub })).toThrow(
      /invocation 2 resumed with --allow-commit-change; invocation 2 ran at commit b{40}, not c{40}.*--allow-dirty/,
    );
    expect(existsSync(pub)).toBe(false);
    const ds = JSON.parse(readFileSync(publish(dir, { publishedDir: pub, allowDirty: true }), 'utf8')) as {
      provenance: Record<string, unknown>;
    };
    expect(ds.provenance).toMatchObject({
      allowDirty: true,
      provenanceIssues: [
        'invocation 2 resumed with --allow-commit-change',
        `invocation 2 ran at commit ${'b'.repeat(40)}, not ${'c'.repeat(40)}`,
      ],
    });
  });

  it('accounts for runs of batches made before invocations had ids, and refuses unrecorded ones', () => {
    // A complete batch as the runner wrote it before manifest schema 2: no invocation ids, no ids on checkpoint lines.
    const dir = join(tmp, 'old-format');
    cpSync(join(tmp, 'rec'), dir, { recursive: true });
    const ckpt = join(dir, 'checkpoint.jsonl');
    const old = readFileSync(ckpt, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const { inv: _inv, ...line } = JSON.parse(l) as Record<string, unknown>;
        return JSON.stringify(line) + '\n';
      });
    writeFileSync(ckpt, old.join(''));
    editManifest(dir, (m) => {
      m.schema = 1;
      for (const inv of m.invocations)
        for (const k of ['id', 'pid', 'argv', 'resumed', 'unitsPending', 'outcome']) delete inv[k];
    });
    cleanExcept(dir);
    expect(existsSync(publish(dir, { publishedDir: join(tmp, 'pub-old') }))).toBe(true);
    // As the old runner left a batch whose first invocation was stopped after 3 runs: never recorded, so the recorded
    // invocation (which ran the last run) accounts for only 1 of the 4 lines.
    editManifest(dir, (m) => (m.invocations[0].unitsRun = 1));
    expect(() => publish(dir, { publishedDir: join(tmp, 'pub-old'), replace: true })).toThrow(
      /4 checkpoint line\(s\) carry no invocation id but the invocations recorded without one account for 1: an invocation was interrupted before it was recorded/,
    );
  });
});
