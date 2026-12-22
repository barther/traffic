// Study output: result directories that are never overwritten, checkpoints, CSV, and reproducibility metadata.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, truncateSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import geometry from '../../data/geometry/model-geometry.json' with { type: 'json' };
import siteGeometry from '../../data/geometry/site-geometry.json' with { type: 'json' };
import trainObservations from '../../data/scenarios/train-observations.json' with { type: 'json' };
import volumes from '../../data/traffic/gdot-design-hour-volumes.json' with { type: 'json' };
import demandMix from '../../data/traffic/demand-mix.json' with { type: 'json' };
import streams from '../../data/traffic/synthetic-streams.json' with { type: 'json' };
import trucks from '../../data/traffic/gdot-truck-percentages.json' with { type: 'json' };
import studyPlans from '../../data/timing/study-plans.json' with { type: 'json' };
import bestPlans from '../../data/timing/best-plans.json' with { type: 'json' };
import { canonical } from './config.ts';
import { DATA_VERSIONS } from '../../src/simulation/parameters.ts';
import {
  behaviorOf,
  LEGACY_CORE_SHA256,
  SIMULATION_VERSION,
  type SimulationVersion,
} from '../../src/simulation/version.ts';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const RUNS_DIR = resolve(REPO_ROOT, 'study/results/runs');

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
export const shortHash = (s: string): string => sha256(s).slice(0, 16);

/**
 * The hash of a batch's rows recorded as the manifest's resultsSha256 (and copied into a published dataset's
 * provenance): SHA-256 of their compact JSON. Rows read back from results.json hash the same, because JSON numbers,
 * strings and key order survive the round trip; publish recomputes it to check that the rows are the batch's.
 */
export const resultsHash = (rows: unknown[]): string => sha256(JSON.stringify(rows));

/** Hash of a data file's content (parsed and re-serialized with sorted keys, so formatting does not change it). */
const fileHash = (rel: string): string =>
  sha256(canonical(JSON.parse(readFileSync(resolve(REPO_ROOT, rel), 'utf8')))).slice(0, 16);

/**
 * Versions and content hashes of everything a result depends on. `versions` are the behaviour versions the runs use
 * (the default version when none is given): what an engine reads depends on its version. Every version reads the files
 * listed first. A version on the site geometry set (3.0.0) also reads that set, which replaces the positions of the
 * model geometry (the constants and rules that are not positions still come from the model file); a version that
 * draws its trains from the observed ones (KI-35) also reads the observations. Those two are recorded only for a batch
 * with such a run, so the metadata of every other batch is what it always was. A version with the redesign's lanes and
 * timing (KI-84) reads their files at stage 4; batches run before 3.1.9 did not record them.
 */
export function dataVersions(versions: readonly SimulationVersion[] = [SIMULATION_VERSION]): Record<string, string> {
  const used = versions.map((v) => behaviorOf(v));
  const site = used.some((B) => B.geometry === 'site');
  const observed = used.some((B) => B.has('KI-35'));
  return {
    ...DATA_VERSIONS,
    geometry: `${geometry.id}@${geometry.version}#${fileHash('data/geometry/model-geometry.json')}`,
    demand: `${volumes.id}@${volumes.version}#${fileHash('data/traffic/gdot-design-hour-volumes.json')}`,
    demandMix: `${demandMix.id}@${demandMix.version}#${fileHash('data/traffic/demand-mix.json')}`,
    syntheticStreams: `${streams.id}@${streams.version}`,
    truckPercentages: `${trucks.id}@${trucks.version}`,
    studyPlans: `${studyPlans.id}@${studyPlans.version}`,
    bestPlans: `${bestPlans.id}@${bestPlans.version}`,
    railScenarios: fileHash('data/scenarios/rail-scenarios.json'),
    ...(site
      ? { siteGeometry: `${siteGeometry.id}@${siteGeometry.version}#${fileHash('data/geometry/site-geometry.json')}` }
      : {}),
    ...(used.some((b) => b.has('KI-37'))
      ? {
          siteGround: fileHash('data/geometry/site-ground.json'),
          vehicleBodies: fileHash('data/traffic/vehicle-bodies.json'),
        }
      : {}),
    ...(used.some((b) => b.has('KI-81')) ? { semiLeftTurns: fileHash('data/traffic/semi-left-turns.json') } : {}),
    ...(used.some((b) => b.has('KI-84'))
      ? {
          pathATiming: fileHash('data/timing/path-a.json'),
          pathAGeometry: fileHash('data/geometry/path-a.json'),
          pathAStorage: fileHash('data/geometry/path-a-storage.json'),
          templeStagger: fileHash('data/geometry/temple-stagger.json'),
        }
      : {}),
    ...(used.some((b) => b.has('KI-101')) ? { sweetwaterLefts: fileHash('data/traffic/sweetwater-lefts.json') } : {}),
    ...(used.some((b) => b.has('KI-38'))
      ? { syntheticMovements: fileHash('data/traffic/synthetic-movements.json') }
      : {}),
    ...(observed
      ? {
          railEquipment: fileHash('data/traffic/rail-equipment.json'),
          trainObservations: `${trainObservations.id}@${trainObservations.version}#${fileHash('data/scenarios/train-observations.json')}`,
        }
      : {}),
  };
}

