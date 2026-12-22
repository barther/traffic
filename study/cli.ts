// Command line of the headless study runner. Run with Node 22.18 or later (native TypeScript):
//   node study/cli.ts <command> [options]          or   npm run study -- <command> [options]
// See `node study/cli.ts help` and docs/engineering/studies.md.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareRows, isIdentical, readRows } from './analysis/compare.ts';
import { table } from './analysis/report.ts';
import { rankGrid } from './optimizer/rank.ts';
import {
  asUsage,
  checkCommandLine,
  numberFlag,
  parseArgs,
  RESUME_CONFLICTS,
  UsageError,
  type Flags,
} from './runner/args.ts';
import { runAll } from './runner/all.ts';
import { runBatch, type Budget } from './runner/batch.ts';
import {
  bestPlansFromRanking,
  checkInteger,
  checkNumber,
  checkReplications,
  EmptyBatchError,
  expandConfig,
  validateOverrides,
  validateRunOptions,
  type BestPlans,
  type Overrides,
  type StudyConfig,
} from './runner/config.ts';
import { REPO_ROOT, RUNS_DIR, shortHash } from './runner/output.ts';
import { runOne, runSet } from './runner/run.ts';
import { publish } from './runner/publish.ts';
import bestPlans from '../data/timing/best-plans.json' with { type: 'json' };
import type { RunOptions, SetResult } from './runner/types.ts';
import type { SimulationVersion } from '../src/simulation/version.ts';

const CONFIG_COMMANDS = [
  'validate',
  'plans',
  'baseline',
  'capacity',
  'rail',
  'geometry',
  'followup',
  'webster',
  'grid',
] as const;
const ALL_ORDER = ['validate', 'plans', 'baseline', 'capacity', 'rail', 'geometry', 'followup', 'webster', 'grid'];
const ARCHIVE = resolve(REPO_ROOT, 'study/results/archive/2026-12-december-study');

