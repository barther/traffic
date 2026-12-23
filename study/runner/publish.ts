// Publishing: promotes a complete batch to study/results/published/, the curated, committed results the site and its
// API serve. Publishing is deliberate (never automatic) and refuses to replace a published dataset unless told to;
// git history keeps every earlier version. It refuses rows that are not the batch's output (results.json must hash to
// the manifest's resultsSha256). It also refuses, unless told to, a batch whose code is not identified by a clean commit
// or whose runs are not all accounted for by the invocations its manifest records, and a batch with a run in which a
// vehicle was stuck (KI-103), and then records that in the dataset's provenance. A batch whose rows should say whether a
// vehicle was stuck and do not is refused whatever it is told.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareRows, readRows } from '../analysis/compare.ts';
import { canonical, type Unit } from './config.ts';
import { readCheckpointLines, REPO_ROOT, resultsHash, sha256, type CheckpointLine } from './output.ts';
import { describeStandstill, isStuck, STANDSTILL_LIMIT, type Standstill } from './standstill.ts';
import { IN_DEVELOPMENT, LEGACY_SIMULATION_VERSION } from '../../src/simulation/version.ts';

export const PUBLISHED_DIR = resolve(REPO_ROOT, 'study/results/published');

/**
 * Corrected result sets: the studies re-run on a later behaviour version, kept apart from the published results (which
 * stay as published, run on 1.0.0) under study/results/corrected/<version>/. Separate from the legacy study API.
 */
export const CORRECTED_DIR = resolve(REPO_ROOT, 'study/results/corrected');

/**
 * Dataset ids that would collide with a file publishing writes itself: index.json is the regenerated index, so a
 * dataset published as 'index' would be overwritten by it at once.
 */
export const RESERVED_IDS: readonly string[] = ['index'];

