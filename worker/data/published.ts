// The curated study results the API serves, bundled into the Worker at build time from study/results/published/
// (written by `node study/cli.ts publish`). Add an import here when a dataset is published;
// tests/integration/worker.test.ts fails if a published file is missing from this list.
import index from '../../study/results/published/index.json' with { type: 'json' };
import followup from '../../study/results/published/followup.json' with { type: 'json' };
import rail from '../../study/results/published/rail.json' with { type: 'json' };
import webster from '../../study/results/published/webster.json' with { type: 'json' };

export interface PublishedDataset {
  id: string;
  title: string;
  description: string;
  provenance: Record<string, unknown>;
  rows: unknown[];
}

export interface PublishedIndex {
  description: string;
  datasets: { id: string; title: string; file: string; rows: number; [k: string]: unknown }[];
}

export const INDEX: PublishedIndex = index;

export const DATASETS: Readonly<Record<string, PublishedDataset>> = Object.fromEntries(
  ([followup, rail, webster] as PublishedDataset[]).map((d) => [d.id, d]),
);
