// Batch execution of a study config: jobs expanded from the config, units spread over worker threads, every finished
// unit checkpointed, rows assembled in config order, results written as JSON and CSV with a reproducibility manifest.
// An interrupted or limited batch resumes from its checkpoint, on the same engine and data only; a result directory is
// never overwritten. Every invocation is recorded in the manifest before it runs anything, tags the checkpoint lines it
// writes with its id, and holds the directory's lock while it runs.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PROFILES as VOLUMES } from '../../src/simulation/demand.ts';
import { webster } from '../analysis/stats.ts';
import {
  applicableOverrides,
  canonical,
  checkInteger,
  checkNumber,
  expandConfig,
  type Job,
  type Overrides,
  type StudyConfig,
  type Unit,
} from './config.ts';
import {
  appendCheckpoint,
  createRunDir,
  dataVersions,
  versionsUsed,
  defaultRunDir,
  engineInfo,
  gitInfo,
  readCheckpoint,
  readCheckpointLines,
  repairCheckpoint,
  resultsHash,
  sha256,
  shortHash,
  toCsv,
  writeJson,
  writeJsonAtomic,
  REPO_ROOT,
} from './output.ts';
import { acquireLock, type BatchLock } from './lock.ts';
import { defaultThreads, runPool } from './pool.ts';
import { aggregateSet } from './run.ts';
import { railAggregate } from './scenarios.ts';
import type { RunResult, SetResult } from './types.ts';

export interface BatchOptions {
  command: string;
  /**
   * How the batch was started on the command line, e.g. 'validate' or 'run --config my-study.json' (default: the
   * command). Recorded in the manifest; the continuation command of an incomplete batch is derived from it.
   */
  startedWith?: string;
  configFile?: string;
  /** The command line, recorded in the invocation (the CLI passes its arguments). */
  argv?: string[];
  overrides?: Overrides;
  threads?: number;
  /** Result directory (default study/results/runs/<command>/<timestamp>-<hash>). Must not exist. */
  out?: string;
  /** An existing result directory to continue from its checkpoint. */
  resume?: string;
  /**
   * Resume although the checked-out commit, or whether the working tree is clean, differs from the batch's. The engine
   * and data versions must still match. Recorded in the invocation; publishing such a batch then needs --allow-dirty.
   */
  allowCommitChange?: boolean;
  /** Run at most this many units in this invocation, then stop with the batch incomplete. */
  maxRuns?: number;
  /** Stop dispatching new units after this many seconds; units in progress finish and are checkpointed. */
  timeLimit?: number;
  /**
   * A run and time budget shared with the other batches of the same invocation (`all`). When given it is what limits
   * this batch; maxRuns and timeLimit are then only recorded.
   */
  budget?: Budget;
  log?: (msg: string) => void;
}

/** What an invocation may still do: runs it may start and the time after which it starts none. */
export interface Budget {
  /** Simulation runs that may still start (undefined: no limit). Decremented as runs are dispatched. */
  runsLeft?: number;
  /** performance.now() time, ms, after which no new run starts (undefined: no limit). */
  deadline?: number;
}

/** The budget of an invocation with --max-runs and --time-limit, starting now. */
export function makeBudget(maxRuns?: number, timeLimit?: number): Budget {
  const b: Budget = {};
  if (maxRuns != null) b.runsLeft = maxRuns;
  if (timeLimit != null) b.deadline = performance.now() + timeLimit * 1000;
  return b;
}

/** Whether a budget still allows starting a run. */
export function budgetLeft(b: Budget): boolean {
  return (b.runsLeft == null || b.runsLeft > 0) && (b.deadline == null || performance.now() < b.deadline);
}

export interface BatchOutcome {
  dir: string;
  status: 'complete' | 'incomplete';
  rows: unknown[] | null;
  unitsTotal: number;
  unitsDone: number;
  unitsRunNow: number;
}

/**
 * One invocation of a batch (its creation or a resume), with the code and data it ran on. It is written to the manifest
 * before the invocation runs anything, and completed when it ends, so that an invocation that is interrupted (Ctrl-C,
 * a crash, a full disk, a job timeout) is still on record with the commit and options it ran with. Every checkpoint line
 * it writes carries its id (`inv`), which accounts for its runs even then.
 */
