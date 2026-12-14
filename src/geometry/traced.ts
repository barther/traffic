// The traced geometry dataset (data/reference/traced-geometry.json): its types, its coordinate frames, the measures
// taken on its polylines and its topology checks.
//
// The dataset is an optional reference layer: paths, curbs, rails, markings and stop bars digitized over imagery by
// the requester (the handoff package of 14 December 2026). Nothing in it has been surveyed or checked in the field,
// and the simulation engine does not read it. It is drawn over the 3D view on request (rendering/traced-overlay.ts)
// and compared with the model's geometry by scripts/geometry/traced-geometry-review.ts.
//
// Three frames meet here:
//
//   traced local  metres, right-handed seen from above: +X bears 068 degrees, +Y bears 338 degrees, origin at the
//                 dataset's lon/lat. A WGS84 azimuthal equidistant projection about the origin, rotated by 22 degrees.
//   model         the simulation's drawing coordinates, metres: x east, y SOUTH (screen coordinates, so the frame is
//                 left-handed seen from above). The "true layout" variant is what geometry/coordinates.ts warp()
//                 returns: each leg bent to its angle. The model's own north arrow puts "up" at bearing 338.97 degrees.
//   scene         Three.js: (model x - 60, height, model y - 100).
//
// Traced local to model is a translation and a mirror of the Y axis, with no rotation and no scale: both frames are in
// metres, and their axes agree within one degree (338 against 338.97). The translation puts the point where the
// traced Sweetwater centreline meets the centreline of the traced track on the model's own crossing point. Everything
// else is then free to differ, and does: see docs/engineering/traced-geometry.md.

/** A point, [x, y], in metres. */
export type XY = number[];

export interface TracedFrame {
  /** PROJ definition of the unrotated projection. */
  projection: string;
  /** Origin, [longitude, latitude] in WGS84 degrees. */
  originLonLat: number[];
  /** Rotation applied to (east, north) after projecting, degrees (negative: clockwise seen from above). */
  rotationDegrees: number;
  /** Compass bearing of the +X axis, degrees. */
  xBearing: number;
  /** Compass bearing of the +Y axis, degrees. */
  yBearing: number;
  /** Elevation of height zero, feet NAVD88. */
  originNavd88Ft: number;
  units: string;
  /** How a Three.js scene in this frame orders (x, y, height). */
  threejsXyz: string[];
}

export interface TracedLine {
  name: string;
  xy: XY[];
}

export interface TracedPolygon {
  name: string;
  /** Closed ring: the last point repeats the first. */
  ring: XY[];
}

export interface TracedPath extends TracedLine {
  /** True if the package reversed the traced vertex order to make the path run in its direction of travel. */
  reversed: boolean;
  /** Length in the package's editing grid (EPSG:2240), US survey feet. */
  gridLengthUSft: number;
}

export interface TracedJoin {
  /** The turning path. */
  turn: string;
  /** Which end of the turning path. */
  endpoint: string;
  /** The path it shares a vertex with. */
  sharedPath: string;
  /** Zero-based index of the shared vertex on sharedPath. */
  vertex: number;
  xy: XY;
}

export interface TracedControlPoint {
  layer: string;
  name: string;
  vertex: number;
  lonLat: number[];
  xy: XY;
}

export interface TracedTerrain {
  /** The square the terrain mesh covers, traced local metres. */
  coverage: { xMin: number; xMax: number; yMin: number; yMax: number };
  /** Spacing of the heights along each path, metres of path length. */
  pathHeightStep: number;
  /**
   * Height above the frame's origin elevation at every pathHeightStep along each path, from its start; null where the
   * path is outside the mesh. Bilinear in the package's 1 m grid of lidar ground returns.
   */
  pathHeights: Record<string, (number | null)[]>;
  /**
   * Where the terrain mesh shows the track bed against the traced rails: [traced X, centre of the bed minus the
   * centreline of the traced rails in traced Y, width of the bed], metres. The rule is recorded beside the samples.
   */
  trackBed: { rule: string; samples: number[][] };
}

