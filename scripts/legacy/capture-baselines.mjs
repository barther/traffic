#!/usr/bin/env node
// Capture machine-readable regression baselines from the ORIGINAL engine, before any migrated code is involved.
//
// Executes legacy/engine/legacy-core.cjs (the frozen, verbatim core of legacy/sweetwater-signal-demo.html) through the
// unmodified legacy study script legacy/sweetwater-study.js, for every configuration in
// tests/regression/support/baseline-suite.mjs, and writes tests/regression/baselines/legacy/*.json.
//
//   node scripts/legacy/capture-baselines.mjs [--jobs 4] [--only runs,traces,...]
//
// These files are the regression reference. Re-capturing must reproduce them byte for byte; if it does not, the
// legacy files have changed and that is a defect in itself (see tests/regression/legacy-integrity.test.ts).
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { buildSuite } from '../../tests/regression/support/baseline-suite.mjs';
import { runTrace } from '../../tests/regression/support/scenario-driver.mjs';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = resolve(root, 'tests/regression/baselines/legacy');
const self = fileURLToPath(import.meta.url);

function legacy() {
  const core = require(resolve(root, 'legacy/engine/legacy-core.cjs'));
  const study = require(resolve(root, 'legacy/sweetwater-study.js')); // its CLI only runs when it is the main module
  return { core, study };
}

function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

function jobs(suite, only) {
  const list = [];
  const want = (k) => !only || only.includes(k);
  if (want('matrix')) {
    for (let st = 1; st <= 4; st++) for (const t of legacy().core.TESTS) list.push({ kind: 'matrix', stage: st, id: t.id, recall: suite.matrix.recallFull });
    for (const r of suite.matrix.recalls) if (r !== suite.matrix.recallFull) for (const t of legacy().core.TESTS) list.push({ kind: 'matrix', stage: 2, id: t.id, recall: r });
  }
  if (want('runs')) for (const r of suite.runs) list.push({ kind: 'run', id: r.id, options: r.options });
  if (want('sets')) for (const s of suite.sets) list.push({ kind: 'set', id: s.id, options: s.options });
  if (want('traces')) for (const t of suite.traces) list.push({ kind: 'trace', id: t.id, spec: t.spec });
  return list;
}

function execute(job) {
  const { core, study } = legacy();
  const t0 = Date.now();
  let result;
  if (job.kind === 'matrix') result = core.runOne(job.stage, job.id, job.recall);
  else if (job.kind === 'run') result = study.runOne(core, clone(job.options));
  else if (job.kind === 'set') result = study.runSet(core, clone(job.options));
  else if (job.kind === 'trace') result = runTrace(core.createSim, clone(job.spec));
  return { job, result, ms: Date.now() - t0 };
}

