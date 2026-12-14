// Reference geometry: datasets of the real intersection (paths, curbs, rails, markings, stop bars, terrain heights)
// that are kept apart from the simulation and can be swapped for one another. This module holds the dataset format,
// its coordinate frames, the measures taken on its lines, the checks of its structure and the rules for reading a
// dataset from a file the page did not ship with.
//
// A reference dataset is never an input of the simulation engine. It is drawn over the 3D view on request
// (rendering/reference-overlay.ts) and measured against the model's geometry by
// scripts/geometry/reference-geometry-review.ts. Each layer states its own provenance, because the layers of one
// dataset can come from different sources with different reuse terms.
//
// Three frames meet here:
//
//   local   the dataset's own frame: metres, right-handed seen from above, +X and +Y at the bearings the frame
//           states. A georeferenced dataset adds how the frame is tied to WGS84: an azimuthal equidistant projection
//           about an origin, then a rotation.
//   model   the simulation's drawing coordinates, metres: x east, y SOUTH (screen coordinates, so the frame is
//           left-handed seen from above). The "true layout" variant is what geometry/coordinates.ts warp() returns:
//           each leg bent to its angle. The model's own north arrow puts "up" at bearing 338.97 degrees.
//   scene   Three.js: (model x - 60, height, model y - 100).
//
// Local to model is a translation and a mirror of the Y axis, with no rotation and no scale. A dataset either gives
// the translation outright or names the features that anchor it: the point where its Sweetwater centreline meets the
// centreline of its track is put on the model's own crossing point. Everything else is then free to differ.

/** A point, [x, y], in metres. */
export type XY = number[];

/** The schema this module reads and writes. */
export const REFERENCE_SCHEMA = 'sweetwater-reference-geometry/2';

/** How a local frame is tied to WGS84. */
export interface GeodeticFrame {
  /** PROJ definition of the unrotated projection. */
  projection: string;
  /** Origin, [longitude, latitude] in WGS84 degrees. */
  originLonLat: number[];
  /** Rotation applied to (east, north) after projecting, degrees (negative: clockwise seen from above). */
  rotationDegrees: number;
  /** Elevation of height zero, feet NAVD88. */
  originNavd88Ft?: number;
}

export interface ReferenceFrame {
  units: string;
  /** Compass bearing of the +X axis, degrees. */
  xBearing: number;
  /** Compass bearing of the +Y axis, degrees. */
  yBearing: number;
  /** Present only when the dataset is georeferenced. */
  geodetic?: GeodeticFrame;
  note?: string;
}

/** Where a layer comes from and what may be done with it. Stated for every layer separately. */
export interface LayerProvenance {
  /** Ids of data/reference/sources.json for a dataset kept in the repository; free text otherwise. */
  sources: string[];
  /** A term of the registry's basis vocabulary (measured, derived, estimated, assumed, ...). */
  basis: string;
  /** A term of the registry's condition vocabulary (existing, proposed, model, ...). */
  condition: string;
  confidence: string;
  unit: string;
  /** How the layer was made. */
  method: string;
  /** The reuse terms of the layer, or that they have not been established. */
  reuse: string;
}

export interface ReferenceLine {
  name: string;
  /** What the feature is, for the review (ROLES); the overlay does not need it. */
  role?: string;
  xy: XY[];
}

export interface ReferencePolygon {
  name: string;
  role?: string;
  /** Closed ring: the last point repeats the first. */
  ring: XY[];
}

export interface ReferencePath extends ReferenceLine {
  /** The simulation path this path corresponds to (src/geometry/paths.ts), when it has one. */
  model?: string;
  /** True if the importer reversed the source vertex order to make the path run in its direction of travel. */
  reversed?: boolean;
  /** Length in the source's own grid, US survey feet, when the source has one. */
  gridLengthUSft?: number;
}

export interface Layer<T> {
  provenance: LayerProvenance;
  features: T[];
}

export interface ReferenceJoin {
  /** The turning path. */
  turn: string;
  /** Which end of the turning path: 'start' or 'end'. */
  endpoint: string;
  /** The path it shares a vertex with. */
  sharedPath: string;
  /** Zero-based index of the shared vertex on sharedPath. */
  vertex: number;
  xy: XY;
}

