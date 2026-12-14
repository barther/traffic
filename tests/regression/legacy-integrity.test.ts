// The preserved legacy artifacts are unchanged, and the frozen reference engine is still the page's exact core.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFrozen, sliceCore } from '../../scripts/legacy/freeze-legacy-core.mjs';
import { LEGACY_CORE_SHA256 } from '../../src/simulation/version.ts';
import { legacyCore, ROOT } from '../support/legacy.ts';

const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

describe('legacy artifacts', () => {
  const lines = readFileSync(resolve(ROOT, 'legacy/CHECKSUMS.sha256'), 'utf8')
    .split('\n')
    .filter((l) => l.trim());
  it('lists every preserved artifact', () => expect(lines.length).toBeGreaterThanOrEqual(6));
  for (const line of lines) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/.exec(line);
    if (!m) throw new Error(`Bad checksum line: ${line}`);
    const [, want, file] = m;
    it(`${file} matches legacy/CHECKSUMS.sha256`, () => {
      const p = file.startsWith('legacy/') ? resolve(ROOT, file) : resolve(ROOT, 'legacy', file);
      expect(sha(readFileSync(p))).toBe(want);
    });
  }
});

describe('frozen legacy engine', () => {
  const page = readFileSync(resolve(ROOT, 'legacy/sweetwater-signal-demo.html'), 'utf8');
  it('is byte for byte the core of the original page', () => {
    expect(readFileSync(resolve(ROOT, 'legacy/engine/legacy-core.cjs'), 'utf8')).toBe(buildFrozen(page));
  });
  it('has the core hash the migrated engine declares it reproduces', () => {
    expect(sha(sliceCore(page))).toBe(LEGACY_CORE_SHA256);
    expect(legacyCore.CORE_SHA256).toBe(LEGACY_CORE_SHA256);
  });
});
