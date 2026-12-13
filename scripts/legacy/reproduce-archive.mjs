#!/usr/bin/env node
// Re-execute the archived December 2026 study (legacy/sweetwater-study-results.zip, unpacked under
// study/results/archive/2026-12-december-study/) on the ORIGINAL engine and record, row by row, whether the archive
// is reproduced exactly.
//
//   node scripts/legacy/reproduce-archive.mjs [--jobs 4] [--files final,capacity,rail,left,tw,x,grid] [--grid-sample 6]
//
// Writes tests/regression/baselines/legacy/archive-reproduction.json. Reproduction status is a property of the
// historical record, not of the migration: rows the archive itself says were produced before later corrections
// (grid.jsonl, grid_no_ntor.jsonl) are expected not to match.
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { setOptions, railRuns, railAggregate, jsonDiff } from '../../tests/regression/support/archive-configs.mjs';
import { webster as websterPlan } from '../../tests/regression/support/baseline-suite.mjs';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const archive = resolve(root, 'study/results/archive/2026-12-december-study');
const self = fileURLToPath(import.meta.url);

function legacy() {
  return { core: require(resolve(root, 'legacy/engine/legacy-core.cjs')), study: require(resolve(root, 'legacy/sweetwater-study.js')) };
}
const readJsonl = (f) => readFileSync(resolve(archive, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

function buildJobs(files, gridSample) {
  const jobs = [];
  for (const f of ['final', 'capacity', 'x', 'left', 'tw']) {
    if (!files.includes(f)) continue;
    readJsonl(f + '.jsonl').forEach((row, i) => jobs.push({ file: f + '.jsonl', index: i, kind: 'set', row }));
  }
  if (files.includes('grid')) {
    const rows = readJsonl('grid.jsonl');
    const step = Math.max(1, Math.floor(rows.length / gridSample));
    for (let i = 0; i < rows.length && jobs.filter((j) => j.file === 'grid.jsonl').length < gridSample; i += step) jobs.push({ file: 'grid.jsonl', index: i, kind: 'set', row: rows[i] });
  }
  if (files.includes('rail')) {
    const rows = JSON.parse(readFileSync(resolve(archive, 'rail.json'), 'utf8'));
    rows.forEach((row, i) => jobs.push({ file: 'rail.json', index: i, kind: 'rail', row }));
  }
  return jobs;
}

function execute(job) {
  const { core, study } = legacy();
  const t0 = Date.now();
  if (job.kind === 'set') {
    const { options, inferred } = setOptions(job.row);
    const out = study.runSet(core, JSON.parse(JSON.stringify(options)));
    const diffs = jsonDiff(job.row, out);
    // Fields the study script gained after a file was produced are absent from the archived row. They are reported
    // as added fields, not as a difference in results.
    const added = diffs.filter((d) => !('archived' in d) || d.archived === undefined).map((d) => d.path);
    const changed = diffs.filter((d) => 'archived' in d && d.archived !== undefined);
    return { file: job.file, index: job.index, options, inferred, match: diffs.length === 0, resultsMatch: changed.length === 0, addedFields: added, diffs: changed, ms: Date.now() - t0 };
  }
  // Rail: the unified signal's plan is recorded; the existing signal's is not, so try the two the study used elsewhere.
  const candidates = job.row.stage === 4 ? [{ label: 'recorded', plan: null }] : [{ label: 'placeholder', plan: 'placeholder' }, { label: 'webster', plan: websterPlan(job.row.profile) }];
  const tried = [];
  for (const c of candidates) {
    const rs = railRuns(job.row, c.plan).map((o) => study.runOne(core, o));
    const out = railAggregate(job.row, rs, study.stat);
    const diffs = jsonDiff(job.row, out);
    tried.push({ existingPlan: c.label, match: diffs.length === 0, diffs });
    if (diffs.length === 0) break;
  }
  const hit = tried.find((t) => t.match);
  return { file: job.file, index: job.index, scenario: job.row.scenario, stage: job.row.stage, match: !!hit, existingPlan: hit ? hit.existingPlan : null, inferred: job.row.stage === 4 ? [] : ['existing-signal plan not recorded in the archive; matched by trial'], tried, ms: Date.now() - t0 };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k, d) => (args.indexOf(k) >= 0 ? args[args.indexOf(k) + 1] : d);
  const n = +opt('--jobs', Math.min(os.cpus().length, 8));
  const files = opt('--files', 'final,capacity,rail,left,tw,x,grid').split(',');
  const jobs = buildJobs(files, +opt('--grid-sample', 6));
  const w = (j) => (j.kind === 'rail' ? 3 * 3600 * 2 : (j.row.reps || 1) * (j.row.dur || 3600));
  const order = jobs.map((_, i) => i).sort((a, b) => w(jobs[b]) - w(jobs[a]));
  const results = new Array(jobs.length);
  let next = 0;
  let done = 0;
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: n }, () =>
      new Promise((res, rej) => {
        const child = fork(self, ['--child']);
        const give = () => (next >= order.length ? child.send({ stop: true }) : child.send({ i: order[next], job: jobs[order[next++]] }));
        child.on('message', (m) => {
          results[m.i] = m.out;
          done++;
          process.stdout.write(`  ${done}/${jobs.length} ${m.out.file}#${m.out.index} ${m.out.match ? 'MATCH' : 'differs'} (${((Date.now() - t0) / 1000).toFixed(0)} s)\n`);
          give();
        });
        child.on('exit', (c) => (c === 0 ? res() : rej(new Error('child ' + c))));
        give();
      }),
    ),
  );
  const summary = {};
  for (const r of results) {
    const s = (summary[r.file] ||= { rows: 0, matched: 0, resultsMatched: 0, addedFields: [] });
    s.rows++;
    if (r.match) s.matched++;
    if (r.match || r.resultsMatch) s.resultsMatched++;
    for (const f of r.addedFields || []) if (!s.addedFields.includes(f)) s.addedFields.push(f);
  }
  const out = {
    engine: 'legacy/engine/legacy-core.cjs',
    archive: 'study/results/archive/2026-12-december-study (from legacy/sweetwater-study-results.zip)',
    note: 'grid.jsonl predates the second-review corrections and the Temple no-turn-on-red rule (see legacy/sweetwater-study.js header); a mismatch there is expected and documented, not a regression.',
    summary,
    rows: results.map(({ ms, ...r }) => r),
  };
  mkdirSync(resolve(root, 'tests/regression/baselines/legacy'), { recursive: true });
  writeFileSync(resolve(root, 'tests/regression/baselines/legacy/archive-reproduction.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify(summary, null, 1));
}

if (process.argv.includes('--child')) {
  process.on('message', (m) => {
    if (m.stop) process.exit(0);
    process.send({ i: m.i, out: execute(m.job) });
  });
} else main().catch((e) => (console.error(e), process.exit(1)));
