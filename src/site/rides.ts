// Rides for the driver's-eye camera while no simulated vehicle exists in the page: a line a camera travels along lane
// centrelines of the lane model, at the speed limit, so that an approach (the crossing above all) can be seen from a
// driver's seat.
//
// A ride is a camera path and nothing more. It is not a movement path of the simulation (those are derived in
// paths.ts and belong to the engine), no vehicle follows it, and it turns nowhere: each ride keeps to the lanes of one
// road, and where they stop at a junction it continues straight to the lane beyond.
import { Line } from './actors/ground.ts';
import { locate, valueAt, type Roadway, type XY } from './roadway.ts';

const MPH = 0.44704;

export interface RideSpec {
  id: string;
  label: string;
  /** Lanes in the order driven; all on one alignment. */
  lanes: string[];
  /** Speed of the ride, m/s, and what it rests on. */
  speed: number;
  speedBasis: string;
}

/**
 * The approaches offered. Speeds: 35 mph on Sweetwater Road is the posted speed the study documents record; 35 mph
 * on US 78 is OpenStreetMap's tag for the segments at the junction (a cross-check source, not a measurement); Temple
 * Street has no recorded limit and 25 mph is assumed.
 */
export const RIDES: readonly RideSpec[] = [
  {
    id: 'sweetwater-sb',
    label: 'Sweetwater Road southbound, from the north',
    lanes: ['sww-n-sb-north', 'sww-n-sb', 'sww-x-sb-box', 'sww-x-sb-us78', 'sww-s-sb'],
    speed: 35 * MPH,
    speedBasis: '35 mph posted (study documents)',
  },
  {
    id: 'sweetwater-nb',
    label: 'Sweetwater Road northbound, from the south',
    lanes: ['sww-s-nb', 'sww-x-nb-bar', 'sww-x-nb', 'sww-n-nb'],
    speed: 35 * MPH,
    speedBasis: '35 mph posted (study documents)',
  },
  {
    id: 'temple-wb',
    label: 'Temple Street westbound, to its stop line',
    lanes: ['temple-wb'],
    speed: 25 * MPH,
    speedBasis: '25 mph assumed (no limit recorded)',
  },
  {
    id: 'us78-eb',
    label: 'US 78 eastbound',
    lanes: ['us78w-eb-through', 'us78e-eb'],
    speed: 35 * MPH,
    speedBasis: '35 mph (OpenStreetMap tag, a cross-check source)',
  },
  {
    id: 'us78-wb',
    label: 'US 78 westbound',
    lanes: ['us78e-wb', 'us78w-wb'],
    speed: 35 * MPH,
    speedBasis: '35 mph (OpenStreetMap tag, a cross-check source)',
  },
];

/** The middle of a lane's marked width at each of its stations, in the direction of travel. */
export function laneLine(r: Roadway, id: string): XY[] {
  const lane = r.lanes.find((l) => l.spec.id === id);
  if (!lane) throw new Error(`The roadway has no lane '${id}'`);
  const spec = lane.spec;
  return lane.centreStations.map((s, i) => {
    // Where the pavement is wider than the marked lane, a single file keeps to the marked part.
    if (!spec.markedEdge) return lane.centre[i];
    return locate(lane.alignment, s, (valueAt(spec.a, s) + valueAt(spec.markedEdge, s)) / 2).xy;
  });
}

/** The line of a ride: its lanes' centrelines joined end to end, with corners eased where one lane meets the next. */
export function rideLine(r: Roadway, spec: RideSpec): Line {
  let points: XY[] = [];
  for (const id of spec.lanes) points.push(...laneLine(r, id));
  // Drop repeated points, then round the joins (two passes of corner cutting, ends kept).
  points = points.filter((p, i) => i === 0 || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.05);
  for (let pass = 0; pass < 2; pass++) {
    const next: XY[] = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      next.push(
        [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
        [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75],
      );
    }
    next.push(points[points.length - 1]);
    points = next;
  }
  return new Line(points);
}
