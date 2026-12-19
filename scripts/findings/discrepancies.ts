/**
 * Builds docs/findings/<version>-discrepancies.md: every published result (study/results/published, simulation 1.0.0)
 * compared with the same result in a corrected result set (study/results/corrected/<version>), dataset by dataset, row
 * by row and field by field.
 *
 *   node scripts/findings/discrepancies.ts 2.0.0           write the tables
 *   node scripts/findings/discrepancies.ts 2.0.0 --check   exit 1 if they are out of date
 *
 * The tables are generated so that they cannot drift from the datasets: tests/unit/discrepancies.test.ts fails when
 * they are stale. What the differences mean is written up separately, in docs/findings/<version>-discrepancy-report.md.
 *
 * Rows are matched on their identity (rowKey in study/analysis/compare.ts). The recovery measurement changed form with
 * KI-31: the published rows have `recovery` (per run, each train's recovery in seconds, -1 when not recovered by the
 * end of the run), the corrected rows `trains` (each train's recovery, interrupted ones censored) and `episodes`
 * (successive trains whose recoveries overlapped). A train counts as unchanged when its corrected recovery was observed
 * and equals the published one to within the 0.1 s the corrected rows are rounded to; every other train, and every
 * episode, is listed.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { diffFields, readRows, rowKey, type FieldDiff } from '../../study/analysis/compare.ts';
import type { CongestionEpisode, TrainRecovery } from '../../study/runner/types.ts';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const PUBLISHED = join(ROOT, 'study/results/published');
export const correctedDir = (version: string): string => join(ROOT, 'study/results/corrected', version);
export const tablesFile = (version: string): string => join(ROOT, 'docs/findings', `${version}-discrepancies.md`);

type Row = Record<string, unknown>;

/** How one published row compares with its corrected row. */
export interface RowDiscrepancy {
  key: string;
  label: string;
  /** Fields other than the recovery measurement whose values differ. */
  fields: FieldDiff[];
  /** Fields the corrected row has and the published row lacks (measurements added by a correction). */
  added: FieldDiff[];
  /** Trains whose recovery is not the published value (reclassified, censored or changed). */
  trains: string[];
  /** Congestion episodes of the corrected row. */
  episodes: string[];
}

export interface DatasetDiscrepancy {
  id: string;
  title: string;
  rows: number;
  identical: number;
  /** Rows whose only differences are in the recovery measurement. */
  recoveryOnly: RowDiscrepancy[];
  /** Rows with any other difference. */
  changed: RowDiscrepancy[];
  /** Each field added by a correction: its value in every row, or the rows where it is not 0. */
  added: { field: string; nonZero: { label: string; value: unknown }[] }[];
  onlyPublished: string[];
  onlyCorrected: string[];
}

const RECOVERY_FIELDS = ['recovery', 'trains', 'episodes'];
const without = (r: Row, keys: string[]): Row =>
  Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));

/** A readable identity of a row: what the reader needs to find it in the published tables. */
export function rowLabel(r: Row): string {
  if ('scenario' in r) return `${String(r.scenario)}, stage ${String(r.stage)}`;
  if ('Y' in r) return `${String(r.profile)}, ${String(r.split)}`;
  const parts = [`stage ${String(r.stage)}`, String(r.profile), `plan ${String(r.plan)}`];
  if (r.load !== 1) parts.push(`load ${String(r.load)}`);
  for (const k of ['tag', 'variant', 'wlBay', 'trackShift', 'elBay', 'ntor', 'trainEvery', 'events'])
    if (r[k] !== null && r[k] !== undefined)
      parts.push(`${k} ${typeof r[k] === 'object' ? JSON.stringify(r[k]) : String(r[k])}`);
  return parts.join(', ');
}

const s = (x: number): string => `${x} s`;
function describeTrain(t: TrainRecovery | undefined): string {
  if (!t) return 'absent';
  if (t.censored === 'next-train') return `interrupted by the next train after at least ${s(t.atLeast ?? 0)}`;
  if (t.censored === 'end') return `not recovered when the run ended, at least ${s(t.atLeast ?? 0)}`;
  return t.recovery === null ? 'not observed' : s(t.recovery);
}
function describePublished(v: number | undefined): string {
  if (v === undefined) return 'absent';
  return v === -1 ? 'not recovered by the end of the run' : s(Math.round(v * 10) / 10);
}
function describeEpisode(e: CongestionEpisode): string {
  const span =
    e.censored === 'end'
      ? `not recovered when the run ended, at least ${s(e.atLeast ?? 0)} after the first call`
      : `recovered ${s(e.recovery ?? 0)} after the last train's gates rose, ${s(e.duration ?? 0)} after the first call`;
  return `${e.trains} trains from ${s(e.called)}: ${span}`;
}