/** Throws unless `id` can name a published dataset (study/results/published/<id>.json). */
export function checkDatasetId(id: string): void {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Dataset id '${id}' must be lowercase letters, digits and dashes`);
  if (RESERVED_IDS.includes(id))
    throw new Error(`Dataset id '${id}' is reserved (${id}.json is written by publish itself); choose another --as`);
}

export interface PublishOptions {
  /** Dataset id (default: the batch's config name). Lowercase letters, digits and dashes. */
  id?: string;
  title?: string;
  /** Archived result file to compare against; the comparison is recorded with the dataset. */
  compareWith?: string[];
  replace?: boolean;
  /**
   * Publish a batch that ran on a working tree with uncommitted or untracked changes, on an unknown tree, or that was
   * resumed with --allow-commit-change. Recorded in the provenance (allowDirty, provenanceIssues).
   */
  allowDirty?: boolean;
  /**
   * Publish a batch with a run in which a vehicle stood still for STANDSTILL_LIMIT seconds or more (KI-103). Recorded
   * in the provenance (standstills).
   */
  allowStandstill?: boolean;
  /** Directory to publish into (default study/results/published; tests use a temporary one). */
  publishedDir?: string;
  /**
   * Publish into the corrected result set of the batch's simulation version, study/results/corrected/<version>/
   * (under `publishedDir` instead of study/results/corrected when that is given), not study/results/published.
   * Refused for a batch on the legacy version, whose results are the published ones.
   */
  corrected?: boolean;
}

export interface PublishedDataset {
  id: string;
  title: string;
  description: string;
  provenance: Record<string, unknown>;
  rows: unknown[];
}

const rel = (p: string): string => resolve(p).replace(REPO_ROOT + '/', '');

/**
 * Why a batch's results are not identified by one clean commit: a working tree with changes (or unknown) when it was
 * started or resumed, a resume at another commit, or a resume with --allow-commit-change. Empty when they are.
 */
export function provenanceIssues(manifest: Record<string, unknown>): string[] {
  const issues: string[] = [];
  const tree = (dirty: unknown): string =>
    dirty === true ? 'had uncommitted or untracked changes' : 'was in an unknown state (no git)';
  if (manifest.gitDirty !== false) issues.push(`the working tree ${tree(manifest.gitDirty)} when the batch started`);
  const invocations = (manifest.invocations || []) as Record<string, unknown>[];
  invocations.forEach((inv, i) => {
    const which = `invocation ${i + 1}`;
    if (inv.allowCommitChange) issues.push(`${which} resumed with --allow-commit-change`);
    if (!('gitCommit' in inv)) {
      // A batch from before invocations recorded their commit. Its dirty flag was computed ignoring untracked files,
      // so even a first invocation on a "clean" tree may have run uncommitted code.
      issues.push(`${which} did not record the commit it ran on (made before provenance was checked)`);
      return;
    }
    if (inv.gitCommit !== manifest.gitCommit)
      issues.push(`${which} ran at commit ${String(inv.gitCommit)}, not ${String(manifest.gitCommit)}`);
    if (i > 0 && inv.gitDirty !== false) issues.push(`in ${which} the working tree ${tree(inv.gitDirty)}`);
  });
  return issues;
}

/**
 * Why a complete batch's runs are not all accounted for by the invocations its manifest records. Every run of the batch
 * must be in the checkpoint, and every checkpoint line must belong to a recorded invocation, in the number that
 * invocation recorded: a line carries the id of the invocation that ran it (manifest schema 2), and lines without one
 * (written by the runner before invocations had ids, when an invocation was recorded only once it had ended) must add
 * up to the runs of the recorded invocations without an id. A run from an invocation the manifest does not record (one
 * that was interrupted before the runner recorded invocations at their start, or whose record was lost) ran on a commit
 * and working tree nobody can check. Empty when every run is accounted for.
 */
export function checkpointIssues(
  manifest: Record<string, unknown>,
  lines: readonly CheckpointLine[],
  unitIds: readonly string[],
): string[] {
  const issues: string[] = [];
  const units = new Set(unitIds);
  const inCheckpoint = new Set(lines.map((l) => l.id));
  const missing = [...units].filter((u) => !inCheckpoint.has(u)).length;
  if (missing) issues.push(`the checkpoint lacks ${missing} of the batch's ${units.size} runs`);
  const foreign = lines.filter((l) => !units.has(l.id)).length;
  if (foreign) issues.push(`${foreign} checkpoint line(s) are not runs of this batch`);
  const invocations = (manifest.invocations || []) as Record<string, unknown>[];
  const byInvocation = new Map<string, number>();
  for (const l of lines) if (l.inv !== undefined) byInvocation.set(l.inv, (byInvocation.get(l.inv) ?? 0) + 1);
  const recorded = new Set(invocations.map((inv) => inv.id).filter((id) => typeof id === 'string'));
  for (const [id, n] of byInvocation)
    if (!recorded.has(id))
      issues.push(`${n} run(s) in the checkpoint come from an invocation the manifest does not record (${id})`);
  let untaggedRecorded = 0;
  invocations.forEach((inv, i) => {
    const which = `invocation ${i + 1}`;
    if (typeof inv.unitsRun !== 'number') {
      issues.push(`${which} does not record how many runs it added to the checkpoint`);
      return;
    }
    if (typeof inv.id !== 'string') {
      untaggedRecorded += inv.unitsRun;
      return;
    }
    const found = byInvocation.get(inv.id) ?? 0;
    if (found !== inv.unitsRun)
      issues.push(`${which} recorded ${inv.unitsRun} run(s) but the checkpoint holds ${found} from it`);
  });
  const untagged = lines.filter((l) => l.inv === undefined).length;
  if (untagged !== untaggedRecorded)
    issues.push(
      `${untagged} checkpoint line(s) carry no invocation id but the invocations recorded without one account for ${untaggedRecorded}: an invocation was interrupted before it was recorded`,
    );
  return issues;
}

/**
 * The runs of a batch in which a vehicle was stuck: stood still for STANDSTILL_LIMIT seconds or more (KI-103). Such a
 * run measures the stuck vehicle, not the layout. Only versions that correct KI-103 report standstills, so rows of an
 * earlier version never appear here: that says nothing about whether a vehicle was stuck in them.
 */
export function stuckRuns(rows: readonly unknown[]): string[] {
  return (rows as Record<string, unknown>[]).flatMap((row, i) => {
    const runs = [row.standstill ?? []].flat() as (Standstill | null)[];
    const stage = row.stage == null ? null : `stage ${String(row.stage)}`;
    const name = [row.scenario, row.profile, stage, row.tag].filter(Boolean);
    return runs.flatMap((s, k) =>
      isStuck(s) ? [`row ${i + 1} (${name.join(', ')}), run ${k + 1}: ${describeStandstill(s)}`] : [],
    );
  });
}

function validStandstill(value: unknown): value is Standstill {
  if (!value || typeof value !== 'object') return false;
  const { seconds, from, vehicle } = value as Partial<Standstill>;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return false;
  if (typeof from !== 'number' || !Number.isFinite(from) || from < 0 || typeof vehicle !== 'string') return false;
  // watchStandstill reports an empty vehicle when nothing stood still.
  return vehicle.trim().length > 0 || (vehicle === '' && seconds === 0 && from === 0);
}

