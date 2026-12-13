// Publishing: promotes a complete batch to study/results/published/, the curated, committed results the site and its
// API serve. Publishing is deliberate (never automatic) and refuses to replace a published dataset unless told to;
// git history keeps every earlier version.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareRows, readRows } from '../analysis/compare.ts';
import { REPO_ROOT } from './output.ts';

export const PUBLISHED_DIR = resolve(REPO_ROOT, 'study/results/published');

export interface PublishOptions {
  /** Dataset id (default: the batch's config name). Lowercase letters, digits and dashes. */
  id?: string;
  title?: string;
  /** Archived result file to compare against; the comparison is recorded with the dataset. */
  compareWith?: string[];
  replace?: boolean;
}

export interface PublishedDataset {
  id: string;
  title: string;
  description: string;
  provenance: Record<string, unknown>;
  rows: unknown[];
}

const rel = (p: string): string => resolve(p).replace(REPO_ROOT + '/', '');

export function publish(runDir: string, o: PublishOptions = {}): string {
  const dir = resolve(runDir);
  const manifest = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  if (manifest.status !== 'complete')
    throw new Error(
      `${dir} is not a complete batch (status ${String(manifest.status)}); only executed, complete results can be published`,
    );
  const config = (
    JSON.parse(readFileSync(resolve(dir, 'config.json'), 'utf8')) as { config: { name: string; description?: string } }
  ).config;
  const id = o.id || config.name;
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Dataset id '${id}' must be lowercase letters, digits and dashes`);
  mkdirSync(PUBLISHED_DIR, { recursive: true });
  const file = resolve(PUBLISHED_DIR, `${id}.json`);
  if (existsSync(file) && !o.replace)
    throw new Error(
      `${rel(file)} exists. Published results are not replaced silently: pass --replace (git keeps the earlier version).`,
    );
  const rows = readRows(dir);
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
  const ds: PublishedDataset = {
    id,
    title: o.title || config.name,
    description: config.description || '',
    provenance: {
      executed: true,
      engine: 'migrated TypeScript engine (src/simulation)',
      simulationVersion: manifest.simulationVersion,
      legacyCoreSha256: manifest.legacyCoreSha256,
      gitCommit: manifest.gitCommit,
      gitDirty: manifest.gitDirty,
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
      note: 'Simulated results from a model. They are not field measurements; see docs/engineering/known-issues.md for the limitations that apply.',
    },
    rows,
  };
  writeFileSync(file, JSON.stringify(ds, null, 1) + '\n');
  writeIndex();
  return file;
}

/** Rewrites index.json from the published dataset files. */
export function writeIndex(): void {
  const files = readdirSync(PUBLISHED_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .sort();
  const datasets = files.map((f) => {
    const d = JSON.parse(readFileSync(resolve(PUBLISHED_DIR, f), 'utf8')) as PublishedDataset;
    const p = d.provenance;
    return {
      id: d.id,
      title: d.title,
      file: `study/results/published/${f}`,
      rows: d.rows.length,
      executed: p.executed,
      engine: p.engine,
      simulationVersion: p.simulationVersion ?? null,
      gitCommit: p.gitCommit ?? null,
      completedAt: p.completedAt ?? null,
      comparisons: p.comparisons ?? [],
    };
  });
  writeFileSync(
    resolve(PUBLISHED_DIR, 'index.json'),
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
