// Where vehicles are on the ground, for versions that keep the bodies of vehicles on different paths apart (KI-37).
//
// The engine moves a vehicle as a distance along one of sixteen paths, and until 3.0.1 that was all it knew: two
// vehicles on different paths saw each other only where a rule named both paths. On the reconstructed site the paths
// are lines on real pavement (data/geometry/site-ground.json, generated from the lane model), so the engine can lay
// each vehicle's body on the ground (bodies.ts) and ask the one question that does not depend on which path anyone is
// on: if I drive on along my own line, where does my body first meet another vehicle's?
//
// The answer is used as car following is. Each vehicle looks along its own route, its body laid at each place it
// would come to, for the first place where that body would touch
//   - the body of a vehicle of another path, with a side clearance; or
//   - the space a moving vehicle of another path cannot avoid: its body swept forward over the distance it needs to
//     stop at the hardest braking the model allows.
// A body met while heading the same way is a vehicle to follow, at its speed along this line; anything else is a
// place not to enter: the vehicle slows so that it can stop short of it. Every vehicle does the same, one after
// another within a step, and a vehicle can always brake hard enough to stay inside the space it swept a step
// earlier, so no body is driven into another's.
//
// A vehicle that has crossed its stop line into a junction is committed to its movement: until its rear has left the
// junction it holds its whole way through it, not only its stopping distance, against every vehicle that was not
// committed before it. A vehicle still at its stop line does not enter while the way through is not free
// (behavior.ts); one approaching a place that a committed vehicle will sweep stops short of it. That is what keeps
// two vehicles from stopping each in the other's way, and it is the rule of the road that a vehicle clearing a
// junction is yielded to. Who may enter in the first place is not decided here: the signals and the gap rules decide
// that as before.
//
// Vehicles follow fixed lines. KI-81 gives articulated lefts their own wider line at US 78.
// There is no dynamic steering around obstructions.
import data from '../../data/geometry/site-ground.json' with { type: 'json' };
import { leftFile, pathA } from './path-a.ts';
import stagger from '../../data/geometry/temple-stagger.json' with { type: 'json' };
import swing from '../../data/traffic/semi-left-turns.json' with { type: 'json' };
import { articulated, bodySpecs, layBodies, layCombination, TRAILER_HISTORY, type Rect } from './bodies.ts';
import { inFlareFile, laidInFlareFile, trMergeU } from './routing.ts';
import type { LeaderStub, Sim, Vehicle } from './types.ts';

/** A path's line on the ground: points in site metres with the distance along the path at each. */
export interface GroundLine {
  readonly d: readonly number[];
  readonly x: readonly number[];
  readonly y: readonly number[];
}

/** The ground of a geometry set: the line of every path, and where the second file of the flare stands. */
export interface Ground {
  /** The id and version of the data. */
  readonly data: string;
  readonly lines: Readonly<Record<string, GroundLine>>;
  /** Side-by-side scenario: how far right of the southbound path the right-hand file stands, by distance along it. */
  readonly flare: { readonly d: readonly number[]; readonly offset: readonly number[] };
}

/** The ground of the site geometry set (data/geometry/site-ground.json). */
export function siteGround(): Ground {
  const lines: Record<string, GroundLine> = {};
  for (const [k, l] of Object.entries(data.lines)) lines[k] = { d: l.d, x: l.x, y: l.y };
  return Object.freeze({
    data: `${data.id}@${data.version}`,
    lines: Object.freeze(lines),
    flare: { d: data.flareFile.d, offset: data.flareFile.offset },
  });
}

/**
 * Distance over which a vehicle that has joined a path is eased onto its line where the end of the path it left and
 * the place it joined do not meet exactly, metres. The scene eases it over the same distance (src/site/live.ts).
 */
export const JOIN_EASE = 8;

/**
 * How far past a join a vehicle's rear has to be for the line it came along to be forgotten, metres: where the two
 * lines are eased together, and for a tractor and semitrailer as far back as the line still decides where the
 * trailer is.
 */
export function legHistory(v: { type: string }): number {
  return JOIN_EASE + (articulated(v.type) ? TRAILER_HISTORY : 0);
}

/** One change of path a vehicle has made: the same place as a distance on the path left and on the path joined. */
export interface Leg {
  from: string;
  to: string;
  end: number;
  at: number;
  /** How far the end of the path left stands from the place joined, site metres. */
  dx: number;
  dy: number;
}

interface Point {
  x: number;
  y: number;
  /** Direction of travel, a unit vector. */
  ux: number;
  uy: number;
}

// Site lines are immutable. Index their segments once, preserving the exact
// interpolation and endpoint arithmetic even where several vertices share a metre.
interface Segment {
  len: number;
  ux: number;
  uy: number;
}
const segments = new WeakMap<GroundLine, { pieces: Segment[]; starts: number[]; stretch: number }>();
function indexLine(line: GroundLine) {
  const pieces: Segment[] = [];
  const starts: number[] = [];
  let stretch = 1;
  const D = line.d;
  for (let i = 0; i < D.length - 1; i++) {
    const dx = line.x[i + 1] - line.x[i];
    const dy = line.y[i + 1] - line.y[i];
    const len = Math.hypot(dx, dy) || 1;
    stretch = Math.max(stretch, len / (D[i + 1] - D[i] || 1));
    pieces.push({ len, ux: dx / len, uy: dy / len });
    for (let m = Math.max(0, Math.ceil(D[i])); m < D[i + 1]; m++) starts[m] = i;
  }
  const index = { pieces, starts, stretch };
  segments.set(line, index);
  return index;
}