/** The recovery measurement of a published row against a corrected row: trains that differ, and episodes. */
export function recoveryDiscrepancies(a: Row, b: Row): { trains: string[]; episodes: string[] } {
  const published = (a.recovery ?? []) as number[][];
  const trains = (b.trains ?? []) as TrainRecovery[][];
  const episodes = (b.episodes ?? []) as CongestionEpisode[][];
  const out = { trains: [] as string[], episodes: [] as string[] };
  const runs = Math.max(published.length, trains.length);
  for (let i = 0; i < runs; i++) {
    const p = published[i] ?? [];
    const c = trains[i] ?? [];
    for (let j = 0; j < Math.max(p.length, c.length); j++) {
      const t = c[j];
      const same =
        t &&
        t.censored === null &&
        t.recovery !== null &&
        p[j] !== undefined &&
        p[j] !== -1 &&
        Math.abs(t.recovery - p[j]) < 0.05;
      if (!same)
        out.trains.push(
          `run ${i + 1}, train ${j + 1}: published ${describePublished(p[j])}; corrected ${describeTrain(t)}`,
        );
    }
    for (const e of episodes[i] ?? []) out.episodes.push(`run ${i + 1}: ${describeEpisode(e)}`);
  }
  return out;
}

export function compareDataset(id: string, published: Row[], corrected: Row[], title = id): DatasetDiscrepancy {
  const byKey = new Map(corrected.map((r) => [rowKey(r), r]));
  const publishedKeys = new Set(published.map(rowKey));
  const d: DatasetDiscrepancy = {
    id,
    title,
    rows: published.length,
    identical: 0,
    recoveryOnly: [],
    changed: [],
    onlyPublished: [],
    onlyCorrected: corrected.filter((r) => !publishedKeys.has(rowKey(r))).map(rowLabel),
    added: [],
  };
  const addedFields = new Map<string, { label: string; value: unknown }[]>();
  for (const a of published) {
    const key = rowKey(a);
    const b = byKey.get(key);
    if (!b) {
      d.onlyPublished.push(rowLabel(a));
      continue;
    }
    const all = diffFields(without(a, RECOVERY_FIELDS), without(b, RECOVERY_FIELDS));
    const fields = all.filter((f) => f.a !== undefined);
    const added = all.filter((f) => f.a === undefined);
    for (const f of added) {
      const list = addedFields.get(f.path) ?? [];
      if (f.b !== 0) list.push({ label: rowLabel(a), value: f.b });
      addedFields.set(f.path, list);
    }
    const rec = 'recovery' in a || 'trains' in b ? recoveryDiscrepancies(a, b) : { trains: [], episodes: [] };
    const row: RowDiscrepancy = { key, label: rowLabel(a), fields, added, ...rec };
    if (fields.length) d.changed.push(row);
    else if (rec.trains.length || rec.episodes.length) d.recoveryOnly.push(row);
    else d.identical++;
  }
  d.added = [...addedFields].map(([field, nonZero]) => ({ field, nonZero }));
  return d;
}

const cell = (v: unknown): string => (v === undefined ? '(absent)' : JSON.stringify(v)).replace(/\|/g, '\\|');
function change(a: unknown, b: unknown): string {
  if (typeof a !== 'number' || typeof b !== 'number') return '';
  const d = Math.round((b - a) * 1000) / 1000;
  const pct = a !== 0 ? ` (${d > 0 ? '+' : ''}${Math.round((d / Math.abs(a)) * 1000) / 10} %)` : '';
  return `${d > 0 ? '+' : ''}${d}${pct}`;
}

function rowSection(r: RowDiscrepancy): string[] {
  const out = [`#### ${r.label}`, ''];
  if (r.fields.length) {
    out.push('| Field | Published | Corrected | Change |', '| --- | --- | --- | --- |');
    for (const f of r.fields) out.push(`| \`${f.path}\` | ${cell(f.a)} | ${cell(f.b)} | ${change(f.a, f.b)} |`);
    out.push('');
  }
  if (r.trains.length) out.push('Train recoveries:', '', ...r.trains.map((t) => `- ${t}`), '');
  if (r.episodes.length)
    out.push('Congestion episodes (successive trains):', '', ...r.episodes.map((e) => `- ${e}`), '');
  return out;
}

