// The discrepancy tables (docs/findings/<version>-discrepancies.md) compare every published result with its corrected
// result. They are generated (scripts/findings/discrepancies.ts) and must be current; the comparison itself is checked
// here on small rows.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildTables,
  compareDataset,
  discrepancies,
  recoveryDiscrepancies,
  tablesFile,
} from '../../scripts/findings/discrepancies.ts';
import { CORRECTED_DIR } from '../../study/runner/publish.ts';

const versions = existsSync(CORRECTED_DIR) ? readdirSync(CORRECTED_DIR).sort() : [];
const train = (recovery: number | null, censored: null | 'next-train' | 'end' = null, atLeast?: number) => ({
  called: 0,
  cleared: 60,
  queueAtCall: 10,
  recovery,
  censored,
  ...(atLeast !== undefined ? { atLeast } : {}),
});
const rail = (extra: Record<string, unknown>) => ({
  scenario: 'two trains',
  stage: 4,
  profile: '2023PM',
  plan: 'P',
  reps: 1,
  delayAll: { mean: 50, ci: 1, n: 1 },
  ...extra,
});

describe('discrepancies', () => {
  it.each(versions)('docs/findings/%s-discrepancies.md is current (node scripts/findings/discrepancies.ts)', (v) => {
    expect(readFileSync(tablesFile(v), 'utf8')).toBe(buildTables(v, discrepancies(v)));
  });

  it('a train recovered as published, to the 0.1 s the corrected rows keep, is not a difference', () => {
    expect(
      recoveryDiscrepancies({ recovery: [[494.9999999995498]] }, { trains: [[train(495)]], episodes: [[]] }),
    ).toEqual({ trains: [], episodes: [] });
  });

  it('lists a reclassified, a bounded and a changed train, and every episode', () => {
    const r = recoveryDiscrepancies(
      { recovery: [[165, 300], [-1], [-1]] },
      {
        trains: [[train(null, 'next-train', 165), train(300)], [train(null, 'end', 760)], [train(380)]],
        episodes: [
          [{ trains: 2, called: 605, cleared: 1110, queueAtCall: 12, recovery: 680, duration: 1185, censored: null }],
          [],
          [],
        ],
      },
    );
    expect(r.trains).toEqual([
      'run 1, train 1: published 165 s; corrected interrupted by the next train after at least 165 s',
      'run 2, train 1: published not recovered by the end of the run; corrected not recovered when the run ended, at least 760 s',
      'run 3, train 1: published not recovered by the end of the run; corrected 380 s',
    ]);
    expect(r.episodes).toEqual([
      "run 1: 2 trains from 605 s: recovered 680 s after the last train's gates rose, 1185 s after the first call",
    ]);
  });

  it('separates changed results, recovery reporting, added fields and unmatched rows', () => {
    const d = compareDataset(
      'rail',
      [
        rail({ recovery: [[100]] }),
        rail({ scenario: 'reclassified', recovery: [[100]] }),
        rail({ scenario: 'changed', recovery: [[100]] }),
        rail({ scenario: 'gone', recovery: [[]] }),
      ],
      [
        rail({ trains: [[train(100)]], episodes: [[]], trackMargin: 0 }),
        rail({ scenario: 'reclassified', trains: [[train(null, 'next-train', 100)]], episodes: [[]], trackMargin: 2 }),
        rail({ scenario: 'changed', delayAll: { mean: 60, ci: 1, n: 1 }, trains: [[train(100)]], episodes: [[]] }),
        rail({ scenario: 'new', trains: [[]], episodes: [[]] }),
      ],
    );
    expect(d.identical).toBe(1);
    expect(d.recoveryOnly.map((r) => r.label)).toEqual(['reclassified, stage 4']);
    expect(d.changed.map((r) => [r.label, r.fields])).toEqual([
      ['changed, stage 4', [{ path: 'delayAll.mean', a: 50, b: 60 }]],
    ]);
    expect(d.added).toEqual([{ field: 'trackMargin', nonZero: [{ label: 'reclassified, stage 4', value: 2 }] }]);
    expect([d.onlyPublished, d.onlyCorrected]).toEqual([['gone, stage 4'], ['new, stage 4']]);
    const tables = buildTables('9.9.9', [d]);
    expect(tables).toContain('| rail | 4 | 1 | 1 | 1 | 1 | 1 |');
    expect(tables).toContain('| `delayAll.mean` | 50 | 60 | +10 (+20 %) |');
    expect(tables).toContain('New field `trackMargin`: not 0 in 1 rows (reclassified, stage 4: 2), 0 in the others.');
  });
});
