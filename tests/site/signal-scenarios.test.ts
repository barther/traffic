// Acceptance: the two behavioural scenarios of the site (docs/engineering/site-reconstruction.md), on and off, under
// the same criteria as tests/site/signal-compliance.test.ts.
//
//   K.preemptPermissive  stages 1 to 3: during railroad preemption the turns from US 78 toward the crossing are not
//                        held by the engine but follow their faces. The face (a flashing yellow arrow for the
//                        eastbound left while a train occupies the crossing) is an indication reported by the
//                        requester; that drivers may turn on it is an assumed driver permission.
//   K.abreast            a right-turning vehicle narrow enough stands beside the single file in the flare of the
//                        southbound approach at US 78.
import { describe, expect, it } from 'vitest';
import { AFTER, overlapsOf, runs, unauthorizedOf } from './support/compliance.ts';

const LONG = 900_000;

describe(`simulation ${AFTER}, scenario K.preemptPermissive`, () => {
  for (const stage of [1, 2, 3])
    it(
      `stage ${stage}: on and off, no entry is unauthorized and the faces agree with what the engine allows`,
      () => {
        const on = runs(AFTER, { stage, profile: '2023PM', set: { preemptPermissive: true } }, [71]);
        expect(unauthorizedOf(on.list)).toEqual([]);
        expect(on.sum.inconsistencies).toEqual({});
        expect(overlapsOf(on.list)).toEqual([]);
        const off = runs(AFTER, { stage, profile: '2023PM' }, [71]);
        expect(unauthorizedOf(off.list)).toEqual([]);
        expect(off.sum.inconsistencies).toEqual({});
        // Off, no vehicle of those two turns crosses its stop line while a train is called. On, one may, on its face,
        // when there is a gap and room beyond; with the gates down there is no room (the northbound bar before the
        // track is 1.5 m past the intersection), so in most runs none does and they are counted as held instead.
        const during = (s: (typeof on.list)[number]): string[] =>
          Object.keys(s.duringPreemption).filter((k) => /^(EB:EL|WB:WR) /.test(k));
        expect(off.list.flatMap(during)).toEqual([]);
        for (const k of on.list.flatMap(during)) expect(k).toMatch(/ (permissive|green|committed|right-on-red)$/);
        console.info(
          `stage ${stage}, K.preemptPermissive: turns toward the crossing entered while a train was called: ` +
            `${on.list.flatMap(during).join(', ') || 'none'}; held for want of room ${on.list[0].counters.held} (off: ${off.list[0].counters.held})`,
        );
      },
      LONG,
    );

  it(
    'stage 4: the unified signal keeps its own lock, so the scenario changes nothing there',
    () => {
      const on = runs(AFTER, { stage: 4, profile: '2023PM', set: { preemptPermissive: true } }, [71]);
      const off = runs(AFTER, { stage: 4, profile: '2023PM' }, [71]);
      expect(on.sum.byClass).toEqual(off.sum.byClass);
      expect(on.list[0].counters).toEqual(off.list[0].counters);
    },
    LONG,
  );
});

describe(`simulation ${AFTER}, scenario K.abreast`, () => {
  for (const stage of [1, 4])
    it(
      `stage ${stage}: on, two files in the flare, the same criteria hold`,
      () => {
        const on = runs(AFTER, { stage, profile: '2023AM', set: { abreast: true } }, [71, 72]);
        expect(unauthorizedOf(on.list)).toEqual([]);
        expect(on.sum.inconsistencies).toEqual({});
        expect(overlapsOf(on.list)).toEqual([]);
      },
      LONG,
    );
});
