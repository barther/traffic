// How a vehicle model is made to fill the footprint of the simulated vehicle it draws, and no more: pure arithmetic,
// shared by the drawing (template.ts deforms a model's vertices with it once, when the model is loaded) and by the
// table and tests that say what was done to each model (fleet.ts).
//
// The simulation's length and width are authoritative (data/traffic/vehicle-types.json): the engine spaces vehicles
// by them and the footprint checks use them. A model is a generic proxy of other proportions, so it is deformed:
//
//   across   the body proper is scaled to the simulated width. What stands out beyond the body (door mirrors on a
//            truck or a bus) is folded in to a stub MIRROR_STUB wide, so that nothing is drawn further out than that.
//            A car's mirrors are inside its simulated width, as they are inside the 2.0 m the engine gives a car.
//   up       by the same factor as across, so the cross-section keeps its shape. A single-track vehicle, whose wheels
//            are at the two ends of its length, is scaled up by the factor along instead (`side`): its side view
//            keeps its shape, and its wheels end where its length does.
//   along    stretches named in `keep` (a cab, a wheel arch) take the cross-section's factor, so that they keep their
//            proportions and a wheel fits its arch; the rest of the length takes up the difference. With nothing
//            kept, the whole length is scaled evenly.
//   wheels   are not deformed: they are moved with the body and scaled evenly by the vertical factor, so they stay
//            round and stand on the road.
//
// An articulated model (tractor and semitrailer) keeps the towing unit at the cross-section's factor from its front
// bumper back, and lengthens the trailer about the kingpin to make up the simulated length.
//
// Frame: the template's normalized frame, metres of the model: x to the left from the middle of the overall width, y
// up from the ground, z forward from the middle of the overall length.

/** Metres a folded mirror still stands out beyond the simulated width, on each side. */
export const MIRROR_STUB = 0.05;

/** What is known about a model that the fit needs, in metres of the model (the normalized frame above). */
export interface FitSpec {
  /**
   * Half the width of the body proper. What stands out beyond it is folded in to MIRROR_STUB. Left out: the overall
   * half-width, mirrors included, is what is scaled to the simulated width.
   */
  bodyHalf?: number;
  /** Stretches of the length [rear, front] that keep the cross-section's factor, in order from the rear. */
  keep?: readonly (readonly [number, number])[];
  /** An articulated model: where its kingpin is along the length. The towing unit is everything ahead of the trailer. */
  kingpin?: number;
  /** Keep the side view's proportions, not the cross-section's: up, and the wheels, by the factor along the length. */
  side?: boolean;
}

/** Overall size of a model at rest. */
export interface ModelBox {
  length: number;
  width: number;
  height: number;
}

export interface Fit {
  /** Factors on the body: across, up, and along where the length is not kept (the whole of it when nothing is). */
  sx: number;
  sy: number;
  sz: number;
  /** Factor along the kept stretches (the cross-section's), and along a trailer. */
  kept: number;
  trailer: number;
  /** Even factor on every wheel. */
  wheel: number;
  /** A point's coordinates after the fit. `trailer` true: a point of the trailer (lengthened about the kingpin). */
  x(x: number): number;
  y(y: number): number;
  z(z: number, trailer?: boolean): number;
  /** The factor along the length at a point (for surface normals). */
  dz(z: number, trailer?: boolean): number;
  /** What is drawn: overall length, width of the body, overall width (folded mirrors included), height. */
  drawn: { length: number; bodyWidth: number; width: number; height: number };
  /** Where the kingpin is after the fit (articulated models), metres forward of the middle of the length. */
  kingpin: number | null;
}

/** The fit of a model of a given overall size to a simulated footprint. Throws when the spec cannot be met. */
export function fitModel(box: ModelBox, to: { length: number; width: number }, spec: FitSpec = {}): Fit {
  const half = box.width / 2;
  const body = Math.min(spec.bodyHalf ?? half, half);
  const sx = to.width / 2 / body;
  const sy = spec.side ? to.length / box.length : sx;
  const stub = half > body + 1e-9 ? MIRROR_STUB : 0;
  const x = (v: number): number => {
    const a = Math.abs(v);
    if (a <= body) return v * sx;
    return Math.sign(v) * (to.width / 2 + ((a - body) / (half - body)) * stub);
  };
  const rear = -box.length / 2;
  const front = box.length / 2;
  let z: Fit['z'];
  let dz: Fit['dz'];
  let sz: number;
  let trailer = 1;
  let kingpin: number | null = null;
  if (spec.kingpin !== undefined) {
    // The towing unit keeps its proportions from the front bumper back; the trailer makes up the length.
    const k = spec.kingpin;
    const k2 = to.length / 2 - sy * (front - k);
    trailer = (k2 + to.length / 2) / (k - rear);
    if (!(trailer > 0)) throw new Error('fitModel: the towing unit alone is longer than the simulated vehicle');
    sz = sy;
    kingpin = k2;
    z = (v, onTrailer = false) => (onTrailer ? k2 + trailer * (v - k) : to.length / 2 - sy * (front - v));
    dz = (_v, onTrailer = false) => (onTrailer ? trailer : sy);
  } else {
    const keep = (spec.keep ?? []).map(([a, b]) => [Math.max(rear, a), Math.min(front, b)] as const);
    let kept = 0;
    let last = rear;
    for (const [a, b] of keep) {
      if (!(b > a) || a < last - 1e-9) throw new Error('fitModel: kept stretches must be in order and not overlap');
      kept += b - a;
      last = b;
    }
    const free = box.length - kept;
    sz = free > 1e-9 ? (to.length - sy * kept) / free : to.length / box.length;
    if (!(sz > 0)) throw new Error('fitModel: the kept stretches alone are longer than the simulated vehicle');
    // Breakpoints from the rear: model position, fitted position, and the factor from there on.
    const marks: { at: number; to: number; factor: number }[] = [{ at: rear, to: -to.length / 2, factor: sz }];
    const push = (at: number, factor: number): void => {
      const m = marks[marks.length - 1];
      marks.push({ at, to: m.to + (at - m.at) * m.factor, factor });
    };
    for (const [a, b] of keep) {
      push(a, sy);
      push(b, sz);
    }
    const mark = (v: number): (typeof marks)[number] => {
      let m = marks[0];
      for (const k of marks) if (v >= k.at) m = k;
      return m;
    };
    z = (v) => {
      const m = mark(v);
      return m.to + (v - m.at) * m.factor;
    };
    dz = (v) => mark(v).factor;
  }
  return {
    sx,
    sy,
    sz,
    kept: sy,
    trailer,
    wheel: sy,
    x,
    y: (v) => v * sy,
    z,
    dz,
    drawn: { length: to.length, bodyWidth: to.width, width: to.width + 2 * stub, height: box.height * sy },
    kingpin,
  };
}