export interface Invocation {
  /** Unique id, carried by every checkpoint line this invocation writes (absent before manifest schema 2). */
  id?: string;
  /** Process id: the lock file names it while the invocation runs. */
  pid?: number;
  /** The command line, when the batch was run from the CLI (node study/cli.ts <argv...>). */
  argv?: string[];
  /** Whether this invocation resumed the batch (false: it created it). */
  resumed?: boolean;
  startedAt: string;
  finishedAt?: string;
  wallSeconds?: number;
  threads: number;
  /** Runs not yet in the checkpoint when it started. */
  unitsPending?: number;
  /** Runs it added to the checkpoint. Recorded when it ends, or counted from the checkpoint once it was interrupted. */
  unitsRun?: number;
  /** How it ended: the batch complete, left incomplete (a limit), or failed runs or an error. */
  outcome?: 'complete' | 'incomplete' | 'failed';
  /** It did not end: its process stopped while it ran. Set by the next invocation, which counts its runs. */
  interrupted?: true;
  /** What stopped it with an error, or the runs that failed. */
  errors?: string[];
  maxRuns?: number;
  timeLimit?: number;
  /** The limits were one budget shared with the other batches of the invocation (`all`). */
  sharedLimits?: true;
  gitCommit: string | null;
  gitDirty: boolean | null;
  simulationVersion: unknown;
  dataVersions: Record<string, string>;
  /** Resumed with --allow-commit-change at another commit, or clean/dirty state, than the batch was started with. */
  allowCommitChange?: true;
  /** A checkpoint line cut short by an earlier interruption was removed before this invocation appended to it. */
  repairedCheckpoint?: true;
  /** The stale lock it took over (left by an interrupted invocation, or written on another machine). */
  tookOverLock?: BatchLock['tookOver'];
}

/** Manifest schema. 2: invocations recorded when they start, with an id that tags their checkpoint lines. */
export const MANIFEST_SCHEMA = 2;

/**
 * The command that continues an incomplete batch. A batch resumes from the configuration saved in its directory, so
 * one started with `run --config <file>` continues with `run --resume <dir>`, a study command with itself. A batch
 * whose manifest does not record how it was started (`startedWith`, absent from batches made before it was recorded)
 * continues with `run --resume <dir>`, which works for any batch.
 */
export function continueCommand(startedWith: string | undefined, dir: string): string {
  const command = startedWith ? startedWith.split(' ')[0] : 'run';
  return `npm run study -- ${command} --resume ${dir.replace(REPO_ROOT + '/', '')}`;
}

const describeGit = (commit: unknown, dirty: unknown): string =>
  `${commit ? String(commit).slice(0, 12) : 'an unknown commit'} (${dirty === false ? 'clean' : dirty === true ? 'with uncommitted or untracked changes' : 'working tree state unknown'})`;

/**
 * Refuses to resume a batch on another engine or other data than it was started with: its rows would mix results of
 * two models under one manifest. Another commit, or a working tree that is clean where the batch's was dirty (or the
 * reverse), is refused too unless allowed; returns whether it differed (and was allowed). Only the clean/dirty flag is
 * compared, not the changes themselves: edits made to an already dirty tree between invocations are not detected.
 * That is one reason a batch started or resumed on a dirty tree can only be published with --allow-dirty.
 */
