// The observed trains (data/scenarios/train-observations.json): each is kept whole and unaltered, a draw selects a
// complete observation, the consist made up for one has the observed car count and length, the reported car count
// is kept apart from the platforms it may stand for, and occupancy is length and speed, nothing else. The engine
// draws its trains from them in the versions that say so (KI-35).
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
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

  it('where the reported cars are of single-car length, every car is within 3% of its type', () => {
    for (const o of TRAIN_OBSERVATIONS) {
      const c = buildConsist(o);
      if (c.articulatedCars) continue;
      expect(c.platforms, o.id).toBe(o.cars);
      for (const u of c.units)
        expect(Math.abs(u.length / EQUIPMENT[u.type] - 1), `${o.id} ${u.type}`).toBeLessThan(0.03);
    }
  });

  it('keeps reported cars apart from platforms: two observations are made up with articulated equipment', () => {
    // 41 cars in 7,194 ft and 52 cars in 7,399 ft average 170 and 138 ft a reported car: longer than a single car and
    // ordinary for articulated intermodal cars (a five-unit well car is about 265 ft) reported as one car each.
    const articulated = TRAIN_OBSERVATIONS.filter((o) => buildConsist(o).articulatedCars > 0);
    expect(articulated.map((o) => o.id)).toEqual(['T4', 'T6']);
    for (const o of TRAIN_OBSERVATIONS) {
      const c = buildConsist(o);
      // The observation is preserved, and the reported count is never replaced by a platform count.
      expect([c.observation.cars, c.observation.lengthFt, c.reportedCars]).toEqual([o.cars, o.lengthFt, o.cars]);
      expect(c.platforms).toBeGreaterThanOrEqual(c.reportedCars);
      expect(c.platforms > c.reportedCars).toBe(c.articulatedCars > 0);
      expect(c.interpretation).toMatch(/the actual composition is unknown/);
      // No observation is called impossible, inconsistent or in need of correction.
      expect(c.interpretation).not.toMatch(/impossible|inconsistent|needs review|error/i);
      expect(c).not.toHaveProperty('flags');
    }
    for (const o of articulated) {
      expect(buildConsist(o).meanCarLength).toBeGreaterThan(LONGEST_SINGLE_CAR);
      expect(buildConsist(o).interpretation).toMatch(/articulated multi-platform equipment/);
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

describe('trains in the engine (KI-35)', () => {
  /** Sends n trains, each once the one before has cleared, and returns them as the engine recorded them. */
  function trains(version: '2.0.0' | '3.0.0', dirs: (number | null)[], seed?: number) {
    const sim = createSim({ version });
    if (seed !== undefined) {
      sim.S.seed = seed;
      sim.reset();
    }
    const out: { dir: number; len: number; speed: number; obs?: string }[] = [];
    for (const dir of dirs) {
      while (sim.S.pre) sim.step();
      expect(sim.addTrain(dir)).toBe(true);
      const tr = sim.S.trains[sim.S.trains.length - 1];
      out.push({ dir: tr.dir, len: tr.len, speed: tr.speed, obs: tr.obs });
    }
    return out;
  }

  it('3.0.0 runs observed trains, whole: direction, speed and length of one observation together', () => {
    const got = trains('3.0.0', [null, null, null, null, null, null]);
    for (const tr of got) {
      const o = TRAIN_OBSERVATIONS.find((x) => x.id === tr.obs)!;
      expect(o, String(tr.obs)).toBeDefined();
      expect(tr.dir).toBe(o.direction === 'east' ? 1 : -1);
      expect(tr.len).toBeCloseTo(o.lengthFt * FT, 9);
      expect(tr.speed).toBeCloseTo(o.speedMph * MPH, 9);
    }
    // More than one observation comes up, and the same seed gives the same trains.
    expect(new Set(got.map((t) => t.obs)).size).toBeGreaterThan(1);
    expect(trains('3.0.0', [null, null, null, null, null, null])).toEqual(got);
    expect(trains('3.0.0', [null, null, null, null, null, null], 99).map((t) => t.obs)).not.toEqual(
      got.map((t) => t.obs),
    );
  });

  it('a train asked for in a direction is one of the trains observed in that direction', () => {
    const got = trains('3.0.0', [1, -1, 1, -1, 1, -1, 1, -1]);
    got.forEach((tr, i) => {
      const o = TRAIN_OBSERVATIONS.find((x) => x.id === tr.obs)!;
      expect(o.direction).toBe(i % 2 === 0 ? 'east' : 'west');
      expect(tr.dir).toBe(i % 2 === 0 ? 1 : -1);
    });
  });

  it('2.0.0 keeps its one consist and its alternating directions', () => {
    const got = trains('2.0.0', [null, null, null]);
    expect(got.map((t) => t.dir)).toEqual([1, -1, 1]);
    expect(new Set(got.map((t) => t.len)).size).toBe(1);
    for (const tr of got) expect(tr.obs).toBeUndefined();
  });
});
