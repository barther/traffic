// A scripted view for tests and screenshots: vehicles standing and moving on lane centrelines, a made-up train on
// the track, gates and signal faces in stated states. Reached only through the viewer's debug hook
// (sweetwaterSite.debug); the page never runs it on its own.
//
// NOTHING HERE IS SIMULATED. No engine runs: vehicles are put where the script says, they do not react to each other,
// to the signals or to the train, and the train is not an observed train. The faces are produced by
// displayedIndications (src/signals/display.ts) and the gates by crossingSequence
// (src/signals/crossing-sequence.ts) from a made-up state, so that the fixture exercises the same functions the
// engine's view is made with.
import equipment from '../../../data/traffic/rail-equipment.json' with { type: 'json' };
import vehicleTypes from '../../../data/traffic/vehicle-types.json' with { type: 'json' };
import { crossingSequence } from '../../signals/crossing-sequence.ts';
import { displayedIndications } from '../../signals/display.ts';
import type { Heads, SignalState } from '../../simulation/types.ts';
import { laneLine } from '../rides.ts';
import type { Roadway } from '../roadway.ts';
import { Line } from './ground.ts';
import type { SiteView, TrainUnitView, VehicleTypeName, VehicleView } from './types.ts';

export interface FixtureOptions {
  /** Time of the view, seconds. */
  time?: number;
  /** A train on the crossing, with the gates down and US 78 held green (the display during railroad preemption). */
  train?: boolean;
  /** Cars of the made-up train. */
  cars?: number;
  /** Station of the train's head relative to the crossing, metres past it; default: the middle of the train on it. */
  headPastCrossing?: number;
  trainDirection?: 1 | -1;
  /** The unified signal's faces (Temple Street) are present. */
  unified?: boolean;
  /** Vehicles moving along the through lanes, as well as the queues. */
  moving?: boolean;
  /** Fewer vehicles: one queue of each kind. */
  sparse?: boolean;
}

const TYPES = vehicleTypes.types as Record<VehicleTypeName, { len: number; w: number; gap: number; vmax: number }>;

/** A made-up consist: two locomotives, then cars cycling through every type of the equipment catalogue. */
export function fixtureConsist(cars: number): TrainUnitView[] {
  const types = Object.entries(equipment.types).filter(([k]) => k !== 'locomotive');
  const loco = { type: 'locomotive', length: equipment.types.locomotive.value };
  return [
    loco,
    loco,
    ...Array.from({ length: cars }, (_, i) => ({
      type: types[i % types.length][0],
      length: types[i % types.length][1].value,
    })),
  ];
}

const consists = new Map<number, TrainUnitView[]>();

/** Vehicle types of a queue, by position: mostly cars, with one of each other type somewhere. */
const MIX: VehicleTypeName[] = ['car', 'car', 'su', 'car', 'moto', 'car', 'bus', 'car', 'car', 'semi', 'car', 'car'];

