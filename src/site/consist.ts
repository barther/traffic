// Visual reconstructions only. No waybill, commodity or locomotive placement was
// recorded at Sweetwater. Preserve the measured envelope and use no engine RNG.
import { buildConsist, EQUIPMENT, type ConsistUnit, type TrainObservation } from '../simulation/train-observations.ts';

const manifest = [
  'hopper-short',
  'coal-gondola',
  'boxcar-50',
  'covered-hopper',
  'tank-car',
  'boxcar-60',
  'centerbeam',
  'autorack',
];
const stacks = ['well-single', 'well-3', 'well-5'];
function lengthOf(type: string) {
  // One domestic platform, using the same pitch as our 3-unit set.
  return type === 'well-single' ? EQUIPMENT['well-3'] / 3 : EQUIPMENT[type];
}

export function visualConsist(observation: TrainObservation, service: string): ConsistUnit[] {
  const base = buildConsist(observation);
  const { meanCarLength: mean, reportedCars: count } = base;
  let state = 2166136261;
  for (const c of service) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
  function draw() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  // Long reported averages require articulated sets. Keep those trains
  // intermodal throughout. On manifests, keep groups of like equipment together.
  const pool = mean > EQUIPMENT.autorack ? stacks : manifest;
  const cars: ConsistUnit[] = [];
  let remaining = mean * count;
  let last = '';
  while (cars.length < count) {
    const left = count - cars.length;
    const n = Math.min(left, left < 12 ? 1 : 3 + Math.floor(draw() * Math.min(11, left / 3)));
    // Reserve enough footage for the rest of the train. Break ties with the
    // service seed, favouring a different equipment type at the next block.
    let best = Infinity,
      type = '';
    for (const candidate of pool) {
      const rest = remaining - lengthOf(candidate) * n;
      const error = Math.max(
        0,
        (left - n) * lengthOf(pool[0]) - rest,
        rest - (left - n) * lengthOf(pool[pool.length - 1]),
      );
      const score =
        error * 1000 +
        Math.abs(rest - (left - n) * mean) / n +
        (candidate === last ? 6 : 0) +
        draw() * (pool === stacks ? 75 : 12);
      if (score < best) {
        best = score;
        type = candidate;
      }
    }
    for (let j = 0; j < n; j++) cars.push({ type, length: lengthOf(type) });
    remaining -= n * lengthOf(type);
    last = type;
  }
  // Spread rounding over all coupler pitches. Fall back rather than distort a new observation.
  const ratio = (mean * count) / (mean * count - remaining);
  if (Math.abs(ratio - 1) > 0.01) return base.units;
  for (const car of cars) car.length *= ratio;
  const power = base.units.slice(0, base.locomotives);
  if (power.length === 3) {
    // A single remote at a block boundary near 60% of footage, never inside a well set.
    let station = 2 * EQUIPMENT.locomotive;
    let split = 0;
    for (let i = 0; i < cars.length; i++) {
      if (station >= base.length * 0.55 && (cars[i].type !== cars[i - 1]?.type || station >= base.length * 0.65)) {
        split = i;
        break;
      }
      station += cars[i].length;
    }
    if (split) cars.splice(split, 0, power.pop()!);
  }
  return [...power, ...cars];
}
