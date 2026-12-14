// Observed trains (data/scenarios/train-observations.json) and what is made of them: drawing a complete observation
// for a run, making up a consist that has the observed car count and length, and the time the train physically
// occupies the crossing.
//
// Three rules hold throughout. An observation is used whole: its direction, speed, car count and length stay
// together, and nothing here changes one of them. When a train comes is not this module's business: the observations
// carry no times, so sampling which train comes is kept apart from scheduling when one comes. And the reported car
// count is kept apart from what it may be counting: a report of "cars" can count an articulated multi-platform car
// (a five-unit intermodal well car is about 265 ft) as one. The observations say how many cars were reported and
// how long the train was; they do not say what the cars were, and nothing here pretends to know.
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

/** The longest single (not articulated) car: reported cars that average longer include articulated equipment. */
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
  /** Locomotives in the consist: an assumption, the observations do not give it. */
  locomotives: number;
  /** Cars as reported: equal to the observation's count. An articulated car is one of them. */
  reportedCars: number;
  /** Physical platforms or wells: a single car is one, a three-unit articulated car three, a five-unit five. */
  platforms: number;
  /** How many of the reported cars are articulated multi-platform cars in this make-up. */
  articulatedCars: number;
  /** Total length, metres: equal to the observed length. */
  length: number;
  /** Observed length less locomotives, divided by the reported car count, metres. */
  meanCarLength: number;
  /**
   * What the make-up rests on. The composition of an observed train is unknown; this says which equipment was used to
   * reach the observed count and length, and why.
   */
  interpretation: string;
}

/** Platforms of one unit of a catalogue type. */
export function platformsOf(type: string): number {
  const m = /^well-(\d+)$/.exec(type);
  return type === 'locomotive' ? 0 : m ? Number(m[1]) : 1;
}

/**
 * A consist with the observed number of reported cars and the observed total length. The locomotive count is an
 * assumption (two, and a third for a train longer than 2,000 m); the car types are chosen only so that count and
 * length come out as observed: the two catalogue types that bracket the mean length per reported car, mixed in the
 * proportion that gives it, in a repeating pattern, with the last few millimetres spread over the couplers. Where the
 * mean length per reported car is more than a single car can be, the report is taken to count articulated
 * multi-platform cars as one each, which is how such equipment is commonly counted, and the consist is made up with
 * them; the platforms are counted separately from the reported cars. The actual composition of every observed train
 * is unknown.
 */
export function buildConsist(o: TrainObservation): Consist {
  const length = o.lengthFt * FT;
  const locomotives = length > 2000 ? 3 : 2;
  const loco = EQUIPMENT.locomotive;
  const mean = (length - locomotives * loco) / o.cars;
  const catalogue = Object.entries(EQUIPMENT)
    .filter(([k]) => k !== 'locomotive')
    .sort((x, y) => x[1] - y[1]);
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
  const articulatedCars = cars.filter((c) => platformsOf(c.type) > 1).length;
  const interpretation =
    mean > LONGEST_SINGLE_CAR
      ? `${o.cars} reported cars in ${o.lengthFt} ft is ${(mean / FT).toFixed(0)} ft a car after ${locomotives} assumed locomotives: more than a single car, as expected of a train of articulated multi-platform equipment where each articulated car is reported as one. Made up with ${articulatedCars} articulated cars; the actual composition is unknown.`
      : `${o.cars} reported cars in ${o.lengthFt} ft is ${(mean / FT).toFixed(0)} ft a car after ${locomotives} assumed locomotives, within the range of single cars. Made up of single cars; the actual composition is unknown.`;
  return {
    observation: o,
    units,
    locomotives,
    reportedCars: o.cars,
    platforms: cars.reduce((n, c) => n + platformsOf(c.type), 0),
    articulatedCars,
    length,
    meanCarLength: mean,
    interpretation,
  };
}

/**
 * Seconds a train physically occupies a crossing: from its head reaching the near edge of the crossing to its tail
 * leaving the far edge, at constant speed. `crossingLength` is the length of track the roadway covers, metres. This
 * is occupancy only: warning time before the train, gate movement and signal recovery after it are not in it.
 */
export function occupancySeconds(o: TrainObservation, crossingLength: number): number {
  return (o.lengthFt * FT + crossingLength) / (o.speedMph * MPH);
}
