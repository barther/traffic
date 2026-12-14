// Observed trains (data/scenarios/train-observations.json) and what is made of them: drawing a complete observation
// for a run, making up a consist that has the observed car count and length, and the time the train physically
// occupies the crossing.
//
// Three rules hold throughout. An observation is used whole: its direction, speed, car count and length stay
// together, and nothing here changes one of them. When a train comes is not this module's business: the observations
// carry no times, so sampling which train comes is kept apart from scheduling when one comes. And a combination that
// ordinary single cars cannot make up is reported, never corrected.
import observed from '../../data/scenarios/train-observations.json' with { type: 'json' };
import equipment from '../../data/traffic/rail-equipment.json' with { type: 'json' };

export const FT = 0.3048;
export const MPH = 0.44704;

export interface TrainObservation {
  id: string;
  direction: 'east' | 'west';
  speedMph: number;
  cars: number;
  lengthFt: number;
}

/** The observations, in the order supplied. */
export const TRAIN_OBSERVATIONS: readonly TrainObservation[] = Object.freeze(
  observed.observations.map((o) => Object.freeze(o as TrainObservation)),
);

/** Typical lengths over couplers by equipment type, metres. */
export const EQUIPMENT: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(Object.entries(equipment.types).map(([k, v]) => [k, v.value])),
);

/** The longest single (not articulated) car: an observation whose cars average longer cannot be single cars. */
export const LONGEST_SINGLE_CAR = EQUIPMENT.autorack;
/** The shortest car in the catalogue. */
export const SHORTEST_CAR = EQUIPMENT['hopper-short'];

/**
 * The observation a uniform draw u in [0, 1) selects: each complete observation with the weight given (equal weights
 * when none are). The caller supplies the draw, from its own seeded stream, so that which train comes is reproducible
 * and independent of when it comes.
 */
export function sampleObservation(u: number, weights?: readonly number[]): TrainObservation {
  const w = weights ?? TRAIN_OBSERVATIONS.map(() => 1);
  if (w.length !== TRAIN_OBSERVATIONS.length || w.some((x) => !(x >= 0)) || !w.some((x) => x > 0))
    throw new Error('sampleObservation: one non-negative weight per observation, not all zero');
  const total = w.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (let i = 0; i < w.length; i++) {
    acc += w[i] / total;
    if (u < acc) return TRAIN_OBSERVATIONS[i];
  }
  return TRAIN_OBSERVATIONS[TRAIN_OBSERVATIONS.length - 1];
}

export interface ConsistUnit {
  type: string;
  /** Length over couplers, metres. */
  length: number;
}

export interface Consist {
  observation: TrainObservation;
  /** Locomotives first, then cars, in order from the head of the train. */
  units: ConsistUnit[];
  locomotives: number;
  /** Total length, metres: equal to the observed length. */
  length: number;
  /** Observed length less locomotives, divided by the observed car count, metres. */
  meanCarLength: number;
  /** Reasons the observation could not be made up from ordinary single cars; empty when it could. */
  flags: string[];
}

/**
 * A consist with the observed number of cars and the observed total length. The locomotive count is an assumption
 * (two, and a third for a train longer than 2,000 m); the car types are chosen only so that count and length come out
 * as observed: the two catalogue types that bracket the mean car length, mixed in the proportion that gives it, in a
 * repeating pattern, with the last few millimetres spread over the couplers. If the mean car length is outside what
 * single cars can be, the consist uses articulated well cars (or the shortest car) and says so in `flags`.
 */
export function buildConsist(o: TrainObservation): Consist {
  const length = o.lengthFt * FT;
  const locomotives = length > 2000 ? 3 : 2;
  const loco = EQUIPMENT.locomotive;
  const mean = (length - locomotives * loco) / o.cars;
  const flags: string[] = [];
  const catalogue = Object.entries(EQUIPMENT)
    .filter(([k]) => k !== 'locomotive')
    .sort((a, b) => a[1] - b[1]);
  if (mean > LONGEST_SINGLE_CAR)
    flags.push(
      `${o.cars} cars in ${o.lengthFt} ft is ${(mean / FT).toFixed(0)} ft a car after ${locomotives} locomotives, longer than any single car (${(LONGEST_SINGLE_CAR / FT).toFixed(0)} ft): consistent only with articulated multi-unit cars counted as one, or with a count or length that needs review`,
    );
  if (mean < SHORTEST_CAR)
    flags.push(
      `${o.cars} cars in ${o.lengthFt} ft is ${(mean / FT).toFixed(0)} ft a car after ${locomotives} locomotives, shorter than the shortest car in the catalogue (${(SHORTEST_CAR / FT).toFixed(0)} ft): the count or the length needs review`,
    );
  // The two types that bracket the mean (or the nearest one, at either end of the catalogue).
  let lo = catalogue[0];
  let hi = catalogue[catalogue.length - 1];
  for (const c of catalogue) {
    if (c[1] <= mean) lo = c;
    if (c[1] >= mean) {
      hi = c;
      break;
    }
  }
  if (mean <= catalogue[0][1]) hi = lo = catalogue[0];
  if (mean >= catalogue[catalogue.length - 1][1]) lo = hi = catalogue[catalogue.length - 1];
  const nHi = hi[1] === lo[1] ? 0 : Math.round((o.cars * (mean - lo[1])) / (hi[1] - lo[1]));
  const cars: ConsistUnit[] = [];
  // Spread the longer type evenly through the train (Bresenham), so the pattern is the same every time.
  let err = 0;
  for (let i = 0; i < o.cars; i++) {
    err += nHi;
    if (err >= o.cars) {
      err -= o.cars;
      cars.push({ type: hi[0], length: hi[1] });
    } else cars.push({ type: lo[0], length: lo[1] });
  }
  // Close the remaining difference over all the cars, so the total is the observed length exactly.
  const made = locomotives * loco + cars.reduce((s, c) => s + c.length, 0);
  const each = (length - made) / o.cars;
  for (const c of cars) c.length += each;
  const units = [...Array.from({ length: locomotives }, () => ({ type: 'locomotive', length: loco })), ...cars];
  return { observation: o, units, locomotives, length, meanCarLength: mean, flags };
}

/**
 * Seconds a train physically occupies a crossing: from its head reaching the near edge of the crossing to its tail
 * leaving the far edge, at constant speed. `crossingLength` is the length of track the roadway covers, metres. This
 * is occupancy only: warning time before the train, gate movement and signal recovery after it are not in it.
 */
export function occupancySeconds(o: TrainObservation, crossingLength: number): number {
  return (o.lengthFt * FT + crossingLength) / (o.speedMph * MPH);
}
