// The batch runner's worker pool (study/runner/pool.ts), with a stand-in worker that runs no simulation
// (tests/support/pool-thread.mjs): every unit is passed to `done` once, and the first failure (a worker that throws,
// one that exits before answering, a `done` that throws) ends the pool without hanging and without passing anything
// to `done` after it.
import { describe, expect, it } from 'vitest';
import type { Unit } from '../../study/runner/config.ts';
import { runPool, type UnitDone } from '../../study/runner/pool.ts';

const THREAD = new URL('../support/pool-thread.mjs', import.meta.url);

function queue(options: Record<string, unknown>[]): { next: () => Unit | null; given: () => number } {
  let i = 0;
  return {
    next: () => (i < options.length ? ({ id: `u${i}`, type: 'one', options: options[i++] } as unknown as Unit) : null),
    given: () => i,
  };
}

describe('the study worker pool', () => {
  it('with no work it starts no worker and returns', async () => {
    const seen: UnitDone[] = [];
    await runPool(
      4,
      () => null,
      (d) => seen.push(d),
      THREAD,
    );
    expect(seen).toEqual([]);
  });

  it('passes every unit to done once, whatever the number of threads', async () => {
    for (const threads of [1, 2, 8]) {
      const q = queue(Array.from({ length: 6 }, (_, i) => ({ value: i, delay: (i * 7) % 5 })));
      const seen: UnitDone[] = [];
      await runPool(threads, q.next, (d) => seen.push(d), THREAD);
      expect(seen.map((d) => d.id).sort()).toEqual(['u0', 'u1', 'u2', 'u3', 'u4', 'u5']);
      expect(seen.map((d) => d.result).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    }
  });

  it('a worker that exits before answering ends the pool with an error, not a hang', async () => {
    const q = queue([{ value: 0 }, { exit: 3, delay: 5 }, { value: 2, delay: 200 }, { value: 3 }]);
    const seen: UnitDone[] = [];
    await expect(runPool(2, q.next, (d) => seen.push(d), THREAD)).rejects.toThrow(/exited \(code 3\)/);
    expect(seen.map((d) => d.id)).not.toContain('u1');
  }, 10_000);

  it('a worker that throws ends the pool with its error', async () => {
    const q = queue([{ raise: 'boom' }, { value: 1, delay: 50 }]);
    await expect(runPool(2, q.next, () => {}, THREAD)).rejects.toThrow('boom');
  }, 10_000);

  it('after done throws (a checkpoint that could not be written), nothing more is passed to it', async () => {
    // Completion order is arbitrary. Fail the first checkpoint with one unit still queued.
    const threads = 4;
    const q = queue(Array.from({ length: threads + 1 }, (_, value) => ({ value })));
    const seen: string[] = [];
    const run = runPool(
      threads,
      q.next,
      (d) => {
        seen.push(d.id);
        throw new Error('ENOSPC: no space left on device');
      },
      THREAD,
    );
    // runPool waits for worker termination before rejecting.
    await expect(run).rejects.toThrow('ENOSPC');
    expect(seen).toHaveLength(1);
    expect(q.given()).toBe(threads);
  }, 10_000);
});
