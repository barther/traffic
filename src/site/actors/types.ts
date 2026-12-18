// What the site scene draws that is not the place itself: road vehicles, trains, signal faces and crossing gates.
//
// This is the whole interface between the simulation and the 3.0.0 scene. The scene never reads the engine: whoever
// owns the engine fills a SiteView from it once per step (or per frame) and hands it to Actors.update(view, dt). The
// view is read-only: nothing in src/site/actors writes to it, and nothing in it is computed here. In particular the
// signal faces are the output of displayedIndications(S) (src/signals/display.ts) and the gates of
// crossingSequence(S) (src/signals/crossing-sequence.ts); the renderer shows them and decides nothing.
//
// Frame: the site frame (docs/engineering/site-reconstruction.md), x metres east, y metres north, z metres NAVD88.
// Headings are radians counter-clockwise from east, the direction of travel: atan2(north, east).
import type { CrossingPhase } from '../../signals/crossing-sequence.ts';
import type { DisplayedIndications } from '../../signals/display.ts';
import type { VehicleTypeName } from '../../simulation/types.ts';

export type { DisplayedIndications } from '../../signals/display.ts';
export type { SignalState, VehicleTypeName } from '../../simulation/types.ts';

/** One body of an articulated vehicle (a tractor, its semitrailer): a rectangle on the road. */
export interface VehicleBodyView {
  /** Centre of the body's rectangle. */
  readonly position: { readonly x: number; readonly y: number };
  /** Direction the body points, radians counter-clockwise from east. */
  readonly heading: number;
  /** Length and width of the rectangle, metres. */
  readonly length: number;
  readonly width: number;
}

export interface VehicleView {
  /** Live engine readings. Scripted vehicles have no wait history or engine route. */
  readonly st?: number;
  readonly w?: number;
  readonly path?: string;
  readonly turn?: string;
  /** Identity of the vehicle for as long as it exists (Vehicle.id). The model and colour drawn follow from it. */
  readonly id: number;
  readonly type: VehicleTypeName;
  /**
   * Length and width of the simulated vehicle, metres. The model is fitted to both (fleet.ts): what is drawn fills
   * this footprint and does not stand out of it.
   */
  readonly length: number;
  readonly width: number;
  /** Speed along the heading, m/s. */
  readonly speed: number;
  /** Acceleration, m/s² (negative: slowing). Used only for the brake lights, and only when `braking` is absent. */
  readonly accel?: number;
  /**
   * Centre of the vehicle's footprint (the middle of its length and width) on the road surface. z may be left out
   * (or NaN): the vehicle then stands on the terrain the scene draws.
   */
  readonly position: { readonly x: number; readonly y: number; readonly z?: number };
  /** Direction of travel, radians counter-clockwise from east. */
  readonly heading: number;
  /** Nose-up angle, radians. Left out: taken from the grade of the terrain under the wheels. */
  readonly pitch?: number;
  /** Brake lights. Left out: lit while accel < -0.3 m/s², or, with no accel either, while the vehicle stands. */
  readonly braking?: boolean;
  readonly turnSignal?: 'left' | 'right' | null;
  /**
   * An articulated vehicle as its bodies, from the front: the towing unit, then the trailer, each where it stands on
   * the road (the trailer tracks inside the towing unit in a turn). When given, the scene draws the towing unit in
   * the first rectangle and the trailer in the second, and `position` and `heading` above are not used to place the
   * model. Left out: the model is placed whole by `position` and `heading`, and its trailer follows its kingpin from
   * frame to frame, which is only right on a straight. articulationOf() (fleet.ts) gives the two bodies' lengths and
   * where the kingpin is.
   */
  readonly bodies?: readonly VehicleBodyView[];
}

/** One unit of a visual consist, including any platforms reported together. */
export interface TrainUnitView {
  /** Equipment catalogue type or a single intermodal platform ('well-single'). */
  readonly type: string;
  /** Length over couplers, metres. */
  readonly length: number;
}

export interface TrainView {
  readonly id: number | string;
  /** Head to tail, including any distributed power. */
  readonly units: readonly TrainUnitView[];
  /**
   * Where the head of the train is: metres along the track centreline (data/site/railroad.json, tracks[track]) from
   * its first point. It may lie beyond either end of the line: a train is far longer than the site.
   * Actors.track.crossing is the station of the Sweetwater Road crossing.
   */
  readonly head: number;
  /** +1: travelling toward increasing station (eastbound on this line); -1: toward decreasing (westbound). */
  readonly direction: 1 | -1;
  /** m/s. */
  readonly speed: number;
  /** Index of the track; 0 when left out (the site has one track). */
  readonly track?: number;
}

/**
 * The crossing's warning devices at the view's time, as the crossing sequence gives them
 * (crossingSequence(S), src/signals/crossing-sequence.ts): a function of the simulation state alone.
 */
export interface GateView {
  /**
   * Where the arms are: 0 upright, 1 horizontal, in between the fraction of their travel. The scene puts them
   * there and adds nothing: no easing, no time of its own.
   */
  readonly arm: number;
  /** Which of the two flashers is lit (0 or 1), or -1 when both are dark. */
  readonly flasher: number;
  /** The phase of the sequence, for the page and for tests. Not drawn. */
  readonly phase?: CrossingPhase;
}

export interface SiteView {
  /** Simulated time, seconds (S.t). Flashing faces and turn indicators blink on it. */
  readonly time: number;
  /**
   * The plan stage the simulation is at (S.stage, 1 to 4), for what the place itself looks like at that stage: under
   * the unified signal (4) the stop sign and the interior stop bars are gone and the proposed equipment stands. Left
   * out: the existing arrangement (stages 1 to 3).
   */
  readonly stage?: number;
  /**
   * Fraction of a simulation step that has passed since `time`'s step was taken (DriverTick.alpha), 0 to 1. Vehicles
   * are drawn between their previous pose and this one by it, as the earlier renderer did. Left out: drawn as given.
   */
  readonly alpha?: number;
  /** Length of a simulation step, seconds (K.dt); 0.05 when left out. */
  readonly step?: number;
  readonly vehicles: readonly VehicleView[];
  readonly trains: readonly TrainView[];
  /** displayedIndications(S), unchanged. null: the signal faces are dark. */
  readonly signals: DisplayedIndications | null;
  /** null: arms up, flashers dark. */
  readonly gates: GateView | null;
}

/**
 * The heading of this interface (radians counter-clockwise from east) for a compass bearing in degrees (0 north,
 * 90 east), which is how src/site/paths.ts gives the direction of travel.
 */
export function headingOfBearing(degrees: number): number {
  return ((90 - degrees) * Math.PI) / 180;
}

/** An empty view at a time: nothing moving, faces dark, gates up. */
export function emptyView(time = 0): SiteView {
  return { time, vehicles: [], trains: [], signals: null, gates: null };
}
