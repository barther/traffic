// Publishing: promotes a complete batch to study/results/published/, the curated, committed results the site and its
// API serve. Publishing is deliberate (never automatic) and refuses to replace a published dataset unless told to;
// git history keeps every earlier version. It also refuses a batch whose code is not identified by a clean commit
// unless told to, and then records that in the dataset's provenance.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareRows, readRows } from '../analysis/compare.ts';
import { REPO_ROOT, resultsHash } from './output.ts';

export const PUBLISHED_DIR = resolve(REPO_ROOT, 'study/results/published');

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
  /** Directory to publish into (default study/results/published; tests use a temporary one). */
  publishedDir?: string;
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
  const target = resolve(o.publishedDir || PUBLISHED_DIR);
  const manifest = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  if (manifest.status !== 'complete')
    throw new Error(
      `${dir} is not a complete batch (status ${String(manifest.status)}); only executed, complete results can be published`,
    );
  const config = (
    JSON.parse(readFileSync(resolve(dir, 'config.json'), 'utf8')) as {
      config: { name: string; description?: string; type?: string };
    }
  ).config;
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
  const issues = provenanceIssues(manifest);
  if (issues.length && !o.allowDirty)
    throw new Error(
      `${dir} is not identified by one clean commit: ${issues.join('; ')}. Re-run it from a clean checkout, or pass --allow-dirty to publish it with these issues recorded in its provenance.`,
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
      legacyCoreSha256: manifest.legacyCoreSha256,
      gitCommit: manifest.gitCommit,
      gitDirty: manifest.gitDirty,
      allowDirty: !!o.allowDirty,
      ...(issues.length ? { provenanceIssues: issues } : {}),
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
  writeIndex(target);
  return file;
}

/** Rewrites index.json from the published dataset files. */
export function writeIndex(dir: string = PUBLISHED_DIR): void {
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
        description:
          'Curated study results served by the site (/api/study/*). Each dataset records how it was produced.',
        datasets,
      },
      null,
      1,
    ) + '\n',
  );
}
