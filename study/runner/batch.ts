// Batch execution of a study config: jobs expanded from the config, units spread over worker threads, every finished
// unit checkpointed, rows assembled in config order, results written as JSON and CSV with a reproducibility manifest.
// An interrupted or limited batch resumes from its checkpoint; a result directory is never overwritten.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PROFILES as VOLUMES } from '../../src/simulation/demand.ts';
import { webster } from '../analysis/stats.ts';
import { canonical, expandConfig, type Job, type Overrides, type StudyConfig, type Unit } from './config.ts';
import {
  appendCheckpoint,
  createRunDir,
  dataVersions,
  defaultRunDir,
  engineInfo,
  gitInfo,
  readCheckpoint,
  sha256,
  shortHash,
  toCsv,
  writeJson,
  REPO_ROOT,
} from './output.ts';
import { defaultThreads, runPool } from './pool.ts';
import { aggregateSet } from './run.ts';
import { railAggregate } from './scenarios.ts';
import type { RunResult, SetResult } from './types.ts';

export interface BatchOptions {
  command: string;
  configFile?: string;
  overrides?: Overrides;
  threads?: number;
  /** Result directory (default study/results/runs/<command>/<timestamp>-<hash>). Must not exist. */
  out?: string;
  /** An existing result directory to continue from its checkpoint. */
  resume?: string;
  /** Run at most this many units in this invocation, then stop with the batch incomplete. */
  maxRuns?: number;
  /** Stop dispatching new units after this many seconds; units in progress finish and are checkpointed. */
  timeLimit?: number;
  log?: (msg: string) => void;
}

export interface BatchOutcome {
  dir: string;
  status: 'complete' | 'incomplete';
  rows: unknown[] | null;
  unitsTotal: number;
  unitsDone: number;
  unitsRunNow: number;
}

interface Invocation {
  startedAt: string;
  finishedAt?: string;
  wallSeconds?: number;
  threads: number;
  unitsRun: number;
  maxRuns?: number;
  timeLimit?: number;
}

/** Assembles each job's row from its units' results. */
export function assembleRows(jobs: Job[], results: Map<string, unknown>): unknown[] {
  return jobs.map((j) => {
    if (j.kind === 'webster')
      return Object.assign({ profile: j.profile, split: j.split }, webster(VOLUMES[j.profile], { split: j.split }));
    const rs = j.units.map((u) => {
      if (!results.has(u.id)) throw new Error(`Missing result for unit ${u.id} of ${j.key}`);
      return results.get(u.id);
    });
    if (j.kind === 'rail') return railAggregate(j.scenario, j.stage, j.profile, j.plan, rs as RunResult[]);
    if (j.units.length === 1 && j.units[0].type === 'set') return rs[0] as SetResult;
    return aggregateSet(j.options, rs as RunResult[]);
  });
}

/** Totals over a batch's rows, for the summary file. */
export function summarize(rows: unknown[]): Record<string, unknown> {
  const sum = (k: string): number =>
    rows.reduce((a: number, r) => a + (((r as Record<string, unknown>)[k] as number) || 0), 0);
  return {
    rows: rows.length,
    halts: sum('halts'),
    conflicts: sum('conflicts'),
    zoneStops: sum('zoneStops'),
    trackStops: sum('trackStops'),
    boxStops: sum('boxStops'),
    protBad: +sum('protBad').toFixed(1),
    falseClear: sum('falseClear'),
    unverified: sum('unverified'),
    hard: sum('hard'),
  };
}

