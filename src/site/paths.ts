// The sixteen movement paths of the engine, derived from the lane model of the site (src/site/roadway.ts).
//
// The engine is one-dimensional along sixteen named paths (SB, NB, EB0, WB0 through; EL, ER, WL, WR, NL, NR, SR, SL
// turning at US 78; TL, TR out of Temple Street; TE, TW into it). This module gives each of them a line on the ground:
// a polyline in site metres, in the direction of travel, with the distance travelled at every point. A through path
// chains the centre lines of its lanes and crosses each junction on a tangent-continuous curve from the stop line of
// the lane it leaves to the start of the lane it enters. A turning path follows its through path to where its turn
// lane OPENS, moves over into the turn lane in proportion as the lane's width grows (so that it is in the turn lane,
// clear of the through lane, exactly where the lane is full width: a property of the lane model, not of a drawing), and
// turns through the junction on one circular arc between straights, the largest that fits between the stop line and
// the lane it enters.
//
// Which lanes each movement uses is data (data/site/movements.json), with the reasoning for each. Along every path the
// module records, as distances from the start of the path: its stop lines, where it crosses each rail and the track
// centre line, where it enters and leaves each junction outline, where a turn leaves its parent path and where it is
// clear of it, where it joins its receiving path, and every point where it crosses another path.
//
// Conventions. Distances are metres along the path from its first point. TE and TW start where they leave Sweetwater
// Road (distance 0 is the point of leaving), as the engine measures them; every other path starts where its first lane
// starts, at the edge of the lane model. A path that joins another ENDS at the join: beyond it the vehicle is on the
// receiving path, at the recorded distance. Headings are compass bearings in degrees (0 north, 90 east), the
// convention of the pavement symbols in the roadway data.
//
// Pure geometry: no rendering and no simulation imports.
import {
  FULL_WIDTH,
  laneLengths,
  laneOf,
  locate,
  valueAt,
  width,
  type Alignment,
  type Lane,
  type Roadway,
  type XY,
} from './roadway.ts';

// ---------------------------------------------------------------------------------------------------------------
// The description of the movements (data/site/movements.json)
// ---------------------------------------------------------------------------------------------------------------

export interface MovementSpec {
  /** What the movement is, in words. */
  description: string;
  /**
   * through: lane chains, one per stretch between junctions, in the order travelled (`route`).
   * turn:    follows `parent` to the junction and turns there, from its own turn lane (`turnLane`) when it has one,
   *          and joins `joins`.
   * approach: runs along its own lanes (`lanes`) to their stop line and turns to join `joins` (Temple Street out).
   * exit:    leaves `leaves` on a curve and runs along `lanes` (into Temple Street).
   */
  kind: 'through' | 'turn' | 'approach' | 'exit';
  route?: string[][];
  parent?: string;
  turnLane?: string;
  lanes?: string[];
  /** The path it joins, and the lane of that path whose start is the joining point (absent: the arc decides). */
  joins?: { path: string; lane?: string };
  /** The path it leaves. */
  leaves?: { path: string };
  /**
   * For a turn whose receiving lane has no start at the junction: run straight from the stop line to the near edge of
   * the lane of this path that it crosses first, and only then turn (see data/site/movements.json for why).
   */
  straightToEdgeOf?: string;
  /** The lanes used, the evidence for them and what the data leaves open: the table of the mapping. */
  evidence: string;
  choice?: string;
}

export interface MovementsSpec {
  id: string;
  version: string;
  description: string;
  /**
   * Where a single file of vehicles keeps to in a lane whose pavement is wider than one lane and has no line: the
   * same meaning as `markedEdge` of the lane model, kept here until the lane model carries it.
   */
  singleFile?: Record<string, { edge: number[][]; basis: string; sources: string[]; note: string }>;
  movements: Record<string, MovementSpec>;
}

export interface TrackSpec {
  name: string;
  /** Track centre line, site metres. */
  centreline: number[][];
  /** Distance between the rails, metres. */
  gauge: number;
}

// ---------------------------------------------------------------------------------------------------------------
// The derived paths
// ---------------------------------------------------------------------------------------------------------------

export interface PathPiece {
  /** lane: along lanes; taper: moving from the parent's lane into a turn lane; junction: a curve through a junction. */
  kind: 'lane' | 'taper' | 'junction';
  /** Distances along the path where the piece starts and ends. */
  from: number;
  to: number;
  /** Lane ids, for a lane or taper piece. */
  lanes?: string[];
  /** Radius of the arc of a junction piece, metres (absent for a curve between nearly parallel lanes). */
  radius?: number;
}

export interface Crossing {
  /** The other path. */
  path: string;
  /** Distance along this path and along the other, metres. */
  at: number;
  otherAt: number;
  xy: XY;
}

export interface SitePath {
  id: string;
  points: XY[];
  /** Distance travelled at each point, metres. */
  dist: number[];
  length: number;
  pieces: PathPiece[];
  /** Stop lines along the path: the lane each belongs to and its distance. */
  stops: { lane: string; at: number }[];
  /** Where the path crosses each rail and the track centre line, in the order met. */
  rails: { which: 'rail' | 'centre'; at: number; xy: XY }[];
  /** Where it enters and leaves each junction outline (absent for an outline it does not cross). */
  junctions: { id: string; enter: number | null; leave: number | null }[];
  /** For a turn or an exit: the path it leaves, where (on both), and where it is clear of it (turn lanes only). */
  leaves?: { path: string; at: number; parentAt: number; clear: number | null; lane?: string };
  /** For a path that ends by joining another: the path, and the distance along it where this one joins. */
  joins?: { path: string; at: number };
  /** Every point where it crosses another path. */
  crossings: Crossing[];
  /** The tightest curve on the path: its radius and where it is. */
  minRadius: { radius: number; at: number };
}

export type SitePaths = Record<string, SitePath>;

export interface Pose {
  x: number;
  y: number;
  /** Compass bearing of the direction of travel, degrees (0 north, 90 east). */
  heading: number;
}