/** The point of a line at a distance along it; beyond either end, on the straight continuation of its last piece. */
export function onLine(line: GroundLine, d: number): Point {
  const D = line.d;
  const { pieces, starts } = segments.get(line) ?? indexLine(line);
  let lo = d >= D[D.length - 1] ? D.length - 2 : (starts[Math.floor(d)] ?? 0);
  while (lo < D.length - 2 && D[lo + 1] <= d) lo++;
  const hi = lo + 1;
  const { len, ux, uy } = pieces[lo];
  // Distances are the path's own; between two kept points they are spread evenly along the piece.
  const t = (d - D[lo]) / (D[hi] - D[lo] || 1);
  const inside = t >= 0 && t <= 1;
  // Beyond an end the vehicle is on the straight continuation, a metre of path to a metre of ground.
  const k = inside ? t * len : t < 0 ? d - D[lo] : len + (d - D[hi]);
  return { x: line.x[lo] + ux * k, y: line.y[lo] + uy * k, ux, uy };
}

function interpolate(xs: readonly number[], ys: readonly number[], x: number): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  return ys[lo] + ((ys[hi] - ys[lo]) * (x - xs[lo])) / (xs[hi] - xs[lo] || 1);
}

export function templeSwing(d: number, refined: boolean) {
  return (
    (refined ? stagger.swing.value : swing.TW.value) *
    smooth(d / swing.twRise.value) *
    smooth(1 - (d - swing.twHold.value) / swing.return.value)
  );
}
const smooth = (k: number): number => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/** KI-70: move the taper along the through lane, keeping the turn beyond the stop unchanged. */
export function bayLine(
  through: GroundLine,
  turn: GroundLine,
  open: number,
  full: number,
  stop: number,
  at: number,
): GroundLine {
  const end = at + (full - open);
  const d = [...through.d.filter((t) => t < at), at];
  for (let t = at + 0.5; t < stop; t += 0.5) d.push(t);
  d.push(stop, ...turn.d.filter((t) => t > stop));
  const x: number[] = [];
  const y: number[] = [];
  for (const t of d) {
    const p = onLine(through, t);
    if (t <= at || t >= stop) {
      const q = t >= stop ? onLine(turn, t) : p;
      x.push(q.x);
      y.push(q.y);
      continue;
    }
    const source = t < end ? open + (t - at) : full + ((stop - full) * (t - end)) / (stop - end);
    const a = onLine(through, source);
    const b = onLine(turn, source);
    // Preserve the taper's longitudinal and lateral offsets in the local road frame.
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = dx * a.ux + dy * a.uy;
    const across = dy * a.ux - dx * a.uy;
    x.push(p.x + along * p.ux - across * p.uy);
    y.push(p.y + along * p.uy + across * p.ux);
  }
  return { d, x, y };
}

/** The line a path runs on at the present stage: the Temple Street right turn has the proposed lane's at stage 4. */
function lineOf(sim: Sim, path: string): GroundLine | undefined {
  const lines = sim.G.ground!.lines;
  if (path === 'TR' && sim.S.stage === 4 && sim.SWITCH.TR && lines['TR@4']) return lines['TR@4'];
  return sim.SWITCH[path]?.bayLine ?? lines[path];
}

/** Where a path hands over to the next, as the engine does it (the same place as a distance on each), or null. */
function handover(sim: Sim, from: string, to: string): { end: number; at: number } | null {
  const K = sim.K;
  const tc = sim.TURN[from];
  if (tc && tc.to === to) return { end: tc.end, at: tc.at };
  if (from === 'TL' && to === 'SB') return { end: K.tlEnd, at: K.tlMerge };
  if (from === 'TR' && to === 'NB') return { end: K.trEnd, at: trMergeU(sim) };
  const sw = sim.SWITCH[to];
  if (sw && sw.from === from && (to === 'TE' || to === 'TW')) return { end: sw.at, at: 0 };
  return null;
}

/**
 * Records that a vehicle has just passed from path `from` onto its present path, so that the part of it still behind
 * the join is placed on the line it came along. A turn lane opening off its lane shares that lane's distances and
 * line up to the opening, so the legs behind simply carry on under the new name.
 */
export function noteLeg(sim: Sim, v: Vehicle, from: string): void {
  const legs = v.legs ?? (v.legs = []);
  const h = handover(sim, from, v.path);
  const a = lineOf(sim, from === 'SB' && v.path === 'TW' && pathA(sim) ? 'SBL' : from);
  const b = lineOf(sim, v.path === 'SB' && v.turn === 'SL' && pathA(sim) ? 'SBL' : v.path);
  if (h && a && b) {
    const p = onLine(a, h.end);
    const q = onLine(b, h.at);
    legs.unshift({ from, to: v.path, end: h.end, at: h.at, dx: p.x - q.x, dy: p.y - q.y });
    if (legs.length > 4) legs.length = 4;
  } else for (const leg of legs) if (leg.to === from) leg.to = v.path;
}

/**
 * The point of the ground at a distance `c` along the vehicle's present path. Behind the place where the vehicle
 * joined that path it is on the line the vehicle came along; ahead of where the vehicle will leave it (the end of its
 * turn, the opening of the lane it is heading for) it is on the line the vehicle will take.
 */