export interface TracedGeometry {
  id: string;
  version: string;
  frame: TracedFrame;
  layers: {
    curbs: TracedLine[];
    rails: TracedLine[];
    markings: TracedLine[];
    stopBars: TracedPolygon[];
    paths: TracedPath[];
  };
  joins: TracedJoin[];
  controlPoints: TracedControlPoint[];
  terrain: TracedTerrain;
}

/** The sixteen traced paths and the simulation path each one traces (src/geometry/paths.ts). */
export const TRACED_MODEL_PATHS: Readonly<Record<string, string>> = Object.freeze({
  'North Travel': 'NB',
  'South Travel': 'SB',
  'East Travel': 'EB0',
  'West Travel': 'WB0',
  'East to North Travel': 'EL',
  'East to South Travel': 'ER',
  'West to South Travel': 'WL',
  'West to North Travel': 'WR',
  'South to West Travel': 'SR',
  'South to East Travel': 'SL',
  'North to West Travel': 'NL',
  'North to East Travel': 'NR',
  'North to Temple Travel': 'TE',
  'Temple to South Travel': 'TL',
  'Temple to North Travel': 'TR',
  'South to Temple Travel': 'TW',
});

/** How the overlay and the review group the paths. */
export type PathGroup = 'through' | 'us78-turn' | 'local-turn';

export function pathGroup(name: string): PathGroup {
  if (!name.includes(' to ')) return 'through';
  return name.startsWith('East ') || name.startsWith('West ') ? 'us78-turn' : 'local-turn';
}

// ---------------------------------------------------------------------------------------------------------------
// Geodetic: WGS84 longitude and latitude to the traced local frame
// ---------------------------------------------------------------------------------------------------------------

const WGS84_A = 6378137;
const WGS84_F = 1 / 298.257223563;
const RAD = Math.PI / 180;

/**
 * Geodesic from point 1 to point 2 on the WGS84 ellipsoid (Vincenty's inverse formula): distance in metres and the
 * azimuth at point 1 in radians clockwise from north. Accurate to well under a millimetre at the few hundred metres
 * this dataset spans; not meant for nearly antipodal points.
 */
export function geodesicInverse(
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number,
): { distance: number; azimuth: number } {
  const b = WGS84_A * (1 - WGS84_F);
  const U1 = Math.atan((1 - WGS84_F) * Math.tan(lat1 * RAD));
  const U2 = Math.atan((1 - WGS84_F) * Math.tan(lat2 * RAD));
  const L = (lon2 - lon1) * RAD;
  const sU1 = Math.sin(U1);
  const cU1 = Math.cos(U1);
  const sU2 = Math.sin(U2);
  const cU2 = Math.cos(U2);
  let lambda = L;
  let sinSigma = 0;
  let cosSigma = 1;
  let sigma = 0;
  let cos2Alpha = 1;
  let cos2SigmaM = 0;
  for (let i = 0; i < 100; i++) {
    const sl = Math.sin(lambda);
    const cl = Math.cos(lambda);
    sinSigma = Math.hypot(cU2 * sl, cU1 * sU2 - sU1 * cU2 * cl);
    if (sinSigma === 0) return { distance: 0, azimuth: 0 };
    cosSigma = sU1 * sU2 + cU1 * cU2 * cl;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cU1 * cU2 * sl) / sinSigma;
    cos2Alpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cos2Alpha === 0 ? 0 : cosSigma - (2 * sU1 * sU2) / cos2Alpha;
    const C = (WGS84_F / 16) * cos2Alpha * (4 + WGS84_F * (4 - 3 * cos2Alpha));
    const next =
      L +
      (1 - C) *
        WGS84_F *
        sinAlpha *
        (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    const done = Math.abs(next - lambda) < 1e-14;
    lambda = next;
    if (done) break;
  }
  const u2 = (cos2Alpha * (WGS84_A * WGS84_A - b * b)) / (b * b);
  const A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const dSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
  const distance = b * A * (sigma - dSigma);
  const azimuth = Math.atan2(cU2 * Math.sin(lambda), cU1 * sU2 - sU1 * cU2 * Math.cos(lambda));
  return { distance, azimuth };
}

