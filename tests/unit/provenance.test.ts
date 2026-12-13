import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REGISTER,
  SOURCES_FILE,
  buildRegister,
  dataFiles,
  provenanceEntries,
} from '../../scripts/docs/assumptions-register.ts';

const files = dataFiles();
const registry = files.find((f) => f.file === SOURCES_FILE)!.json as {
  sources: Record<string, unknown>;
  basis: Record<string, string>;
  condition: Record<string, string>;
};
const entries = provenanceEntries(files);

describe('source provenance of data/', () => {
  it('finds the recorded provenance', () => expect(entries.length).toBeGreaterThan(50));

  it('every basis is a term of the registry vocabulary', () => {
    const bad = entries.filter((e) => !(e.basis in registry.basis)).map((e) => `${e.file} ${e.path}: ${e.basis}`);
    expect(bad).toEqual([]);
  });

  it('every condition is a term of the registry vocabulary', () => {
    const bad = entries
      .filter((e) => e.condition !== undefined && !(e.condition in registry.condition))
      .map((e) => `${e.file} ${e.path}: ${e.condition}`);
    expect(bad).toEqual([]);
  });

  it('every cited source is in the registry', () => {
    const cited = new Set<string>();
    for (const e of entries) e.sources.forEach((s) => cited.add(s));
    for (const { file, json } of files) {
      if (file !== SOURCES_FILE && Array.isArray(json.sources)) json.sources.forEach((s) => cited.add(String(s)));
    }
    expect([...cited].filter((s) => !(s in registry.sources))).toEqual([]);
  });

  it('every data file states where it comes from', () => {
    const missing = files
      .filter(({ file }) => file !== SOURCES_FILE)
      .filter(({ file, json }) => {
        const hasOwnSources = Array.isArray(json.sources) && json.sources.length > 0;
        const allValuesSourced = entries.some((e) => e.file === file);
        return !hasOwnSources && !allValuesSourced;
      })
      .map((f) => f.file);
    expect(missing).toEqual([]);
  });

  it('nothing claims to be a field measurement', () => {
    // "measured" in this repository means read from a document or drawing; the registry says so.
    expect(registry.basis.measured).toMatch(/document or drawing/);
  });

  it('docs/assumptions/register.md is current (node scripts/docs/assumptions-register.ts)', () => {
    expect(readFileSync(REGISTER, 'utf8')).toBe(buildRegister(files));
  });
});