function pointAt(sim: Sim, v: Vehicle, c: number): Point {
  const K = sim.K;
  let path = v.path;
  let incoming = v.legs?.[0]?.from;
  let d = c;
  let dx = 0;
  let dy = 0;
  if (c <= v.x) {
    if (v.legs)
      for (const leg of v.legs) {
        if (leg.to !== path) break;
        incoming = leg.from;
        if (d < leg.at) {
          path = leg.from;
          d = leg.end - (leg.at - d);
          continue;
        }
        const k = smooth(1 - (d - leg.at) / JOIN_EASE);
        dx = leg.dx * k;
        dy = leg.dy * k;
        break;
      }
  } else {
    let from: string | undefined;
    let turn = v.turn;
    for (let i = 0; i < 4; i++) {
      const tc = sim.TURN[path];
      if (tc) {
        if (d < tc.end) break;
        incoming = path;
        from = path;
        d = tc.at + (d - tc.end);
        path = tc.to;
        turn = tc.to === 'NB' && v.toT ? 'TE' : '';
        continue;
      }
      if (path === 'TL') {
        if (turn === 'R' && (sim.S.stage < 4 ? d > K.tStop + 0.05 : !!sim.SWITCH.TR && d >= sim.SWITCH.TR.at)) {
          path = 'TR';
          continue;
        }
        if (d < K.tlEnd) break;
        from = path;
        d = K.tlMerge + (d - K.tlEnd);
        path = 'SB';
        turn = v.us || '';
        continue;
      }
      if (path === 'TR') {
        if (d < K.trEnd) break;
        from = path;
        d = trMergeU(sim) + (d - K.trEnd);
        path = 'NB';
        turn = '';
        continue;
      }
      const sw = sim.SWITCH[turn];
      if (!sw || sw.from !== path || d < sw.at) break;
      if (turn === 'TE' || turn === 'TW') {
        from = path;
        d -= sw.at;
      }
      path = turn;
      turn = '';
    }
    // KI-72: a look ahead straddles the same join as the actual body will.
    if (sim.B.has('KI-72')) {
      const h = from && handover(sim, from, path);
      const leg = v.legs?.[0];
      if (from && h && d < h.at + JOIN_EASE) {
        // Follow the same lane in a forecast as in noteLeg. A TW vehicle
        // never swings back over the through lane when the branch opens.
        const a = onLine(lineOf(sim, from === 'SB' && path === 'TW' && pathA(sim) ? 'SBL' : from)!, h.end);
        const b = onLine(lineOf(sim, path === 'SB' && turn === 'SL' && pathA(sim) ? 'SBL' : path)!, h.at);
        const k = smooth(1 - (d - h.at) / JOIN_EASE);
        dx = (a.x - b.x) * k;
        dy = (a.y - b.y) * k;
      } else if (!from && leg && leg.to === path && d < leg.at + JOIN_EASE) {
        const k = smooth(1 - (d - leg.at) / JOIN_EASE);
        dx = leg.dx * k;
        dy = leg.dy * k;
      }
    }
  }
  if (path === 'SB' && pathA(sim) && (leftFile(v.turn) || v.path === 'TW' || (v.path === 'TL' && v.us === 'SL')))
    path = 'SBL';
  const line = lineOf(sim, path) ?? lineOf(sim, v.path)!;
  const p = onLine(line, d);
  if (articulated(v.type) && sim.B.has('KI-81')) {
    const turn = sim.TURN[path] ? path : incoming;
    // KI-86. On the Temple left the tractor uses the assumed outer apron
    // so the trailer clears the opposing lane even after the tractor exits.
    // The tractor on the opposing right needs to finish on the outside of
    // its receiving lane. Otherwise its nose sweeps the westbound stop bar
    // and neither combination has a clear path, even if the left waits.
    if (path === 'TW' && pathA(sim) && sim.B.has('KI-86')) {
      const w = templeSwing(d, sim.B.has('KI-88'));
      const out = onLine(line, swing.twHold.value);
      dx += w * out.uy;
      dy -= w * out.ux;
    } else if (turn === 'NR') {
      const tc = sim.TURN.NR!;
      const u = path === turn ? d - tc.end : path === tc.to ? d - tc.at : Infinity;
      const w =
        swing.NR.value *
        smooth(1 + u / (tc.end - sim.SWITCH.NR!.at)) *
        smooth(1 - (u - swing.hold.value) / swing.return.value);
      if (w > 0) {
        const out = onLine(lineOf(sim, tc.to)!, tc.at);
        dx += w * out.uy;
        dy -= w * out.ux;
      }
    } else if (turn === 'WL' || turn === 'EL' || turn === 'NL' || turn === 'SL') {
      const tc = sim.TURN[turn]!;
      // Measure continuously across the handover, both in a forecast and when
      // following the recorded legs back from the receiving lane to the trailer.
      const u = path === turn ? d - tc.end : path === tc.to ? d - tc.at : Infinity;
      const span = tc.end - tc.stop;
      const rise = smooth((u + span) / (span * swing.rise.value));
      // An eastbound left continuing to Temple must be back on the lane
      // centreline by the next turn, including when predicting across both joins.
      const next = turn === 'EL' && v.toT ? sim.SWITCH.TE : undefined;
      const run = next ? Math.min(swing.return.value, next.at - tc.at - swing.hold.value) : swing.return.value;
      const w = swing[turn].value * rise * smooth(1 - (u - swing.hold.value) / run);
      if (w > 0) {
        const out = onLine(lineOf(sim, tc.to)!, tc.at);
        // EL runs beside the crossing. Keep its apex farther south so the
        // tractor needs less lateral room over the tracks.
        if (turn === 'EL') {
          const pastPeak = u + span * (1 - swing.rise.value);
          const bias = swing.approach.value * rise * smooth(1 - pastPeak / swing.return.value);
          dx -= bias * out.ux;
          dy -= bias * out.uy;
        }
        dx += w * out.uy;
        dy -= w * out.ux;
      }
    }
  }
  p.x += dx;
  p.y += dy;
  // The side-by-side scenario: the right-hand file stands to the right of the southbound line between the track and
  // the stop bar, and comes back to the line of its turn as it makes it (as the scene draws it).
  const flare = sim.G.flare;
  if (flare && K.abreast && (path === 'SB' || path === 'SR') && laidInFlareFile(sim, v)) {
    let w: number;
    if (d <= K.xLine) w = smooth((d - K.trkN) / (flare.from + 2 - K.trkN));
    else if (path === 'SR') w = 1 - smooth((d - K.xLine) / (sim.TURN.SR!.end - K.xLine));
    else w = 1;
    if (w > 0) {
      const g = sim.G.ground!.flare;
      const shift = w * interpolate(g.d, g.offset, Math.min(d, K.xLine));
      // To the right of the direction of travel, taken across half a metre of the line: on a curve the thinned
      // line's own pieces turn in steps.
      const a = onLine(line, d - 0.25);
      const b = onLine(line, d + 0.25);
      const n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      p.x += ((b.y - a.y) / n) * shift;
      p.y -= ((b.x - a.x) / n) * shift;
    }
  }
  return p;
}

