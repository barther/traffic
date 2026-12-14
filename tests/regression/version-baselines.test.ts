// Versions later than 1.0.0 against their own captured baselines: the manifests, the replicated sets and the
// scorecard (the study runs are in version-runs-*.test.ts). See support/version-cases.ts.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { behaviorOf, isSimulationVersion } from '../../src/simulation/version.ts';
import { BASELINES, readBaseline, VERSIONS, versionCases, versionScorecard } from './support/version-cases.ts';

it('every baseline directory but legacy is a known version later than 1.0.0, with its corrections recorded', () => {
  expect(VERSIONS).toContain('2.0.0');
  for (const v of VERSIONS) {
    expect(isSimulationVersion(v), v).toBe(true);
    expect(v).not.toBe('1.0.0');
    expect(readBaseline(v, 'manifest.json')).toMatchObject({
      simulationVersion: v,
      corrections: [...behaviorOf(v).corrections],
    });
    for (const f of ['runs.json', 'sets.json', 'matrix.json'])
      expect(existsSync(resolve(BASELINES, v, f)), `${v}/${f}`).toBe(true);
  }
});

for (const v of VERSIONS)
  describe(`version ${v} reproduces its captured baselines`, () => {
    versionCases(v, 'sets.json');
    versionScorecard(v);
  });
