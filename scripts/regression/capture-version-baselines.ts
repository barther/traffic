// Capture regression baselines of a behaviour version later than 1.0.0, deliberately, from the migrated engine.
//
// Version 1.0.0 is judged against the legacy engine (tests/regression/baselines/legacy/, captured from the frozen legacy
// core by scripts/legacy/capture-baselines.mjs). A later version has no legacy reference: its baselines are its own
// results, captured once when the version is released, so that any later change to what it computes is caught
// (tests/regression/version-baselines.test.ts). They cover the same cases as the legacy baselines: the 83 study runs,
// the 4 replicated sets and the whole scorecard (every test at every stage, and stage 2 at every recall setting).
//
//   node scripts/regression/capture-version-baselines.ts 2.0.0
//
// Writes tests/regression/baselines/<version>/{runs,sets,matrix,manifest}.json. Results are deterministic and no
// timestamp or commit is recorded, so a re-capture of an unchanged version is byte-identical. Re-capture only when the
// version's behaviour is meant to change, which it is not: a behaviour change is a new version.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runOne as runTest } from '../../src/simulation/matrix.ts';
import { TESTS } from '../../src/simulation/scorecard.ts';
import {
  behaviorOf,
  isSimulationVersion,
  LEGACY_SIMULATION_VERSION,
  type SimulationVersion,
} from '../../src/simulation/version.ts';
import { runOne, runSet } from '../../study/runner/run.ts';
import type { RunOptions } from '../../study/runner/types.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const version = process.argv[2];
if (!isSimulationVersion(version) || version === LEGACY_SIMULATION_VERSION) {
  console.error('usage: node scripts/regression/capture-version-baselines.ts <version later than 1.0.0>');
  process.exit(2);
}
const v: SimulationVersion = version;
const legacy = (name: string): unknown =>
  JSON.parse(readFileSync(resolve(ROOT, 'tests/regression/baselines/legacy', name), 'utf8'));
const out = resolve(ROOT, 'tests/regression/baselines', v);
mkdirSync(out, { recursive: true });
const write = (name: string, x: unknown): void => writeFileSync(resolve(out, name), JSON.stringify(x, null, 1) + '\n');

interface Case {
  id: string;
  options: RunOptions;
}
const cases = (name: string): Case[] => (legacy(name) as Case[]).map(({ id, options }) => ({ id, options }));
const at = (o: RunOptions): RunOptions => ({ ...structuredClone(o), simulation: v });

const runs = cases('runs.json').map((c, i, all) => {
  process.stderr.write(`\rruns ${i + 1}/${all.length}`);
  return { ...c, result: runOne(at(c.options)) };
});
process.stderr.write('\n');
write('runs.json', runs);
write(
  'sets.json',
  cases('sets.json').map((c) => ({ ...c, result: runSet(at(c.options)) })),
);

const { recall, stage2ByRecall } = legacy('matrix.json') as { recall: number; stage2ByRecall: Record<string, unknown> };
const column = (stage: number, r: number): Record<string, unknown> =>
  Object.fromEntries(TESTS.map((t) => [t.id, runTest(stage, t.id, r, v)]));
write('matrix.json', {
  recall,
  matrix: Object.fromEntries([1, 2, 3, 4].map((s) => [s, column(s, recall)])),
  stage2ByRecall: Object.fromEntries(Object.keys(stage2ByRecall).map((r) => [r, column(2, +r)])),
});
write('manifest.json', {
  capturedWith: 'scripts/regression/capture-version-baselines.ts',
  engine: 'migrated TypeScript engine (src/simulation)',
  simulationVersion: v,
  corrections: behaviorOf(v).corrections,
  cases: 'the runs, sets and scorecard of tests/regression/baselines/legacy, on this version',
  note: 'Results are deterministic; no timestamp or commit is recorded, so a re-capture of an unchanged version is byte-identical.',
});
console.error(`wrote ${out.replace(ROOT + '/', '')}`);