/** Spacing of the points along a lane, and along a curve, metres. */
const STEP = 0.5;
const CURVE_STEP = 0.25;
/** Half-width of the smoothing of a lane's lateral position along its alignment, metres. */
const SMOOTH = 3;

// ---------------------------------------------------------------------------------------------------------------
// Vectors and polylines
// ---------------------------------------------------------------------------------------------------------------

const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const add = (a: XY, b: XY, k = 1): XY => [a[0] + b[0] * k, a[1] + b[1] * k];
const dot = (a: XY, b: XY): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: XY, b: XY): number => a[0] * b[1] - a[1] * b[0];
const norm = (a: XY): number => Math.hypot(a[0], a[1]);
const unit = (a: XY): XY => {
  const n = norm(a) || 1;
  return [a[0] / n, a[1] / n];
};

/** Compass bearing of a direction, degrees. */
export function bearingOf(d: XY): number {
  return ((Math.atan2(d[0], d[1]) * 180) / Math.PI + 360) % 360;
}

function cumulative(points: XY[]): number[] {
  const d = [0];
  for (let i = 1; i < points.length; i++) d.push(d[i - 1] + norm(sub(points[i], points[i - 1])));
  return d;
}

/** The point and unit direction at a distance along a polyline (held at its ends). */
function along(points: XY[], dist: number[], d: number): { xy: XY; dir: XY } {
  const n = points.length;
  let lo = 0;
  let hi = n - 1;
  if (d <= 0) lo = 0;
  else if (d >= dist[n - 1]) lo = n - 2;
  else {
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (dist[mid] <= d) lo = mid;
      else hi = mid;
    }
  }
  const a = points[lo];
  const b = points[lo + 1];
  const len = dist[lo + 1] - dist[lo] || 1;
  const t = Math.max(0, Math.min(1, (d - dist[lo]) / len));
  return { xy: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: unit(sub(b, a)) };
}

/** Where a point lies along a polyline: the distance of its nearest point, and how far off it is. */
export function project(points: XY[], dist: number[], p: XY): { at: number; off: number } {
  let best = { at: 0, off: Infinity };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const ab = sub(points[i], a);
    const l2 = dot(ab, ab);
    if (!l2) continue;
    const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
    const off = norm(sub(p, add(a, ab, t)));
    if (off < best.off) best = { at: dist[i - 1] + t * Math.sqrt(l2), off };
  }
  return best;
}

interface Hit {
  /** Distances along the two polylines. */
  a: number;
  b: number;
  xy: XY;
  /** Sine of the angle between them at the crossing. */
  sin: number;
}

