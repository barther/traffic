// The observed trains (data/scenarios/train-observations.json): each is kept whole and unaltered, a draw selects a
// complete observation, the consist made up for one has the observed car count and length, combinations single cars
// cannot make up are flagged and not corrected, and occupancy is length and speed, nothing else.
import { describe, expect, it } from 'vitest';
import {
  EQUIPMENT,
  FT,
  LONGEST_SINGLE_CAR,
  MPH,
  TRAIN_OBSERVATIONS,
  buildConsist,
  occupancySeconds,
  sampleObservation,
} from '../../src/simulation/train-observations.ts';

/** The observations as the requester supplied them: direction, mph, cars, feet. */
const SUPPLIED: [string, number, number, number][] = [
  ['west', 19, 137, 8304],
  ['west', 16, 91, 5707],
  ['east', 28, 93, 7103],
  ['east', 29, 41, 7194],
  ['east', 41, 45, 3809],
  ['east', 30, 52, 7399],
  ['west', 16, 110, 7572],
  ['east', 39, 90, 5243],
];

describe('train observations', () => {
  it('are the eight supplied, in order, each with its own direction, speed, car count and length', () => {
    expect(TRAIN_OBSERVATIONS.map((o) => [o.direction, o.speedMph, o.cars, o.lengthFt])).toEqual(SUPPLIED);
    expect(new Set(TRAIN_OBSERVATIONS.map((o) => o.id)).size).toBe(8);
  });

  it('cannot be altered in place', () => {
    expect(Object.isFrozen(TRAIN_OBSERVATIONS)).toBe(true);
    for (const o of TRAIN_OBSERVATIONS) expect(Object.isFrozen(o)).toBe(true);
  });

  it('a draw selects one complete observation; equal weights give each an eighth of the draws', () => {
    for (let i = 0; i < 8; i++) {
      expect(sampleObservation(i / 8)).toBe(TRAIN_OBSERVATIONS[i]);
      expect(sampleObservation((i + 0.999) / 8)).toBe(TRAIN_OBSERVATIONS[i]);
    }
    expect(sampleObservation(0.999999999)).toBe(TRAIN_OBSERVATIONS[7]);
  });

  it('weights choose among observations without changing any of them', () => {
    const onlyThird = [0, 0, 1, 0, 0, 0, 0, 0];
    for (const u of [0, 0.3, 0.99]) expect(sampleObservation(u, onlyThird)).toBe(TRAIN_OBSERVATIONS[2]);
    const westOnly = TRAIN_OBSERVATIONS.map((o) => (o.direction === 'west' ? 1 : 0));
    for (let u = 0; u < 1; u += 0.05) expect(sampleObservation(u, westOnly).direction).toBe('west');
    expect(() => sampleObservation(0.5, [1, 2])).toThrow(/one non-negative weight per observation/);
    expect(() => sampleObservation(0.5, [0, 0, 0, 0, 0, 0, 0, 0])).toThrow();
  });

  it('the consist has the observed number of cars and the observed length, to the millimetre', () => {
    for (const o of TRAIN_OBSERVATIONS) {
      const c = buildConsist(o);
      expect(
        c.units.filter((u) => u.type !== 'locomotive'),
        o.id,
      ).toHaveLength(o.cars);
      expect(
        c.units.slice(0, c.locomotives).every((u) => u.type === 'locomotive'),
        o.id,
      ).toBe(true);
      expect(Math.abs(c.units.reduce((s, u) => s + u.length, 0) - o.lengthFt * FT), o.id).toBeLessThan(0.001);
      expect(c.length).toBeCloseTo(o.lengthFt * FT, 9);
      expect(c.observation).toBe(o);
      // The same observation always gives the same consist.
      expect(buildConsist(o)).toEqual(c);
    }
  });

  it('where single cars can make the train up, every car is within 3% of its type', () => {
    for (const o of TRAIN_OBSERVATIONS) {
      const c = buildConsist(o);
      if (c.flags.length) continue;
      for (const u of c.units)
        expect(Math.abs(u.length / EQUIPMENT[u.type] - 1), `${o.id} ${u.type}`).toBeLessThan(0.03);
    }
  });

  it('flags the two observations whose cars average longer than any single car, and alters neither', () => {
    const flagged = TRAIN_OBSERVATIONS.filter((o) => buildConsist(o).flags.length > 0);
    expect(flagged.map((o) => o.id)).toEqual(['T4', 'T6']);
    for (const o of flagged) {
      const c = buildConsist(o);
      expect(c.meanCarLength).toBeGreaterThan(LONGEST_SINGLE_CAR);
      expect(c.flags[0]).toMatch(/longer than any single car/);
      expect(c.flags[0]).toMatch(/needs review/);
      expect([c.observation.cars, c.observation.lengthFt]).toEqual([o.cars, o.lengthFt]);
      expect(c.units.some((u) => u.type.startsWith('well-'))).toBe(true);
    }
  });

  it('occupancy is the train length plus the crossing, at the observed speed', () => {
    const o = TRAIN_OBSERVATIONS[0];
    // The supplied rule of thumb, length_ft * 3600 / (5280 * speed_mph), is the occupancy of a point.
    expect(occupancySeconds(o, 0)).toBeCloseTo((o.lengthFt * 3600) / (5280 * o.speedMph), 6);
    expect(occupancySeconds(o, 20) - occupancySeconds(o, 0)).toBeCloseTo(20 / (o.speedMph * MPH), 9);
    // Slowest and longest against fastest and shortest: minutes against about a minute.
    expect(occupancySeconds(TRAIN_OBSERVATIONS[6], 0)).toBeGreaterThan(300);
    expect(occupancySeconds(TRAIN_OBSERVATIONS[4], 0)).toBeLessThan(70);
  });
});
