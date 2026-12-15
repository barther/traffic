// How a vehicle, which the engine knows as a length and a width at a distance along a path, lies on the ground: one
// rigid body, or two for a tractor and semitrailer (data/traffic/vehicle-bodies.json). A rigid body is the chord of
// the line the vehicle drives through two points that stand for its axles; a trailer hangs from the kingpin its
// tractor carries and its rear end is kept on the line, so that its tail does not swing out of the lane. Pure geometry, shared by the scene's view of the engine (src/site/live.ts),
// the footprint detector and, in versions that keep vehicles of different paths apart on the ground (KI-37), the
// engine itself: what is drawn, what is tested and what the engine reserves are the same rectangles.
//
// What this does not model, and says so: the off-tracking of a real rear axle or trailer, which cuts further inside
// a curve than a chord of the line does. Here every point that carries a body is on the line the front drove.
import data from '../../data/traffic/vehicle-bodies.json' with { type: 'json' };

/** An oriented rectangle on the ground: its centre (site metres) and heading (radians counter-clockwise from east). */
export interface Rect {
  x: number;
  y: number;
  heading: number;
  length: number;
  width: number;
}

/** A rigid body of a vehicle, in metres behind its front bumper: its two ends and the two points kept on the line. */
export interface BodySpec {
  front: number;
  rear: number;
  a: number;
  b: number;
}

/** The articulation of the tractor and semitrailer, metres behind the front bumper (the data, as plain numbers). */
export const ARTICULATION = Object.freeze({
  steerAxle: data.semi.steerAxle.value,
  kingpin: data.semi.kingpin.value,
  tractorRear: data.semi.tractorRear.value,
  trailerFront: data.semi.trailerFront.value,
  trailerRearPoint: data.semi.trailerRearPoint.value,
});

const RIGID = Object.freeze({ frontPoint: data.rigid.frontPoint.value, rearPoint: data.rigid.rearPoint.value });

/** The bodies of a vehicle of a type and length, leading body first. */
export function bodySpecs(type: string, len: number): BodySpec[] {
  if (type === 'semi')
    return [
      { front: 0, rear: ARTICULATION.tractorRear, a: ARTICULATION.steerAxle, b: ARTICULATION.kingpin },
      { front: ARTICULATION.trailerFront, rear: len, a: ARTICULATION.kingpin, b: len },
    ];
  return [{ front: 0, rear: len, a: RIGID.frontPoint * len, b: RIGID.rearPoint * len }];
}

/**
 * Lays bodies on the ground. `at(back)` is the point of the line the vehicle drives, `back` metres behind its front
 * bumper along that line (through any change of path it has made), with the direction of travel there as a unit
 * vector, used only where the two points of a body coincide. The first body is the chord through its two points; each
 * later body runs from the rear point of the body ahead, where that body carries it (the kingpin), to its own rear
 * point on the line.
 */
export function layBodies(
  specs: readonly BodySpec[],
  width: number,
  at: (back: number) => { x: number; y: number; ux: number; uy: number },
): Rect[] {
  const out: Rect[] = [];
  let hx = 0;
  let hy = 0;
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const b = at(spec.b);
    let ax = hx;
    let ay = hy;
    if (i === 0) {
      const a = at(spec.a);
      ax = a.x;
      ay = a.y;
    }
    let ux = ax - b.x;
    let uy = ay - b.y;
    const n = Math.hypot(ux, uy);
    if (n > 1e-6) {
      ux /= n;
      uy /= n;
    } else {
      ux = b.ux;
      uy = b.uy;
    }
    // The body's middle lies behind its front point by the distance between the two along the body.
    const mid = (spec.front + spec.rear) / 2;
    const r: Rect = {
      x: ax - ux * (mid - spec.a),
      y: ay - uy * (mid - spec.a),
      heading: Math.atan2(uy, ux),
      length: spec.rear - spec.front,
      width,
    };
    out.push(r);
    // The next body hangs from this one's rear point, wherever this body carries it.
    hx = r.x - ux * (spec.b - mid);
    hy = r.y - uy * (spec.b - mid);
  }
  return out;
}
