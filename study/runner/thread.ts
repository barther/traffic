// Worker-thread entry of the batch runner: runs the units it is sent, one at a time, and posts each result back.
import { parentPort } from 'node:worker_threads';
import { runOne, runSet } from './run.ts';
import type { Unit } from './config.ts';

if (!parentPort) throw new Error('study/runner/thread.ts must run as a worker thread');
const port = parentPort;
port.on('message', (u: Unit) => {
  const t0 = performance.now();
  try {
    const result = u.type === 'set' ? runSet(u.options) : runOne(u.options);
    port.postMessage({ id: u.id, result, ms: Math.round(performance.now() - t0) });
  } catch (e) {
    port.postMessage({ id: u.id, error: e instanceof Error ? e.stack || e.message : String(e) });
  }
});