/**
 * A body on the ground as the tests here use it: the rectangle of bodies.ts with its direction as a unit vector and
 * the radius of the circle about its centre that holds it, so that two bodies far apart are told apart cheaply.
 */
export interface Box extends Rect {
  ux: number;
  uy: number;
  r: number;
}

/** The rectangles a vehicle would occupy with its front bumper at distance `s` along its present path. */
export function bodiesAt(sim: Sim, v: Vehicle, s: number): Box[] {
  const at = (back: number): Point => pointAt(sim, v, s - back);
  const rects = (
    articulated(v.type) ? layCombination(v.len, v.T.w, at) : layBodies(bodySpecs(v.type, v.len), v.T.w, at)
  ) as Box[];
  for (const q of rects) {
    q.ux = Math.cos(q.heading);
    q.uy = Math.sin(q.heading);
    q.r = Math.hypot(q.length, q.width) / 2;
  }
  return rects;
}

/** Do two bodies intersect, the first widened by `extra` in all? (Separating-axis test.) */
export function touching(a: Box, b: Box, extra = 0): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const far = a.r + b.r + extra;
  if (dx * dx + dy * dy >= far * far) return false;
  const aw = a.width + extra;
  // Projections of each rectangle's half-extents on the other's axes.
  const cc = Math.abs(a.ux * b.ux + a.uy * b.uy);
  const cs = Math.abs(a.ux * b.uy - a.uy * b.ux);
  // a's length axis, a's width axis, b's length axis, b's width axis.
  if (Math.abs(dx * a.ux + dy * a.uy) * 2 >= a.length + b.length * cc + b.width * cs) return false;
  if (Math.abs(-dx * a.uy + dy * a.ux) * 2 >= aw + b.length * cs + b.width * cc) return false;
  if (Math.abs(dx * b.ux + dy * b.uy) * 2 >= b.length + a.length * cc + aw * cs) return false;
  if (Math.abs(-dx * b.uy + dy * b.ux) * 2 >= b.width + a.length * cs + aw * cc) return false;
  return true;
}

/** A vehicle's place on the ground this instant, kept until it moves. */
export interface Shape {
  x: number;
  v: number;
  path: string;
  rects: Box[];
  /** A circle that holds the body. */
  cx: number;
  cy: number;
  r: number;
  /** How far ahead the vehicle cannot avoid going, metres, and its body laid over that distance (made when asked). */
  reach: number;
  sweep: Claim | null;
  /** How far ahead a committed vehicle holds its way through the junction, metres, and its body laid over it. */
  held: number;
  way: Claim | null;
}

/** The longest way through a junction a committed vehicle holds ahead of itself, metres. */
const HOLD_MAX = 90;

/**
 * The junction a vehicle is at or in, as distances along its present path: the stop line it enters by (or the place
 * it waits to turn, where it has no line), and how far its front bumper has to go for its rear to have left the
 * junction. null where the vehicle is neither before a junction on this path nor in one.
 *
 * Northbound, the bar before the track is 1.5 m beyond the US 78 intersection, so a vehicle that has to wait there
 * stands in the intersection: for a vehicle heading north out of US 78 the junction therefore ends where its rear is
 * clear of the track (stages 1 to 3), or of the whole clear zone (the unified signal), or of the Temple Street
 * junction if it turns in there.
 */
export function junctionOf(sim: Sim, v: Vehicle): { line: number; clear: number } | null {
  const K = sim.K;
  const G = sim.G;
  const st4 = sim.S.stage === 4;
  const len = v.len;
  const p = v.path;
  /** How far a vehicle heading north has to get, on the northbound path, for its rear to be out of the way. */
  const north = (intoTemple: boolean): number =>
    intoTemple && sim.SWITCH.TE ? sim.SWITCH.TE.at + (G.teJunctionEnd ?? 0) : st4 ? K.nbClear : K.nbTrkB;
  const tc = sim.TURN[p];
  if (tc) return { line: tc.stop, clear: tc.end + (tc.to === 'NB' ? north(!!v.toT) - tc.at : 0) + len };
  const turn = sim.TURN[v.turn];
  if (p === 'SB') {
    const line = st4 ? K.tLine : K.xLine;
    if (v.turn === 'TW') {
      const sw = sim.SWITCH.TW!;
      return { line: st4 ? K.tLine : G.twWaitPoint, clear: sw.at + (G.twJunctionEnd ?? 0) + len };
    }
    return { line: entersAtTrack(sim, v) ? K.rrLine : line, clear: (turn ? turn.end : K.boxS) + len };
  }
  if (p === 'NB') {
    if (turn) return { line: K.nbLine, clear: turn.end + len };
    return { line: K.nbLine, clear: north(v.turn === 'TE' || !!v.toT) + len };
  }
  if (p === 'EB0') return { line: K.xEB, clear: G.ebBoxEnd + len };
  if (p === 'WB0') return { line: K.xWB, clear: G.wbBoxEnd + len };
  if (p === 'TL') {
    if (v.turn === 'R') return { line: K.tStop, clear: K.trEnd + len };
    return { line: K.tStop, clear: K.tlEnd + (st4 ? K.boxS - K.tlMerge : 0) + len };
  }
  if (p === 'TR') return { line: K.trStop ?? K.tStop, clear: K.trEnd + len };
  if (p === 'TE') return { line: -1, clear: (G.teJunctionEnd ?? 0) + len };
  if (p === 'TW') return { line: -1, clear: (G.twJunctionEnd ?? 0) + len };
  return null;
}