export interface ControlPoint {
  layer: string;
  name: string;
  vertex: number;
  lonLat: number[];
  xy: XY;
}

export interface ReferenceTerrain {
  provenance: LayerProvenance;
  /** The area the terrain covers, local metres. */
  coverage: { xMin: number; xMax: number; yMin: number; yMax: number };
  /** Spacing of the heights along each path, metres of path length. */
  pathHeightStep: number;
  /**
   * Height above the frame's zero at every pathHeightStep along each path, from its start; null where the path is
   * outside the terrain. Unknown is null, never zero.
   */
  pathHeights: Record<string, (number | null)[]>;
  /**
   * Where the terrain shows the track bed against the dataset's rails: [local X, centre of the bed minus the
   * centreline of the rails in local Y, width of the bed], metres. The rule is recorded beside the samples.
   */
  trackBed?: { rule: string; samples: number[][] };
}

/** How a dataset is placed on the model: by its anchor features, or by a stated translation. */
export type AlignmentSpec = { type: 'crossing' } | { type: 'fixed'; dx: number; dy: number };

export interface ReferenceGeometry {
  schema: string;
  id: string;
  version: string;
  title: string;
  description: string;
  frame: ReferenceFrame;
  alignment: AlignmentSpec;
  layers: {
    curbs: Layer<ReferenceLine>;
    rails: Layer<ReferenceLine>;
    markings: Layer<ReferenceLine>;
    stopBars: Layer<ReferencePolygon>;
    paths: Layer<ReferencePath>;
  };
  joins: ReferenceJoin[];
  controlPoints?: ControlPoint[];
  terrain?: ReferenceTerrain;
}

export const LINE_LAYERS = ['curbs', 'rails', 'markings', 'paths'] as const;

/**
 * Roles a feature can declare, so that the review knows which line is which without depending on what a source
 * happened to call it. A dataset need not have them all; the review reports what it cannot take.
 */
export const ROLES = Object.freeze({
  rails: ['rail.north', 'rail.south'],
  /** Sweetwater centreline stripes either side of the track: the anchors of a 'crossing' alignment. */
  centreline: ['centreline.sweetwater.north', 'centreline.sweetwater.south'],
  stopBars: [
    'stop.SB.rr',
    'stop.SB.us78',
    'stop.NB.rr',
    'stop.NB.us78',
    'stop.NL',
    'stop.EB',
    'stop.WB',
    'stop.temple',
  ],
  /** The marking between a turn lane and the lane beside it. */
  laneLines: ['laneLine.EL', 'laneLine.ER', 'laneLine.WL', 'laneLine.WR', 'laneLine.NL'],
  /** North curb of US 78 either side of Sweetwater, each running toward Sweetwater. */
  curbs: ['curb.us78.northwest', 'curb.us78.northeast'],
  other: ['centreline.temple'],
});

/** The simulation's sixteen paths (src/geometry/paths.ts). */
export const MODEL_PATHS: readonly string[] = Object.freeze([
  'SB',
  'NB',
  'EB0',
  'WB0',
  'EL',
  'ER',
  'WL',
  'WR',
  'NL',
  'NR',
  'SR',
  'SL',
  'TL',
  'TR',
  'TE',
  'TW',
]);

/** How the overlay and the review group the paths. */
export type PathGroup = 'through' | 'us78-turn' | 'local-turn' | 'other';

export function pathGroup(p: ReferencePath): PathGroup {
  const m = p.model;
  if (m === 'SB' || m === 'NB' || m === 'EB0' || m === 'WB0') return 'through';
  if (m === 'EL' || m === 'ER' || m === 'WL' || m === 'WR') return 'us78-turn';
  return m && MODEL_PATHS.includes(m) ? 'local-turn' : 'other';
}

// ---------------------------------------------------------------------------------------------------------------
// Geodetic: WGS84 longitude and latitude to a georeferenced local frame
// ---------------------------------------------------------------------------------------------------------------

const WGS84_A = 6378137;
const WGS84_F = 1 / 298.257223563;
const RAD = Math.PI / 180;

