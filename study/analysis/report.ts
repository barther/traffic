// Plain-text tables of study rows for the terminal (the JSON and CSV files are the record).
import { LOS_SIG } from './stats.ts';

type Row = Record<string, unknown>;
const m = (v: unknown): string => {
  if (v && typeof v === 'object' && 'mean' in v) {
    const s = v as { mean: number | null; ci: number | null };
    return s.mean == null ? '-' : s.ci == null ? `${s.mean}` : `${s.mean} ±${s.ci}`;
  }
  return v == null ? '-' : String(v);
};
const pad = (s: string, n: number): string => (s.length >= n ? s : s + ' '.repeat(n - s.length));

export function table(rows: Row[]): string {
  if (!rows.length) return '(no rows)';
  if ('Y' in rows[0]) {
    const head = ['profile', 'split', 'Y', 'C0', 'C', 'greens'];
    return [
      head.join('\t'),
      ...rows.map((r) => [r.profile, r.split, r.Y, r.C0 ?? '-', r.C, JSON.stringify(r.greens)].join('\t')),
    ].join('\n');
  }
  const rail = 'scenario' in rows[0];
  const cols = rail
    ? [
        'scenario',
        'stage',
        'plan',
        'reps',
        'delayAll',
        'left',
        'lead',
        'zoneStops',
        'trackStops',
        'boxStops',
        'halts',
        'conflicts',
        'recovery',
      ]
    : [
        'tag',
        'stage',
        'profile',
        'load',
        'plan',
        'reps',
        'delayAll',
        'LOS',
        'tripAll',
        'left',
        'lead',
        'zoneStops',
        'trackStops',
        'boxStops',
        'protBad',
        'halts',
      ];
  const cells = rows.map((r) =>
    cols.map((c) => {
      if (c === 'LOS') {
        const d = (r.delayAll as { mean: number | null } | undefined)?.mean;
        return d == null ? '-' : LOS_SIG(d);
      }
      if (c === 'recovery') return JSON.stringify(r.recovery);
      return m(r[c]);
    }),
  );
  const w = cols.map((c, i) => Math.max(c.length, ...cells.map((x) => x[i].length)));
  return [
    cols.map((c, i) => pad(c, w[i])).join('  '),
    ...cells.map((x) => x.map((v, i) => pad(v, w[i])).join('  ')),
  ].join('\n');
}
