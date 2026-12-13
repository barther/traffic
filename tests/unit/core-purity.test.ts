// The simulation core is deterministic and platform-free: no wall clock, no unseeded randomness, no DOM, no
// rendering, no eval. (ESLint enforces the globals; this test also covers Math.random and Date.)
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../support/legacy.ts';

const FORBIDDEN = [
  /Math\.random\s*\(/,
  /Date\.now\s*\(/,
  /new Date\s*\(/,
  /performance\.now/,
  /\beval\s*\(/,
  /new Function\s*\(/,
  /from ['"]three/,
  /\bdocument\./,
  /\bwindow\./,
];

describe('simulation core purity', () => {
  for (const dir of ['src/simulation', 'src/signals']) {
    for (const f of readdirSync(resolve(ROOT, dir)).filter((x) => x.endsWith('.ts'))) {
      it(`${dir}/${f}`, () => {
        const code = readFileSync(resolve(ROOT, dir, f), 'utf8')
          .replace(/\/\/.*$/gm, '')
          .replace(/\/\*[\s\S]*?\*\//g, '');
        for (const re of FORBIDDEN) expect(code, `${f} uses ${re}`).not.toMatch(re);
      });
    }
  }
});
