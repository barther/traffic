// Study datasets for acceptance and validation tests. The results published under version 1.0.0 are in
// study/results/published/ (served by the site); the studies re-run on a later version are its corrected result set,
// study/results/corrected/<version>/. A test names the version of the data it judges, and the guard makes it fail,
// rather than judge other numbers, if the dataset there was produced by another version.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect } from 'vitest';
import {
  LEGACY_SIMULATION_VERSION,
  SIMULATION_VERSIONS,
  type SimulationVersion,
} from '../../src/simulation/version.ts';
import { ROOT, type Loose } from './legacy.ts';

/** Where the datasets of a version are, relative to the repository root. */
export function datasetDir(version: SimulationVersion): string {
  return version === LEGACY_SIMULATION_VERSION ? 'study/results/published' : `study/results/corrected/${version}`;
}

/** The versions that have dataset `id` in the repository, oldest first. */
export function datasetVersions(id: string): SimulationVersion[] {
  return (Object.keys(SIMULATION_VERSIONS) as SimulationVersion[]).filter((v) =>
    existsSync(resolve(ROOT, datasetDir(v), `${id}.json`)),
  );
}

/** Dataset `id` of `version`; fails unless it was produced by that version. */
export function published(id: string, version: SimulationVersion): { rows: Loose[]; provenance: Loose } {
  const d = JSON.parse(readFileSync(resolve(ROOT, datasetDir(version), `${id}.json`), 'utf8'));
  expect(
    d.provenance.simulationVersion,
    `${datasetDir(version)}/${id}.json was produced by another simulation version`,
  ).toBe(version);
  return d;
}

/**
 * Trains that had not recovered when a run ended, per run: the legacy list's -1 entries (1.0.0), or the trains
 * censored by the end of the run (versions that correct KI-31).
 */
export function unrecovered(row: Loose): number[] {
  if (row.trains) return row.trains.map((ts: Loose[]) => ts.filter((t) => t.censored === 'end').length);
  return row.recovery.map((rs: number[]) => rs.filter((x) => x < 0).length);
}
