// Where the two bodies of an articulated vehicle stand on a line, as a function of how far along it the front bumper
// is: pure geometry, with no state and no time, so the same place on the line gives the same two bodies at any frame
// rate. The towing unit has its two axles on the line. The trailer is pulled by its kingpin and its axles never slide
// sideways (a tractrix), so in a turn it tracks inside the towing unit, as a real one does.
//
// The result is the VehicleView.bodies the scene draws (types.ts, vehicles.ts) and the two rectangles a footprint of
// the combination is made of. The lengths come from articulationOf() (fleet.ts): the simulation itself knows only the
// overall length and width of the vehicle.
import { beyondWheelbase } from '../../geometry/wheelbase.ts';
import type { Articulation } from './fleet.ts';
import type { VehicleBodyView } from './types.ts';

/** A point of the line the vehicle follows, by distance along it. It may be asked for distances before its start. */
export type LineAt = (distance: number) => { x: number; y: number };

/** Steps of the kingpin's travel the trailer is followed over, metres. */
const STEP = 0.5;
/** How far back the trailer is followed from, in lengths of kingpin to trailer axles: further back changes nothing. */
const REACHES = 5;

/**
 * The towing unit and the trailer of an articulated vehicle whose front bumper is `front` metres along a line: each
 * as the centre, heading, length and width of its rectangle.
 */
export function articulatedBodies(a: Articulation, at: LineAt, front: number): VehicleBodyView[] {
  const wheelbase = a.rearAxles - a.frontAxle;
  /**
   * The towing unit with its bumper at a distance: the point of its rear axles, and its heading. Its steered axle is
   * on the line where the line has it; its rear axles are on the line a wheelbase behind, measured straight (the
   * unit is rigid: on a curve that is a little further back along the line than on a straight).
   */
  const unit = (bumper: number): { x: number; y: number; cos: number; sin: number } => {
    const f = at(bumper - a.frontAxle);
    let near = bumper - a.rearAxles;
    let far = near - 0.3 * wheelbase;
    let r = at(near);
    // On a straight that is the place already; on a curve it is found by halving.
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
  /** The kingpin: on the towing unit's line, ahead of its rear axles (or behind them) by the difference. */
  const pin = (u: ReturnType<typeof unit>): { x: number; y: number } => ({
    x: u.x + u.cos * (a.rearAxles - a.kingpin),
    y: u.y + u.sin * (a.rearAxles - a.kingpin),
  });
  const reach = a.trailerAxles - a.kingpin;
  // Followed from far enough back, standing straight behind the towing unit there.
  const steps = Math.ceil((REACHES * reach) / STEP);
  let u = unit(front - steps * STEP);
  let k = pin(u);
  let ax = k.x - u.cos * reach;
  let ay = k.y - u.sin * reach;
  for (let i = steps - 1; i >= 0; i--) {
    u = unit(front - i * STEP);
    k = pin(u);
    const d = Math.hypot(k.x - ax, k.y - ay) || 1;
    ax = k.x - ((k.x - ax) / d) * reach;
    ay = k.y - ((k.y - ay) / d) * reach;
  }
  const tcos = (k.x - ax) / reach;
  const tsin = (k.y - ay) / reach;
  // Each rectangle's centre, from the point of it that is known: the rear axles, and the kingpin.
  const tractorMid = a.rearAxles - (a.tractor.front + a.tractor.rear) / 2;
  const trailerMid = a.kingpin - (a.trailer.front + a.trailer.rear) / 2;
  return [
    {
      position: { x: u.x + u.cos * tractorMid, y: u.y + u.sin * tractorMid },
      heading: Math.atan2(u.sin, u.cos),
      length: a.tractor.length,
      width: a.width,
    },
    {
      position: { x: k.x + tcos * trailerMid, y: k.y + tsin * trailerMid },
      heading: Math.atan2(tsin, tcos),
      length: a.trailer.length,
      width: a.width,
    },
  ];
}
