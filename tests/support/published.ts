// Published study results (study/results/published/) for acceptance and validation tests. They were produced by the
// migrated engine; the version guard makes the tests fail, rather than pass on stale numbers, if the engine changes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect } from 'vitest';
import { SIMULATION_VERSION } from '../../src/simulation/version.ts';
import { ROOT, type Loose } from './legacy.ts';

export function published(id: string): { rows: Loose[]; provenance: Loose } {
  const d = JSON.parse(readFileSync(resolve(ROOT, 'study/results/published', `${id}.json`), 'utf8'));
  expect(
    d.provenance.simulationVersion,
    `${id} was produced by another simulation version: re-run and republish it`,
  ).toBe(SIMULATION_VERSION);
  return d;
}
