// Displayed indications are a pure function of the head states, identical to the legacy page's rendering mappings.
import { describe, expect, it } from 'vitest';
import { displayedIndications } from '../../src/signals/display.ts';
import { legacyDisplay } from '../regression/support/scenario-driver.mjs';
import type { SimState } from '../../src/simulation/types.ts';

const STATES = ['R', 'Y', 'G', 'F'] as const;

describe('displayedIndications', () => {
  it('matches the legacy mapping for every combination of head states, at every stage', () => {
    let n = 0;
    for (const stage of [1, 2, 3, 4])
      for (const M of STATES)
        for (const ML of STATES)
          for (const X of STATES)
            for (const NLA of STATES) {
              const h = (s: string) => ({ s, since: 0 });
              const heads = {
                M: h(M),
                ML: h(ML),
                XS: h(X),
                TS: h(X),
                XN: h(X === 'G' ? 'R' : 'G'),
                NLA: h(NLA),
                TL: h(M),
                TR: h(ML),
              };
              const S = { stage, heads } as unknown as SimState;
              const d = displayedIndications(S);
              expect(d).toMatchObject(legacyDisplay(S));
              // The faces over single lanes are the same faces when nothing is recorded as held (every version
              // but those that correct KI-40).
              expect([d.EBL, d.WBL, d.WBR]).toEqual([d.ML, d.ML, d.M]);
              expect([d.EBT, d.WBT]).toEqual([d.M, d.M]);
              expect(Object.keys(d).sort()).toEqual(
                [...Object.keys(legacyDisplay(S)), 'EBL', 'WBL', 'WBR', 'EBT', 'WBT'].sort(),
              );
              n++;
            }
    expect(n).toBe(4 * 4 ** 4);
  });

  it('shows the KI-01 flashing yellow arrow whenever US 78 is green and the left arrow is red', () => {
    const h = (s: string) => ({ s, since: 0 });
    const S = {
      stage: 4,
      heads: { M: h('G'), ML: h('R'), XS: h('R'), TS: h('R'), XN: h('R'), NLA: h('R'), TL: h('R'), TR: h('R') },
    } as unknown as SimState;
    expect(displayedIndications(S).ML).toBe('F');
  });
});