export async function runBatch(cfg: StudyConfig, opt: BatchOptions): Promise<BatchOutcome> {
  const log = opt.log || ((m: string) => console.error(m));
  const now = new Date();
  const jobs = expandConfig(cfg, shortHash, opt.overrides);
  const resolved = jobs.map((j) => ({
    key: j.key,
    units: j.units.map((u) => ({ id: u.id, type: u.type, options: u.options })),
  }));
  const configHash = sha256(canonical({ config: cfg, overrides: opt.overrides || {}, jobs: resolved }));
  const unitMap = new Map<string, Unit>();
  for (const j of jobs) for (const u of j.units) unitMap.set(u.id, u);

  let dir: string;
  let manifest: Record<string, unknown>;
  if (opt.resume) {
    dir = resolve(opt.resume);
    const mf = resolve(dir, 'manifest.json');
    if (!existsSync(mf)) throw new Error(`${dir} has no manifest.json: not a study result directory`);
    manifest = JSON.parse(readFileSync(mf, 'utf8')) as Record<string, unknown>;
    if (manifest.configHash !== configHash)
      throw new Error(
        `Cannot resume ${dir}: its config hash ${String(manifest.configHash).slice(0, 12)} differs from this configuration's ${configHash.slice(0, 12)}. Use the same config and options.`,
      );
    if (manifest.status === 'complete') throw new Error(`${dir} is already complete.`);
  } else {
    dir = createRunDir(opt.out || defaultRunDir(opt.command, configHash, now));
    const git = gitInfo();
    manifest = {
      schema: 1,
      command: opt.command,
      config: cfg.name,
      configFile: opt.configFile ? opt.configFile.replace(REPO_ROOT + '/', '') : null,
      configHash,
      status: 'running',
      ...engineInfo(),
      gitCommit: git.commit,
      gitDirty: git.dirty,
      dataVersions: dataVersions(),
      overrides: opt.overrides || {},
      seeds: [...new Set(jobs.flatMap((j) => j.units.map((u) => u.options.seed)).filter((s) => s != null))],
      createdAt: now.toISOString(),
      jobs: jobs.length,
      unitsTotal: unitMap.size,
      invocations: [],
    };
    writeJson(resolve(dir, 'config.json'), { config: cfg, overrides: opt.overrides || {}, jobs: resolved });
    writeJson(resolve(dir, 'manifest.json'), manifest);
  }

  const ckpt = resolve(dir, 'checkpoint.jsonl');
  const results = readCheckpoint(ckpt);
  const pending = [...unitMap.values()].filter((u) => !results.has(u.id));
  const threads = Math.max(1, Math.min(opt.threads || defaultThreads(), pending.length || 1));
  const inv: Invocation = { startedAt: now.toISOString(), threads, unitsRun: 0 };
  if (opt.maxRuns != null) inv.maxRuns = opt.maxRuns;
  if (opt.timeLimit != null) inv.timeLimit = opt.timeLimit;
  log(
    `${opt.command}: ${jobs.length} rows, ${unitMap.size} runs (${results.size} already checkpointed) on ${threads} thread(s) -> ${dir}`,
  );

  const t0 = performance.now();
  let dispatched = 0;
  let qi = 0;
  const errors: string[] = [];
  await runPool(
    threads,
    () => {
      if (qi >= pending.length) return null;
      if (opt.maxRuns != null && dispatched >= opt.maxRuns) return null;
      if (opt.timeLimit != null && (performance.now() - t0) / 1000 >= opt.timeLimit) return null;
      dispatched++;
      return pending[qi++];
    },
    (d) => {
      if (d.error) {
        errors.push(`${d.id}: ${d.error}`);
        return;
      }
      results.set(d.id, d.result);
      appendCheckpoint(ckpt, d.id, d.result, d.ms);
      inv.unitsRun++;
      if (inv.unitsRun % 10 === 0 || results.size === unitMap.size)
        log(`  ${results.size}/${unitMap.size} runs done (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
    },
  );
  inv.finishedAt = new Date().toISOString();
  inv.wallSeconds = +((performance.now() - t0) / 1000).toFixed(1);
  (manifest.invocations as Invocation[]).push(inv);
  if (errors.length) {
    manifest.status = 'failed';
    manifest.errors = errors;
    writeJson(resolve(dir, 'manifest.json'), manifest);
    throw new Error(`${errors.length} run(s) failed; see ${dir}/manifest.json`);
  }
  const complete = results.size === unitMap.size;
  manifest.unitsDone = results.size;
  let rows: unknown[] | null = null;
  if (complete) {
    rows = assembleRows(jobs, results);
    writeJson(resolve(dir, 'results.json'), rows);
    writeFileSync(resolve(dir, 'results.csv'), toCsv(rows));
    writeJson(resolve(dir, 'summary.json'), summarize(rows));
    manifest.status = 'complete';
    manifest.completedAt = inv.finishedAt;
    manifest.resultsSha256 = sha256(JSON.stringify(rows));
  } else {
    manifest.status = 'incomplete';
    manifest.continueWith = `npm run study -- ${opt.command} --resume ${dir.replace(REPO_ROOT + '/', '')}`;
  }
  writeJson(resolve(dir, 'manifest.json'), manifest);
  log(
    complete
      ? `${opt.command}: complete, ${rows!.length} rows -> ${dir}/results.json`
      : `${opt.command}: incomplete (${results.size}/${unitMap.size} runs). Continue with: ${manifest.continueWith}`,
  );
  return {
    dir,
    status: complete ? 'complete' : 'incomplete',
    rows,
    unitsTotal: unitMap.size,
    unitsDone: results.size,
    unitsRunNow: inv.unitsRun,
  };
}
