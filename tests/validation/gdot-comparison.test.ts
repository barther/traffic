// The existing signal in the model against the GDOT concept report's no-build capacity table (KI-09).
//
// Two different questions, kept apart:
//  1. Reproduction (must pass): the published baseline, produced by the migrated engine, gives the model column of
//     the findings report's comparison table. This is software parity with the reported figures.
//  2. Calibration (known failure): does the model agree with GDOT? The criterion is stated by this repository, not
//     by an agency: for every approach and hour in the table, the model's existing-condition delay falls in the same
//     level-of-service band as GDOT's. It fails; nothing was tuned to close the gap. It must not be loosened to pass.
import { describe, expect, it } from 'vitest';
import reference from '../../data/reference/gdot-no-build-delay.json' with { type: 'json' };
import { LOS_SIG, LOS_STOP } from '../../study/analysis/stats.ts';
import { published } from '../support/published.ts';
import type { Loose } from '../support/legacy.ts';

type Approach = 'EB' | 'WB' | 'NB' | 'SB' | 'delayInt' | 'Temple';
const APPROACHES: Approach[] = ['EB', 'WB', 'NB', 'SB', 'delayInt', 'Temple'];
const HOURS = Object.keys(reference.gdot) as (keyof typeof reference.gdot)[];

/** The comparison runs: existing signal with the detection pilot (stage 3), Webster maxima, every design hour. */
function existingRow(profile: string): Loose {
  const r = published('baseline').rows.find(
    (x: Loose) => x.stage === 3 && x.profile === profile && x.plan === 'webster',
  );
  if (!r) throw new Error(`no stage-3 Webster row for ${profile} in the published baseline`);
  return r;
}

const modelDelay = (r: Loose, a: Approach): number => (a === 'delayInt' ? r.delayInt.mean : r.delay[a].mean);
const los = (a: Approach, d: number): string => (a === 'Temple' ? LOS_STOP(d) : LOS_SIG(d));

describe('existing signal against the GDOT no-build table', () => {
  it('the reference covers the four GDOT hours and every approach', () => {
    expect(HOURS).toEqual(['2023AM', '2023PM', '2053AM', '2053PM']);
    for (const h of HOURS) expect(Object.keys(reference.gdot[h]).sort()).toEqual([...APPROACHES].sort());
  });

  for (const h of HOURS)
    it(`${h}: the published baseline reproduces the findings report's model column`, () => {
      const r = existingRow(h);
      const reported = reference.modelAsReported[h] as Record<Approach, number>;
      const got = Object.fromEntries(APPROACHES.map((a) => [a, Math.round(modelDelay(r, a))]));
      expect(got).toEqual(reported);
    });

  it.fails(
    'calibration: every approach and hour is in the same level-of-service band as GDOT (KI-09, calibration discrepancies)',
    () => {
      const mismatches: string[] = [];
      for (const h of HOURS) {
        const r = existingRow(h);
        for (const a of APPROACHES) {
          const [gdotDelay, gdotLos] = reference.gdot[h][a] as [number, string];
          const d = modelDelay(r, a);
          if (los(a, d) !== gdotLos)
            mismatches.push(`${h} ${a}: model ${d} s (${los(a, d)}), GDOT ${gdotDelay} s (${gdotLos})`);
        }
      }
      expect(mismatches).toEqual([]);
    },
  );
});