/** The behaviour versions a set of runs uses: each run's own, or the default where it names none. */
export function versionsUsed(options: readonly { simulation?: SimulationVersion }[]): SimulationVersion[] {
  return [...new Set(options.map((o) => o.simulation ?? SIMULATION_VERSION))].sort();
}

/**
 * The checked-out commit and whether the working tree differs from it. Untracked files that git does not ignore count
 * as changes (new source files can change a result as much as edited ones). `exclude` lists directories left out of
 * the check: a batch's own result directory, so that its result files do not make the tree look changed on resume.
 * `root` is the repository (tests use a temporary one).
 */
export function gitInfo(exclude: string[] = [], root = REPO_ROOT): { commit: string | null; dirty: boolean | null } {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
    const skip = exclude
      .map((d) => relative(root, resolve(d)))
      .filter((r) => r && r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r))
      .map((r) => `:(exclude)${r.split(sep).join('/')}`);
    const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal', '--', '.', ...skip], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return { commit, dirty: status.trim().length > 0 };
  } catch {
    return { commit: process.env.GITHUB_SHA || null, dirty: null };
  }
}

/**
 * The engine a batch runs on: its behaviour version (the one the batch names, or the default) with the corrections that
 * version applies, the legacy core it derives from, and the Node.js runtime and platform.
 */
export function engineInfo(version?: SimulationVersion): Record<string, unknown> {
  const B = behaviorOf(version);
  return {
    simulationVersion: B.version,
    corrections: [...B.corrections],
    legacyCoreSha256: LEGACY_CORE_SHA256,
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
  };
}

/** Creates a new result directory; refuses to reuse one, so earlier results are never overwritten. */
export function createRunDir(dir: string): string {
  const d = resolve(dir);
  if (existsSync(d))
    throw new Error(
      `Result directory ${d} already exists. Results are never overwritten: choose another --out, or --resume it.`,
    );
  mkdirSync(d, { recursive: true });
  return d;
}

/** Default result directory: study/results/runs/<command>/<UTC timestamp>-<config hash>. */
export function defaultRunDir(command: string, configHash: string, now: Date): string {
  const ts = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  return resolve(RUNS_DIR, command, `${ts}-${configHash.slice(0, 8)}`);
}

/** A checkpoint line: the run it holds and, from manifest schema 2 on, the id of the invocation that ran it. */
export interface CheckpointLine {
  id: string;
  /** The invocation's id (manifest invocations[].id); absent in lines written before invocations had ids. */
  inv?: string;
}

/** Every complete line of a checkpoint (a line cut short by an interruption is skipped), in file order. */
export function readCheckpointLines(file: string): CheckpointLine[] {
  const lines: CheckpointLine[] = [];
  if (!existsSync(file)) return lines;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const { id, inv } = JSON.parse(line) as { id: string; inv?: unknown };
      lines.push(typeof inv === 'string' ? { id, inv } : { id });
    } catch {
      // A line cut short by an interrupted write holds no run.
    }
  }
  return lines;
}

export function readCheckpoint(file: string): Map<string, unknown> {
  const m = new Map<string, unknown>();
  if (!existsSync(file)) return m;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const { id, result } = JSON.parse(line) as { id: string; result: unknown };
      m.set(id, result);
    } catch {
      // A line cut short by an interrupted write: that unit simply runs again (repairCheckpoint removes the fragment).
    }
  }
  return m;
}

/**
 * Removes a last line cut short by an interrupted write, so that the next append starts on a line of its own and only
 * the interrupted unit runs again. Returns whether a fragment was removed.
 */
export function repairCheckpoint(file: string): boolean {
  if (!existsSync(file)) return false;
  const bytes = readFileSync(file);
  if (!bytes.length || bytes[bytes.length - 1] === 0x0a) return false;
  truncateSync(file, bytes.lastIndexOf(0x0a) + 1);
  return true;
}

/**
 * Appends a finished run to a checkpoint. `inv` is the id of the invocation that ran it, so that publishing can account
 * for every run by an invocation the manifest records, even one that was interrupted.
 */
export function appendCheckpoint(file: string, id: string, result: unknown, ms?: number, inv?: string): void {
  appendFileSync(file, JSON.stringify({ id, ms, inv, result }) + '\n');
}

export function writeJson(file: string, v: unknown): void {
  writeFileSync(file, JSON.stringify(v, null, 1) + '\n');
}

/**
 * Writes JSON to a temporary file and renames it over `file`, so that an interruption while writing leaves the
 * earlier content whole rather than a truncated file (used for manifest.json, rewritten by every invocation).
 */
export function writeJsonAtomic(file: string, v: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeJson(tmp, v);
  renameSync(tmp, file);
}

function flatten(v: unknown, prefix: string, out: Record<string, unknown>): void {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, x] of Object.entries(v)) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  } else out[prefix] = Array.isArray(v) ? JSON.stringify(v) : v;
}

const cell = (v: unknown): string => {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Rows as CSV: nested objects become dotted columns (delay.EB.mean), arrays are JSON in one cell. */
export function toCsv(rows: unknown[]): string {
  const flat = rows.map((r) => {
    const o: Record<string, unknown> = {};
    flatten(r, '', o);
    return o;
  });
  const cols: string[] = [];
  for (const r of flat) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  return [cols.join(','), ...flat.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}