/** Every proper crossing of two polylines (touching ends and overlapping stretches are not crossings). */
function crossingsOf(pa: XY[], da: number[], pb: XY[], db: number[]): Hit[] {
  const out: Hit[] = [];
  // Bounding boxes of runs of segments of b, to skip most of the pairs.
  const RUN = 16;
  const boxes: number[][] = [];
  for (let j = 0; j < pb.length - 1; j += RUN) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let k = j; k <= Math.min(j + RUN, pb.length - 1); k++) {
      x0 = Math.min(x0, pb[k][0]);
      y0 = Math.min(y0, pb[k][1]);
      x1 = Math.max(x1, pb[k][0]);
      y1 = Math.max(y1, pb[k][1]);
    }
    boxes.push([x0, y0, x1, y1]);
  }
  for (let i = 0; i < pa.length - 1; i++) {
    const p = pa[i];
    const r = sub(pa[i + 1], p);
    const ax0 = Math.min(p[0], pa[i + 1][0]);
    const ax1 = Math.max(p[0], pa[i + 1][0]);
    const ay0 = Math.min(p[1], pa[i + 1][1]);
    const ay1 = Math.max(p[1], pa[i + 1][1]);
    for (let bi = 0; bi < boxes.length; bi++) {
      const bx = boxes[bi];
      if (ax1 < bx[0] || ax0 > bx[2] || ay1 < bx[1] || ay0 > bx[3]) continue;
      const j1 = Math.min(bi * RUN + RUN, pb.length - 1);
      for (let j = bi * RUN; j < j1; j++) {
        const q = pb[j];
        const s = sub(pb[j + 1], q);
        const den = cross(r, s);
        const lr = norm(r);
        const ls = norm(s);
        if (!lr || !ls || Math.abs(den) < 1e-9 * lr * ls) continue;
        const t = cross(sub(q, p), s) / den;
        const u = cross(sub(q, p), r) / den;
        // Half-open, so a crossing at a shared vertex is counted once.
        if (t < 0 || t >= 1 || u < 0 || u >= 1) continue;
        out.push({
          a: da[i] + t * lr,
          b: db[j] + u * ls,
          xy: [p[0] + r[0] * t, p[1] + r[1] * t],
          sin: Math.abs(den) / (lr * ls),
        });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Lanes: where a single file runs
// ---------------------------------------------------------------------------------------------------------------

type Fn = (s: number) => number;

/** Lateral position (offset to the left of the alignment) of a single file of vehicles in a lane, by station. */
function fileOf(lane: Lane, movements: MovementsSpec): Fn {
  const spec = lane.spec;
  const marked = spec.markedEdge ?? movements.singleFile?.[spec.id]?.edge;
  if (!marked) return (s) => (valueAt(spec.a, s) + valueAt(spec.b, s)) / 2;
  // The marked edge stands in for the edge of the lane it lies nearer to, taken over its own length.
  let da = 0;
  let db = 0;
  for (const [s, m] of marked) {
    da += Math.abs(m - valueAt(spec.a, s));
    db += Math.abs(m - valueAt(spec.b, s));
  }
  const kept = da < db ? spec.b : spec.a;
  return (s) => (valueAt(kept, s) + valueAt(marked, s)) / 2;
}

/** The single-file position along a chain of lanes of one alignment that follow one another. */
function chainFile(lanes: Lane[], movements: MovementsSpec): Fn {
  const files = lanes.map((l) => ({ from: l.from, to: l.to, f: fileOf(l, movements) }));
  const lo = Math.min(...files.map((x) => x.from));
  const hi = Math.max(...files.map((x) => x.to));
  return (s) => {
    const c = Math.max(lo, Math.min(hi, s));
    // Where two lanes meet both give the same position; anywhere else exactly one holds the station.
    const hit = files.find((x) => c >= x.from && c <= x.to) ?? files[0];
    return hit.f(Math.max(hit.from, Math.min(hit.to, c)));
  };
}

/** A function averaged over SMOOTH metres either side with a triangular weight: no corners in a lane's position. */
function smooth(f: Fn, h = SMOOTH): Fn {
  const N = 12;
  return (s) => {
    let sum = 0;
    let wsum = 0;
    for (let i = -N; i <= N; i++) {
      const w = N + 1 - Math.abs(i);
      sum += w * f(s + (i * h) / N);
      wsum += w;
    }
    return sum / wsum;
  };
}

/** Stations from one end to the other at STEP, with the given stations among them, in the order travelled. */
function stationsOf(from: number, to: number, extra: number[] = []): number[] {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const set = new Set<number>([lo, hi]);
  for (let s = Math.ceil(lo / STEP) * STEP; s < hi; s += STEP) set.add(s);
  for (const s of extra) if (s > lo && s < hi) set.add(s);
  const sorted = [...set].sort((a, b) => a - b);
  // Drop a station closer than a centimetre to the one before it.
  const out = sorted.filter((s, i) => i === 0 || s - sorted[i - 1] > 0.01 || s === hi);
  if (out.length > 1 && out[out.length - 1] - out[out.length - 2] <= 0.01) out.splice(out.length - 2, 1);
  return from <= to ? out : out.reverse();
}

/** Direction of travel of a file along an alignment at a station. */
function tangentAt(al: Alignment, f: Fn, s: number, forward: boolean): XY {
  const e = 0.25;
  const d = unit(sub(locate(al, s + e, f(s + e)).xy, locate(al, s - e, f(s - e)).xy));
  return forward ? d : [-d[0], -d[1]];
}

// ---------------------------------------------------------------------------------------------------------------
// Curves through a junction
// ---------------------------------------------------------------------------------------------------------------

interface Curve {
  points: XY[];
  radius?: number;
}

/** Points of an arc from a to b about c, turning left (sign 1) or right (-1); the ends included. */
function arc(c: XY, a: XY, b: XY, sign: number, radius: number): XY[] {
  const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
  let sweep = Math.atan2(b[1] - c[1], b[0] - c[0]) - a0;
  while (sign > 0 && sweep < 0) sweep += 2 * Math.PI;
  while (sign < 0 && sweep > 0) sweep -= 2 * Math.PI;
  const n = Math.max(2, Math.ceil((Math.abs(sweep) * radius) / CURVE_STEP));
  const out: XY[] = [];
  for (let i = 0; i <= n; i++) {
    const t = a0 + (sweep * i) / n;
    out.push([c[0] + radius * Math.cos(t), c[1] + radius * Math.sin(t)]);
  }
  out[0] = a;
  out[n] = b;
  return out;
}

function straight(a: XY, b: XY): XY[] {
  const len = norm(sub(b, a));
  const n = Math.max(1, Math.ceil(len / STEP));
  const out: XY[] = [];
  for (let i = 0; i <= n; i++) out.push(add(a, sub(b, a), i / n));
  return out;
}

/** Appends points, without repeating a point that is already the last one. */
function append(to: XY[], pts: XY[]): void {
  for (const p of pts) {
    const last = to[to.length - 1];
    if (last && norm(sub(p, last)) < 1e-6) continue;
    to.push(p);
  }
}

/**
 * A tangent-continuous curve from point p0 heading t0 to point p1 heading t1. Where the two headings differ enough to
 * be a turn: a straight, one circular arc tangent to both, and a straight, the arc being the largest that fits (its
 * tangent length is the shorter of the two distances to the point where the two lines meet). Between nearly parallel
 * lanes (a through movement whose lanes do not line up): a cubic curve with both end tangents.
 */
function connect(p0: XY, t0: XY, p1: XY, t1: XY): Curve {
  const turn = Math.atan2(cross(t0, t1), dot(t0, t1));
  const den = cross(t0, t1);
  if (Math.abs(turn) > (20 * Math.PI) / 180) {
    // p0 + a t0 = p1 - b t1
    const d = sub(p1, p0);
    const a = cross(d, t1) / den;
    const b = cross(t0, d) / den;
    if (a > 0.05 && b > 0.05) return fillet(p0, t0, p1, t1, a, b, Math.min(a, b));
  }
  // Cubic with control points a third of the chord along each tangent.
  const k = norm(sub(p1, p0)) / 3;
  const c1 = add(p0, t0, k);
  const c2 = add(p1, t1, -k);
  const n = Math.max(4, Math.ceil(norm(sub(p1, p0)) / CURVE_STEP));
  const pts: XY[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const v = 1 - u;
    pts.push([
      v * v * v * p0[0] + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u * u * u * p1[0],
      v * v * v * p0[1] + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u * u * u * p1[1],
    ]);
  }
  return { points: pts };
}

/** The straight-arc-straight curve of `connect`, with tangent length t (a and b: distances to where the lines meet). */
function fillet(p0: XY, t0: XY, p1: XY, t1: XY, a: number, b: number, t: number): Curve {
  const x = add(p0, t0, a);
  const turn = Math.atan2(cross(t0, t1), dot(t0, t1));
  const sign = turn > 0 ? 1 : -1;
  const radius = t / Math.tan(Math.abs(turn) / 2);
  const start = add(x, t0, -t);
  const end = add(x, t1, t);
  const centre = add(start, [-t0[1] * sign, t0[0] * sign], radius);
  const pts: XY[] = [];
  if (a - t > 1e-6) append(pts, straight(p0, start));
  append(pts, arc(centre, start, end, sign, radius));
  if (b - t > 1e-6) append(pts, straight(end, p1));
  return { points: pts, radius };
}

// ---------------------------------------------------------------------------------------------------------------
// Building the paths
// ---------------------------------------------------------------------------------------------------------------

interface Draft {
  id: string;
  points: XY[];
  pieces: { kind: PathPiece['kind']; first: number; last: number; lanes?: string[]; radius?: number }[];
  /** Stations kept for marks: [alignment, station, index of the point]. */
  stations: { lane: string; station: number; index: number }[];
  stops: { lane: string; index: number }[];
  leaves?: { path: string; index: number; parentAt?: number; clearIndex: number | null; lane?: string };
  joins?: { path: string; at: number };
}

function newDraft(id: string): Draft {
  return { id, points: [], pieces: [], stations: [], stops: [] };
}

/** Adds the points of a file along an alignment between two stations to a draft. */
function addRun(
  d: Draft,
  al: Alignment,
  f: Fn,
  from: number,
  to: number,
  lanes: Lane[],
  kind: 'lane' | 'taper',
  marks: number[],
): Map<number, number> {
  const ss = stationsOf(from, to, [
    ...marks,
    ...lanes.flatMap((l) => (l.spec.stop === undefined ? [] : [l.spec.stop])),
  ]);
  const first = d.points.length ? d.points.length - 1 : 0;
  const index = new Map<number, number>();
  for (const s of ss) {
    const p = locate(al, s, f(s)).xy;
    const last = d.points[d.points.length - 1];
    if (!last || norm(sub(p, last)) > 1e-6) d.points.push(p);
    index.set(s, d.points.length - 1);
  }
  d.pieces.push({ kind, first, last: d.points.length - 1, lanes: lanes.map((l) => l.spec.id) });
  for (const l of lanes) {
    const stop = l.spec.stop;
    if (stop !== undefined && index.has(stop) && stop >= Math.min(from, to) && stop <= Math.max(from, to))
      d.stops.push({ lane: l.spec.id, index: index.get(stop)! });
  }
  return index;
}

function addCurve(d: Draft, c: Curve): void {
  const first = d.points.length - 1;
  append(d.points, c.points);
  d.pieces.push({ kind: 'junction', first, last: d.points.length - 1, radius: c.radius });
}

function lanesOf(r: Roadway, ids: string[]): Lane[] {
  const lanes = ids.map((id) => laneOf(r, id));
  for (const l of lanes)
    if (l.alignment !== lanes[0].alignment || l.spec.travel !== lanes[0].spec.travel || !l.spec.travel)
      throw new Error(`Lanes ${ids.join(', ')} do not run one after another in one direction on one alignment`);
  return lanes;
}

/** Where a chain of lanes is entered and left, in stations: its last lane is left at its stop line when it has one. */
function chainEnds(lanes: Lane[]): { from: number; to: number; forward: boolean } {
  const forward = lanes[0].spec.travel > 0;
  const last = lanes[lanes.length - 1];
  return { from: lanes[0].entry, to: last.spec.stop ?? (forward ? last.to : last.from), forward };
}

function finish(d: Draft): SitePath {
  const dist = cumulative(d.points);
  return {
    id: d.id,
    points: d.points,
    dist,
    length: dist[dist.length - 1],
    pieces: d.pieces.map((p) => ({
      kind: p.kind,
      from: dist[p.first],
      to: dist[p.last],
      ...(p.lanes ? { lanes: p.lanes } : {}),
      ...(p.radius !== undefined ? { radius: p.radius } : {}),
    })),
    stops: d.stops.map((s) => ({ lane: s.lane, at: dist[s.index] })).sort((a, b) => a.at - b.at),
    rails: [],
    junctions: [],
    crossings: [],
    minRadius: { radius: Infinity, at: 0 },
    ...(d.joins ? { joins: d.joins } : {}),
  };
}

/** Radius of the circle through three points (infinite on a straight line). */
function radiusOf(a: XY, b: XY, c: XY): number {
  const area2 = Math.abs(cross(sub(b, a), sub(c, a)));
  const prod = norm(sub(b, a)) * norm(sub(c, b)) * norm(sub(c, a));
  return area2 < 1e-12 ? Infinity : prod / (2 * area2);
}

/**
 * The tightest curve of a polyline: the smallest radius of the circle through points about a metre apart either side
 * of each point (closer points would measure the corners of the polyline, not the curve it follows).
 */
function tightest(points: XY[], dist: number[]): { radius: number; at: number } {
  let best = { radius: Infinity, at: 0 };
  const span = 1;
  for (let i = 0; i < points.length; i++) {
    if (dist[i] < span || dist[i] > dist[dist.length - 1] - span) continue;
    const r = radiusOf(along(points, dist, dist[i] - span).xy, points[i], along(points, dist, dist[i] + span).xy);
    if (r < best.radius) best = { radius: r, at: dist[i] };
  }
  return best;
}

/** The two rails of a track: its centre line moved half the gauge to either side. */
export function railsOf(track: TrackSpec): { left: XY[]; right: XY[]; centre: XY[] } {
  const c = track.centreline;
  const side = (k: number): XY[] =>
    c.map((p, i) => {
      const a = c[Math.max(0, i - 1)];
      const b = c[Math.min(c.length - 1, i + 1)];
      const t = unit(sub(b, a));
      return [p[0] - t[1] * k, p[1] + t[0] * k];
    });
  return { left: side(track.gauge / 2), right: side(-track.gauge / 2), centre: c };
}

/**
 * The sixteen movement paths of the site, from its roadway (already registered to the site frame: buildRoadway with
 * the registration of the source it was digitized on), the description of the movements and the track.
 */
export function buildPaths(r: Roadway, movements: MovementsSpec, track: TrackSpec): SitePaths {
  const out: SitePaths = {};
  const drafts: Record<string, Draft> = {};
  /** For each through path, the smoothed file and ends of each chain of its route, to build its turns from. */
  const chains: Record<string, { lanes: Lane[]; file: Fn; from: number; to: number; forward: boolean }[]> = {};
  const M = movements.movements;
  // 1. Through paths.
  for (const [id, m] of Object.entries(M)) {
    if (m.kind !== 'through') continue;
    const d = newDraft(id);
    const cs = (m.route ?? []).map((ids) => {
      const lanes = lanesOf(r, ids);
      return { lanes, file: smooth(chainFile(lanes, movements)), ...chainEnds(lanes) };
    });
    chains[id] = cs;
    cs.forEach((c, i) => {
      const al = c.lanes[0].alignment;
      if (i > 0) {
        const prev = cs[i - 1];
        const pal = prev.lanes[0].alignment;
        const p0 = d.points[d.points.length - 1];
        const p1 = locate(al, c.from, c.file(c.from)).xy;
        addCurve(
          d,
          connect(p0, tangentAt(pal, prev.file, prev.to, prev.forward), p1, tangentAt(al, c.file, c.from, c.forward)),
        );
      }
      const index = addRun(
        d,
        al,
        c.file,
        c.from,
        c.to,
        c.lanes,
        'lane',
        c.lanes.flatMap((l) => [l.from, l.to]),
      );
      for (const l of c.lanes) {
        const s = c.forward ? l.from : l.to;
        if (index.has(s)) d.stations.push({ lane: l.spec.id, station: s, index: index.get(s)! });
      }
    });
    drafts[id] = d;
    out[id] = finish(d);
  }

  /** The distance along a finished through path at which one of its lanes starts. */
  const startOf = (path: string, lane: string): number => {
    const hit = drafts[path].stations.find((x) => x.lane === lane);
    if (!hit) throw new Error(`Path ${path} does not use lane '${lane}'`);
    return out[path].dist[hit.index];
  };
  /** The parent's chain that ends at the junction where a turn is made: the first of its route. */
  const approach = (path: string) => {
    const c = chains[path]?.[0];
    if (!c) throw new Error(`'${path}' is not a through path`);
    return c;
  };

  // 2. Turns at the junction where the parent's first chain ends.
  for (const [id, m] of Object.entries(M)) {
    if (m.kind !== 'turn') continue;
    const parent = m.parent ?? '';
    const c = approach(parent);
    const al = c.lanes[0].alignment;
    const d = newDraft(id);
    let p0: XY;
    let t0: XY;
    if (m.turnLane) {
      const lane = laneOf(r, m.turnLane);
      const stop = lane.spec.stop;
      if (lane.alignment !== al || stop === undefined)
        throw new Error(
          `Turn lane '${m.turnLane}' of ${id} must be on the alignment of ${parent} and have a stop line`,
        );
      const L = laneLengths(lane);
      if (L.opening === null || L.fullWidth === null)
        throw new Error(`Turn lane '${m.turnLane}' of ${id} does not open within the lane model`);
      const back = c.forward ? -1 : 1;
      const opening = stop + back * L.opening;
      const full = stop + back * L.fullWidth;
      const enough = Math.min(FULL_WIDTH, 0.95 * width(lane.spec, stop));
      const own = smooth(fileOf(lane, movements));
      // How far the vehicle has moved over: nothing where the lane opens, all the way where it is full width, and in
      // between in proportion to the width the lane has reached. The proportion is smoothed along the lane and eased
      // at both ends, so the path leaves the through lane and settles in the turn lane without a corner.
      const before = (s: number): boolean => (c.forward ? s <= opening : s >= opening);
      const beyond = (s: number): boolean => (c.forward ? s >= full : s <= full);
      const reached = smooth(
        (s) => (before(s) ? 0 : beyond(s) ? 1 : Math.max(0, Math.min(1, width(lane.spec, s) / enough))),
        SMOOTH / 2,
      );
      const r0 = reached(opening);
      const r1 = reached(full);
      const share: Fn = (s) => {
        if (before(s)) return 0;
        if (beyond(s)) return 1;
        const k = Math.max(0, Math.min(1, (reached(s) - r0) / (r1 - r0)));
        return k * k * (3 - 2 * k);
      };
      const file: Fn = (s) => c.file(s) + share(s) * (own(s) - c.file(s));
      addRun(
        d,
        al,
        c.file,
        c.from,
        opening,
        c.lanes,
        'lane',
        c.lanes.flatMap((l) => [l.from, l.to]),
      );
      const openIndex = d.points.length - 1;
      d.stops = [];
      const i1 = addRun(d, al, file, opening, full, [lane], 'taper', []);
      const clearIndex = i1.get(full) ?? d.points.length - 1;
      addRun(d, al, file, full, stop, [lane], 'lane', []);
      d.stops = d.stops.filter((s) => s.lane === lane.spec.id).slice(-1);
      d.leaves = { path: parent, index: openIndex, clearIndex, lane: lane.spec.id };
      p0 = d.points[d.points.length - 1];
      t0 = tangentAt(al, file, stop, c.forward);
    } else {
      // No lane of its own: it shares the parent's lane to the stop line and leaves it there.
      addRun(
        d,
        al,
        c.file,
        c.from,
        c.to,
        c.lanes,
        'lane',
        c.lanes.flatMap((l) => [l.from, l.to]),
      );
      d.leaves = { path: parent, index: d.points.length - 1, clearIndex: null };
      p0 = d.points[d.points.length - 1];
      t0 = tangentAt(al, c.file, c.to, c.forward);
    }
    const j = m.joins;
    if (!j?.lane) throw new Error(`Turn ${id} must name the path and lane it joins`);
    const at = startOf(j.path, j.lane);
    const end = along(out[j.path].points, out[j.path].dist, at);
    // The direction of the receiving path just beyond the join: the lane the turn ends in.
    const t1 = along(out[j.path].points, out[j.path].dist, at + 0.05).dir;
    addCurve(d, connect(p0, t0, end.xy, t1));
    d.joins = { path: j.path, at };
    drafts[id] = d;
    out[id] = finish(d);
  }

  /** The first crossing of a ray with a path: distance along the ray and along the path. */
  const meet = (p: XY, t: XY, path: SitePath): { ray: number; at: number } => {
    const far = add(p, t, 200);
    const hits = crossingsOf([p, far], [0, 200], path.points, path.dist).sort((x, y) => x.a - y.a);
    if (!hits.length) throw new Error(`A turn does not reach path ${path.id}`);
    return { ray: hits[0].a, at: hits[0].b };
  };
  /**
   * The one arc that is tangent to a line at a fixed point of it (p heading t, or arriving at p heading t when
   * `arriving`) and tangent to a path at whatever point of the path that needs: the point of the path, found by
   * bisection, from which the two tangent lengths to where the lines meet are equal. Returns the curve in the
   * direction of travel and the distance along the path of its free end.
   */
  const tangentArc = (p: XY, t: XY, path: SitePath, arriving: boolean): { curve: Curve; at: number } => {
    const x = meet(p, arriving ? [-t[0], -t[1]] : t, path);
    // The difference of the two tangent lengths for a free end at distance s along the path.
    const gap = (s: number): { diff: number; a: number; b: number; q: XY; dir: XY } => {
      const e = along(path.points, path.dist, s);
      const den = arriving ? cross(e.dir, t) : cross(t, e.dir);
      const d = arriving ? sub(p, e.xy) : sub(e.xy, p);
      // first line: the one travelled first (the path when arriving at p, the line through p otherwise)
      const a = arriving ? cross(d, t) / den : cross(d, e.dir) / den;
      const b = arriving ? cross(e.dir, d) / den : cross(t, d) / den;
      return { diff: a - b, a, b, q: e.xy, dir: e.dir };
    };
    // Leaving the path (arriving at p): the free end is before the meeting point; joining it: after.
    let lo = arriving ? x.at - 2 * x.ray - 5 : x.at + 0.2;
    let hi = arriving ? x.at - 0.2 : x.at + 2 * x.ray + 5;
    lo = Math.max(0, lo);
    hi = Math.min(path.length, hi);
    // The difference falls as the free end moves on along the path: leaving, the path's tangent length shrinks as the
    // end nears the meeting point; joining, the path's tangent length grows as the end moves away from it.
    const f = (s: number): number => gap(s).diff;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) > 0) lo = mid;
      else hi = mid;
    }
    const s = (lo + hi) / 2;
    const g = gap(s);
    const tl = (g.a + g.b) / 2;
    const curve = arriving ? fillet(g.q, g.dir, p, t, tl, tl, tl) : fillet(p, t, g.q, g.dir, tl, tl, tl);
    if (arriving) curve.points[0] = g.q;
    else curve.points[curve.points.length - 1] = g.q;
    return { curve, at: s };
  };

  // 3. Out of a side street (Temple Street): along its lanes to the stop line, then a turn onto the receiving path.
  for (const [id, m] of Object.entries(M)) {
    if (m.kind !== 'approach') continue;
    const lanes = lanesOf(r, m.lanes ?? []);
    const al = lanes[0].alignment;
    const e = chainEnds(lanes);
    const file = smooth(chainFile(lanes, movements));
    const d = newDraft(id);
    addRun(
      d,
      al,
      file,
      e.from,
      e.to,
      lanes,
      'lane',
      lanes.flatMap((l) => [l.from, l.to]),
    );
    const p0 = d.points[d.points.length - 1];
    const t0 = tangentAt(al, file, e.to, e.forward);
    const j = m.joins;
    if (!j) throw new Error(`Movement ${id} must name the path it joins`);
    const to = out[j.path];
    if (j.lane) {
      const at = startOf(j.path, j.lane);
      const end = along(to.points, to.dist, at);
      addCurve(d, connect(p0, t0, end.xy, along(to.points, to.dist, at + 0.05).dir));
      d.joins = { path: j.path, at };
    } else {
      // The receiving lane runs past the junction and has no start there, so one end of the arc is free. The arc
      // starts where the straight from the stop line reaches the near edge of the lane it crosses first (or at the
      // stop line, when no such lane is named) and is tangent to the receiving path where it ends.
      let lead = 0;
      if (m.straightToEdgeOf) {
        const over = out[m.straightToEdgeOf];
        const hit = meet(p0, t0, over);
        const sin = Math.abs(cross(t0, along(over.points, over.dist, hit.at).dir));
        lead = Math.max(0, hit.ray - laneWidthAt(r, movements, m.straightToEdgeOf, hit.at, out) / 2 / sin);
      }
      const from = add(p0, t0, lead);
      const ta = tangentArc(from, t0, to, false);
      const pts: XY[] = [];
      if (lead > 1e-6) append(pts, straight(p0, from));
      append(pts, ta.curve.points);
      addCurve(d, { points: pts, radius: ta.curve.radius });
      d.joins = { path: j.path, at: ta.at };
    }
    drafts[id] = d;
    out[id] = finish(d);
  }

  // 4. Into a side street: a curve off the path it leaves, then along the side street's lanes to their end.
  for (const [id, m] of Object.entries(M)) {
    if (m.kind !== 'exit') continue;
    const lanes = lanesOf(r, m.lanes ?? []);
    const al = lanes[0].alignment;
    const e = chainEnds(lanes);
    const file = smooth(chainFile(lanes, movements));
    const from = out[m.leaves?.path ?? ''];
    if (!from) throw new Error(`Movement ${id} must name the path it leaves`);
    const p1 = locate(al, e.from, file(e.from)).xy;
    const t1 = tangentAt(al, file, e.from, e.forward);
    // The arc ends where the lane it enters starts, and starts on the path it leaves where that makes it tangent.
    const ta = tangentArc(p1, t1, from, true);
    const leaveAt = ta.at;
    const d = newDraft(id);
    d.points.push(ta.curve.points[0]);
    addCurve(d, ta.curve);
    addRun(
      d,
      al,
      file,
      e.from,
      e.to,
      lanes,
      'lane',
      lanes.flatMap((l) => [l.from, l.to]),
    );
    d.leaves = { path: from.id, index: 0, parentAt: leaveAt, clearIndex: null };
    drafts[id] = d;
    out[id] = finish(d);
  }

  // What each path leaves, measured on both.
  for (const [id, d] of Object.entries(drafts)) {
    if (!d.leaves) continue;
    const p = out[id];
    const at = p.dist[d.leaves.index];
    p.leaves = {
      path: d.leaves.path,
      at,
      // A turn has travelled its parent's own points up to where it leaves it, so the distance is the same on both.
      parentAt: d.leaves.parentAt ?? at,
      clear: d.leaves.clearIndex === null ? null : p.dist[d.leaves.clearIndex],
      ...(d.leaves.lane ? { lane: d.leaves.lane } : {}),
    };
  }

  // Rails, junction outlines, curvature.
  const rails = railsOf(track);
  const railLines: { which: 'rail' | 'centre'; line: XY[] }[] = [
    { which: 'rail', line: rails.left },
    { which: 'centre', line: rails.centre },
    { which: 'rail', line: rails.right },
  ];
  for (const p of Object.values(out)) {
    for (const rl of railLines)
      for (const h of crossingsOf(p.points, p.dist, rl.line, cumulative(rl.line)))
        p.rails.push({ which: rl.which, at: h.a, xy: h.xy });
    p.rails.sort((a, b) => a.at - b.at);
    for (const j of r.spec.junctions) {
      const ring = [...j.ring, j.ring[0]];
      const hits = crossingsOf(p.points, p.dist, ring, cumulative(ring)).sort((a, b) => a.a - b.a);
      if (!hits.length) continue;
      const inside = (xy: XY): boolean => pointInRing(xy, j.ring);
      const startsInside = inside(p.points[0]);
      const endsInside = inside(p.points[p.points.length - 1]);
      p.junctions.push({
        id: j.id,
        enter: startsInside ? null : hits[0].a,
        leave: endsInside ? null : hits[hits.length - 1].a,
      });
    }
    p.minRadius = tightest(p.points, p.dist);
  }

  // Crossings between paths: proper crossings, away from where one of the two leaves or joins the other.
  const ids = Object.keys(out);
  const SLACK = 1.5;
  /** How far back from a join two paths that are coming together at a shallow angle are taken to be merging. */
  const MERGE = 6;
  const SHALLOW = 0.26;
  const near = (x: number, y: number): boolean => Math.abs(x - y) < SLACK;
  /** The through path a path runs along before it leaves it (itself, for a through path). */
  const trunk = (p: SitePath): string => (p.leaves && M[p.id]?.kind === 'turn' ? p.leaves.path : p.id);
  const merging = (end: number, at: number, hit: Hit): boolean =>
    near(end, at) || (at > end - MERGE && at <= end && hit.sin < SHALLOW);
  const related = (a: SitePath, b: SitePath, hit: Hit): boolean =>
    // one joins the other there
    (a.joins?.path === b.id && merging(a.length, hit.a, hit)) ||
    (b.joins?.path === a.id && merging(b.length, hit.b, hit)) ||
    // both join the same path at the same place
    (!!a.joins && a.joins.path === b.joins?.path && merging(a.length, hit.a, hit) && merging(b.length, hit.b, hit)) ||
    // an exit leaves the other there
    (M[a.id]?.kind === 'exit' && a.leaves?.path === b.id && near(a.leaves.at, hit.a)) ||
    (M[b.id]?.kind === 'exit' && b.leaves?.path === a.id && near(b.leaves.at, hit.b)) ||
    // both still run along the same through path, or one is just leaving it
    (trunk(a) === trunk(b) &&
      hit.a <= (M[a.id]?.kind === 'turn' ? a.leaves!.at + SLACK : Infinity) &&
      hit.b <= (M[b.id]?.kind === 'turn' ? b.leaves!.at + SLACK : Infinity) &&
      (M[a.id]?.kind === 'turn' || M[b.id]?.kind === 'turn'));
  for (let i = 0; i < ids.length; i++)
    for (let k = i + 1; k < ids.length; k++) {
      const a = out[ids[i]];
      const b = out[ids[k]];
      for (const h of crossingsOf(a.points, a.dist, b.points, b.dist)) {
        // Two paths that share a lane and part, or come together into one, do not cross there.
        if (h.sin < 0.05 || related(a, b, h)) continue;
        a.crossings.push({ path: b.id, at: h.a, otherAt: h.b, xy: h.xy });
        b.crossings.push({ path: a.id, at: h.b, otherAt: h.a, xy: h.xy });
      }
    }
  for (const p of Object.values(out)) p.crossings.sort((x, y) => x.at - y.at);
  return out;
}