/** Too long to stand between the track and the bar at US 78: stopped at that bar, its rear is on the track. */
export function overTrack(sim: Sim, v: Vehicle): boolean {
  return sim.K.xLine - v.T.len < sim.K.trkS + 0.3;
}

/**
 * KI-102. At the existing signal a southbound vehicle too long to stand between the track and the bar can wait for US
 * 78 only before the track, so its junction begins there: it leaves the railroad stop line when its whole way through
 * is free, and holds that way from then on.
 */
export function entersAtTrack(sim: Sim, v: Vehicle): boolean {
  return v.path === 'SB' && v.turn !== 'TW' && sim.S.stage < 4 && sim.B.has('KI-102') && overTrack(sim, v);
}

/** How far ahead of its front bumper a vehicle that has entered a junction still has to go to leave it; 0 otherwise. */
export function committed(sim: Sim, v: Vehicle): number {
  const j = junctionOf(sim, v);
  // KI-102: kept short of the bar by the signal, by oncoming traffic or by a queue, it holds no way through US 78. Its
  // way out of Temple Street (KI-66) it keeps.
  const kept = v.kept && v.x <= sim.K.xLine + 0.3 && entersAtTrack(sim, v);
  const own = j && !kept && v.x > j.line + 0.3 && v.x < j.clear ? j.clear - v.x : 0;
  if (own > 0 || v.cT === undefined || !sim.B.has('KI-66')) return own;
  // KI-66: a vehicle that was committed when it passed onto its present path is still leaving the junction of the path
  // it came along until its rear has passed the join, though it is short of the next junction's line. Without this a
  // left out of Temple Street at stages 1 to 3 lost its claim the moment its front joined the southbound lane (short
  // of the bar at US 78) and stood, waiting at the track, with its trailer still across the northbound lane and no
  // claim on the way it would sweep; a car turning in beside it then stood in that sweep, and neither could move.
  const leg = v.legs?.[0];
  return leg && leg.to === v.path && v.x - v.len < leg.at ? leg.at + v.len - v.x : 0;
}

/** Whether b holds its way through the junction against a: b is committed, and was before a was. */
function precedes(b: Vehicle, a: Vehicle): boolean {
  if (b.cT === undefined) return false;
  return a.cT === undefined || b.cT < a.cT || (b.cT === a.cT && b.id < a.id);
}

function shapeOf(sim: Sim, b: Vehicle): Shape {
  let g = b._g;
  if (g && g.x === b.x && g.v === b.v && g.path === b.path) return g;
  const rects = bodiesAt(sim, b, b.x);
  let cx = 0;
  let cy = 0;
  for (const q of rects) {
    cx += q.x;
    cy += q.y;
  }
  cx /= rects.length;
  cy /= rects.length;
  let r = 0;
  for (const q of rects) r = Math.max(r, Math.hypot(q.x - cx, q.y - cy) + q.r);
  // What a moving vehicle cannot avoid: one more step at its speed, then the hardest braking the model allows.
  const reach = b.v > MOVING ? b.v * sim.K.dt + (b.v * b.v) / (2 * sim.K.brake) + 0.3 : 0;
  const held = b.cT === undefined ? 0 : Math.min(HOLD_MAX, committed(sim, b));
  g = { x: b.x, v: b.v, path: b.path, rects, cx, cy, r, reach, sweep: null, held, way: null };
  b._g = g;
  return g;
}

/**
 * The body of a vehicle laid with its front bumper at the n-th mark of its route (marks are GRID apart, counted from
 * the start of its present path). Kept for as long as the vehicle's route stays the same, so that looking along a
 * route at every step lays each place once.
 */
function marksFor(sim: Sim, v: Vehicle) {
  const key = `${v.path}|${v.turn}|${v.us ?? ''}|${v.toT ? 1 : 0}|${sim.K.abreast ? 1 : 0}|${sim.S.stage}`;
  let m = v._marks;
  if (!m || m.key !== key) m = v._marks = { key, at: new Map() };
  return m.at;
}

function atMark(sim: Sim, v: Vehicle, n: number, marks: Map<number, Box[]>): Box[] {
  let r = marks.get(n);
  if (!r) {
    if (marks.size > 400) {
      // Forget the marks the vehicle has passed.
      const passed = Math.floor(v.x / GRID);
      for (const k of marks.keys()) if (k < passed) marks.delete(k);
    }
    r = bodiesAt(sim, v, n * GRID);
    marks.set(n, r);
  }
  return r;
}

/**
 * The body of a vehicle laid over the next `ahead` metres of its route: at every mark CLAIM apart, and where the
 * distance ends. CLAIM is less than the shortest vehicle, so the bodies leave no gap another could stand in.
 */
function laid(sim: Sim, b: Vehicle, ahead: number): Box[] {
  const out: Box[] = [];
  const every = Math.round(CLAIM / GRID);
  const first = (Math.floor(b.x / CLAIM) + 1) * every;
  if (first * GRID < b.x + ahead) {
    const marks = marksFor(sim, b);
    for (let n = first; n * GRID < b.x + ahead; n += every) out.push(...atMark(sim, b, n, marks));
  }
  out.push(...bodiesAt(sim, b, b.x + ahead));
  return out;
}