function checkResume(
  dir: string,
  manifest: Record<string, unknown>,
  now: { engine: Record<string, unknown>; data: Record<string, string>; git: ReturnType<typeof gitInfo> },
  allowCommitChange: boolean,
): boolean {
  const refuse = (what: string): never => {
    throw new Error(`Cannot resume ${dir}: ${what}. A batch runs on one engine and one data set; start a new batch.`);
  };
  for (const k of ['simulationVersion', 'legacyCoreSha256'])
    if (manifest[k] !== now.engine[k])
      refuse(`it was started with ${k} ${String(manifest[k])} and this checkout has ${String(now.engine[k])}`);
  // A version in development gains corrections as they are made (src/simulation/version.ts), so the same version name
  // can be two engines: compare the corrections too, where the batch recorded them.
  if (Array.isArray(manifest.corrections)) {
    const before = manifest.corrections as string[];
    const after = (now.engine.corrections ?? []) as string[];
    const added = after.filter((c) => !before.includes(c));
    const removed = before.filter((c) => !after.includes(c));
    if (added.length || removed.length || before.join() !== after.join())
      refuse(
        `its ${String(manifest.simulationVersion)} applied the corrections ${before.join(', ') || 'none'}; this checkout's applies ${after.join(', ') || 'none'} (added: ${added.join(', ') || 'none'}; removed: ${removed.join(', ') || 'none'})`,
      );
  }
  const was = (manifest.dataVersions || {}) as Record<string, string>;
  const changed = [...new Set([...Object.keys(was), ...Object.keys(now.data)])].filter((k) => was[k] !== now.data[k]);
  if (changed.length)
    refuse(
      `its data versions differ from this checkout's (${changed.map((k) => `${k}: ${was[k] ?? 'none'} -> ${now.data[k] ?? 'none'}`).join('; ')})`,
    );
  if (manifest.gitCommit === now.git.commit && manifest.gitDirty === now.git.dirty) return false;
  if (!allowCommitChange)
    throw new Error(
      `Cannot resume ${dir}: it was started at ${describeGit(manifest.gitCommit, manifest.gitDirty)} and this checkout is ${describeGit(now.git.commit, now.git.dirty)}. Check out the batch's commit, or pass --allow-commit-change to resume anyway (recorded in the manifest; publishing the batch then needs --allow-dirty).`,
    );
  return true;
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
  checkInteger(opt.threads, 'threads', 1);
  checkInteger(opt.maxRuns, 'max-runs', 1);
  checkNumber(opt.timeLimit, 'time-limit', 0);
  const now = new Date();
  // Overrides are checked whole (a bad value is refused even where it would not act), and only those that act on this
  // configuration are used and recorded.
  expandConfig(cfg, shortHash, opt.overrides);
  const { applied: overrides, ignored } = applicableOverrides(cfg, opt.overrides || {});
  if (ignored.length)
    log(
      `${opt.command}: ${ignored.join(', ')} ${ignored.length > 1 ? 'do' : 'does'} not apply to a ${cfg.type} configuration; not used or recorded`,
    );
  const jobs = expandConfig(cfg, shortHash, overrides);
  const resolved = jobs.map((j) => ({
    key: j.key,
    units: j.units.map((u) => ({ id: u.id, type: u.type, options: u.options })),
  }));
  const configHash = sha256(canonical({ config: cfg, overrides, jobs: resolved }));
  const unitMap = new Map<string, Unit>();
  for (const j of jobs) for (const u of j.units) unitMap.set(u.id, u);

  const engine = engineInfo(overrides.simulation);
  // What the batch's runs read depends on the version each runs on (a 3.0.0 run reads the site geometry set and the
  // observed trains), so the data recorded, and checked on resume, is that of the versions its runs use.
  const data = dataVersions(versionsUsed(jobs.flatMap((j) => j.units.map((u) => u.options))));
  let dir: string;
  let lock: BatchLock;
  if (opt.resume) {
    dir = resolve(opt.resume);
    if (!existsSync(resolve(dir, 'manifest.json')))
      throw new Error(`${dir} has no manifest.json: not a study result directory`);
    // Locked before its manifest is read: another invocation of this batch may be rewriting it.
    lock = acquireLock(dir);
  } else {
    dir = createRunDir(opt.out || defaultRunDir(opt.command, configHash, now));
    lock = acquireLock(dir);
  }
  try {
    return await runLocked(dir, lock, {
      cfg,
      opt: { ...opt, overrides },
      log,
      now,
      jobs,
      resolved,
      configHash,
      unitMap,
      engine,
      data,
    });
  } finally {
    lock.release();
  }
}

interface Prepared {
  cfg: StudyConfig;
  opt: BatchOptions;
  log: (msg: string) => void;
  now: Date;
  jobs: Job[];
  resolved: { key: string; units: { id: string; type: string; options: unknown }[] }[];
  configHash: string;
  unitMap: Map<string, Unit>;
  engine: Record<string, unknown>;
  data: Record<string, string>;
}