const HELP = `Sweetwater Road headless study runner

Usage: node study/cli.ts <command> [options]      (npm run study -- <command> [options])

Study commands (configurations in study/configs/):
  validate    existing signal and detection pilot, placeholder timing, 2023/2053 hours
  plans       the unified signal on the placeholder, split and nolefts plans, every hour (legacy plans command)
  baseline    the December 2026 study's main comparison (existing, pilot, unified C/S/P)
  capacity    demand scaled 0.5-1.5
  rail        railroad and failure scenarios, 2023 PM
  geometry    westbound left-turn bay length and track position sensitivity
  followup    shorter maxima, southbound-left variants, Temple left waiting behind its line
  webster     Webster's cycle and splits for every documented hour (calculation only)
  grid        the timing search (336 sets); writes ranking.json (best plan per hour and arrangement)
  all         every command above, in that order

Other commands:
  run --config <file>        run any study configuration file
  run --resume <dir>         continue an incomplete batch from the configuration saved in it
  run --options '<json>'     one run (with "seed") or one replicated set, printed as JSON (legacy run command):
                             stage 1 to 4, plan placeholder, split, nolefts or a plan object
  rank <grid results>        rank timing-search rows (a result set, see compare) into best plans
  compare [A] [B]            compare result sets row by row; defaults: the latest complete baseline run
                             against the archived December 2026 final.jsonl. A result set is a result
                             directory, a JSON array or JSON-lines file of rows, or a published dataset
  list                       configurations with their row and run counts
  publish <dir> [--as <id>] [--title <t>] [--compare <file,...>] [--replace] [--allow-dirty] [--allow-standstill]
                [--corrected]
                             promote a complete batch to study/results/published/ (served by the site); its
                             results.json must still hash to the manifest's resultsSha256. The id 'index' is reserved.
                             --corrected: into study/results/corrected/<version>/ instead, the batch's version's
                             corrected result set (separate from the legacy API, refused for 1.0.0)

Options of the study commands and run --config (all takes them too, except --out, --resume and
--allow-commit-change):
  --threads <n>        worker threads (default: CPU count - 1)
  --seeds <n>          replications per row, 1 to 10 (overrides the config)
  --dur <s>            measured duration after the warm-up, seconds (above 0)
  --warm <s>           warm-up, seconds (0 or more)
  --profiles <a,b>     only these design hours (each must exist)
  --loads <x,y>        demand multipliers, above 0 (sets only)
  --best <file>        best plans to use for best:P/S/C (a ranking.json or data/timing/best-plans.json format)
  --simulation <v>     behaviour version of the engine (default: the engine's current version). 1.0.0 reproduces the
                       legacy engine and the results published before the correctness release; recorded in the
                       manifest with the corrections the version applies
  --out <dir>          result directory (must not exist; default study/results/runs/<command>/<time>-<hash>)
  --resume <dir>       continue an incomplete batch from its checkpoint, with the configuration and options saved in
                       it (so --config, --seeds, --dur, --warm, --profiles, --loads, --best, --simulation and --out
                       are refused). A study command continues only a batch it started (run --resume continues any
                       batch). The engine and data versions must match the batch's; so must the git commit and
                       whether the working tree is clean, unless --allow-commit-change is given. Only that
                       clean/dirty flag is compared: edits made to an already dirty tree are not detected (a batch
                       on a dirty tree can only be published with --allow-dirty)
  --allow-commit-change  resume at another commit, or with a clean tree where the batch had a dirty one or the
                       reverse (recorded in the manifest before any run starts, so also if the invocation is
                       interrupted; publish then needs --allow-dirty)
  --max-runs <n>       start at most n simulation runs in this invocation, then stop (resumable); with all, n runs
                       across all its batches
  --time-limit <s>     stop starting new runs s seconds after this invocation started (resumable); with all, one
                       deadline for all its batches
  --dry-run            list what would run, run nothing
  --quiet              no result table

Options of compare and publish:
  --expect-identical   compare: exit 1 unless every matched row is exactly identical and no row is only in A
  --allow-added-fields compare --expect-identical: also accept rows identical except fields A has and B lacks (a
                       field B has and A lacks is always a difference)
  --allow-dirty        publish a batch whose code is not one clean commit (uncommitted or untracked changes, or a
                       resume with --allow-commit-change), or whose runs are not all accounted for by the invocations
                       its manifest records; recorded in the dataset's provenance
  --allow-standstill   publish a batch with a run in which a vehicle stood still for 600 s or more (simulation 3.1.9
                       on reports it); the runs are listed in the dataset's provenance

Unknown options, options a command does not use, missing values and invalid values are errors (exit code 2).

Results are written as results.json, results.csv, summary.json, a checkpoint and manifest.json (simulation version,
git commit, config hash, data versions, seeds, durations, timestamps, every invocation, recorded when it starts and
completed when it ends; every checkpoint line names the invocation that ran it). Existing result directories are never
overwritten. While an invocation runs, its batch directory is locked (batch.lock): a second invocation of the same
batch is refused; a lock left by a process that has ended is taken over.`;

function loadBest(file: string): BestPlans {
  const j = JSON.parse(readFileSync(resolve(file), 'utf8')) as Record<string, unknown>;
  if (j.searched && j.profileMap) return j as unknown as BestPlans;
  if (j.byProfile)
    return bestPlansFromRanking(j.byProfile as Record<string, Record<string, { name: string }>>, bestPlans.profileMap);
  throw new Error(`${file} is neither a ranking.json nor a best-plans file`);
}

function overridesFrom(flags: Flags): Overrides {
  const o: Overrides = {};
  const seeds = numberFlag(flags, 'seeds');
  asUsage(() => checkReplications(seeds, '--seeds'));
  if (seeds != null) o.seeds = seeds;
  const dur = numberFlag(flags, 'dur');
  asUsage(() => checkNumber(dur, '--dur', 0));
  if (dur != null) o.dur = dur;
  const warm = numberFlag(flags, 'warm');
  asUsage(() => checkNumber(warm, '--warm', 0, true));
  if (warm != null) o.warm = warm;
  if (typeof flags.profiles === 'string') o.profiles = flags.profiles.split(',').map((p) => p.trim());
  if (typeof flags.loads === 'string')
    o.loads = flags.loads.split(',').map((x) => {
      const n = x.trim() === '' ? NaN : Number(x);
      asUsage(() => checkNumber(n, `--loads value '${x}'`, 0));
      return n;
    });
  if (typeof flags.simulation === 'string') o.simulation = flags.simulation as SimulationVersion;
  asUsage(() => validateOverrides(o));
  if (typeof flags.best === 'string') o.bestPlans = loadBest(flags.best);
  return o;
}