/** What a vehicle claims ahead of its body against another: its way through the junction, or its stopping distance. */
function claimOf(sim: Sim, b: Vehicle, g: Shape, whole: boolean): Claim {
  // A vehicle standing to give way (to oncoming traffic, to traffic on the road it is turning into) does not hold its
  // way through the junction against anyone: it holds only what it cannot avoid. Holding it would stop the very
  // traffic it is waiting for, which then holds it for good.
  // Nor does a broken-down vehicle standing where it stalled: it is going nowhere, and the way it would hold reaches
  // across the junction and stops traffic that has nothing to wait for.
  const broken = b.stall !== undefined && sim.S.t < b.stall.until && b.v <= MOVING;
  if (whole && g.held > g.reach && !b.yielding && !broken) return (g.way ??= bounded(laid(sim, b, g.held)));
  return (g.sweep ??= bounded(laid(sim, b, g.reach)));
}

/** Bodies with a circle that holds them all, so that one far from all of them is told so at once. */
export interface Claim {
  boxes: Box[];
  x: number;
  y: number;
  r: number;
}

function bounded(boxes: Box[]): Claim {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of boxes) {
    x0 = Math.min(x0, q.x - q.r);
    y0 = Math.min(y0, q.y - q.r);
    x1 = Math.max(x1, q.x + q.r);
    y1 = Math.max(y1, q.y + q.r);
  }
  return { boxes, x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: Math.hypot(x1 - x0, y1 - y0) / 2 };
}

/** Does any of some bodies meet any body of a claim? */
function meetsClaim(a: readonly Box[], c: Claim, extra: number): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const far = p.r + c.r + extra;
    if ((p.x - c.x) ** 2 + (p.y - c.y) ** 2 >= far * far) continue;
    for (let k = 0; k < c.boxes.length; k++) if (touching(p, c.boxes[k], extra)) return true;
  }
  return false;
}

/**
 * How near the line of another path has to come for a vehicle to have to look for that path's vehicles at all,
 * metres between the two lines: the widest two vehicles side by side with the side clearance, and a little more.
 * Lanes side by side are further apart than this, so traffic in the next lane of a straight approach costs nothing.
 */
const NEAR_LINE = 3.2;
/** Spacing of the points the lines are compared at for that, metres. */
const SAMPLE = 2;
/** No vehicle is longer than this, metres: how far back from where a path starts to be used a body can reach. */
const LONGEST = 23;

const BUSY = new WeakMap<Ground, Map<string, Record<string, number[]>>>();

/**
 * For every path, the stretches of it (as [from, to, from, to, ...] along the path) where the line of another path
 * comes within NEAR_LINE of its own. Only the part of a line that a vehicle of its path can be on counts: a turn's
 * line is its through path's as far as its lane opens, and no vehicle is on the turn's path before that (but for the
 * rear of one that has just moved onto it). Worked out
 * once for a ground and a set of openings; outside these stretches no vehicle of another path can be in the way.
 */
function busyStretches(sim: Sim): Record<string, number[]> {
  const ground = sim.G.ground!;
  const st4 = sim.S.stage === 4;
  // The same simulation asks at every step: the answer is kept for as long as its stage and openings are the same.
  const memo = MEMO.get(sim);
  let sig = st4 ? 1 : 0;
  for (const k in sim.SWITCH) sig += sim.SWITCH[k]!.at;
  if (memo && memo.sig === sig) return memo.busy;
  const busy = busyFor(sim, ground, st4);
  MEMO.set(sim, { sig, busy });
  return busy;
}

const MEMO = new WeakMap<Sim, { sig: number; busy: Record<string, number[]> }>();

function busyFor(sim: Sim, ground: Ground, st4: boolean): Record<string, number[]> {
  /** Where each path starts to be used by its own vehicles. */
  const start = (path: string): number => {
    if (path === 'TR') return st4 && sim.SWITCH.TR ? sim.SWITCH.TR.at : sim.K.tStop;
    if (path === 'TE' || path === 'TW') return 0;
    const sw = sim.SWITCH[path];
    return sw ? sw.at : 0;
  };
  const paths = Object.keys(ground.lines).filter((k) => !k.includes('@'));
  const key = `${st4}|${!!sim.SWITCH.WL?.bayLine}|${!!sim.SWITCH.EL?.bayLine}|${paths.map((k) => start(k)).join(',')}`;
  let byKey = BUSY.get(ground);
  if (!byKey) BUSY.set(ground, (byKey = new Map()));
  const known = byKey.get(key);
  if (known) return known;

  const CELL = 4;
  const reach = NEAR_LINE + 0.3;
  interface Sample {
    path: number;
    d: number;
    x: number;
    y: number;
    used: boolean;
  }
  const samples: Sample[] = [];
  const cells = new Map<string, number[]>();
  paths.forEach((k, pi) => {
    const line = lineOf(sim, k)!;
    const from = start(k);
    const end = line.d[line.d.length - 1];
    for (let d = line.d[0]; ; d += SAMPLE) {
      const at = Math.min(d, end);
      const p = onLine(line, at);
      const c = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
      (cells.get(c) ?? cells.set(c, []).get(c)!).push(samples.length);
      samples.push({ path: pi, d: at, x: p.x, y: p.y, used: at >= from - LONGEST - SAMPLE });
      if (at >= end) break;
    }
  });
  const out: Record<string, number[]> = {};
  for (const k of paths) out[k] = [];
  for (const a of samples) {
    let near = false;
    const cx = Math.floor(a.x / CELL);
    const cy = Math.floor(a.y / CELL);
    for (let i = cx - 1; i <= cx + 1 && !near; i++)
      for (let j = cy - 1; j <= cy + 1 && !near; j++)
        for (const n of cells.get(`${i},${j}`) ?? []) {
          const b = samples[n];
          if (b.path !== a.path && b.used && (b.x - a.x) ** 2 + (b.y - a.y) ** 2 < reach * reach) {
            near = true;
            break;
          }
        }
    if (!near) continue;
    const list = out[paths[a.path]];
    const from = a.d - SAMPLE;
    if (list.length && from <= list[list.length - 1]) list[list.length - 1] = a.d + SAMPLE;
    else list.push(from, a.d + SAMPLE);
  }
  byKey.set(key, out);
  return out;
}