/**
 * WGS84 longitude and latitude to the traced local frame: the azimuthal equidistant projection about the frame's
 * origin (distance and azimuth of the geodesic from the origin), then the frame's rotation.
 */
export function geodeticToLocal(lon: number, lat: number, frame: TracedFrame): XY {
  const g = geodesicInverse(frame.originLonLat[0], frame.originLonLat[1], lon, lat);
  const east = g.distance * Math.sin(g.azimuth);
  const north = g.distance * Math.cos(g.azimuth);
  const r = -frame.rotationDegrees * RAD;
  return [east * Math.cos(r) + north * Math.sin(r), -east * Math.sin(r) + north * Math.cos(r)];
}

/** Compass bearing, degrees in [0, 360), of a direction given in the traced local frame. */
export function localBearing(dx: number, dy: number, frame: TracedFrame): number {
  const r = -frame.rotationDegrees * RAD;
  // Inverse of the rotation in geodeticToLocal: back to (east, north).
  const east = dx * Math.cos(r) - dy * Math.sin(r);
  const north = dx * Math.sin(r) + dy * Math.cos(r);
  return (Math.atan2(east, north) / RAD + 360) % 360;
}

// ---------------------------------------------------------------------------------------------------------------
// Polylines
// ---------------------------------------------------------------------------------------------------------------

export function distance(a: XY, b: XY): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export function polylineLength(line: XY[]): number {
  let s = 0;
  for (let i = 1; i < line.length; i++) s += distance(line[i - 1], line[i]);
  return s;
}

/** Distance along the line to its vertex i. */
export function stationOfVertex(line: XY[], i: number): number {
  return polylineLength(line.slice(0, i + 1));
}

/** The point at distance s along the line (clamped to its ends) and the unit direction of travel there. */
export function pointAt(line: XY[], s: number): { xy: XY; dir: XY } {
  let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = distance(a, b);
    if (len === 0) continue;
    if (s <= acc + len || i === line.length - 1) {
      const t = Math.max(0, Math.min(1, (s - acc) / len));
      return {
        xy: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len],
      };
    }
    acc += len;
  }
  return { xy: line[0], dir: [1, 0] };
}

export interface Projection {
  /** Distance along the line to the nearest point. */
  station: number;
  /** Signed distance from the line: positive to the LEFT of the direction of travel (in a right-handed frame). */
  offset: number;
  xy: XY;
}

/** The nearest point of the line to p. */
export function project(line: XY[], p: XY): Projection {
  let best: Projection = { station: 0, offset: Infinity, xy: line[0] };
  let bestD = Infinity;
  let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const len = Math.sqrt(len2);
    if (len === 0) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
    const q: XY = [a[0] + dx * t, a[1] + dy * t];
    const d = distance(p, q);
    if (d < bestD) {
      bestD = d;
      const cross = dx * (p[1] - a[1]) - dy * (p[0] - a[0]);
      best = { station: acc + t * len, offset: cross >= 0 ? d : -d, xy: q };
    }
    acc += len;
  }
  return best;
}

export interface Crossing {
  /** Distance along the path to the crossing. */
  station: number;
  xy: XY;
}

/** Where the path crosses the line (or the ring of a polygon), in order along the path. */
export function crossings(path: XY[], line: XY[]): Crossing[] {
  const out: Crossing[] = [];
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1];
    const q = path[i];
    const rx = q[0] - p[0];
    const ry = q[1] - p[1];
    const len = Math.hypot(rx, ry);
    for (let j = 1; j < line.length; j++) {
      const a = line[j - 1];
      const b = line[j];
      const sx = b[0] - a[0];
      const sy = b[1] - a[1];
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den;
      const u = ((a[0] - p[0]) * ry - (a[1] - p[1]) * rx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1)
        out.push({ station: acc + t * len, xy: [p[0] + t * rx, p[1] + t * ry] });
    }
    acc += len;
  }
  return out.sort((x, y) => x.station - y.station);
}

// ---------------------------------------------------------------------------------------------------------------
// Alignment with the model
// ---------------------------------------------------------------------------------------------------------------