const configPath = (name: string): string => resolve(REPO_ROOT, 'study/configs', `${name}.json`);
const readConfig = (file: string): StudyConfig => JSON.parse(readFileSync(resolve(file), 'utf8')) as StudyConfig;
const rel = (p: string): string => resolve(p).replace(REPO_ROOT + '/', '');

/** The limits of an invocation, validated. */
function limitsFrom(flags: Flags): { threads?: number; maxRuns?: number; timeLimit?: number } {
  const threads = numberFlag(flags, 'threads');
  const maxRuns = numberFlag(flags, 'max-runs');
  const timeLimit = numberFlag(flags, 'time-limit');
  asUsage(() => checkInteger(threads, '--threads', 1));
  asUsage(() => checkInteger(maxRuns, '--max-runs', 1));
  asUsage(() => checkNumber(timeLimit, '--time-limit', 0));
  return { threads, maxRuns, timeLimit };
}

/**
 * Refuses to continue, with a study command, a batch that another command started: `rail --resume <a validate batch>`
 * would run the validate batch (its saved configuration) logged as rail. The command that started a batch is the first
 * word of its manifest's startedWith (its command for a batch made before startedWith was recorded); `run --resume`
 * continues any batch.
 */
function checkResumedCommand(command: string, dir: string): void {
  const mf = resolve(dir, 'manifest.json');
  if (!existsSync(mf)) throw new Error(`${dir} has no manifest.json: not a study result directory`);
  const m = JSON.parse(readFileSync(mf, 'utf8')) as { command?: unknown; startedWith?: unknown };
  const startedBy =
    typeof m.startedWith === 'string' && m.startedWith ? m.startedWith.split(' ')[0] : String(m.command);
  if (startedBy !== command)
    throw new UsageError(
      `${dir} is a batch started by '${startedBy}', not '${command}'. Continue it with: npm run study -- run --resume ${dir}`,
    );
}

/**
 * Runs (or with --dry-run lists) one batch. `command` names it (null: the configuration's name); `file` is its
 * configuration, unless --resume names a batch directory, whose saved configuration and options are used instead.
 * `startedWith` is how the batch was started, recorded for its continuation command. `budget` is shared by `all`.
 */