/** Whether a stretch of a path lies wholly outside the stretches where another path's line is near. */
function quiet(busy: readonly number[], from: number, to: number): boolean {
  for (let i = 0; i < busy.length; i += 2) {
    if (busy[i] > to) return true;
    if (busy[i + 1] >= from) return false;
  }
  return true;
}

/** How often a standing vehicle looks again along its route, seconds. */
const LOOK = 0.2;
/** A vehicle of another path met heading the same way at this speed or more is followed, m/s. */
export const FOLLOWED = 0.5;
/** Below this speed a vehicle is taken to be able to stay where it is, m/s. */
const MOVING = 0.3;
/**
 * Spacing of the places a vehicle looks at along its own route, metres. A corner of a turning vehicle can clip the
 * corner of a standing one over a metre or so of its travel, so the places are closer together than that.
 */
const GRID = 0.5;
/** Spacing of the places a vehicle's body is laid at for what it claims ahead, metres. */
const CLAIM = 2;

/**
 * Whether two vehicles on the same path are in different files of the flare (the side-by-side scenario): they do not
 * follow each other as vehicles of one path do, so they are kept apart on the ground like vehicles of two paths.
 */
function otherFile(sim: Sim, a: Vehicle, b: Vehicle): boolean {
  if (a.path === 'SB' && pathA(sim)) return leftFile(a.turn) !== leftFile(b.turn);
  return !!sim.K.abreast && !!sim.G.flare && a.path === 'SB' && inFlareFile(sim, a) !== inFlareFile(sim, b);
}

/**
 * The first thing a vehicle would run into on the ground if it drove on along its route: the body of a vehicle of
 * another path, or the space a moving one cannot avoid. Returned as a leader for car following: `x` is where this
 * vehicle's front bumper would be at the moment of contact (so it is to be kept `gap` short of it), `v` the speed to
 * follow it at (its own speed along this line for a body met heading the same way, zero for anything else). `reach`:
 * look at least this far ahead (a rule that decides on the room beyond a place needs to know it is free). `block` is
 * the same place for the first thing that is not a vehicle to follow, which may lie beyond a vehicle that is. null:
 * the way is clear as far as the vehicle looks.
 */
export function groundLeader(sim: Sim, a: Vehicle, reach = 0, passing?: (b: Vehicle) => boolean): LeaderStub | null {
  // KI-104: a driver who has judged that some vehicles will have passed when it gets there looks past those.
  if (passing) return lookAhead(sim, a, reach, passing);
  // A standing vehicle looks again every LOOK seconds, not at every step: nothing it has not seen can reach it while
  // it stands, and when it starts it looks at every step again. A moving vehicle looks at every step.
  const seen = a._look;
  if (seen && a.v < 0.05 && seen.x === a.x && seen.path === a.path && sim.S.t - seen.t < LOOK && seen.reach >= reach)
    return seen.found;
  const found = lookAhead(sim, a, reach);
  a._look = { t: sim.S.t, x: a.x, path: a.path, reach, found };
  return found;
}

/**
 * Whether no vehicle of another path can be in this one's way as far as it looks: no other path's line comes near
 * its own over the stretch its body occupies and will occupy. (With the side-by-side scenario the southbound flare
 * holds two files on one path, so that stretch is never quiet.)
 */
function alone(sim: Sim, a: Vehicle, horizon: number): boolean {
  const busy = busyStretches(sim)[a.path];
  if (!busy) return false;
  const from = a.x - a.len - 1;
  const to = a.x + horizon + 1;
  if (sim.K.abreast && a.path === 'SB' && to > sim.K.trkN - 30 && from < sim.K.xLine + 5) return false;
  return quiet(busy, from, to);
}

