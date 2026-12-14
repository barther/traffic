// The published datasets (study/results/published) carry the rows their batch produced: each file's rows hash, with
// the runner's own results hash, to the resultsSha256 its provenance records. publish refuses rows that do not
// (tests/integration/batch.test.ts); this checks the files already committed.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resultsHash } from '../../study/runner/output.ts';
import { PUBLISHED_DIR, type PublishedDataset } from '../../study/runner/publish.ts';

const files = readdirSync(PUBLISHED_DIR)
  .filter((f) => f.endsWith('.json') && f !== 'index.json')
  .sort();
const dataset = (f: string): PublishedDataset =>
  JSON.parse(readFileSync(resolve(PUBLISHED_DIR, f), 'utf8')) as PublishedDataset;

describe('published datasets', () => {
  it('there are some to check', () => expect(files.length).toBeGreaterThan(0));

  it.each(files)('%s: its rows hash to the resultsSha256 of its provenance', (f) => {
    const d = dataset(f);
    expect(Array.isArray(d.rows) && d.rows.length > 0).toBe(true);
    expect(d.provenance.resultsSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(resultsHash(d.rows)).toBe(d.provenance.resultsSha256);
  });

  it('index.json lists exactly these files with their row counts', () => {
    const index = JSON.parse(readFileSync(resolve(PUBLISHED_DIR, 'index.json'), 'utf8')) as {
      datasets: { id: string; file: string; rows: number }[];
    };
    expect(index.datasets.map((d) => [d.id, d.file, d.rows])).toEqual(
      files.map((f) => [f.slice(0, -'.json'.length), `study/results/published/${f}`, dataset(f).rows.length]),
    );
  });
});
