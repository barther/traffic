// Acceptance: red-light compliance and intersection conflicts of the geographic simulation (the request's section 2).
//
// Every controlled line every vehicle crosses is observed and classed (src/site/compliance.ts). The criteria, for
// simulation 3.0.1, on sustained runs of the documented 2023 hours with trains, three seeds, at every stage:
//
//   - no unauthorized entry: nothing crosses a line on red, on a yellow it could have stopped for, on a right turn
//     without a complete stop or where no turn on red applies, while its movement is held, or past lowered gates;
//   - what each face displays and what the engine lets its movement do agree at every step;
//   - no vehicle is driven into: the footprints of two vehicles on conflicting movements never overlap in a junction.
//
// The same runs on 3.0.0 are the reproduction: it had no unauthorized entry either (what looks like one on the page
// is one of the lawful classes, or a face that showed "go" for a held movement), and it had the display
// discrepancies and the overlaps, which 3.0.1 corrects (KI-40, KI-41).
import { describe, expect, it } from 'vitest';
import { ENTRY_CLASSES } from '../../src/site/compliance.ts';
import { AFTER, BEFORE, overlapsOf, runs, unauthorizedOf } from './support/compliance.ts';

const STAGES = [1, 2, 3, 4] as const;
const HOURS = ['2023AM', '2023PM'] as const;
const LONG = 900_000;

describe(`simulation ${AFTER}: every crossing of a controlled line is authorized`, () => {
  for (const stage of STAGES)
    for (const profile of HOURS)
      it(
        `stage ${stage}, ${profile}, with trains, three seeds`,
        () => {
          const { list, sum } = runs(AFTER, { stage, profile });
          expect(sum.crossings).toBeGreaterThan(1000);
          expect(unauthorizedOf(list)).toEqual([]);
          expect(sum.byClass.unauthorized).toBe(0);
          // Display and permission agree at every step of every run.
          expect(sum.inconsistencies).toEqual({});
          // Nobody is driven into.
          expect(overlapsOf(list)).toEqual([]);
          // A run in which a train meets a vehicle on the track stops there (the engine's own safety outcome, which
          // is the existing signal's track clearance and not a matter of compliance): reported, not judged here.
          const met = list.filter((s) => s.halt).map((s) => `seed ${s.case.seed} at ${s.seconds.toFixed(0)} s`);
          console.info(
            `stage ${stage} ${profile}: ${sum.crossings} crossings; ` +
              ENTRY_CLASSES.filter((k) => sum.byClass[k])
                .map((k) => `${k} ${sum.byClass[k]}`)
                .join(', ') +
              `; brought to rest in one step ${sum.hardStops}` +
              (met.length ? `; a train met a vehicle: ${met.join(', ')}` : ''),
          );
        },
        LONG,
      );

  for (const profile of ['light', 'heavy'] as const)
    it(
      `synthetic ${profile} traffic, every stage, one seed`,
      () => {
        for (const stage of STAGES) {
          const { list, sum } = runs(AFTER, { stage, profile, minutes: 20 }, [71]);
          expect(unauthorizedOf(list), `stage ${stage}`).toEqual([]);
          expect(sum.inconsistencies, `stage ${stage}`).toEqual({});
          expect(overlapsOf(list), `stage ${stage}`).toEqual([]);
        }
      },
      LONG,
    );
});

describe('the classification is not empty: each lawful class occurs, for every vehicle type', () => {
  it(
    `stage 1 and stage 4, 2023 AM, on ${AFTER}`,
    () => {
      const one = runs(AFTER, { stage: 1, profile: '2023AM' }, [71]);
      const four = runs(AFTER, { stage: 4, profile: '2023AM' }, [71]);
      const seen = { ...one.sum.byClass };
      for (const k of ENTRY_CLASSES) seen[k] += four.sum.byClass[k];
      for (const k of [
        'protected',
        'green',
        'permissive',
        'right-on-red',
        'committed',
        'preemption-clearance',
        'repeater-traverse',
        'stop-sign',
        'rail-clear',
      ] as const)
        expect(seen[k], k).toBeGreaterThan(0);
      expect(seen.unauthorized).toBe(0);
      // Cars, motorcycles, buses, single-unit and combination trucks all entered and were observed.
      const types = new Set([...Object.keys(one.list[0].served), ...Object.keys(four.list[0].served)]);
      expect([...types].sort()).toEqual(['bus', 'car', 'moto', 'semi', 'su']);
      // Every approach and turn of the two junctions crossed a line.
      const movements = new Set([...Object.keys(one.list[0].byMovement), ...Object.keys(four.list[0].byMovement)]);
      for (const m of [
        'SB:through',
        'SB:SL',
        'SB:SR',
        'SB:TW',
        'NB:through',
        'NB:NR',
        'NB:NL',
        'NB:TE',
        'EB:through',
        'EB:EL',
        'EB:ER',
        'WB:through',
        'WB:WL',
        'WB:WR',
        'Temple:L',
        'Temple:R',
      ])
        expect([...movements], m).toContain(m);
    },
    LONG,
  );
});

describe(`reproduction on ${BEFORE}: what the page showed before the corrections`, () => {
  it(
    'stage 1, 2023 PM: no entry on red by the engine; faces that show "go" for held turns; turns into standing queues',
    () => {
      const { list, sum } = runs(BEFORE, { stage: 1, profile: '2023PM' });
      // The engine itself lets nothing past a red.
      expect(unauthorizedOf(list)).toEqual([]);
      // KI-01 and KI-02: for the whole of every preemption.
      expect(sum.inconsistencies['stage 1: EL face EBL=F while prohibited (preemption)']).toBeGreaterThan(100);
      expect(sum.inconsistencies['stage 1: WR face WBR=G while prohibited (preemption)']).toBeGreaterThan(100);
      // KI-41: permissive lefts turned in front of the opposing queue.
      const overlaps = overlapsOf(list);
      expect(overlaps.length).toBeGreaterThan(0);
      expect(overlaps.some((o) => /\[permissive\] into .*through \[green\]/.test(o))).toBe(true);
    },
    LONG,
  );

  it(
    'stage 4, 2023 AM: the permission summary calls the southbound turns stopped while they run',
    () => {
      const { list, sum } = runs(BEFORE, { stage: 4, profile: '2023AM' }, [71]);
      expect(unauthorizedOf(list)).toEqual([]);
      expect(sum.inconsistencies['stage 4: SL face SBL=F while stop (normal)']).toBeGreaterThan(100);
      expect(sum.inconsistencies['stage 4: SR face SB=G while stop (normal)']).toBeGreaterThan(100);
      expect(sum.inconsistencies['stage 4: EL face EBL=F while prohibited (preemption)']).toBeGreaterThan(100);
    },
    LONG,
  );
});
