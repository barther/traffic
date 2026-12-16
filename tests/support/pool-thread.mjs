// A stand-in for the batch runner's worker thread (study/runner/thread.ts), for tests/unit/pool.test.ts: it answers
// each unit after options.delay ms with options.value, or exits, or throws, as the unit asks. No simulation runs.
import { parentPort } from 'node:worker_threads';

parentPort.on('message', (u) => {
  const o = u.options ?? {};
  setTimeout(() => {
    if (o.exit !== undefined) process.exit(o.exit);
    if (o.raise) throw new Error(o.raise);
    parentPort.postMessage({ id: u.id, result: o.value, ms: 0 });
  }, o.delay ?? 0);
});
