// Row-by-row comparison of two result sets (a new batch against the archive, or two batches against each other).
// Rows are matched on their identifying fields, not their position, because batches may list rows in any order.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

type Row = Record<string, unknown>;

/**
 * Identifying fields of a row: a replicated set, a rail scenario row or a Webster row. elBay, ntor, trainEvery and
 * events appear only in rows of sets that set them; rows without them (the archive's included) get empty parts.
 */
export function rowKey(r: Row): string {
  if ('scenario' in r) return ['rail', r.scenario, r.stage, r.profile, r.plan, r.reps].join('|');
  if ('Y' in r) return ['webster', r.profile, r.split].join('|');
  return [
    'set',
    r.tag ?? '',
    r.wlBay ?? '',
    r.trackShift ?? '',
    r.elBay ?? '',
    r.ntor ?? '',
    r.trainEvery ?? '',
    r.events ?? '',
    r.stage,
    r.profile,
    r.load,
    r.plan,
    r.reps,
    r.dur,
  ].join('|');
}

const RESULT_SETS =
  'a result directory (with results.json), a JSON array of rows, a JSON-lines file of rows or a published dataset ({"rows": [...]})';

/**
 * Reads rows from a result directory (results.json), a JSON array file, a JSON-lines file or a published dataset
 * (study/results/published/<id>.json, whose rows are under `rows`). Anything else is refused with an error naming the
 * accepted forms, rather than failing later on a value that is not a list of rows.
 */
export function readRows(path: string): Row[] {
  let p = resolve(path);
  if (existsSync(p) && statSync(p).isDirectory()) {
    p = resolve(p, 'results.json');
    if (!existsSync(p)) throw new Error(`${path} is a directory without results.json (an incomplete batch?)`);
  }
  const text = readFileSync(p, 'utf8');
  const notResultSet = (why: string): Error =>
    new Error(`${path} is not a result set (${why}); expected ${RESULT_SETS}`);
  let parsed: unknown;
  try {
    parsed = p.endsWith('.jsonl')
      ? text
          .split('\n')
          .filter((l) => l.trim())
          .map((l) => JSON.parse(l) as unknown)
      : JSON.parse(text);
  } catch (e) {
    throw notResultSet(`not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  const rows =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray((parsed as { rows?: unknown }).rows)
      ? (parsed as { rows: unknown[] }).rows
      : parsed;
  if (!Array.isArray(rows)) throw notResultSet('neither a list of rows nor an object with a rows list');
  const bad = rows.findIndex((r) => !r || typeof r !== 'object' || Array.isArray(r));
  if (bad >= 0) throw notResultSet(`row ${bad + 1} is not an object`);
  return rows as Row[];
}

export interface FieldDiff {
  path: string;
  a: unknown;
  b: unknown;
}

/**
 * The differences between two values, field by field. A field present on one side and absent on the other gives a
 * difference with `undefined` on the side that lacks it (the callers treat a field only in the newer result as added).
 * A list is not an object of fields: two lists of different lengths differ in `<path>.length`, and their elements are
 * compared up to the shorter length, so an extra element (another train, another episode) is never taken for an
 * added field. A list against anything else differs as a whole.
 */
export function diffFields(a: unknown, b: unknown, path = '', out: FieldDiff[] = []): FieldDiff[] {
  if (Object.is(a, b)) return out;
  if (
    a === null ||
    b === null ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  ) {
    out.push({ path: path || '(row)', a, b });
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const at = (i: number | string): string => (path ? `${path}.${i}` : String(i));
    for (let i = 0; i < Math.min(a.length, b.length); i++) diffFields(a[i], b[i], at(i), out);
    if (a.length !== b.length) out.push({ path: at('length'), a: a.length, b: b.length });
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) diffFields((a as Row)[k], (b as Row)[k], path ? `${path}.${k}` : k, out);
  return out;
}

const mean = (v: unknown): number | null => {
  if (v && typeof v === 'object' && 'mean' in v) return (v as { mean: number | null }).mean;
  return typeof v === 'number' ? v : null;
};

export interface Comparison {
  a: string;
  b: string;
  rowsA: number;
  rowsB: number;
  matched: number;
  identical: number;
  /**
   * Matched rows that differ only in fields present in A and absent in B (fields added to the study output since B
   * was produced). A field present in B and missing from A is a difference, never an added field.
   */
  identicalExceptAddedFields: number;
  differing: { key: string; fields: FieldDiff[]; headline: Record<string, { a: number | null; b: number | null }> }[];
  onlyA: string[];
  onlyB: string[];
}

const HEADLINE = [
  'delayAll',
  'delayInt',
  'tripAll',
  'left',
  'lead',
  'longest',
  'zoneStops',
  'trackStops',
  'boxStops',
  'protBad',
];

/** Refuses a result set in which two rows share an identity: a comparison would silently keep only one of them. */
function checkUnique(rows: Row[], label: string): void {
  const seen = new Set<string>();
  for (const r of rows) {
    const k = rowKey(r);
    if (seen.has(k))
      throw new Error(
        `${label} has more than one row identified as ${k}; rows are matched on their identity, so the comparison would keep only one of them`,
      );
    seen.add(k);
  }
}

export function compareRows(a: Row[], b: Row[], labels: [string, string] = ['A', 'B'], maxFields = 20): Comparison {
  checkUnique(a, labels[0]);
  checkUnique(b, labels[1]);
  const mb = new Map(b.map((r) => [rowKey(r), r]));
  const ka = new Set(a.map(rowKey));
  const c: Comparison = {
    a: labels[0],
    b: labels[1],
    rowsA: a.length,
    rowsB: b.length,
    matched: 0,
    identical: 0,
    identicalExceptAddedFields: 0,
    differing: [],
    onlyA: [],
    onlyB: b.map(rowKey).filter((k) => !ka.has(k)),
  };
  for (const ra of a) {
    const k = rowKey(ra);
    const rb = mb.get(k);
    if (!rb) {
      c.onlyA.push(k);
      continue;
    }
    c.matched++;
    const d = diffFields(ra, rb);
    // Only a field that A has and B lacks is 'added'; one that A has lost (b defined, a undefined) is a difference.
    const real = d.filter((x) => !(x.a !== undefined && x.b === undefined));
    if (!d.length) c.identical++;
    else if (!real.length) c.identicalExceptAddedFields++;
    else {
      const headline: Record<string, { a: number | null; b: number | null }> = {};
      for (const h of HEADLINE) if (h in ra || h in rb) headline[h] = { a: mean(ra[h]), b: mean(rb[h]) };
      c.differing.push({ key: k, fields: real.slice(0, maxFields), headline });
    }
  }
  return c;
}

/**
 * Whether a comparison passes `compare --expect-identical`: no row only in A and every matched row exactly identical,
 * or, with `allowAddedFields`, identical except fields A has and B lacks. Rows only in B (a reference that covers
 * more) do not fail it.
 */
export function isIdentical(c: Comparison, allowAddedFields = false): boolean {
  return !c.differing.length && !c.onlyA.length && (allowAddedFields || !c.identicalExceptAddedFields);
}