async function runConfig(
  command: string | null,
  file: string | null,
  flags: Flags,
  startedWith?: string,
  budget?: Budget,
): Promise<'complete' | 'incomplete'> {
  let cfg: StudyConfig;
  let overrides: Overrides;
  if (typeof flags.resume === 'string') {
    // A resumed batch runs exactly what it was started with: configuration and overrides come from its directory.
    const conflicting = RESUME_CONFLICTS.filter((k) => k in flags);
    if (conflicting.length)
      throw new UsageError(
        `${conflicting.map((k) => `--${k}`).join(', ')} cannot be combined with --resume: a resumed batch uses the configuration and options saved in ${flags.resume}`,
      );
    const saved = resolve(flags.resume, 'config.json');
    if (!existsSync(saved)) throw new Error(`${flags.resume} has no config.json: not a study result directory`);
    if (command) checkResumedCommand(command, flags.resume);
    const j = JSON.parse(readFileSync(saved, 'utf8')) as { config: StudyConfig; overrides: Overrides };
    cfg = j.config;
    overrides = j.overrides;
  } else {
    if (!file) throw new UsageError("run needs --config <file>, --resume <dir> or --options '<json>'");
    cfg = readConfig(file);
    overrides = overridesFrom(flags);
  }
  const name = command ?? (cfg.name || 'custom');
  const limits = limitsFrom(flags);
  // The configuration and the options are checked (stages, plans, profiles, replications, loads, durations) before
  // anything runs or any directory is made; a problem with them is a usage error.
  const jobs = asUsage(() => expandConfig(cfg, shortHash, overrides));
  if (flags['dry-run']) {
    const units = new Set(jobs.flatMap((j) => j.units.map((u) => u.id)));
    console.log(`${name}: ${jobs.length} rows, ${units.size} simulation runs`);
    for (const j of jobs) console.log(`  ${j.key}  (${j.units.length} run${j.units.length === 1 ? '' : 's'})`);
    return 'complete';
  }
  const out = await runBatch(cfg, {
    command: name,
    startedWith: startedWith ?? name,
    configFile: file ? resolve(file) : undefined,
    argv: process.argv.slice(2),
    overrides,
    threads: limits.threads,
    out: typeof flags.out === 'string' ? flags.out : undefined,
    resume: typeof flags.resume === 'string' ? flags.resume : undefined,
    allowCommitChange: !!flags['allow-commit-change'],
    maxRuns: limits.maxRuns,
    timeLimit: limits.timeLimit,
    budget,
  });
  if (out.status === 'complete' && out.rows) {
    if (cfg.name === 'grid') {
      const ranking = rankGrid(out.rows as SetResult[]);
      writeFileSync(resolve(out.dir, 'ranking.json'), JSON.stringify(ranking, null, 1) + '\n');
      console.error(`ranking -> ${out.dir}/ranking.json`);
    }
    if (!flags.quiet) console.log(table(out.rows as Record<string, unknown>[]));
  }
  return out.status;
}