async function main() {
  const args = process.argv.slice(2);
  const ji = args.indexOf('--jobs');
  const n = ji >= 0 ? Number(args[ji + 1]) : Math.max(1, Math.min(os.cpus().length, 8));
  // A worker count that is not a whole number of at least 1 would start no worker and write empty baselines.
  if (!Number.isInteger(n) || n < 1) throw new Error(`--jobs must be a whole number of at least 1 (got ${args[ji + 1]})`);
  const oi = args.indexOf('--only');
  const KINDS = ['matrix', 'runs', 'sets', 'traces', 'webster'];
  const only = oi >= 0 ? String(args[oi + 1] ?? '').split(',') : null;
  if (only && (!only.length || only.some((k) => !KINDS.includes(k))))
    throw new Error(`--only takes a comma-separated list of ${KINDS.join(', ')} (got ${args[oi + 1]})`);
  const suite = buildSuite();
  const list = jobs(suite, only);
  // Longest jobs first, dealt to the least-loaded worker.
  const weight = (j) => (j.kind === 'run' ? (j.options.dur || 3600) + (j.options.warm == null ? 300 : j.options.warm) : j.kind === 'set' ? (j.options.dur || 3600) * (j.options.seeds || 5) : j.kind === 'trace' ? j.spec.duration : j.id.startsWith('heavy') ? 900 : 120);
  const order = list.map((j, i) => i).sort((a, b) => weight(list[b]) - weight(list[a]));
  const results = new Array(list.length);
  let next = 0;
  let done = 0;
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: n }, () =>
      new Promise((res, rej) => {
        const child = fork(self, ['--child'], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
        const give = () => {
          if (next >= order.length) {
            child.send({ stop: true });
            return;
          }
          const i = order[next++];
          child.send({ i, job: list[i] });
        };
        child.on('message', (m) => {
          results[m.i] = m.out;
          done++;
          if (done % 20 === 0 || done === list.length) process.stdout.write(`  ${done}/${list.length} jobs (${((Date.now() - t0) / 1000).toFixed(0)} s)\n`);
          give();
        });
        child.on('exit', (code) => (code === 0 ? res() : rej(new Error('child exited ' + code))));
        give();
      }),
    ),
  );
  // Every scheduled job must have returned its result before any reference file is written over.
  const missing = results.reduce((a, r, i) => (r ? a : [...a, list[i].id ?? `${list[i].kind} ${list[i].stage}`]), []);
  if (results.length !== list.length || missing.length)
    throw new Error(`${missing.length} of ${list.length} jobs returned no result (${missing.slice(0, 5).join(', ')}); no baseline was written`);
  mkdirSync(outDir, { recursive: true });
  const { core, study } = legacy();
  const write = (name, data) => writeFileSync(resolve(outDir, name), JSON.stringify(data, null, 1) + '\n');
  if (!only || only.includes('matrix')) {
    const full = {};
    const byRecall = {};
    for (const r of results) {
      if (!r || r.job.kind !== 'matrix') continue;
      const { stage, id, recall } = r.job;
      if (recall === suite.matrix.recallFull) (full[stage] ||= {})[id] = r.result;
      if (stage === 2) (byRecall[recall] ||= {})[id] = r.result;
    }
    write('matrix.json', { recall: suite.matrix.recallFull, matrix: full, stage2ByRecall: byRecall });
  }
  const pick = (kind) => results.filter((r) => r && r.job.kind === kind).map((r) => ({ id: r.job.id, options: r.job.options || r.job.spec, result: r.result }));
  if (!only || only.includes('runs')) write('runs.json', pick('run'));
  if (!only || only.includes('sets')) write('sets.json', pick('set'));
  if (!only || only.includes('traces')) write('traces.json', pick('trace'));
  if (!only || only.includes('webster')) {
    const html = readFileSync(resolve(root, 'legacy/sweetwater-signal-demo.html'), 'utf8');
    const PR = JSON.parse(html.match(/var PROFILES=(\{.*?\});/)[1]); // same lookup the legacy webster command used
    const rows = [];
    for (const k in PR) for (const split of [false, true]) rows.push(Object.assign({ profile: k, split }, study.webster(PR[k], { split })));
    write('webster.json', rows);
    write('grid-plans.json', study.gridPlans());
  }
  const sha = (f) => createHash('sha256').update(readFileSync(resolve(root, f))).digest('hex');
  write('manifest.json', {
    capturedWith: 'scripts/legacy/capture-baselines.mjs',
    engine: 'legacy/engine/legacy-core.cjs (verbatim core of legacy/sweetwater-signal-demo.html)',
    legacyCoreSha256: core.CORE_SHA256,
    pageSha256: sha('legacy/sweetwater-signal-demo.html'),
    studyScriptSha256: sha('legacy/sweetwater-study.js'),
    node: process.version,
    jobs: list.length,
    note: 'Results are deterministic; the timestamp is deliberately not recorded so a re-capture is byte-identical.',
  });
  console.log(`wrote baselines to ${outDir} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv.includes('--child')) {
  process.on('message', (m) => {
    if (m.stop) process.exit(0);
    process.send({ i: m.i, out: execute(m.job) });
  });
} else {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
