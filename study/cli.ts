// Command line of the headless study runner. Run with Node 22.18 or later (native TypeScript):
//   node study/cli.ts <command> [options]          or   npm run study -- <command> [options]
// See `node study/cli.ts help` and docs/engineering/studies.md.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareRows, readRows } from './analysis/compare.ts';
import { table } from './analysis/report.ts';
import { rankGrid } from './optimizer/rank.ts';
import { runBatch } from './runner/batch.ts';
import { expandConfig, type BestPlans, type Overrides, type StudyConfig } from './runner/config.ts';
import { REPO_ROOT, RUNS_DIR, shortHash } from './runner/output.ts';
import { runOne, runSet } from './runner/run.ts';
import { publish } from './runner/publish.ts';
import bestPlans from '../data/timing/best-plans.json' with { type: 'json' };
import type { RunOptions, SetResult } from './runner/types.ts';

const CONFIG_COMMANDS = [
  'validate',
  'baseline',
  'capacity',
  'rail',
  'geometry',
  'followup',
  'webster',
  'grid',
] as const;
const ALL_ORDER = ['validate', 'baseline', 'capacity', 'rail', 'geometry', 'followup', 'webster', 'grid'];
const ARCHIVE = resolve(REPO_ROOT, 'study/results/archive/2026-12-december-study');

const HELP = `Sweetwater Road headless study runner

Usage: node study/cli.ts <command> [options]      (npm run study -- <command> [options])

Study commands (configurations in study/configs/):
  validate    existing signal and detection pilot, placeholder timing, 2023/2053 hours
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
  run --options '<json>'     one run (with "seed") or one replicated set, printed as JSON (legacy run command)
  rank <grid results>        rank timing-search rows (directory, .json or .jsonl) into best plans
  compare [A] [B]            compare result sets row by row; defaults: the latest complete baseline run
                             against the archived December 2026 final.jsonl
  list                       configurations with their row and run counts
  publish <dir> [--as <id>] [--title <t>] [--compare <file,...>] [--replace]
                             promote a complete batch to study/results/published/ (served by the site)

Options:
  --threads <n>        worker threads (default: CPU count - 1)
  --seeds <n>          replications per row (overrides the config)
  --dur <s>            measured duration after the warm-up, seconds
  --warm <s>           warm-up, seconds
  --profiles <a,b>     only these design hours
  --loads <x,y>        demand multipliers (sets only)
  --best <file>        best plans to use for best:P/S/C (a ranking.json or data/timing/best-plans.json format)
  --out <dir>          result directory (must not exist; default study/results/runs/<command>/<time>-<hash>)
  --resume <dir>       continue an incomplete batch from its checkpoint
  --max-runs <n>       run at most n simulation runs in this invocation, then stop (resumable)
  --time-limit <s>     stop starting new runs after s seconds (resumable)
  --dry-run            list what would run, run nothing
  --quiet              no result table
  --expect-identical   compare: exit 1 unless every matched row is identical

Results are written as results.json, results.csv, summary.json, a checkpoint and manifest.json (simulation version,
git commit, config hash, data versions, seeds, durations, timestamps). Existing result directories are never
overwritten.`;

function parseArgs(argv: string[]): { cmd: string; pos: string[]; flags: Record<string, string | true> } {
  const pos: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const n = argv[i + 1];
      if (n == null || n.startsWith('--')) flags[k] = true;
      else {
        flags[k] = n;
        i++;
      }
    } else pos.push(a);
  }
  return { cmd: pos.shift() || 'help', pos, flags };
}

const num = (v: string | true | undefined, name: string): number | undefined => {
  if (v == null) return undefined;
  const n = Number(v);
  if (v === true || !Number.isFinite(n) || n < 0) throw new Error(`--${name} needs a non-negative number`);
  return n;
};

function loadBest(file: string): BestPlans {
  const j = JSON.parse(readFileSync(resolve(file), 'utf8')) as Record<string, unknown>;
  if (j.searched && j.profileMap) return j as unknown as BestPlans;
  if (j.byProfile) {
    const searched: Record<string, Record<string, string>> = {};
    for (const [p, vs] of Object.entries(j.byProfile as Record<string, Record<string, { name: string }>>)) {
      searched[p] = {};
      for (const [v, plan] of Object.entries(vs)) searched[p][v] = plan.name;
    }
    return { searched, profileMap: bestPlans.profileMap };
  }
  throw new Error(`${file} is neither a ranking.json nor a best-plans file`);
}

