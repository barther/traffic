// Acceptance of the geographic simulation: no jam the model cannot get out of. On sustained runs of simulation 3.0.1
// on the reconstructed site, no vehicle stands still for good: every vehicle that stops moves again within
// STANDSTILL_LIMIT seconds. A vehicle that never moves again while the signals go on cycling is a deadlock of the model
// (two vehicles each in the other's way), and it stops everything queued behind it, so it would turn every queue and
// delay the run reports into an artefact.
//
// KI-66 is the deadlock that made this check: a tractor-trailer turning left out of Temple Street at stage 1 stood at
// the track with its trailer across the northbound lane, and a car turning in beside it stood where the trailer would
// sweep. The hour that showed it (the rail study's first seed, 2023 PM at 0.85 of its demand, no train) is kept here,
// with and without the correction. The corrections of 3.0.1 that came after KI-66 change the traffic of that hour so
// that the two no longer meet, so both runs that demonstrate KI-66 leave those out, as 3.0.1 was when KI-66 was added.
//
// All of this is model output. It is not an observation of traffic.
import { describe, expect, it } from 'vitest';
import { expandConfig } from '../../study/runner/config.ts';
import { shortHash } from '../../study/runner/output.ts';
import { STANDSTILL_LIMIT } from '../../study/runner/standstill.ts';
import type { RunOptions } from '../../study/runner/types.ts';
import rail from '../../study/configs/rail.json' with { type: 'json' };
import { behaviorOf, type CorrectionId } from '../../src/simulation/version.ts';
import { longestStandstill as measured } from './support/standstill.ts';

const SLOW = 600_000;
/** The corrections of 3.0.1 added after KI-66. */
const LATER = behaviorOf('3.0.1').corrections.filter((id) => Number(id.slice(3)) > 66);

/** The rail study's first seed at a stage, on 3.0.1 (its options exactly, but demand and length). */
function hour(stage: number, profile: string, load: number, dur: number, train = false): RunOptions {
  const job = expandConfig(rail as never, shortHash).find(
    (j) => j.kind === 'rail' && j.scenario === 'eastbound train' && j.stage === stage,
  )!;
  const options = structuredClone(job.units[0].options);
  return { ...options, simulation: '3.0.1', events: train ? options.events : [], profile, load, dur };
}

/** The longest any vehicle stood still in the run, and which vehicle it was. */
function longestStandstill(o: RunOptions, remove: readonly CorrectionId[] = []) {
  const { standstill, result } = measured(o, remove);
  if (o.events?.length) {
    expect(result.halt).toBe(false);
    expect(result.trains).toHaveLength(1);
  }
  return standstill;
}

describe('no vehicle stands still for good (KI-66)', () => {
  const deadlockHour = hour(1, '2023PM', 0.85, 1500);

  it(
    'the hour that showed the deadlock: every vehicle moves again',
    () => {
      expect(longestStandstill(deadlockHour).seconds).toBeLessThan(STANDSTILL_LIMIT);
    },
    SLOW,
  );

  it(
    'the same hour on 3.0.1 as it was when KI-66 was added: every vehicle moves again',
    () => {
      expect(longestStandstill(deadlockHour, LATER).seconds).toBeLessThan(STANDSTILL_LIMIT);
    },
    SLOW,
  );

  it.fails(
    "and without KI-66: a tractor-trailer and a car stand in each other's way for good",
    () => {
      expect(longestStandstill(deadlockHour, ['KI-66', ...LATER]).seconds).toBeLessThan(STANDSTILL_LIMIT);
    },
    SLOW,
  );

  for (const stage of [1, 4])
    for (const profile of ['2023AM', '2023PM'])
      it(
        `stage ${stage}, ${profile}: every vehicle moves again`,
        () => {
          expect(longestStandstill(hour(stage, profile, 1, 1500)).seconds).toBeLessThan(STANDSTILL_LIMIT);
        },
        SLOW,
      );
});

it(
  'KI-73: the full-demand 2023PM train hour clears the northbound right and westbound left',
  () => {
    const longest = longestStandstill(hour(1, '2023PM', 1, 3600, true));
    expect(longest.seconds, longest.vehicle).toBeLessThan(STANDSTILL_LIMIT);
  },
  SLOW,
);
