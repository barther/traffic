/**
 * Builds docs/assumptions/register.md from the provenance recorded in data/.
 *
 *   node scripts/docs/assumptions-register.ts          write the register
 *   node scripts/docs/assumptions-register.ts --check  exit 1 if the register is out of date
 *
 * The register is generated so that it cannot drift from the data: tests/unit/provenance.test.ts fails when it is
 * stale. It lists every value that carries a `basis`, and every data file's own description and sources.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const REGISTER = join(ROOT, 'docs/assumptions/register.md');
export const SOURCES_FILE = 'data/reference/sources.json';

export interface ProvenanceEntry {
  file: string;
  path: string;
  value: unknown;
  unit?: string;
  condition?: string;
  basis: string;
  confidence?: string;
  sources: string[];
  description?: string;
}

export interface DataFile {
  file: string;
  json: Record<string, unknown>;
}

export function dataFiles(): DataFile[] {
  const out: DataFile[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.json')) {
        // Always with forward slashes: the paths are matched against 'data/...' prefixes and shown in the register.
        out.push({
          file: relative(ROOT, p).split(sep).join('/'),
          json: JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>,
        });
      }
    }
  };
  walk(join(ROOT, 'data'));
  return out;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Keys that hold a position on a path, in metres (turn stop lines, where a turn joins or leaves a path). */
const POSITION_KEYS = ['stop', 'at'] as const;

/** What an object holds: its `value`, or else its numeric positions (`stop`, `at`); undefined if neither. */
export function heldValue(o: Record<string, unknown>): unknown {
  if ('value' in o) return o.value;
  const pos = POSITION_KEYS.filter((k) => typeof o[k] === 'number').map((k) => [k, o[k]]);
  return pos.length ? Object.fromEntries(pos) : undefined;
}

/** Calls fn for every object in a data file, with its dotted path ('' for the file itself). */
function walkObjects(json: unknown, fn: (o: Record<string, unknown>, path: string) => void): void {
  const visit = (o: unknown, path: string): void => {
    if (Array.isArray(o)) {
      o.forEach((x, i) => visit(x, `${path}[${i}]`));
      return;
    }
    if (!isObject(o)) return;
    fn(o, path);
    for (const [k, v] of Object.entries(o)) visit(v, path ? `${path}.${k}` : k);
  };
  visit(json, '');
}

export interface ValueHolder {
  file: string;
  path: string;
  basis?: string;
  sources: string[];
}

/**
 * Every object below the top level of a data file that holds a value: a `value` key, or a numeric position (`stop`,
 * `at`). Only files under the given directories (default: the engine's geometry, timing and traffic inputs).
 */
export function valueHolders(
  files: DataFile[] = dataFiles(),
  dirs: string[] = ['data/geometry/', 'data/timing/', 'data/traffic/'],
): ValueHolder[] {
  const out: ValueHolder[] = [];
  for (const { file, json } of files) {
    if (!dirs.some((d) => file.startsWith(d))) continue;
    walkObjects(json, (o, path) => {
      if (path === '' || heldValue(o) === undefined) return;
      out.push({
        file,
        path,
        basis: typeof o.basis === 'string' ? o.basis : undefined,
        sources: Array.isArray(o.sources) ? o.sources.map(String) : [],
      });
    });
  }
  return out;
}

/**
 * What an entry says about itself: its description, or else its $comment, its note or its method (the site files
 * record what a value is in `note`, and how it was obtained in `method`).
 */
function describe(o: Record<string, unknown>): string | undefined {
  for (const k of ['description', '$comment', 'note', 'method']) if (typeof o[k] === 'string') return o[k] as string;
  return undefined;
}

/** Every object in the data files (except the source registry) that states a basis. */
export function provenanceEntries(files: DataFile[] = dataFiles()): ProvenanceEntry[] {
  const out: ProvenanceEntry[] = [];
  for (const { file, json } of files) {
    if (file === SOURCES_FILE) continue;
    walkObjects(json, (o, path) => {
      if (!('basis' in o)) return;
      const fileLevel = path === '';
      out.push({
        file,
        path: fileLevel ? '(whole file)' : path,
        value: fileLevel ? undefined : heldValue(o),
        unit: typeof o.unit === 'string' ? o.unit : undefined,
        condition: typeof o.condition === 'string' ? o.condition : undefined,
        basis: String(o.basis),
        confidence: typeof o.confidence === 'string' ? o.confidence : undefined,
        sources: Array.isArray(o.sources) ? o.sources.map(String) : [],
        description: describe(o),
      });
    });
  }
  return out;
}

