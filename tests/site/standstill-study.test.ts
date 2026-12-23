// The hours of the 3.1.8 redesign study in which a vehicle at the existing signal got stuck, on 3.1.9 (KI-99 to KI-104).
// Each runs from the study's own options until ten minutes after the vehicle stopped on 3.1.8, or to the end of the hour.
// The two shortest are kept on 3.1.8 as well, as the known failures they are.
//
// All of this is model output. It is not an observation of traffic.
import { describe, expect, it } from 'vitest';
import config from '../../study/configs/path-a.json' with { type: 'json' };
import { describeStandstill, isStuck, STANDSTILL_LIMIT } from '../../study/runner/standstill.ts';
import type { RunOptions } from '../../study/runner/types.ts';
import { longestStandstill } from './support/standstill.ts';

const SLOW = 600_000;
const { warm, dur } = config.defaults;

const LEFT_TRUCK = 'a tractor-trailer turning left before the track';

/** Profile, seed, and the vehicle that got stuck on 3.1.8 with the time from which it stood, s from the start. */
const HOURS = [
  ['2023AM', 5150, LEFT_TRUCK, 276],
  ['2023AM', 4099, 'a single-unit truck beside a trailer in the taper of the westbound left bay', 443],
  ['2023AM', 20261212, LEFT_TRUCK, 1866],
  ['2023PM', 777, 'a bus on the track, facing a tractor-trailer turning left', 3125],
] as const;

const hour = (simulation: '3.1.8' | '3.1.9', profile: string, seed: number, from: number): RunOptions => ({
  simulation,
  profile,
  stage: 1,
  seed,
  load: 1,
  plan: 'placeholder',
  warm,
  dur: Math.min(dur, Math.ceil(from + STANDSTILL_LIMIT + 30 - warm)),
});

describe('the study hours with a stuck vehicle at the existing signal', () => {
  it.each(HOURS)(
    '3.1.9, %s, seed %i: %s',
    (profile, seed, stuck, from) => {
      const { standstill, result } = longestStandstill(hour('3.1.9', profile, seed, from));
      expect(isStuck(standstill), describeStandstill(standstill)).toBe(false);
      // The run says so itself, and that the tractor-trailer gave up its left (KI-104).
      expect(result.standstill).toEqual(standstill);
      expect(result.gaveUp!.SL ?? 0).toBe(stuck === LEFT_TRUCK ? 1 : 0);
    },
    SLOW,
  );

  it.fails.each(HOURS.slice(0, 2))(
    '3.1.8, %s, seed %i: %s',
    (profile, seed, _, from) => {
      expect(isStuck(longestStandstill(hour('3.1.8', profile, seed, from)).standstill)).toBe(false);
    },
    SLOW,
  );
});
