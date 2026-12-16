// A small worker_threads pool. Each unit is an independent, deterministic simulation run, so the thread that runs it
// and the order in which units finish cannot change a result; rows are assembled in config order afterwards.
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import type { Unit } from './config.ts';

export interface UnitDone {
  id: string;
  result?: unknown;
  error?: string;
  ms?: number;
}

export function defaultThreads(): number {
  return Math.max(1, availableParallelism() - 1);
}

/**
 * Runs units on up to `threads` worker threads. `next()` supplies the next unit (or null to stop dispatching: the work
 * is done or a limit was reached); `done` is called for every finished unit in completion order.
 *
 * The first failure ends the pool: an error a worker raises, a worker that exits while it has a unit (an abort, a
 * process.exit, running out of memory), or an exception from `done` (a checkpoint that could not be written). Nothing
 * is passed to `done` after it, the other workers are stopped, and runPool rejects with that first failure once every
 * worker has gone. `thread` is the worker script (the batch runner's own unless a test gives another).
 */
export async function runPool(
  threads: number,
  next: () => Unit | null,
  done: (d: UnitDone) => void,
  thread: URL = new URL('./thread.ts', import.meta.url),
): Promise<void> {
  const workers: Worker[] = [];
  let failure: Error | null = null;
  await new Promise<void>((resolve) => {
    let active = 0;
    const settled = new Set<Worker>();
    // A worker is settled once: it ran out of work, failed, or was stopped. The pool ends when the last one is.
    const settle = (w: Worker): void => {
      if (settled.has(w)) return;
      settled.add(w);
      void w.terminate();
      if (--active === 0) resolve();
    };
    const fail = (e: Error): void => {
      failure ??= e;
      for (const o of workers) settle(o);
    };
    const feed = (w: Worker): void => {
      const u = failure ? null : next();
      if (u) w.postMessage(u);
      else settle(w);
    };
    // A worker for each unit there is, up to `threads`: none at all when there is no work.
    for (let i = 0; i < threads && !failure; i++) {
      const u = next();
      if (!u) break;
      const w = new Worker(thread);
      workers.push(w);
      active++;
      w.on('message', (m: UnitDone) => {
        if (failure || settled.has(w)) return;
        try {
          done(m);
        } catch (e) {
          fail(e instanceof Error ? e : new Error(String(e)));
          return;
        }
        feed(w);
      });
      w.on('error', (e) => fail(e));
      w.on('exit', (code) => {
        if (!settled.has(w)) fail(new Error(`A worker thread exited (code ${code}) before finishing its unit`));
      });
      w.postMessage(u);
    }
    if (active === 0) resolve();
  });
  await Promise.all(workers.map((w) => w.terminate()));
  if (failure) throw failure;
}
