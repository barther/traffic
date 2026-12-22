// Records the short runs that guard the frozen 3.1.x versions (tests/regression/support/frozen-cases.ts).
//
//   node scripts/regression/capture-frozen-versions.ts
//
// Writes tests/regression/frozen/path-a.json. Results are deterministic, so a re-capture is byte-identical. Record
// again only when a version is frozen and its cases are added: a frozen version's own results do not change.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runOne } from '../../study/runner/run.ts';
import { frozenCases } from '../../tests/regression/support/frozen-cases.ts';

const out = resolve(import.meta.dirname, '../../tests/regression/frozen/path-a.json');
const cases = frozenCases();
const rows = cases.map((c, i) => {
  process.stderr.write(`\r${i + 1}/${cases.length} ${c.id}   `);
  return { ...c, result: runOne(structuredClone(c.options)) };
});
process.stderr.write('\n');
writeFileSync(out, JSON.stringify(rows, null, 1) + '\n');
