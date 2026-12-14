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
 * Runs units on `threads` worker threads. `next()` supplies the next unit (or null to stop dispatching: the work is
 * done or a limit was reached); `done` is called for every finished unit in completion order.
 */
export async function runPool(threads: number, next: () => Unit | null, done: (d: UnitDone) => void): Promise<void> {
  const url = new URL('./thread.ts', import.meta.url);
  const workers: Worker[] = [];
  let failure: Error | null = null;
  await new Promise<void>((resolve) => {
    let active = 0;
    const feed = (w: Worker): void => {
      const u = failure ? null : next();
      if (!u) {
        void w.terminate();
        if (--active === 0) resolve();
        return;
      }
      w.postMessage(u);
    };
    for (let i = 0; i < threads; i++) {
      const w = new Worker(url);
      workers.push(w);
      active++;
      w.on('message', (m: UnitDone) => {
        try {
          done(m);
        } catch (e) {
          failure = e as Error;
        }
        feed(w);
      });
      w.on('error', (e) => {
        failure = e;
        if (--active === 0) resolve();
      });
      feed(w);
    }
  });
  if (failure) throw failure;
}
