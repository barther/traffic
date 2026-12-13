// The batch runner end to end on a small configuration: worker threads, checkpoint, resume, outputs, metadata, and
// that results never depend on thread count or interruption.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runBatch } from '../../study/runner/batch.ts';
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