function overridesFrom(flags: Record<string, string | true>): Overrides {
  const o: Overrides = {};
  const seeds = num(flags.seeds, 'seeds');
  if (seeds != null) {
    if (!Number.isInteger(seeds) || seeds < 1 || seeds > 10)
      throw new Error('--seeds must be 1 to 10 (the study has ten seeds)');
    o.seeds = seeds;
  }
  const dur = num(flags.dur, 'dur');
  if (dur != null) o.dur = dur;
  const warm = num(flags.warm, 'warm');
  if (warm != null) o.warm = warm;
  if (typeof flags.profiles === 'string') o.profiles = flags.profiles.split(',');
  if (typeof flags.loads === 'string') o.loads = flags.loads.split(',').map(Number);
  if (typeof flags.best === 'string') o.bestPlans = loadBest(flags.best);
  return o;
}

const configPath = (name: string): string => resolve(REPO_ROOT, 'study/configs', `${name}.json`);
const readConfig = (file: string): StudyConfig => JSON.parse(readFileSync(resolve(file), 'utf8')) as StudyConfig;

async function runConfig(
  command: string,
  file: string,
  flags: Record<string, string | true>,
): Promise<'complete' | 'incomplete'> {
  let cfg = readConfig(file);
  let overrides = overridesFrom(flags);
  if (typeof flags.resume === 'string') {
    // A resumed batch runs exactly what it was started with: configuration and overrides come from its directory.
    const saved = resolve(flags.resume, 'config.json');
    if (!existsSync(saved)) throw new Error(`${flags.resume} has no config.json: not a study result directory`);
    const j = JSON.parse(readFileSync(saved, 'utf8')) as { config: StudyConfig; overrides: Overrides };
    cfg = j.config;
    overrides = j.overrides;
  }
  if (flags['dry-run']) {
    const jobs = expandConfig(cfg, shortHash, overrides);
    const units = new Set(jobs.flatMap((j) => j.units.map((u) => u.id)));
    console.log(`${command}: ${jobs.length} rows, ${units.size} simulation runs`);
    for (const j of jobs) console.log(`  ${j.key}  (${j.units.length} run${j.units.length === 1 ? '' : 's'})`);
    return 'complete';
  }
  const out = await runBatch(cfg, {
    command,
    configFile: resolve(file),
    overrides,
    threads: num(flags.threads, 'threads'),
    out: typeof flags.out === 'string' ? flags.out : undefined,
    resume: typeof flags.resume === 'string' ? flags.resume : undefined,
    maxRuns: num(flags['max-runs'], 'max-runs'),
    timeLimit: num(flags['time-limit'], 'time-limit'),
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
  const { cmd, pos, flags } = parseArgs(process.argv.slice(2));
  if (cmd === 'help' || flags.help) {
    console.log(HELP);
    return 0;
  }
  if ((CONFIG_COMMANDS as readonly string[]).includes(cmd)) {
    await runConfig(cmd, typeof flags.config === 'string' ? flags.config : configPath(cmd), flags);
    return 0;
  }
  if (cmd === 'all') {
    if (flags.resume || flags.out)
      throw new Error('all runs several batches: resume or name them one command at a time');
    for (const c of ALL_ORDER) {
      const status = await runConfig(c, configPath(c), flags);
      if (status !== 'complete') {
        console.error(`all: stopped at ${c} (incomplete). Resume it, then run the remaining commands.`);
        return 0;
      }
    }
    return 0;
  }
  if (cmd === 'run') {
    if (typeof flags.config === 'string') {
      const cfg = readConfig(flags.config);
      await runConfig(cfg.name || 'custom', flags.config, flags);
      return 0;
    }
    const json = typeof flags.options === 'string' ? flags.options : pos[0];
    if (!json) throw new Error("run needs --config <file> or --options '<json>'");
    const o = JSON.parse(json) as RunOptions;
    console.log(JSON.stringify(o.seed != null ? runOne(o) : runSet(o)));
    return 0;
  }
  if (cmd === 'rank') {
    if (!pos[0]) throw new Error('rank needs a grid result (directory, .json or .jsonl)');
    const ranking = rankGrid(readRows(pos[0]) as unknown as SetResult[]);
    const text = JSON.stringify(ranking, null, 1);
    if (typeof flags.out === 'string') {
      if (existsSync(flags.out)) throw new Error(`${flags.out} exists; results are never overwritten`);
      writeFileSync(flags.out, text + '\n');
    } else console.log(text);
    return 0;
  }
  if (cmd === 'compare') {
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
    if (flags['expect-identical'] && (c.differing.length || c.onlyA.length)) return 1;
    return 0;
  }
  if (cmd === 'publish') {
    if (!pos[0]) throw new Error('publish needs a complete result directory');
    const file = publish(pos[0], {
      id: typeof flags.as === 'string' ? flags.as : undefined,
      title: typeof flags.title === 'string' ? flags.title : undefined,
      compareWith: typeof flags.compare === 'string' ? flags.compare.split(',') : [],
      replace: !!flags.replace,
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
    process.exitCode = 1;
  },
);
