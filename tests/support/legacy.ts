// Access to the frozen legacy engine (legacy/engine/legacy-core.cjs) and the legacy study script for differential
// tests. Test-only: the application never loads either.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = any;

/** The verbatim legacy core: { createSim, runMatrix, runOne, TESTS, testApplies, CORE_SHA256 }. */
export const legacyCore: Loose = require(resolve(ROOT, 'legacy/engine/legacy-core.cjs'));
/** The legacy study script's module exports (its CLI does not run when it is required). */
export const legacyStudy: Loose = require(resolve(ROOT, 'legacy/sweetwater-study.js'));

export function baseline<T = Loose>(name: string): T {
  return JSON.parse(readFileSync(resolve(ROOT, 'tests/regression/baselines/legacy', name), 'utf8')) as T;
}

/** Paths at which two JSON values differ (first `limit`), for readable failure messages. */
export function jsonDiff(a: unknown, b: unknown, path = '', out: string[] = [], limit = 8): string[] {
  if (out.length >= limit || Object.is(a, b)) return out;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    out.push(`${path || '(root)'}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
    return out;
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    jsonDiff((a as Loose)[k], (b as Loose)[k], path ? `${path}.${k}` : k, out, limit);
  return out;
}

/** Exact equality at full precision, key order included (JSON text), with the first differences on failure. */
export function identical(actual: unknown, expected: unknown): { ok: boolean; diff: string[] } {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  return { ok, diff: ok ? [] : jsonDiff(actual, expected) };
}