/** Width of the lane a through path is in at a distance along it (the lane of its lane piece there). */
function laneWidthAt(r: Roadway, movements: MovementsSpec, path: string, at: number, out: SitePaths): number {
  const p = out[path];
  const xy = along(p.points, p.dist, at).xy;
  let best = { w: 3.3, off: Infinity };
  for (const piece of p.pieces) {
    for (const id of piece.lanes ?? []) {
      const lane = laneOf(r, id);
      // The lane whose own range of stations holds the point, or failing that the nearest end of one.
      const al = lane.alignment;
      let s = lane.from;
      let bd = Infinity;
      for (let q = lane.from; q <= lane.to; q += 0.25) {
        const dd = norm(sub(locate(al, q, fileOf(lane, movements)(q)).xy, xy));
        if (dd < bd) {
          bd = dd;
          s = q;
        }
      }
      if (bd < best.off) {
        const f = fileOf(lane, movements);
        const marked = lane.spec.markedEdge ?? movements.singleFile?.[id]?.edge;
        // A single file takes the width between the edge it keeps to and its marked edge, when it has one.
        const w = marked ? 2 * Math.abs(f(s) - valueAt(marked, s)) : width(lane.spec, s);
        best = { w, off: bd };
      }
    }
  }
  return best.w;
}