/** One-based rows missing a complete standstill report for any replication (KI-103). */
export function silentRows(rows: readonly unknown[], jobs?: readonly { units: Unit[] }[]): number[] {
  return rows.flatMap((row, i) => {
    if (!row || typeof row !== 'object') return [i + 1];
    const { reps, standstill } = row as Record<string, unknown>;
    if (!Array.isArray(standstill) || !standstill.length || standstill.length !== reps) return [i + 1];
    // The saved configuration counts one unit per seed, except a scripted set runs all its seeds in one unit.
    if (jobs) {
      const units = jobs[i]?.units;
      const expected = units?.[0]?.type === 'set' ? units[0].options.seeds : units?.length;
      if (reps !== expected) return [i + 1];
    }
    for (const report of standstill) if (!validStandstill(report)) return [i + 1];
    return [];
  });
}

/** What produced a dataset, by configuration type: a Webster batch is a calculation and runs no simulation. */
function engineOf(type: unknown): { engine: string; note: string } {
  if (type === 'webster')
    return {
      engine: 'Webster formula (study/analysis/stats.ts)',
      note: "Calculated with Webster's method from the documented GDOT design-hour volumes (data/traffic/gdot-design-hour-volumes.json). A calculation, not a simulation, and not a field measurement.",
    };
  return {
    engine: 'migrated TypeScript engine (src/simulation)',
    note: 'Simulated results from a model. They are not field measurements; see docs/engineering/known-issues.md for the limitations that apply.',
  };
}