const cell = (s: unknown): string =>
  String(s ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();

function showValue(v: unknown): string {
  if (v === undefined) return '';
  const s = JSON.stringify(v);
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

export function buildRegister(files: DataFile[] = dataFiles()): string {
  const registry = files.find((f) => f.file === SOURCES_FILE)?.json as {
    sources: Record<string, { title: string; kind: string; used_for: string; verified: string }>;
    basis: Record<string, string>;
    condition: Record<string, string>;
  };
  const entries = provenanceEntries(files);
  const lines: string[] = [];
  lines.push('# Assumption register');
  lines.push('');
  lines.push('<!-- Generated by scripts/docs/assumptions-register.ts from data/. Do not edit by hand. -->');
  lines.push('');
  lines.push(
    'Every value in `data/` that records its own provenance, with the file-level provenance of each data file. ' +
      'A data file whose values record no provenance of their own (0 in the last column of the data files table) is ' +
      'covered only by its file-level provenance: its sources, and its basis where it states one (a "(whole file)" ' +
      'row). For turns and switch points the value shown is the position they hold (`stop`, `at`). The design-hour ' +
      'volumes record their provenance per profile beside the volumes (`profileProvenance`), so those rows show no ' +
      'value; the volumes are in the file under `profiles`. Nothing here has ' +
      'been surveyed or measured in the field: "measured" means read from a document or drawing. See ' +
      '[the assumptions overview](README.md) for how to read and change these values.',
  );
  lines.push('');
  lines.push('## Vocabulary');
  lines.push('');
  lines.push('| Basis | Meaning |');
  lines.push('| --- | --- |');
  for (const [k, v] of Object.entries(registry.basis)) lines.push(`| ${cell(k)} | ${cell(v)} |`);
  lines.push('');
  lines.push('| Condition | Meaning |');
  lines.push('| --- | --- |');
  for (const [k, v] of Object.entries(registry.condition)) lines.push(`| ${cell(k)} | ${cell(v)} |`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.basis, (counts.get(e.basis) ?? 0) + 1);
  lines.push('| Basis | Entries |');
  lines.push('| --- | ---: |');
  for (const b of Object.keys(registry.basis)) lines.push(`| ${b} | ${counts.get(b) ?? 0} |`);
  lines.push('');
  lines.push('## Data files');
  lines.push('');
  lines.push('| File | Id and version | Sources | Description | Values with own provenance |');
  lines.push('| --- | --- | --- | --- | ---: |');
  for (const { file, json } of files) {
    if (file === SOURCES_FILE) continue;
    const id = json.id ? `${String(json.id)}@${String(json.version ?? '-')}` : '-';
    const sources = Array.isArray(json.sources) ? json.sources.join(', ') : '';
    const desc =
      describe(json) ?? json.purpose ?? json.trackCountNote ?? json.effectiveResolution ?? json.pipeline ?? '';
    const own = entries.filter((e) => e.file === file && e.path !== '(whole file)').length;
    lines.push(`| \`${file}\` | ${cell(id)} | ${cell(sources)} | ${cell(desc)} | ${own} |`);
  }
  lines.push('');
  lines.push('## Values');
  for (const { file } of files) {
    const rows = entries.filter((e) => e.file === file);
    if (!rows.length) continue;
    lines.push('');
    lines.push(`### \`${file}\``);
    lines.push('');
    lines.push('| Path | Value | Unit | Condition | Basis | Confidence | Sources | Description |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const e of rows) {
      lines.push(
        `| ${cell(e.path)} | ${cell(showValue(e.value))} | ${cell(e.unit)} | ${cell(e.condition)} | ${cell(e.basis)} | ` +
          `${cell(e.confidence)} | ${cell(e.sources.join(', '))} | ${cell(e.description)} |`,
      );
    }
  }
  lines.push('');
  lines.push('## Sources');
  lines.push('');
  lines.push('| Id | Kind | Title | Used for | Verification |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const [id, s] of Object.entries(registry.sources)) {
    lines.push(`| ${id} | ${cell(s.kind)} | ${cell(s.title)} | ${cell(s.used_for)} | ${cell(s.verified)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = buildRegister();
  if (process.argv.includes('--check')) {
    const current = readFileSync(REGISTER, 'utf8');
    if (current !== text) {
      console.error(`${relative(ROOT, REGISTER)} is out of date: run node scripts/docs/assumptions-register.ts`);
      process.exit(1);
    }
    console.log(`${relative(ROOT, REGISTER)} is up to date`);
  } else {
    writeFileSync(REGISTER, text);
    console.log(`wrote ${relative(ROOT, REGISTER)}`);
  }
}