/** The part of runBatch that runs with the batch directory locked. */
async function runLocked(dir: string, lock: BatchLock, p: Prepared): Promise<BatchOutcome> {
  const { cfg, opt, log, now, jobs, resolved, configHash, unitMap, engine, data } = p;
  const mf = resolve(dir, 'manifest.json');
  let manifest: Record<string, unknown>;
  let git: ReturnType<typeof gitInfo>;
  let commitChanged = false;
  if (opt.resume) {
    manifest = JSON.parse(readFileSync(mf, 'utf8')) as Record<string, unknown>;
    if (manifest.configHash !== configHash)
      throw new Error(
        `Cannot resume ${dir}: its config hash ${String(manifest.configHash).slice(0, 12)} differs from this configuration's ${configHash.slice(0, 12)}. Use the same config and options.`,
      );
    if (manifest.status === 'complete') throw new Error(`${dir} is already complete.`);
    // The batch's own result files are not source changes: leave its directory out of the working-tree check.
    git = gitInfo([dir]);
    commitChanged = checkResume(dir, manifest, { engine, data, git }, !!opt.allowCommitChange);
  } else {
    git = gitInfo([dir]);
    manifest = {
      schema: MANIFEST_SCHEMA,
      command: opt.command,
      startedWith: opt.startedWith || opt.command,
      config: cfg.name,
      configFile: opt.configFile ? opt.configFile.replace(REPO_ROOT + '/', '') : null,
      configHash,
      status: 'running',
      ...engine,
      gitCommit: git.commit,
      gitDirty: git.dirty,
      dataVersions: data,
      overrides: opt.overrides || {},
      seeds: [...new Set(jobs.flatMap((j) => j.units.map((u) => u.options.seed)).filter((s) => s != null))],
      createdAt: now.toISOString(),
      jobs: jobs.length,
      unitsTotal: unitMap.size,
      invocations: [],
    };
    writeJson(resolve(dir, 'config.json'), { config: cfg, overrides: opt.overrides || {}, jobs: resolved });
  }
  const writeManifest = (): void => writeJsonAtomic(mf, manifest);
  const startedWith = typeof manifest.startedWith === 'string' ? manifest.startedWith : undefined;
  const invocations = manifest.invocations as Invocation[];

  const ckpt = resolve(dir, 'checkpoint.jsonl');
  // Drop a line cut short by an earlier interruption before appending, so that the next result is not glued onto it.
  const repaired = repairCheckpoint(ckpt);
  const results = readCheckpoint(ckpt);
  // An earlier invocation that never ended was interrupted (this one holds the lock now, so it is not running): its
  // runs are the checkpoint lines that carry its id.
  const lines = readCheckpointLines(ckpt);
  for (const prev of invocations)
    if (prev.id && !prev.finishedAt && prev.unitsRun === undefined) {
      prev.interrupted = true;
      prev.unitsRun = lines.filter((l) => l.inv === prev.id).length;
    }
  const pending = [...unitMap.values()].filter((u) => !results.has(u.id));
  const threads = Math.max(1, Math.min(opt.threads || defaultThreads(), pending.length || 1));
  const inv: Invocation = {
    id: randomUUID(),
    pid: process.pid,
    ...(opt.argv ? { argv: opt.argv } : {}),
    resumed: !!opt.resume,
    startedAt: now.toISOString(),
    threads,
    unitsPending: pending.length,
    gitCommit: git.commit,
    gitDirty: git.dirty,
    simulationVersion: engine.simulationVersion,
    dataVersions: data,
  };
  if (opt.maxRuns != null) inv.maxRuns = opt.maxRuns;
  if (opt.timeLimit != null) inv.timeLimit = opt.timeLimit;
  if (opt.budget) inv.sharedLimits = true;
  if (commitChanged) inv.allowCommitChange = true;
  if (repaired) inv.repairedCheckpoint = true;
  if (lock.tookOver) inv.tookOverLock = lock.tookOver;
  // Recorded before any run is dispatched: if this invocation is interrupted, the manifest still says what ran, on
  // which commit, and with which options (and the next invocation counts its runs from the checkpoint).
  invocations.push(inv);
  manifest.status = 'running';
  manifest.continueWith = continueCommand(startedWith, dir);
  writeManifest();
  if (lock.tookOver)
    log(
      `${opt.command}: took over a stale lock (${'unreadable' in lock.tookOver ? 'unreadable' : `process ${lock.tookOver.pid} on ${lock.tookOver.hostname}, not running here`})`,
    );
  if (commitChanged)
    log(
      `${opt.command}: resuming at ${describeGit(git.commit, git.dirty)}, not the batch's ${describeGit(manifest.gitCommit, manifest.gitDirty)} (--allow-commit-change, recorded)`,
    );
  if (repaired) log(`${opt.command}: removed a checkpoint line cut short by an interruption; that run runs again`);
  log(
    `${opt.command}: ${jobs.length} rows, ${unitMap.size} runs (${results.size} already checkpointed) on ${threads} thread(s) -> ${dir}`,
  );

  const t0 = performance.now();
  const budget = opt.budget || makeBudget(opt.maxRuns, opt.timeLimit);
  let qi = 0;
  let unitsRun = 0;
  const errors: string[] = [];
  const finish = (outcome: Invocation['outcome']): void => {
    inv.finishedAt = new Date().toISOString();
    inv.wallSeconds = +((performance.now() - t0) / 1000).toFixed(1);
    inv.unitsRun = unitsRun;
    inv.outcome = outcome;
  };
  try {
    await runPool(
      threads,
      () => {
        if (qi >= pending.length || !budgetLeft(budget)) return null;
        if (budget.runsLeft != null) budget.runsLeft--;
        return pending[qi++];
      },
      (d) => {
        if (d.error) {
          errors.push(`${d.id}: ${d.error}`);
          return;
        }
        results.set(d.id, d.result);
        appendCheckpoint(ckpt, d.id, d.result, d.ms, inv.id);
        unitsRun++;
        if (unitsRun % 10 === 0 || results.size === unitMap.size)
          log(`  ${results.size}/${unitMap.size} runs done (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
      },
    );
  } catch (e) {
    // A worker that crashed, or a checkpoint that could not be written (a full disk): record how the invocation ended
    // if the manifest can still be written. If it cannot, the record written at the start and the ids on its checkpoint
    // lines still account for it.
    finish('failed');
    inv.errors = [e instanceof Error ? e.message : String(e)];
    manifest.status = 'failed';
    manifest.errors = inv.errors;
    try {
      writeManifest();
    } catch {
      // Already failing; the original error is the one to report.
    }
    throw e;
  }
  if (errors.length) {
    finish('failed');
    inv.errors = errors;
    manifest.status = 'failed';
    manifest.errors = errors;
    writeManifest();
    throw new Error(`${errors.length} run(s) failed; see ${dir}/manifest.json`);
  }
  const complete = results.size === unitMap.size;
  finish(complete ? 'complete' : 'incomplete');
  // Errors of an earlier failed invocation stay in that invocation's record.
  delete manifest.errors;
  manifest.unitsDone = results.size;
  let rows: unknown[] | null = null;
  if (complete) {
    rows = assembleRows(jobs, results);
    writeJson(resolve(dir, 'results.json'), rows);
    writeFileSync(resolve(dir, 'results.csv'), toCsv(rows));
    writeJson(resolve(dir, 'summary.json'), summarize(rows));
    manifest.status = 'complete';
    manifest.completedAt = inv.finishedAt;
    manifest.resultsSha256 = resultsHash(rows);
    // A complete batch has nothing to continue.
    delete manifest.continueWith;
  } else {
    manifest.status = 'incomplete';
    manifest.continueWith = continueCommand(startedWith, dir);
  }
  writeManifest();
  log(
    complete
      ? `${opt.command}: complete, ${rows!.length} rows -> ${dir}/results.json`
      : `${opt.command}: incomplete (${results.size}/${unitMap.size} runs). Continue with: ${String(manifest.continueWith)}`,
  );
  return {
    dir,
    status: complete ? 'complete' : 'incomplete',
    rows,
    unitsTotal: unitMap.size,
    unitsDone: results.size,
    unitsRunNow: unitsRun,
  };
}