function pointInRing(p: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/**
 * Where a vehicle is and which way it faces, at a distance along a path (held at the ends of the path). x and y are
 * site metres (east, north); heading is the compass bearing of the direction of travel in degrees (0 north, 90 east).
 * The distance is the engine's position on that path. A vehicle that has joined another path is on that path, at the
 * distance `joins.at` plus what it has travelled since.
 */
export function pose(path: SitePath, distance: number): Pose {
  const a = along(path.points, path.dist, distance);
  return { x: a.xy[0], y: a.xy[1], heading: bearingOf(a.dir) };
}

/** The distance along a path at which a point of it lies nearest to a given point, and how far off it is. */
export function locateOn(path: SitePath, p: XY): { at: number; off: number } {
  return project(path.points, path.dist, p);
}

/**
 * A path moved sideways by a fixed displacement beyond a distance along it: on the base line as far as `from`, over
 * by the whole displacement from `to` on, and in between by a share of it that eases in and out. The distances are
 * the base path's at the same point, so a position on one is the same position on the other; the shifted line is a
 * little longer than those distances say where it moves over (the displacement squared over twice the length of the
 * move). Used for a lane that is proposed beside an existing one and has no line of its own in the lane model.
 */
export function shiftedPath(base: SitePath, id: string, from: number, to: number, shift: XY): SitePath {
  const share = (d: number): number => {
    const k = Math.max(0, Math.min(1, (d - from) / (to - from || 1)));
    return k * k * (3 - 2 * k);
  };
  // Points wherever the move starts and ends, so that the straight before it stays straight.
  const points: XY[] = [];
  const dist: number[] = [];
  const put = (d: number): void => {
    const p = along(base.points, base.dist, d).xy;
    const k = share(d);
    points.push([p[0] + shift[0] * k, p[1] + shift[1] * k]);
    dist.push(d);
  };
  for (let i = 0; i < base.points.length; i++) {
    const d = base.dist[i];
    const before = i > 0 ? base.dist[i - 1] : d;
    for (const mark of [from, to]) if (mark > before && mark < d) put(mark);
    put(d);
  }
  return { ...base, id, points, dist };
}

// KI-84. Retain approach stationing so the two files share one detector
// cross-section. Distances in the tapers are longitudinal stations, as in shiftedPath.
export function pathAPaths(base: SitePaths, track: TrackSpec) {
  const ease = (t: number) => {
    const u = Math.min(1, Math.max(0, t));
    return u * u * (3 - 2 * u);
  };
  const mix = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const at = (id: string, d: number): XY => along(base[id].points, base[id].dist, d).xy;
  const start = at('SB', 310),
    end = at('SB', 380);
  const len = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const east: XY = [(start[1] - end[1]) / len, (end[0] - start[0]) / len];
  const offset = (p: XY, v: XY, w: number): XY => [p[0] + v[0] * w, p[1] + v[1] * w];
  const west = (d: number) =>
    mix(at('SB', d), mix(start, end, (d - 310) / 70), ease((d - 270) / 40) * ease((410 - d) / 30));
  const open = 224;
  const full = open + 45;
  const centre = (d: number) => offset(west(d), east, 3.35 * ease((d - open) / (full - open)));
  const north = (d: number) =>
    mix(at('NB', d), offset(west(686 - d), east, 6.775), ease((d - 274) / 32) * ease((466 - d) / 45));
  const south: XY = [0.463, -0.88635];
  const templeOpen = locateOn(base.TL, [130, 95]).at;
  const templeFull = locateOn(base.TL, [80, 67]).at;
  const temple = (d: number) => offset(at('TL', d), south, 3.35 * ease((d - templeOpen) / (templeFull - templeOpen)));
  type Line = (d: number) => XY;
  // Cubic Hermite connection with the tangent of each adjoining lane.
  function bend(a: Line, from: number, b: Line, to: number, span: number): Line {
    const p = a(from),
      q = b(to),
      before = a(from - 0.25),
      after = b(to + 0.25);
    return (d) => {
      const t = (d - from) / span;
      const k = span * 4;
      const f = (i: number) =>
        p[i] + (q[i] - p[i]) * ease(t) + k * t * (1 - t) * ((1 - t) * (p[i] - before[i]) - t * (after[i] - q[i]));
      return [f(0), f(1)];
    };
  }
  const line =
    (id: string): Line =>
    (d) =>
      at(id, d);
  const exit =
    (id: string): Line =>
    (d) =>
      offset(at(id, d), south, 3.35 * ease((130 - at(id, d)[0]) / 50));
  const lines: Record<string, Line> = { SB: west, SBL: centre, NB: north };
  function turn(id: string, input: Line, from: number, output: Line, to: number) {
    const curve = bend(input, from, output, to, base[id].length - from);
    lines[id] = (d) => (d <= from ? input(d) : curve(d));
  }
  turn('TR', line('TL'), 434.56, north, 378.43);
  turn('TL', temple, 434.56, west, 329.25);
  turn('SL', centre, 352.71, line('EB0'), 341.33);
  turn('SR', west, 352.71, line('WB0'), 406.3);
  turn('WR', line('WR'), 381, north, 334.1);
  turn('EL', line('EL'), 318, north, 334.1);
  turn('NR', north, 305.87, line('EB0'), 341.33);
  for (const [id, src, station] of [
    ['TE', north, 351.96],
    ['TW', centre, 314.93],
  ] as const) {
    const target = exit(id);
    const curve = bend(src, station, target, 23, 23);
    lines[id] = (d) => (d < 23 ? curve(station + d) : target(d));
  }
  const proposed: SitePaths = {};
  for (const [id, fn] of Object.entries(lines)) {
    const p = base[id === 'SBL' ? 'SB' : id];
    const dist = Array.from({ length: Math.ceil(p.length * 2) }, (_, i) => i / 2);
    dist.push(p.length);
    proposed[id] = { ...p, id, dist, points: dist.map(fn) };
  }
  const rails = railsOf(track);
  const trackZone = (p: SitePath) =>
    [rails.left, rails.right].map((r) => crossingsOf(p.points, p.dist, r, cumulative(r))[0].a).sort((a, b) => a - b);
  return {
    proposed,
    open,
    full,
    templeOpen,
    templeFull,
    rails: { SB: trackZone(proposed.SB), SBL: trackZone(proposed.SBL), NB: trackZone(proposed.NB) },
  };
}
