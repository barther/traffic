// Study runs of the versions later than 1.0.0 against their own captured baselines, shard 2 of 4.
import { describe } from 'vitest';
import { VERSIONS, versionCases } from './support/version-cases.ts';

for (const v of VERSIONS)
  describe(`version ${v}: study runs match its baseline (shard 2/4)`, () => versionCases(v, 'runs.json', 1, 4));