/**
 * Geodesic from point 1 to point 2 on the WGS84 ellipsoid (Vincenty's inverse formula): distance in metres and the
 * azimuth at point 1 in radians clockwise from north. Accurate to well under a millimetre at the few hundred metres
 * a dataset here spans; not meant for nearly antipodal points.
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
 * WGS84 longitude and latitude to a georeferenced local frame: the azimuthal equidistant projection about the frame's
 * origin (distance and azimuth of the geodesic from the origin), then the frame's rotation.
 */
export function geodeticToLocal(lon: number, lat: number, frame: GeodeticFrame): XY {
  const g = geodesicInverse(frame.originLonLat[0], frame.originLonLat[1], lon, lat);
  const east = g.distance * Math.sin(g.azimuth);
  const north = g.distance * Math.cos(g.azimuth);
  const r = -frame.rotationDegrees * RAD;
  return [east * Math.cos(r) + north * Math.sin(r), -east * Math.sin(r) + north * Math.cos(r)];
}

/** Compass bearing, degrees in [0, 360), of a direction given in a georeferenced local frame. */
export function localBearing(dx: number, dy: number, frame: GeodeticFrame): number {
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
// Finding features
// ---------------------------------------------------------------------------------------------------------------

/** The path of the dataset that corresponds to a simulation path, or undefined. */
export function pathOfModel(g: ReferenceGeometry, model: string): ReferencePath | undefined {
  return g.layers.paths.features.find((p) => p.model === model);
}

export function pathNamed(g: ReferenceGeometry, name: string): ReferencePath {
  const f = g.layers.paths.features.find((x) => x.name === name);
  if (!f) throw new Error(`The dataset has no path named '${name}'`);
  return f;
}

/** The line or polygon that declares a role, or undefined. */
export function lineOfRole(g: ReferenceGeometry, role: string): ReferenceLine | undefined {
  for (const k of LINE_LAYERS) {
    const f = g.layers[k].features.find((x) => x.role === role);
    if (f) return f;
  }
  return undefined;
}

export function stopBarOfRole(g: ReferenceGeometry, role: string): ReferencePolygon | undefined {
  return g.layers.stopBars.features.find((x) => x.role === role);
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

/**
 * The dataset's crossing point: where its Sweetwater centreline, carried straight across the gap its stripes leave
 * at the track, meets the line midway between its two rails. Needs the two centreline roles and the two rail roles.
 */
export function referenceCrossing(g: ReferenceGeometry): XY {
  const need = (role: string): XY[] => {
    const f = lineOfRole(g, role);
    if (!f) throw new Error(`A 'crossing' alignment needs a feature with the role '${role}'`);
    return f.xy;
  };
  const north = need(ROLES.centreline[0]);
  const south = need(ROLES.centreline[1]);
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
  const hits = ROLES.rails.map((role) => {
    const c = crossings([a, b], need(role));
    if (c.length !== 1)
      throw new Error(`The centreline crosses the '${role}' feature ${c.length} times, expected once`);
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

export function modelAlignment(g: ReferenceGeometry): Alignment {
  if (g.alignment.type === 'fixed') return { dx: g.alignment.dx, dy: g.alignment.dy };
  const c = referenceCrossing(g);
  return { dx: MODEL_CROSSING.x - c[0], dy: MODEL_CROSSING.y + c[1] };
}

/** Local to the model's true-layout coordinates (x east, y south). */
export function localToModel(p: XY, a: Alignment): XY {
  return [p[0] + a.dx, a.dy - p[1]];
}

/** Model true-layout coordinates to local: the inverse of localToModel. */
export function modelToLocal(p: XY, a: Alignment): XY {
  return [p[0] - a.dx, a.dy - p[1]];
}

/** Model coordinates to the Three.js scene's ground plane, [x, z] (render.ts places everything at x - 60, y - 100). */
export function modelToScene(p: XY): XY {
  return [p[0] - 60, p[1] - 100];
}

// ---------------------------------------------------------------------------------------------------------------
// Topology
// ---------------------------------------------------------------------------------------------------------------

/**
 * The joins a connected network of the sixteen simulation paths has, as [turn, endpoint, shared path] in simulation
 * path ids. Temple Street has no through path: its right turn splits from its left turn, and the southbound left
 * into Temple merges into the northbound right's path.
 */
export const NETWORK_JOINS: readonly (readonly [string, string, string])[] = Object.freeze([
  ['EL', 'start', 'EB0'],
  ['EL', 'end', 'NB'],
  ['ER', 'start', 'EB0'],
  ['ER', 'end', 'SB'],
  ['WL', 'start', 'WB0'],
  ['WL', 'end', 'SB'],
  ['WR', 'start', 'WB0'],
  ['WR', 'end', 'NB'],
  ['SR', 'start', 'SB'],
  ['SR', 'end', 'WB0'],
  ['SL', 'start', 'SB'],
  ['SL', 'end', 'EB0'],
  ['NL', 'start', 'NB'],
  ['NL', 'end', 'WB0'],
  ['NR', 'start', 'NB'],
  ['NR', 'end', 'EB0'],
  ['TE', 'start', 'NB'],
  ['TL', 'end', 'SB'],
  ['TR', 'start', 'TL'],
  ['TR', 'end', 'NB'],
  ['TW', 'start', 'SB'],
  ['TW', 'end', 'TE'],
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
  join: ReferenceJoin;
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

export function checkJoin(g: ReferenceGeometry, join: ReferenceJoin): JoinCheck {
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
 * Problems of the joins a dataset declares, whatever paths it has: each must be an exact shared vertex, and each
 * turn must leave or merge with the flow of the path it shares the vertex with.
 */
export function joinProblems(g: ReferenceGeometry): string[] {
  const out: string[] = [];
  const names = g.layers.paths.features.map((p) => p.name);
  if (new Set(names).size !== names.length) out.push('duplicate path names');
  for (const p of g.layers.paths.features)
    for (let i = 1; i < p.xy.length; i++)
      if (distance(p.xy[i - 1], p.xy[i]) === 0) out.push(`${p.name}: repeated vertex ${i}`);
  const seen = new Set<string>();
  for (const join of g.joins) {
    const id = `${join.turn} ${join.endpoint} > ${join.sharedPath}`;
    if (seen.has(id)) out.push(`duplicate join: ${id}`);
    seen.add(id);
    if (!names.includes(join.turn) || !names.includes(join.sharedPath)) {
      out.push(`${id}: no such path`);
      continue;
    }
    const c = checkJoin(g, join);
    if (!(c.gap === 0)) out.push(`${id}: endpoint is ${c.gap} m from vertex ${join.vertex}`);
    if (!(c.alignment > 0)) out.push(`${id}: runs against the shared path (cosine ${c.alignment.toFixed(2)})`);
  }
  return out;
}

/**
 * Problems of a dataset as a complete network of the sixteen simulation paths: every simulation path present once,
 * exactly the twenty-two joins of NETWORK_JOINS, and no join problem. An empty list means the paths, their
 * directions and their joins could stand in for the model's.
 */
export function networkProblems(g: ReferenceGeometry): string[] {
  const out = joinProblems(g);
  const byModel = new Map<string, string>();
  for (const p of g.layers.paths.features) {
    if (!p.model) out.push(`${p.name}: no simulation path`);
    else if (!MODEL_PATHS.includes(p.model)) out.push(`${p.name}: unknown simulation path '${p.model}'`);
    else if (byModel.has(p.model)) out.push(`${p.name}: simulation path ${p.model} is already ${byModel.get(p.model)}`);
    else byModel.set(p.model, p.name);
  }
  for (const m of MODEL_PATHS) if (!byModel.has(m)) out.push(`no path for simulation path ${m}`);
  const modelOf = new Map(g.layers.paths.features.map((p) => [p.name, p.model ?? '?']));
  const have = g.joins.map((j) => `${modelOf.get(j.turn)} ${j.endpoint} > ${modelOf.get(j.sharedPath)}`);
  const want = NETWORK_JOINS.map(([t, e, s]) => `${t} ${e} > ${s}`);
  for (const j of want) if (!have.includes(j)) out.push(`missing join: ${j}`);
  for (const j of have) if (!want.includes(j)) out.push(`unexpected join: ${j}`);
  return out;
}

/** Whether a local point is inside the terrain. */
export function insideTerrain(p: XY, t: Pick<ReferenceTerrain, 'coverage'>): boolean {
  const c = t.coverage;
  return p[0] >= c.xMin && p[0] <= c.xMax && p[1] >= c.yMin && p[1] <= c.yMax;
}

// ---------------------------------------------------------------------------------------------------------------
// Reading a dataset the page did not ship with
// ---------------------------------------------------------------------------------------------------------------

/** Limits on a dataset read from a file: far above any real intersection, far below what would stall a browser. */
export const LIMITS = Object.freeze({ features: 2000, points: 200_000, text: 400, extent: 5000 });

export type ParseResult = { ok: true; dataset: ReferenceGeometry } | { ok: false; problems: string[] };

/**
 * Checks that a parsed JSON value is a reference dataset this module can draw and measure, and returns it. A file
 * chosen by the user is untrusted input: every field the overlay or the review reads is checked for type, every
 * coordinate for being a finite number within LIMITS.extent metres of the origin, and sizes against LIMITS. Nothing
 * of the value is executed or inserted as markup.
 */
export function parseReferenceGeometry(value: unknown): ParseResult {
  const problems: string[] = [];
  const bad = (m: string): void => {
    if (problems.length < 20) problems.push(m);
  };
  const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
  const text = (x: unknown, where: string, max: number = LIMITS.text): x is string => {
    if (typeof x === 'string' && x.length <= max) return true;
    bad(`${where}: expected text of at most ${max} characters`);
    return false;
  };
  const num = (x: unknown, where: string): x is number => {
    if (typeof x === 'number' && Number.isFinite(x)) return true;
    bad(`${where}: expected a finite number`);
    return false;
  };
  let points = 0;
  let features = 0;
  const xy = (x: unknown, where: string): boolean => {
    points++;
    if (Array.isArray(x) && x.length === 2 && x.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      if (Math.abs(x[0] as number) <= LIMITS.extent && Math.abs(x[1] as number) <= LIMITS.extent) return true;
      bad(`${where}: more than ${LIMITS.extent} m from the origin`);
      return false;
    }
    bad(`${where}: expected [x, y]`);
    return false;
  };
  const pointList = (x: unknown, where: string, min: number): boolean => {
    if (!Array.isArray(x) || x.length < min) {
      bad(`${where}: expected at least ${min} points`);
      return false;
    }
    return x.every((p, i) => xy(p, `${where}[${i}]`));
  };
  const provenance = (x: unknown, where: string): void => {
    if (!isObj(x)) return bad(`${where}: every layer states its provenance`);
    if (!Array.isArray(x.sources) || !x.sources.length || !x.sources.every((v) => typeof v === 'string'))
      bad(`${where}.sources: expected a list of sources`);
    for (const k of ['basis', 'condition', 'confidence', 'unit', 'method', 'reuse'] as const)
      text(x[k], `${where}.${k}`, 2000);
  };
  if (!isObj(value)) return { ok: false, problems: ['not a JSON object'] };
  if (value.schema !== REFERENCE_SCHEMA)
    return { ok: false, problems: [`schema is ${JSON.stringify(value.schema)}, expected "${REFERENCE_SCHEMA}"`] };
  text(value.id, 'id');
  text(value.version, 'version');
  text(value.title, 'title');
  text(value.description, 'description', 4000);
  const frame = value.frame;
  if (!isObj(frame)) bad('frame: missing');
  else {
    if (frame.units !== 'm') bad('frame.units: this page draws metres only');
    num(frame.xBearing, 'frame.xBearing');
    num(frame.yBearing, 'frame.yBearing');
    if (typeof frame.xBearing === 'number' && typeof frame.yBearing === 'number')
      if (Math.abs(((frame.xBearing - frame.yBearing + 360) % 360) - 90) > 1e-6)
        bad('frame: +Y must be 90 degrees counter-clockwise from +X (right-handed seen from above)');
    if (frame.geodetic !== undefined) {
      const gd = frame.geodetic;
      if (!isObj(gd)) bad('frame.geodetic: expected an object');
      else {
        text(gd.projection, 'frame.geodetic.projection');
        num(gd.rotationDegrees, 'frame.geodetic.rotationDegrees');
        if (!Array.isArray(gd.originLonLat) || gd.originLonLat.length !== 2) bad('frame.geodetic.originLonLat');
        else gd.originLonLat.forEach((v, i) => num(v, `frame.geodetic.originLonLat[${i}]`));
      }
    }
  }
  const al = value.alignment;
  if (!isObj(al) || (al.type !== 'crossing' && al.type !== 'fixed'))
    bad("alignment.type: expected 'crossing' or 'fixed'");
  else if (al.type === 'fixed') {
    num(al.dx, 'alignment.dx');
    num(al.dy, 'alignment.dy');
  }
  const layers = value.layers;
  const pathNames = new Map<string, number>();
  if (!isObj(layers)) bad('layers: missing');
  else {
    for (const k of [...LINE_LAYERS, 'stopBars'] as const) {
      const layer = layers[k];
      if (!isObj(layer) || !Array.isArray(layer.features)) {
        bad(`layers.${k}: expected { provenance, features } (features may be empty)`);
        continue;
      }
      provenance(layer.provenance, `layers.${k}.provenance`);
      layer.features.forEach((f: unknown, i: number) => {
        const where = `layers.${k}.features[${i}]`;
        features++;
        if (!isObj(f)) return bad(`${where}: expected an object`);
        text(f.name, `${where}.name`);
        if (f.role !== undefined) text(f.role, `${where}.role`);
        if (k === 'stopBars') {
          if (pointList(f.ring, `${where}.ring`, 4)) {
            const r = f.ring as XY[];
            if (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) bad(`${where}.ring: not closed`);
          }
        } else {
          pointList(f.xy, `${where}.xy`, 2);
          if (k === 'paths') {
            if (f.model !== undefined) text(f.model, `${where}.model`, 8);
            if (typeof f.name === 'string' && Array.isArray(f.xy)) pathNames.set(f.name, f.xy.length);
          }
        }
      });
    }
  }
  if (!Array.isArray(value.joins)) bad('joins: expected a list (it may be empty)');
  else
    value.joins.forEach((j: unknown, i: number) => {
      const where = `joins[${i}]`;
      if (!isObj(j)) return bad(`${where}: expected an object`);
      if (j.endpoint !== 'start' && j.endpoint !== 'end') bad(`${where}.endpoint: expected 'start' or 'end'`);
      xy(j.xy, `${where}.xy`);
      for (const k of ['turn', 'sharedPath'] as const)
        if (typeof j[k] !== 'string' || !pathNames.has(j[k])) bad(`${where}.${k}: not a path of this dataset`);
      const n = typeof j.sharedPath === 'string' ? pathNames.get(j.sharedPath) : undefined;
      if (!Number.isInteger(j.vertex) || (j.vertex as number) < 0 || (n !== undefined && (j.vertex as number) >= n))
        bad(`${where}.vertex: not a vertex of the shared path`);
    });
  if (value.terrain !== undefined) {
    const t = value.terrain;
    if (!isObj(t)) bad('terrain: expected an object');
    else {
      provenance(t.provenance, 'terrain.provenance');
      const c = t.coverage;
      if (!isObj(c)) bad('terrain.coverage: missing');
      else for (const k of ['xMin', 'xMax', 'yMin', 'yMax'] as const) num(c[k], `terrain.coverage.${k}`);
      num(t.pathHeightStep, 'terrain.pathHeightStep');
      if (!isObj(t.pathHeights)) bad('terrain.pathHeights: missing');
      else
        for (const [name, hs] of Object.entries(t.pathHeights)) {
          if (!Array.isArray(hs) || !hs.every((h) => h === null || (typeof h === 'number' && Number.isFinite(h))))
            bad(`terrain.pathHeights.${name.slice(0, 40)}: expected numbers or null`);
          else points += hs.length;
        }
    }
  }
  if (features > LIMITS.features) bad(`more than ${LIMITS.features} features`);
  if (points > LIMITS.points) bad(`more than ${LIMITS.points} points`);
  if (problems.length) return { ok: false, problems };
  const dataset = value as unknown as ReferenceGeometry;
  // The alignment must be computable before anything is drawn.
  try {
    modelAlignment(dataset);
  } catch (e) {
    return { ok: false, problems: [e instanceof Error ? e.message : String(e)] };
  }
  const joins = joinProblems(dataset);
  if (joins.length) return { ok: false, problems: joins.slice(0, 20) };
  return { ok: true, dataset };
}