/** The most recent complete batch of a command. */
function latestRun(command: string): string | null {
  const d = resolve(RUNS_DIR, command);
  if (!existsSync(d)) return null;
  const dirs = readdirSync(d)
    .sort()
    .reverse()
    .map((x) => resolve(d, x))
    .filter((x) => {
      const mf = resolve(x, 'manifest.json');
      return existsSync(mf) && (JSON.parse(readFileSync(mf, 'utf8')) as { status: string }).status === 'complete';
    });
  return dirs[0] || null;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const { cmd, pos, flags } = args;
  if (cmd === 'help' || flags.help) {
    console.log(HELP);
    return 0;
  }
  checkCommandLine(args, CONFIG_COMMANDS);
  if ((CONFIG_COMMANDS as readonly string[]).includes(cmd)) {
    const file = typeof flags.config === 'string' ? flags.config : configPath(cmd);
    const startedWith = typeof flags.config === 'string' ? `${cmd} --config ${rel(flags.config)}` : cmd;
    await runConfig(cmd, typeof flags.resume === 'string' ? null : file, flags, startedWith);
    return 0;
  }
  if (cmd === 'all') {
    // Check every configuration before running any. One that the options leave empty (a --profiles filter that
    // matches none of its groups) is skipped, and said so; any other problem stops the invocation before it starts.
    const overrides = overridesFrom(flags);
    const commands = ALL_ORDER.filter((c) => {
      try {
        expandConfig(readConfig(configPath(c)), shortHash, overrides);
        return true;
      } catch (e) {
        if (!(e instanceof EmptyBatchError))
          throw new UsageError(`all: ${c}: ${e instanceof Error ? e.message : String(e)}`);
        console.error(`all: skipping ${c}: ${e.message}`);
        return false;
      }
    });
    // One budget for the whole invocation, made by runAll and passed to every batch: --max-runs counts runs across the
    // batches and --time-limit is one deadline.
    await runAll(commands, limitsFrom(flags), (c, budget) => runConfig(c, configPath(c), flags, c, budget), {
      dryRun: !!flags['dry-run'],
    });
    return 0;
  }
  if (cmd === 'run') {
    if (typeof flags.config === 'string' || typeof flags.resume === 'string') {
      if (typeof flags.options === 'string' || pos.length)
        throw new UsageError('run takes either --config <file> / --resume <dir> or one set of options, not both');
      const file = typeof flags.config === 'string' ? flags.config : null;
      await runConfig(null, file, flags, file ? `run --config ${rel(file)}` : undefined);
      return 0;
    }
    const json = typeof flags.options === 'string' ? flags.options : pos[0];
    if (!json) throw new UsageError("run needs --config <file>, --resume <dir> or --options '<json>'");
    if (typeof flags.options === 'string' && pos.length)
      throw new UsageError('run takes its options once: as --options or as an argument');
    const batchOnly = Object.keys(flags).filter((f) => f !== 'options');
    if (batchOnly.length)
      throw new UsageError(
        `${batchOnly.map((f) => `--${f}`).join(', ')} applies to run --config, not to a single run or set`,
      );
    let o: RunOptions;
    try {
      o = JSON.parse(json) as RunOptions;
    } catch {
      throw new UsageError(`run options are not valid JSON: ${json}`);
    }
    asUsage(() => validateRunOptions(o));
    console.log(JSON.stringify(o.seed != null ? runOne(o) : runSet(o)));
    return 0;
  }
  if (cmd === 'rank') {
    if (!pos[0])
      throw new UsageError(
        'rank needs a grid result set (a result directory, a .json or .jsonl file of rows, or a published dataset)',
      );
    const ranking = rankGrid(readRows(pos[0]) as unknown as SetResult[]);
    const text = JSON.stringify(ranking, null, 1);
    if (typeof flags.out === 'string') {
      if (existsSync(flags.out)) throw new Error(`${flags.out} exists; results are never overwritten`);
      writeFileSync(flags.out, text + '\n');
    } else console.log(text);
    return 0;
  }
  if (cmd === 'compare') {
    if (flags['allow-added-fields'] && !flags['expect-identical'])
      throw new UsageError('--allow-added-fields qualifies --expect-identical; give both');
    const a = pos[0] || latestRun('baseline');
    if (!a)
      throw new Error(
        'No complete baseline run to compare. Run `npm run study:baseline` first, or name two result sets.',
      );
    const b = pos[1] || resolve(ARCHIVE, 'final.jsonl');
    const c = compareRows(readRows(a), readRows(b), [a.replace(REPO_ROOT + '/', ''), b.replace(REPO_ROOT + '/', '')]);
    console.log(JSON.stringify(c, null, 1));
    console.error(
      `compare: ${c.matched} matched rows, ${c.identical} identical, ${c.identicalExceptAddedFields} identical except added fields, ${c.differing.length} differing; ${c.onlyA.length} only in A, ${c.onlyB.length} only in B`,
    );
    if (flags['expect-identical'] && !isIdentical(c, !!flags['allow-added-fields'])) return 1;
    return 0;
  }
  if (cmd === 'publish') {
    if (!pos[0]) throw new UsageError('publish needs a complete result directory');
    const file = publish(pos[0], {
      id: typeof flags.as === 'string' ? flags.as : undefined,
      title: typeof flags.title === 'string' ? flags.title : undefined,
      compareWith: typeof flags.compare === 'string' ? flags.compare.split(',') : [],
      replace: !!flags.replace,
      allowDirty: !!flags['allow-dirty'],
      allowStandstill: !!flags['allow-standstill'],
      corrected: !!flags.corrected,
    });
    console.error(`published -> ${file.replace(REPO_ROOT + '/', '')}`);
    return 0;
  }
  if (cmd === 'list') {
    for (const c of CONFIG_COMMANDS) {
      const cfg = readConfig(configPath(c));
      const jobs = expandConfig(cfg, shortHash);
      const units = new Set(jobs.flatMap((j) => j.units.map((u) => u.id)));
      console.log(
        `${c.padEnd(10)} ${String(jobs.length).padStart(4)} rows ${String(units.size).padStart(5)} runs  ${(cfg.description?.split(/\.\s/)[0] ?? '').slice(0, 90)}`,
      );
    }
    return 0;
  }
  console.error(`Unknown command '${cmd}'.\n`);
  console.log(HELP);
  return 2;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    // A malformed command line is a usage error (2); anything else that stops a command is a failure (1).
    if (e instanceof UsageError) console.error('See node study/cli.ts help.');
    process.exitCode = e instanceof UsageError ? 2 : 1;
  },
);
