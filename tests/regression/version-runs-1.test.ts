// Study runs of the versions later than 1.0.0 against their own captured baselines, shard 1 of 4.
import { describe } from 'vitest';
import { VERSIONS, versionCases } from './support/version-cases.ts';

for (const v of VERSIONS)
  describe(`version ${v}: study runs match its baseline (shard 1/4)`, () => versionCases(v, 'runs.json', 0, 4));