export function publish(runDir: string, o: PublishOptions = {}): string {
  const dir = resolve(runDir);
  const manifest = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  const version = manifest.simulationVersion;
  if (o.corrected && (typeof version !== 'string' || version === LEGACY_SIMULATION_VERSION))
    throw new Error(
      `${dir} ran on simulation version ${String(version)}: a corrected result set is for a later version; results of ${LEGACY_SIMULATION_VERSION} are published in study/results/published`,
    );
  const target = o.corrected
    ? resolve(o.publishedDir || CORRECTED_DIR, String(version))
    : resolve(o.publishedDir || PUBLISHED_DIR);
  if (manifest.status !== 'complete')
    throw new Error(
      `${dir} is not a complete batch (status ${String(manifest.status)}); only executed, complete results can be published`,
    );
  const saved = JSON.parse(readFileSync(resolve(dir, 'config.json'), 'utf8')) as {
    config: { name: string; description?: string; type?: string };
    jobs?: { units: Unit[] }[];
  };
  // The configuration must be the one the batch ran: config.json has to hash to the configHash the manifest recorded
  // when the batch started. A config.json edited or replaced since (its description, its type, which decides whether
  // the rows are labelled simulated or calculated, or its jobs) is refused, whatever --allow-dirty says.
  const savedHash = sha256(canonical(saved));
  if (savedHash !== manifest.configHash)
    throw new Error(
      `${rel(resolve(dir, 'config.json'))} does not match the batch: it hashes to ${savedHash.slice(0, 12)}, the manifest records ${String(manifest.configHash).slice(0, 12)}. Only the configuration a batch ran can be published with its results; run the batch again.`,
    );
  // A version still in development can still change what it corrects: results run on it are not published, whatever
  // --allow-dirty says.
  if ((IN_DEVELOPMENT as readonly unknown[]).includes(manifest.simulationVersion))
    throw new Error(
      `${dir} ran on simulation version ${String(manifest.simulationVersion)}, which is still in development (src/simulation/version.ts IN_DEVELOPMENT); results of a version are published only once it is released`,
    );
  const config = saved.config;
  const id = o.id || config.name;
  checkDatasetId(id);
  // The rows must be the ones the batch produced: as many as its jobs, and hashing to the resultsSha256 the batch
  // recorded when it wrote them. A results.json edited or replaced since is refused, whatever --allow-dirty says.
  const rows = readRows(dir);
  if (rows.length !== manifest.jobs)
    throw new Error(
      `${rel(resolve(dir, 'results.json'))} has ${rows.length} rows but the batch has ${String(manifest.jobs)} jobs; it is not the batch's output`,
    );
  const hash = resultsHash(rows);
  if (hash !== manifest.resultsSha256)
    throw new Error(
      `${rel(resolve(dir, 'results.json'))} does not match the batch: its rows hash to ${hash.slice(0, 12)}, the manifest records ${String(manifest.resultsSha256).slice(0, 12)}. Only the rows a batch produced can be published; run the batch again.`,
    );
  const unitIds = (saved.jobs ?? []).flatMap((j) => j.units.map((u) => u.id));
  const issues = [
    ...provenanceIssues(manifest),
    ...checkpointIssues(manifest, readCheckpointLines(resolve(dir, 'checkpoint.jsonl')), unitIds),
  ];
  if (issues.length && !o.allowDirty)
    throw new Error(
      `${dir} is not identified by one clean commit, with every run accounted for: ${issues.join('; ')}. Re-run it from a clean checkout, or pass --allow-dirty to publish it with these issues recorded in its provenance.`,
    );
  const reports = Array.isArray(manifest.corrections) && manifest.corrections.includes('KI-103');
  const silent = reports && config.type !== 'webster' ? silentRows(rows, saved.jobs ?? []) : [];
  if (silent.length)
    throw new Error(
      `${dir} ran on simulation version ${String(version)}, which reports how long vehicles stood still (KI-103), but row(s) ${silent.join(', ')} of its results do not give it for every run. Whether a vehicle was stuck in them is not known.`,
    );
  const stuck = stuckRuns(rows);
  if (stuck.length && !o.allowStandstill)
    throw new Error(
      `${dir} has ${stuck.length} run(s) in which a vehicle stood still for ${STANDSTILL_LIMIT} s or more while the signals went on: ${stuck.join('; ')}. Such a run measures the stuck vehicle, not the layout (KI-103). Correct the model, or pass --allow-standstill to publish the batch with these runs listed in its provenance.`,
    );
  mkdirSync(target, { recursive: true });
  const file = resolve(target, `${id}.json`);
  if (existsSync(file) && !o.replace)
    throw new Error(
      `${rel(file)} exists. Published results are not replaced silently: pass --replace (git keeps the earlier version).`,
    );
  const comparisons = (o.compareWith || []).map((f) => {
    const c = compareRows(rows as Record<string, unknown>[], readRows(f), [rel(dir), rel(f)]);
    return {
      with: rel(f),
      matched: c.matched,
      identical: c.identical,
      identicalExceptAddedFields: c.identicalExceptAddedFields,
      differing: c.differing.length,
      onlyHere: c.onlyA.length,
      onlyThere: c.onlyB.length,
    };
  });
  const { engine, note } = engineOf(config.type);
  const ds: PublishedDataset = {
    id,
    title: o.title || config.name,
    description: config.description || '',
    provenance: {
      executed: true,
      engine,
      simulationVersion: manifest.simulationVersion,
      ...(Array.isArray(manifest.corrections) ? { corrections: manifest.corrections } : {}),
      legacyCoreSha256: manifest.legacyCoreSha256,
      gitCommit: manifest.gitCommit,
      gitDirty: manifest.gitDirty,
      allowDirty: !!o.allowDirty,
      ...(issues.length ? { provenanceIssues: issues } : {}),
      ...(stuck.length ? { standstills: stuck } : {}),
      configHash: manifest.configHash,
      config: manifest.configFile,
      overrides: manifest.overrides,
      dataVersions: manifest.dataVersions,
      seeds: manifest.seeds,
      createdAt: manifest.createdAt,
      completedAt: manifest.completedAt,
      resultsSha256: manifest.resultsSha256,
      node: manifest.node,
      comparisons,
      note,
    },
    rows,
  };
  writeFileSync(file, JSON.stringify(ds, null, 1) + '\n');
  writeIndex(target, !!o.corrected);
  return file;
}

/** Rewrites index.json from the published dataset files (or a corrected result set's, with its own description). */
export function writeIndex(dir: string = PUBLISHED_DIR, corrected = false): void {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .sort();
  const datasets = files.map((f) => {
    const d = JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as PublishedDataset;
    const p = d.provenance;
    return {
      id: d.id,
      title: d.title,
      file: rel(resolve(dir, f)),
      rows: d.rows.length,
      executed: p.executed,
      engine: p.engine,
      simulationVersion: p.simulationVersion ?? null,
      gitCommit: p.gitCommit ?? null,
      // Whether the code was a clean commit, and whether it was published anyway with --allow-dirty (null: published
      // before the flag existed).
      gitDirty: p.gitDirty ?? null,
      allowDirty: p.allowDirty ?? null,
      completedAt: p.completedAt ?? null,
      comparisons: p.comparisons ?? [],
    };
  });
  writeFileSync(
    resolve(dir, 'index.json'),
    JSON.stringify(
      {
        description: corrected
          ? 'Corrected result set: studies run on a later simulation version, kept apart from the published results (study/results/published, simulation version 1.0.0). Separate from the legacy study API. Each dataset records how it was produced and any requested comparisons.'
          : 'Curated study results served by the site (/api/study/*). Each dataset records how it was produced.',
        datasets,
      },
      null,
      1,
    ) + '\n',
  );
}