/**
 * The model's crossing point: the Sweetwater centreline (x 60, midway between the southbound lane at 58.4 and the
 * northbound lane at 61.6) on the centreline of the track (y 88.1, midway between trkN 85.1 and trkS 91.1, where the
 * renderers draw the train).
 */
export const MODEL_CROSSING: Readonly<{ x: number; y: number }> = Object.freeze({ x: 60, y: 88.1 });

/** Names of the traced features the alignment is anchored on. */
export const ALIGNMENT_FEATURES = Object.freeze({
  /** The centreline stripes either side of the track: 2 ends north of it, 3 starts south of it. */
  centrelineNorth: 'centerline sweetwater 2',
  centrelineSouth: 'centerline sweetwater 3',
  rails: ['north rail', 'south rail'],
});

function byName<T extends { name: string }>(list: T[], name: string): T {
  const f = list.find((x) => x.name === name);
  if (!f) throw new Error(`Traced geometry has no feature named '${name}'`);
  return f;
}

export function pathNamed(g: TracedGeometry, name: string): TracedPath {
  return byName(g.layers.paths, name);
}

/**
 * The traced crossing point: where the Sweetwater centreline, carried straight across the gap its stripes leave at
 * the track, meets the line midway between the two traced rails.
 */
export function tracedCrossing(g: TracedGeometry): XY {
  const north = byName(g.layers.markings, ALIGNMENT_FEATURES.centrelineNorth).xy;
  const south = byName(g.layers.markings, ALIGNMENT_FEATURES.centrelineSouth).xy;
  // The two stripe ends nearest each other bracket the track.
  let a = north[0];
  let b = south[0];
  let gap = Infinity;
  for (const p of north)
    for (const q of south) {
      const d = distance(p, q);
      if (d < gap) {
        gap = d;
        a = p;
        b = q;
      }
    }
  const hits = ALIGNMENT_FEATURES.rails.map((name) => {
    const c = crossings([a, b], byName(g.layers.rails, name).xy);
    if (c.length !== 1) throw new Error(`The traced centreline crosses '${name}' ${c.length} times, expected once`);
    return c[0].xy;
  });
  return [(hits[0][0] + hits[1][0]) / 2, (hits[0][1] + hits[1][1]) / 2];
}

export interface Alignment {
  /** model x = local x + dx */
  dx: number;
  /** model y = dy - local y */
  dy: number;
}

export function modelAlignment(g: TracedGeometry): Alignment {
  const c = tracedCrossing(g);
  return { dx: MODEL_CROSSING.x - c[0], dy: MODEL_CROSSING.y + c[1] };
}

/** Traced local to the model's true-layout coordinates (x east, y south). */
export function localToModel(p: XY, a: Alignment): XY {
  return [p[0] + a.dx, a.dy - p[1]];
}

/** Model coordinates to the Three.js scene's ground plane, [x, z] (render.ts places everything at x - 60, y - 100). */
export function modelToScene(p: XY): XY {
  return [p[0] - 60, p[1] - 100];
}

// ---------------------------------------------------------------------------------------------------------------
// Topology
// ---------------------------------------------------------------------------------------------------------------

/** The joins a path-connected network of these sixteen paths must have, as "turn endpoint > shared path". */
export const EXPECTED_JOINS: readonly string[] = Object.freeze([
  'East to North Travel start > East Travel',
  'East to North Travel end > North Travel',
  'East to South Travel start > East Travel',
  'East to South Travel end > South Travel',
  'West to South Travel start > West Travel',
  'West to South Travel end > South Travel',
  'West to North Travel start > West Travel',
  'West to North Travel end > North Travel',
  'South to West Travel start > South Travel',
  'South to West Travel end > West Travel',
  'South to East Travel start > South Travel',
  'South to East Travel end > East Travel',
  'North to West Travel start > North Travel',
  'North to West Travel end > West Travel',
  'North to East Travel start > North Travel',
  'North to East Travel end > East Travel',
  'North to Temple Travel start > North Travel',
  'Temple to South Travel end > South Travel',
  'Temple to North Travel start > Temple to South Travel',
  'Temple to North Travel end > North Travel',
  'South to Temple Travel start > South Travel',
  'South to Temple Travel end > North to Temple Travel',
]);