/** The tables, as markdown. */
export function buildTables(version: string, datasets: DatasetDiscrepancy[]): string {
  if (datasets.length && datasets.every((d) => d.rows === 0 && d.onlyCorrected.length)) {
    return [
      `# Simulation ${version} · New study cases`,
      '',
      `Generated by \`node scripts/findings/discrepancies.ts ${version}\` from \`study/results/corrected/${version}/\`.`,
      'These simulated cases have no matching study in the 1.0.0 archive. Compare layouts within this version.',
      '',
      ...datasets.flatMap((d) => [`## ${d.title}`, '', ...d.onlyCorrected.map((label) => '- ' + label), '']),
    ].join('\n');
  }
  const out = [
    `# Simulation ${version}: every published result against its corrected result`,
    '',
    `Generated by \`node scripts/findings/discrepancies.ts ${version}\` from \`study/results/published/\` (simulation`,
    `1.0.0) and \`study/results/corrected/${version}/\`; do not edit by hand. What the differences mean is in`,
    `[${version}-discrepancy-report.md](${version}-discrepancy-report.md). These are simulated results from a model, not field`,
    'measurements.',
    '',
    'A row is identical when every field matches exactly and every train recovered as published. The recovery',
    'measurement changed form (KI-31): the published `recovery` lists are replaced by `trains` and `episodes`; a train is',
    'listed below only when its corrected recovery differs from the published one, and every congestion episode is',
    'listed. A field the corrected rows have and the published rows lack is a measurement a correction added; it is',
    'listed once per dataset, with the rows where it is not 0, and does not by itself make a row differ.',
    '',
    '| Dataset | Rows | Identical | Recovery reporting only | Other results changed | Only published | Only corrected |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...datasets.map(
      (d) =>
        `| ${d.id} | ${d.rows} | ${d.identical} | ${d.recoveryOnly.length} | ${d.changed.length} | ${d.onlyPublished.length} | ${d.onlyCorrected.length} |`,
    ),
    '',
  ];
  for (const d of datasets) {
    out.push(`## ${d.id}`, '', `${d.title}.`, '');
    for (const a of d.added)
      out.push(
        a.nonZero.length
          ? `New field \`${a.field}\`: not 0 in ${a.nonZero.length} rows (${a.nonZero.map((n) => `${n.label}: ${cell(n.value)}`).join('; ')}), 0 in the others.`
          : `New field \`${a.field}\`: 0 in every row.`,
        '',
      );
    if (!d.changed.length && !d.recoveryOnly.length && !d.onlyPublished.length && !d.onlyCorrected.length) {
      out.push(`All ${d.rows} rows are identical.`, '');
      continue;
    }
    if (d.changed.length)
      out.push(`### Results changed (${d.changed.length} rows)`, '', ...d.changed.flatMap(rowSection));
    if (d.recoveryOnly.length)
      out.push(
        `### Recovery reporting only (${d.recoveryOnly.length} rows)`,
        '',
        ...d.recoveryOnly.flatMap(rowSection),
      );
    if (d.onlyPublished.length)
      out.push('### Only in the published dataset', '', ...d.onlyPublished.map((l) => `- ${l}`), '');
    if (d.onlyCorrected.length)
      out.push('### Only in the corrected dataset', '', ...d.onlyCorrected.map((l) => `- ${l}`), '');
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

/** Every dataset of the corrected set against the published dataset of the same id. */
export function discrepancies(version: string): DatasetDiscrepancy[] {
  const index = JSON.parse(readFileSync(join(correctedDir(version), 'index.json'), 'utf8')) as {
    datasets: { id: string; title: string }[];
  };
  return index.datasets.map(({ id, title }) => {
    const published = join(PUBLISHED, `${id}.json`);
    // Path A first appears on the reconstructed site. Keep the missing-file
    // guard for studies that are expected to match an archived dataset.
    if (id === 'path-a' && !existsSync(published))
      return compareDataset(id, [], readRows(join(correctedDir(version), `${id}.json`)), title);
    if (!existsSync(published)) throw new Error(`No published dataset ${id} to compare the corrected one with`);
    return compareDataset(id, readRows(published), readRows(join(correctedDir(version), `${id}.json`)), title);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = process.argv[2];
  if (!version || version.startsWith('-')) {
    console.error('usage: node scripts/findings/discrepancies.ts <version> [--check]');
    process.exit(2);
  }
  const text = buildTables(version, discrepancies(version));
  const file = tablesFile(version);
  if (process.argv.includes('--check')) {
    const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (current !== text) {
      console.error(`${file} is out of date: run node scripts/findings/discrepancies.ts ${version}`);
      process.exit(1);
    }
  } else {
    writeFileSync(file, text);
    console.error(`wrote ${file}`);
  }
}