function lookAhead(sim: Sim, a: Vehicle, reach: number, passing?: (b: Vehicle) => boolean): LeaderStub | null {
  const K = sim.K;
  const moving = sim.G.sideClearance ?? 0;
  const standing = sim.G.standingClearance ?? moving;
  const horizon = Math.max((a.v * a.v) / (2 * K.follow) + a.T.gap + 3, reach);
  if (alone(sim, a, horizon)) return null;
  const front = pointAt(sim, a, a.x);
  const currentBodies = sim.B.has('KI-67');
  const veh = sim.S.veh;
  let cands: { b: Vehicle; g: Shape; clear: number; sweep: boolean; whole: boolean }[] | null = null;
  for (let i = 0; i < veh.length; i++) {
    const b = veh[i];
    if (b === a || (b.path === a.path && !otherFile(sim, a, b)) || passing?.(b)) continue;
    const was = b._g;
    if (was && !currentBodies) {
      if ((was.cx - front.x) ** 2 + (was.cy - front.y) ** 2 > (horizon + was.r + HOLD_MAX + 5) ** 2) continue;
    } else if (was && was.path === b.path && !b.legs?.length && !K.abreast) {
      // KI-67: station is not necessarily arc length. Bound travel by the largest
      // segment scale, allowing the whole body to turn about its axle at either
      // end. Recompute near joins and in the flare where offsets change.
      const distance2 = (was.cx - front.x) ** 2 + (was.cy - front.y) ** 2;
      if (distance2 > (horizon + HOLD_MAX) ** 2) {
        const line = lineOf(sim, b.path)!;
        const stretch = (segments.get(line) ?? indexLine(line)).stretch;
        const travel = stretch * (Math.abs(b.x - was.x) + (articulated(b.type) ? b.len : 0));
        const braking = b.v * K.dt + (b.v * b.v) / (2 * K.brake) + 0.3;
        const skip = horizon + Math.max(HOLD_MAX, braking) + a.T.w + travel + 3 * b.len + b.T.w;
        if (distance2 > skip * skip) continue;
      }
    }
    const g = shapeOf(sim, b);
    // A committed vehicle holds its whole way through the junction against one that was not committed before it.
    const whole = g.held > 0 && precedes(b, a);
    const ahead = whole ? Math.max(g.held, g.reach) : g.reach;
    const dx = g.cx - front.x;
    const dy = g.cy - front.y;
    const far = horizon + g.r + ahead + a.T.w;
    if (dx * dx + dy * dy > far * far) continue;
    (cands ??= []).push({ b, g, clear: b.v > MOVING ? moving : standing, sweep: ahead > 0, whole });
  }
  if (!cands) return null;

  // Where the route ahead is straight, everything this vehicle could touch lies in one strip of ground, from its rear
  // to as far as it looks: a vehicle none of whose body or claim reaches into the strip is not looked at again. This
  // is what keeps traffic in the next lane of a straight approach from costing a look at every step.
  const rear = pointAt(sim, a, a.x - a.len);
  const mid = pointAt(sim, a, a.x + horizon / 2);
  const end = pointAt(sim, a, a.x + horizon);
  const sx = end.x - rear.x;
  const sy = end.y - rear.y;
  const sl = Math.hypot(sx, sy);
  // Straight: the middle of the route lies on the line between its ends, and the route points along that line at
  // both ends and in the middle (a turn can put three points of itself on one line).
  const along = (p: Point): boolean => (p.ux * sx + p.uy * sy) / sl > 0.9995;
  if (
    sl > 1 &&
    Math.abs((mid.x - rear.x) * sy - (mid.y - rear.y) * sx) / sl < 0.05 &&
    along(rear) &&
    along(mid) &&
    along(end)
  ) {
    const strip: Box = {
      x: (rear.x + end.x) / 2,
      y: (rear.y + end.y) / 2,
      heading: 0,
      ux: sx / sl,
      uy: sy / sl,
      length: sl + 0.5,
      width: a.T.w + 0.3,
      r: Math.hypot(sl + 0.5, a.T.w + 0.3) / 2,
    };
    for (let i = cands.length - 1; i >= 0; i--) {
      const c = cands[i];
      const reaches =
        meets([strip], c.g.rects, moving) || (c.sweep && meetsClaim([strip], claimOf(sim, c.b, c.g, c.whole), moving));
      if (!reaches) cands.splice(i, 1);
    }
    if (!cands.length) return null;
  }

  // Where the vehicle is now. One it already touches cannot be avoided by stopping, so it is left to the vehicle
  // behind to keep away; one inside the side clearance only is passed without it; and a moving vehicle whose
  // stopping distance already reaches this one's body has to do the yielding itself.
  const here = shapeOf(sim, a).rects;
  for (let i = cands.length - 1; i >= 0; i--) {
    const c = cands[i];
    if (meets(here, c.g.rects, c.clear)) {
      if (meets(here, c.g.rects, 0)) {
        cands.splice(i, 1);
        continue;
      }
      c.clear = 0;
    }
    if (c.sweep) {
      const claim = claimOf(sim, c.b, c.g, c.whole);
      if (meetsClaim(here, claim, c.clear)) {
        // KI-82: a committed sweep that clears this standing vehicle at zero clearance (only inside sideClearance)
        // must degrade c.clear to 0 rather than discarding the claim and letting the standing vehicle pull into it.
        if (sim.B.has('KI-82') && c.clear > 0 && !meetsClaim(here, claim, 0)) c.clear = 0;
        else c.sweep = false;
      }
    }
  }
  if (!cands.length) return null;

  let best = null as LeaderStub | null;
  const hit = (rects: Box[], c: (typeof cands)[0]): boolean =>
    meets(rects, c.g.rects, c.clear) || (c.sweep && meetsClaim(rects, claimOf(sim, c.b, c.g, c.whole), c.clear));
  const last = Math.ceil((a.x + horizon) / GRID);
  const marks = marksFor(sim, a);
  for (let mark = Math.floor(a.x / GRID) + 1; mark <= last && cands.length; mark++) {
    const s = mark * GRID;
    const rects = atMark(sim, a, mark, marks);
    for (let n = cands.length - 1; n >= 0; n--) {
      const c = cands[n];
      if (!hit(rects, c)) continue;
      // Between the last place that was clear and this one, to a few centimetres.
      let lo = Math.max(a.x, s - GRID);
      let hi = s;
      let at = rects;
      for (let i = 0; i < 4; i++) {
        const mid = (lo + hi) / 2;
        const r = bodiesAt(sim, a, mid);
        if (hit(r, c)) {
          hi = mid;
          at = r;
        } else lo = mid;
      }
      // A body met heading the same way is followed at its speed along this line; anything else is not entered.
      let speed = 0;
      for (const p of at)
        for (const q of c.g.rects)
          if (touching(p, q, c.clear)) {
            const cos = p.ux * q.ux + p.uy * q.uy;
            if (cos > 0.5) speed = Math.max(speed, c.b.v * cos);
          }
      const block: number | undefined = best ? best.block : undefined;
      if (!best || lo < best.x) best = { x: lo, len: 0, v: speed, path: c.b.path, block };
      // A vehicle followed is not something that stands in the way: the look goes on beyond it for one that does.
      cands.splice(n, 1);
      if (speed < FOLLOWED && (best.block === undefined || lo < best.block)) best.block = lo;
    }
    // Nothing nearer can turn up beyond the first thing that stands in the way.
    if (best?.block !== undefined) break;
  }
  return best;
}

function meets(a: readonly Box[], b: readonly Box[], extra: number): boolean {
  for (let i = 0; i < a.length; i++) for (let k = 0; k < b.length; k++) if (touching(a[i], b[k], extra)) return true;
  return false;
}
