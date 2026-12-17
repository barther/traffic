// How a vehicle, which the engine knows as a length and a width at a distance along a path, lies on the ground: one
// rigid body, or two for a tractor and semitrailer (data/traffic/vehicle-bodies.json). A rigid body is the chord of
// the line the vehicle drives through two points that stand for its axles. A tractor has its two axles on the line,
// and its trailer is pulled by the kingpin with its axles never sliding sideways, so that in a turn the trailer
// tracks inside the tractor as a real one does. Pure geometry, shared by the scene's view of the engine (src/site/live.ts),
// the footprint detector and, in versions that keep vehicles of different paths apart on the ground (KI-37), the
// engine itself: what is drawn, what is tested and what the engine reserves are the same rectangles.
//
// What this does not model, and says so: the off-tracking of the rear axle of a rigid vehicle, and steering: every
// vehicle follows the one line of its path, so a combination too long for a turn sweeps wherever that line takes it.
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
  driveAxles: data.semi.driveAxles.value,
  kingpin: data.semi.kingpin.value,
  tractorRear: data.semi.tractorRear.value,
  trailerFront: data.semi.trailerFront.value,
  trailerAxles: data.semi.trailerAxles.value,
});

const RIGID = Object.freeze({ frontPoint: data.rigid.frontPoint.value, rearPoint: data.rigid.rearPoint.value });

/** Whether a vehicle type is laid as two bodies. */
export const articulated = (type: string): boolean => type === 'semi';

/** The bodies of a rigid vehicle of a length (one body), leading body first. */
export function bodySpecs(_type: string, len: number): BodySpec[] {
  return [{ front: 0, rear: len, a: RIGID.frontPoint * len, b: RIGID.rearPoint * len }];
}

/**
 * The figures of the combination in the form the scene's own placement takes (articulatedBodies,
 * src/site/actors/articulation.ts), for a vehicle of a length and width: the same figures as ARTICULATION.
 */
export function combination(len: number, width: number) {
  const A = ARTICULATION;
  return {
    length: len,
    width,
    tractor: { front: 0, rear: A.tractorRear, length: A.tractorRear },
    trailer: { front: A.trailerFront, rear: len, length: len - A.trailerFront },
    kingpin: A.kingpin,
    frontAxle: A.steerAxle,
    rearAxles: A.driveAxles,
    trailerAxles: A.trailerAxles,
  };
}

/** Squared distances avoid a square root on each axle search iteration.
 * Keep the original comparison near a tie, where rounding can select a different half. */
export function beyondWheelbase(dx: number, dy: number, wheelbase: number): boolean {
  const distance2 = dx * dx + dy * dy;
  const limit2 = wheelbase * wheelbase;
  if (Math.abs(distance2 - limit2) <= 16 * Number.EPSILON * limit2) return Math.hypot(dx, dy) > wheelbase;
  return distance2 > limit2;
}

/** Steps of the kingpin's travel the trailer is followed over, metres, and from how many trailer reaches back. */
const STEP = 0.5;
const REACHES = 5;

/** How far behind its front bumper the line a combination drove still decides where its trailer is, metres. */
export const TRAILER_HISTORY =
  REACHES * (ARTICULATION.trailerAxles - ARTICULATION.kingpin) + ARTICULATION.driveAxles + STEP;

/**
 * Lays a tractor and semitrailer on the ground. `at(back)` is the point of the line the vehicle drives, `back` metres
 * behind its front bumper along that line. The tractor has its two axles on the line. The trailer is pulled by its
 * kingpin and its axles never slide sideways: it is followed, in steps of the kingpin's travel, from far enough back
 * that where it stood there no longer matters, so the same place on the line gives the same two bodies whatever came
 * before (no state, no time). The same rule, with the same figures, as the scene's own placement of the two bodies.
 */
export function layCombination(len: number, width: number, at: (back: number) => { x: number; y: number }): Rect[] {
  const A = ARTICULATION;
  const wheelbase = A.driveAxles - A.steerAxle;
  const reach = A.trailerAxles - A.kingpin;
  /** The tractor with its bumper `lag` metres behind where it is now: its driving axles and its heading. */
  const unit = (lag: number): { x: number; y: number; cos: number; sin: number } => {
    const f = at(lag + A.steerAxle);
    let near = lag + A.driveAxles;
    let far = near + 0.3 * wheelbase;
    let r = at(near);
    // On a straight that is the place already; on a curve the axles are a little further back along the line.
    const curved = Math.hypot(f.x - r.x, f.y - r.y) < wheelbase - 1e-9;
    for (let i = 0; curved && i < 26; i++) {
      const mid = (near + far) / 2;
      r = at(mid);
      if (beyondWheelbase(f.x - r.x, f.y - r.y, wheelbase)) far = mid;
      else near = mid;
    }
    const d = Math.hypot(f.x - r.x, f.y - r.y) || 1;
    return { x: r.x, y: r.y, cos: (f.x - r.x) / d, sin: (f.y - r.y) / d };
  };
  const steps = Math.ceil((REACHES * reach) / STEP);
  let u = unit(steps * STEP);
  let kx = u.x + u.cos * (A.driveAxles - A.kingpin);
  let ky = u.y + u.sin * (A.driveAxles - A.kingpin);
  let ax = kx - u.cos * reach;
  let ay = ky - u.sin * reach;
  for (let i = steps - 1; i >= 0; i--) {
    u = unit(i * STEP);
    kx = u.x + u.cos * (A.driveAxles - A.kingpin);
    ky = u.y + u.sin * (A.driveAxles - A.kingpin);
    const d = Math.hypot(kx - ax, ky - ay) || 1;
    ax = kx - ((kx - ax) / d) * reach;
    ay = ky - ((ky - ay) / d) * reach;
  }
  const tcos = (kx - ax) / reach;
  const tsin = (ky - ay) / reach;
  // Each rectangle's centre, from the point of it that is known: the driving axles, and the kingpin.
  const tractorMid = A.driveAxles - A.tractorRear / 2;
  const trailerMid = A.kingpin - (A.trailerFront + len) / 2;
  return [
    {
      x: u.x + u.cos * tractorMid,
      y: u.y + u.sin * tractorMid,
      heading: Math.atan2(u.sin, u.cos),
      length: A.tractorRear,
      width,
    },
    {
      x: kx + tcos * trailerMid,
      y: ky + tsin * trailerMid,
      heading: Math.atan2(tsin, tcos),
      length: len - A.trailerFront,
      width,
    },
  ];
}

/**
 * Lays rigid bodies on the ground. `at(back)` is the point of the line the vehicle drives, `back` metres behind its
 * front bumper along that line (through any change of path it has made), with the direction of travel there as a
 * unit vector, used only where the two points of a body coincide. Each body is the chord through its two points.
 */
export function layBodies(
  specs: readonly BodySpec[],
  width: number,
  at: (back: number) => { x: number; y: number; ux: number; uy: number },
): Rect[] {
  const out: Rect[] = [];
  for (const spec of specs) {
    const a = at(spec.a);
    const b = at(spec.b);
    let ux = a.x - b.x;
    let uy = a.y - b.y;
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
    out.push({
      x: a.x - ux * (mid - spec.a),
      y: a.y - uy * (mid - spec.a),
      heading: Math.atan2(uy, ux),
      length: spec.rear - spec.front,
      width,
    });
  }
  return out;
}