export function fixtureView(roadway: Roadway, crossingStation: number, o: FixtureOptions = {}): SiteView {
  const time = o.time ?? 0;
  const vehicles: VehicleView[] = [];
  let id = 1;
  const lines = new Map<string, Line>();
  const line = (lane: string): Line => {
    let l = lines.get(lane);
    if (!l) lines.set(lane, (l = new Line(laneLine(roadway, lane))));
    return l;
  };
  const stopOf = (lane: string): number => {
    const l = roadway.lanes.find((x) => x.spec.id === lane)!;
    // Distance along the lane's line (which runs in the direction of travel) of its stop line, or of its end.
    return Math.abs((l.spec.stop ?? l.exit) - l.entry);
  };
  const put = (
    lane: string,
    s: number,
    type: VehicleTypeName,
    speed: number,
    extra: Partial<VehicleView> = {},
  ): void => {
    const at = line(lane).at(s);
    vehicles.push({
      id: id++,
      type,
      length: TYPES[type].len,
      width: TYPES[type].w,
      speed,
      accel: 0,
      position: { x: at.x, y: at.y },
      heading: Math.atan2(at.ty, at.tx),
      ...extra,
    });
  };
  /** A standing queue behind a lane's stop line. */
  const queue = (lane: string, types: VehicleTypeName[], extra: Partial<VehicleView> = {}): void => {
    let front = stopOf(lane) - 0.6;
    for (const type of types) {
      const T = TYPES[type];
      if (front - T.len < 2) break;
      put(lane, front - T.len / 2, type, 0, { braking: true, ...extra });
      front -= T.len + T.gap;
    }
  };
  /** Vehicles in motion along a lane, a headway apart, wrapping at its end. */
  const stream = (lane: string, n: number, speed: number, phase: number, upTo?: number): void => {
    const length = upTo ?? line(lane).length;
    for (let i = 0; i < n; i++) {
      const s = (((phase + (i * length) / n + speed * time) % length) + length) % length;
      put(lane, s, MIX[(i * 5 + phase) % MIX.length], speed);
    }
  };
  const few = o.sparse;
  const train = !!o.train;
  if (train) {
    // Railroad preemption as displayed: US 78 runs, Sweetwater Road and Temple Street stand.
    if (o.moving !== false) {
      stream('us78w-eb-through', few ? 2 : 5, 11, 20, stopOf('us78w-eb-through') + 0);
      stream('us78e-eb', few ? 1 : 4, 11, 40);
      stream('us78e-wb', few ? 2 : 5, 11, 60, stopOf('us78e-wb'));
      stream('us78w-wb', few ? 1 : 4, 11, 10);
    }
    queue('us78w-eb-left', ['car', 'car'], { turnSignal: 'left' });
    queue('us78e-wb-right', ['car'], { turnSignal: 'right' });
    queue('sww-s-nb', few ? ['car'] : ['car', 'su', 'car', 'car']);
    queue('sww-s-nb-left', ['car', 'car'], { turnSignal: 'left' });
    queue('sww-x-sb-box', ['car']);
    queue('sww-n-sb', few ? ['car'] : ['car', 'bus', 'car', 'moto', 'car']);
    queue('temple-wb', few ? ['car'] : ['car', 'car', 'su']);
  } else {
    // US 78 stands at red; Sweetwater Road runs.
    queue('us78w-eb-left', ['car', 'car'], { turnSignal: 'left' });
    queue('us78w-eb-through', few ? ['car', 'semi'] : ['car', 'semi', 'car', 'su', 'car', 'moto', 'car', 'bus']);
    queue('us78w-eb-right', ['car', 'car'], { turnSignal: 'right' });
    queue('us78e-wb-left', ['car'], { turnSignal: 'left' });
    queue('us78e-wb', few ? ['car', 'bus'] : ['car', 'bus', 'car', 'car', 'su', 'car', 'semi', 'car']);
    queue('us78e-wb-right', ['car', 'moto'], { turnSignal: 'right' });
    queue('temple-wb', few ? ['car'] : ['car', 'car']);
    if (o.moving !== false) {
      stream('sww-s-nb', few ? 1 : 3, 9, 15, stopOf('sww-s-nb'));
      stream('sww-n-nb', few ? 1 : 3, 9, 30);
      stream('sww-n-sb-north', few ? 1 : 4, 9, 5);
      stream('sww-s-sb', few ? 1 : 3, 9, 50);
      stream('us78e-eb', few ? 1 : 2, 11, 70);
      stream('us78w-wb', few ? 1 : 2, 11, 25);
    }
  }

  // The signal state is made up; what the faces show is what the display functions make of it.
  const head = (s: SignalState): { s: SignalState; since: number } => ({ s, since: 0 });
  const heads: Heads = train
    ? {
        M: head('G'),
        ML: head('R'),
        XS: head('R'),
        XN: head('R'),
        TS: head('R'),
        TN: head('G'),
        TL: head('R'),
        TR: head('R'),
        NLA: head('R'),
      }
    : {
        M: head('R'),
        ML: head('R'),
        XS: head('G'),
        XN: head('G'),
        TS: head('G'),
        TN: head('G'),
        TL: head('R'),
        TR: head('R'),
        NLA: head('F'),
      };
  const stage = o.unified ? 4 : 1;
  // With a train: preemption began a minute ago, so the arms have long been down.
  const pre = train ? { start: time - 60, phase: 'hold' as const, clearAt: 0 } : null;
  const gates = crossingSequence({ pre, preEndT: null, trains: [], stage, t: time });
  const cars = o.cars ?? 45;
  let units = consists.get(cars);
  if (!units) consists.set(cars, (units = fixtureConsist(cars)));
  const length = units.reduce((s, u) => s + u.length, 0);
  const direction = o.trainDirection ?? 1;
  return {
    time,
    stage,
    vehicles,
    trains: train
      ? [
          {
            id: 'fixture-train',
            units,
            head: crossingStation + direction * (o.headPastCrossing ?? length / 2),
            direction,
            speed: 12,
          },
        ]
      : [],
    signals: displayedIndications({ heads, stage }),
    gates: { arm: gates.arm, flasher: gates.flasher, phase: gates.phase },
  };
}
