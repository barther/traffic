// The `all` command's sequencing: one run and time budget for the whole invocation, shared by its batches, a stop at
// the first batch left incomplete, and no batch started once the budget is used up. Batches are stubs here; the real
// batch runner under runAll is tested in tests/integration/batch.test.ts and the command line in
// tests/integration/study-cli.test.ts.
import { describe, expect, it } from 'vitest';
import { runAll, type AllStep } from '../../study/runner/all.ts';
import type { Budget } from '../../study/runner/batch.ts';

/**
 * Stub batches that each need `size[command]` runs and take them from the budget as the batch runner does, one per
 * dispatched run while the budget allows. Records the budget each batch was given.
 */
function stubBatches(size: Record<string, number>): { step: AllStep; seen: Budget[]; ran: Record<string, number> } {
  const seen: Budget[] = [];
  const ran: Record<string, number> = {};
  const step: AllStep = (c, budget) => {
    seen.push(budget);
    ran[c] = 0;
    while (ran[c] < size[c] && (budget.runsLeft == null || budget.runsLeft > 0)) {
      if (budget.runsLeft != null) budget.runsLeft--;
      ran[c]++;
    }
    return Promise.resolve(ran[c] === size[c] ? 'complete' : 'incomplete');
  };
  return { step, seen, ran };
}

const quiet = (): void => {};

describe('all', () => {
  it('passes one budget to every batch, so --max-runs counts runs across them', async () => {
    const { step, seen, ran } = stubBatches({ a: 3, b: 3, c: 3 });
    const out = await runAll(['a', 'b', 'c'], { maxRuns: 5 }, step, { log: quiet });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);
    // A budget per batch would have run 3 + 3 + 3; one budget runs 3 + 2 and stops.
    expect(ran).toEqual({ a: 3, b: 2 });
    expect(out).toEqual({ status: 'incomplete', stoppedAt: 'b', notStarted: ['c'] });
  });

  it('starts no batch once the run budget is used up', async () => {
    const logs: string[] = [];
    const { step, ran } = stubBatches({ a: 3, b: 3, c: 3 });
    const out = await runAll(['a', 'b', 'c'], { maxRuns: 6 }, step, { log: (m) => logs.push(m) });
    expect(ran).toEqual({ a: 3, b: 3 });
    expect(out).toEqual({ status: 'incomplete', notStarted: ['c'] });
    expect(logs).toEqual(['all: the run or time limit is used up; not started: c.']);
  });

  it('runs every batch to completion without limits', async () => {
    const { step, seen, ran } = stubBatches({ a: 2, b: 0, c: 4 });
    expect(await runAll(['a', 'b', 'c'], {}, step, { log: quiet })).toEqual({ status: 'complete', notStarted: [] });
    expect(ran).toEqual({ a: 2, b: 0, c: 4 });
    expect(seen.every((b) => b === seen[0] && b.runsLeft == null && b.deadline == null)).toBe(true);
  });

  it('keeps one deadline for the whole invocation', async () => {
    const deadlines: (number | undefined)[] = [];
    // The first batch lasts until the invocation's deadline; the second is then not started.
    const step: AllStep = (_c, budget) => {
      deadlines.push(budget.deadline);
      while (performance.now() < budget.deadline!) {
        // a batch at work
      }
      return Promise.resolve('complete');
    };
    const t0 = performance.now();
    const out = await runAll(['a', 'b'], { timeLimit: 0.02 }, step, { log: quiet });
    expect(deadlines).toHaveLength(1);
    expect(deadlines[0]! - t0).toBeGreaterThanOrEqual(20);
    expect(deadlines[0]! - t0).toBeLessThan(20 + 1000);
    expect(out).toEqual({ status: 'incomplete', notStarted: ['b'] });
  });

  it('a dry run lists every batch whatever the budget', async () => {
    const listed: string[] = [];
    const step: AllStep = (c) => {
      listed.push(c);
      return Promise.resolve('complete');
    };
    const out = await runAll(['a', 'b'], { maxRuns: 1, timeLimit: 0 }, step, { dryRun: true, log: quiet });
    expect(listed).toEqual(['a', 'b']);
    expect(out.status).toBe('complete');
  });
});
