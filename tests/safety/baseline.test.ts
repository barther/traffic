// Engineering acceptance on the published baseline (study/results/published/baseline.json: the December 2026 main
// comparison, five one-hour runs per design hour, re-run on the migrated engine). Criteria are stated plainly and
// apply to every row; known failures are `it.fails` with their known issue. A criterion is never relaxed to make a
// failing arrangement pass. See docs/engineering/known-issues.md.
import { describe, expect, it } from 'vitest';
import { published } from '../support/published.ts';
import type { Loose } from '../support/legacy.ts';

const LEAD_VEHICLE_LIMIT_S = 90;
const rows = (): Loose[] => published('baseline').rows;
const unified = (variant: string): Loose[] => rows().filter((r) => r.stage === 4 && r.variant === variant);
const label = (r: Loose): string => `${r.profile} stage ${r.stage} ${r.variant ?? ''} ${r.plan}`.replace(/\s+/g, ' ');

/** Rows where a vehicle stopped in the zone, on the tracks or in the intersection, or an arrow met a conflict. */
function zoneViolations(rs: Loose[]): string[] {
  return rs
    .filter((r) => r.zoneStops || r.trackStops || r.boxStops || r.protBad || r.conflicts || r.halts)
    .map(
      (r) =>
        `${label(r)}: zone ${r.zoneStops}, tracks ${r.trackStops}, intersection ${r.boxStops}, ` +
        `arrow conflicts ${r.protBad}, conflicts ${r.conflicts}, halts ${r.halts}`,
    );
}

const leadViolations = (rs: Loose[]): string[] =>
  rs.filter((r) => !(r.lead <= LEAD_VEHICLE_LIMIT_S)).map((r) => `${label(r)}: ${r.lead} s`);

describe('baseline: the data the criteria are applied to', () => {
  it('has the existing signal, the detection pilot and the three unified arrangements', () => {
    const count = (f: (r: Loose) => boolean): number => rows().filter(f).length;
    expect({
      existing: count((r) => r.stage === 1),
      pilot: count((r) => r.stage === 3),
      P: unified('P').length,
      S: unified('S').length,
      C: unified('C').length,
    }).toEqual({ existing: 4, pilot: 10, P: 10, S: 10, C: 4 });
    for (const r of rows()) expect(r.reps, label(r)).toBe(5);
  });
});

describe('unified signal: track clearance zone', () => {
  it('southbound lefts prohibited (P): no vehicle stops in the zone, on the tracks or in the intersection, in any hour', () =>
    expect(zoneViolations(unified('P'))).toEqual([]));

  it('Sweetwater split (S): no vehicle stops in the zone, on the tracks or in the intersection, in any hour', () =>
    expect(zoneViolations(unified('S'))).toEqual([]));

  it.fails('as proposed (C): no vehicle stops in the zone, on the tracks or in the intersection (KI-21)', () =>
    expect(zoneViolations(unified('C'))).toEqual([]),
  );
});

describe(`lead-vehicle criterion: no first vehicle in line waits more than ${LEAD_VEHICLE_LIMIT_S} s`, () => {
  for (const v of ['P', 'S', 'C'])
    it.fails(`unified signal, arrangement ${v}, every hour (KI-10)`, () =>
      expect(leadViolations(unified(v))).toEqual([]),
    );

  it.fails('existing signal and detection pilot, every hour (KI-10)', () =>
    expect(leadViolations(rows().filter((r) => r.stage !== 4))).toEqual([]),
  );
});