/** Unit direction of the path as it leaves (end 'start') or arrives (end 'end'). */
function endDirection(line: XY[], end: string): XY {
  const [a, b] = end === 'start' ? [line[0], line[1]] : [line[line.length - 2], line[line.length - 1]];
  const len = distance(a, b) || 1;
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
}

/** Unit direction of the path through its vertex i (the chord between its neighbours). */
function vertexDirection(line: XY[], i: number): XY {
  const a = line[Math.max(0, i - 1)];
  const b = line[Math.min(line.length - 1, i + 1)];
  const len = distance(a, b) || 1;
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
}

export interface JoinCheck {
  join: TracedJoin;
  /** Distance between the turn's endpoint and the shared vertex, metres (0 when they are the same coordinates). */
  gap: number;
  /**
   * Cosine of the angle between the turn's direction at this end and the shared path's direction at the vertex:
   * positive when the turn leaves, or merges, with the flow of the shared path.
   */
  alignment: number;
  /** Distance along the shared path to the vertex. */
  station: number;
}

export function checkJoin(g: TracedGeometry, join: TracedJoin): JoinCheck {
  const turn = pathNamed(g, join.turn).xy;
  const shared = pathNamed(g, join.sharedPath).xy;
  const end = join.endpoint === 'start' ? turn[0] : turn[turn.length - 1];
  const v = shared[join.vertex];
  const d = endDirection(turn, join.endpoint);
  const sd = vertexDirection(shared, join.vertex);
  return {
    join,
    gap: v ? Math.max(distance(end, v), distance(end, join.xy)) : Infinity,
    alignment: d[0] * sd[0] + d[1] * sd[1],
    station: v ? stationOfVertex(shared, join.vertex) : NaN,
  };
}

/**
 * Structural problems of the traced network; an empty list means the sixteen paths, their directions and their
 * twenty-two joins are as the package describes them.
 */
export function topologyProblems(g: TracedGeometry): string[] {
  const out: string[] = [];
  const names = g.layers.paths.map((p) => p.name);
  const expected = Object.keys(TRACED_MODEL_PATHS);
  for (const n of expected) if (!names.includes(n)) out.push(`missing path: ${n}`);
  for (const n of names) if (!expected.includes(n)) out.push(`unexpected path: ${n}`);
  if (new Set(names).size !== names.length) out.push('duplicate path names');
  for (const p of g.layers.paths) {
    if (p.xy.length < 2) out.push(`${p.name}: fewer than two vertices`);
    for (let i = 1; i < p.xy.length; i++)
      if (distance(p.xy[i - 1], p.xy[i]) === 0) out.push(`${p.name}: repeated vertex ${i}`);
  }
  const have = g.joins.map((j) => `${j.turn} ${j.endpoint} > ${j.sharedPath}`);
  for (const j of EXPECTED_JOINS) if (!have.includes(j)) out.push(`missing join: ${j}`);
  for (const j of have) if (!EXPECTED_JOINS.includes(j)) out.push(`unexpected join: ${j}`);
  if (new Set(have).size !== have.length) out.push('duplicate joins');
  for (const join of g.joins) {
    if (!names.includes(join.turn) || !names.includes(join.sharedPath)) continue;
    const c = checkJoin(g, join);
    const id = `${join.turn} ${join.endpoint} > ${join.sharedPath}`;
    if (!(c.gap === 0)) out.push(`${id}: endpoint is ${c.gap} m from vertex ${join.vertex}`);
    if (!(c.alignment > 0)) out.push(`${id}: runs against the shared path (cosine ${c.alignment.toFixed(2)})`);
  }
  return out;
}

/** Whether a traced local point is inside the terrain mesh. */
export function insideTerrain(p: XY, t: TracedTerrain): boolean {
  const c = t.coverage;
  return p[0] >= c.xMin && p[0] <= c.xMax && p[1] >= c.yMin && p[1] <= c.yMax;
}
