// The published datasets (study/results/published) and the corrected result sets (study/results/corrected/<version>)
// carry the rows their batch produced: each file's rows hash, with the runner's own results hash, to the resultsSha256
// its provenance records. publish refuses rows that do not (tests/integration/batch.test.ts); this checks the files
// already committed.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, resultsHash } from '../../study/runner/output.ts';
import { CORRECTED_DIR, PUBLISHED_DIR, type PublishedDataset } from '../../study/runner/publish.ts';

const sets: { dir: string; version?: string }[] = [
  { dir: PUBLISHED_DIR },
  ...(existsSync(CORRECTED_DIR) ? readdirSync(CORRECTED_DIR).sort() : []).map((v) => ({
    dir: resolve(CORRECTED_DIR, v),
    version: v,
  })),
];

for (const { dir, version } of sets) {
  const rel = dir.replace(REPO_ROOT + '/', '');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .sort();
  const dataset = (f: string): PublishedDataset =>
    JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as PublishedDataset;

  describe(rel, () => {
    it('there are some to check', () => expect(files.length).toBeGreaterThan(0));

    it.each(files)('%s: its rows hash to the resultsSha256 of its provenance', (f) => {
      const d = dataset(f);
      expect(Array.isArray(d.rows) && d.rows.length > 0).toBe(true);
      expect(d.provenance.resultsSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(resultsHash(d.rows)).toBe(d.provenance.resultsSha256);
    });

    if (version)
      it.each(files)(`%s ran on simulation version ${version}, from one clean commit`, (f) => {
        const p = dataset(f).provenance;
        expect(p.simulationVersion).toBe(version);
        expect([p.gitDirty, p.allowDirty, p.provenanceIssues]).toEqual([false, false, undefined]);
      });

    it('index.json lists exactly these files with their row counts', () => {
      const index = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8')) as {
        datasets: { id: string; file: string; rows: number }[];
      };
      expect(index.datasets.map((d) => [d.id, d.file, d.rows])).toEqual(
        files.map((f) => [f.slice(0, -'.json'.length), `${rel}/${f}`, dataset(f).rows.length]),
      );
    });
  });
}
