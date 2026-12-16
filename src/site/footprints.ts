// Footprint-intersection detection: do two simulated vehicles occupy the same pavement?
//
// The engine is one-dimensional: a vehicle is a distance along one of sixteen paths, and vehicles of different paths
// see each other only where a rule says so. Whether two of them are in the same place on the ground is therefore
// not something the engine knows. This module answers it from outside: every vehicle is one or two oriented
// rectangles on the ground, laid from the poses the scene draws (src/site/live.ts, which is the only place the scene
// reads the engine) and the SIMULATED length and width (Vehicle.len, VehicleType.w), never the size of a 3D model. Two
// vehicles overlap when a rectangle of one intersects a rectangle of the other.
//
// Nothing here is a tolerance for a defect. The one threshold (MIN_DEPTH) keeps two rectangles that touch along an
// edge to within floating-point noise from being reported; every intersection deeper than that is reported, with the
// identities, movements, positions, headings, dimensions and time the request for this module asked for. There is no
// category of "explained" overlap in the code: a caller that wants to set one aside has to say why, in writing.
//
// Pure geometry and bookkeeping: no rendering, no DOM, and it never writes to the simulation.

import type { Rect } from '../simulation/bodies.ts';

export type { Rect } from '../simulation/bodies.ts';

/** One vehicle at one instant, as the detector sees it. */
export interface Footprint {
  id: number;
  /** Vehicle class (car, moto, bus, su, semi). */
  type: string;
  /** The logical path the engine has it on, the turn it intends (may be empty) and the path it entered on. */
  path: string;
  turn: string;
  origin: string;
  /** The engine's position: the front bumper, metres along `path`; and its speed, m/s. */
  front: number;
  speed: number;
  /** The simulated dimensions, metres. */
  length: number;
  width: number;
  /** The pose the scene draws: centre of the footprint and heading (VehicleView.position, VehicleView.heading). */
  position: { x: number; y: number };
  heading: number;
  /** The rectangles it occupies: one for a rigid vehicle, tractor then trailer for an articulated one. */
  bodies: Rect[];
}

/** Two footprints that intersect at one instant. */
export interface Overlap {
  a: Footprint;
  b: Footprint;
  /**
   * How deep the intersection is, metres: the least distance one of the two would have to move for them to part
   * (the minimum translation of the separating-axis test), the largest over the bodies of each.
   */
  depth: number;
}

/** Intersections shallower than this are not reported: two edges touching to within rounding. Metres. */
export const MIN_DEPTH = 0.01;

/** The four corners of a rectangle, counter-clockwise from the front left. */
export function corners(r: Rect): [number, number][] {
  const c = Math.cos(r.heading);
  const s = Math.sin(r.heading);
  const hl = r.length / 2;
  const hw = r.width / 2;
  return [
    [r.x + c * hl - s * hw, r.y + s * hl + c * hw],
    [r.x - c * hl - s * hw, r.y - s * hl + c * hw],
    [r.x - c * hl + s * hw, r.y - s * hl - c * hw],
    [r.x + c * hl + s * hw, r.y + s * hl - c * hw],
  ];
}

/**
 * How deep two rectangles intersect, metres; 0 when they do not. Separating-axis test on the four edge directions:
 * the rectangles intersect when their projections overlap on every one, and the depth is the smallest such overlap.
 */
export function overlapDepth(a: Rect, b: Rect): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // Cheap rejection: farther apart than the two half-diagonals.
  const reach = (Math.hypot(a.length, a.width) + Math.hypot(b.length, b.width)) / 2;
  if (dx * dx + dy * dy >= reach * reach) return 0;
  let depth = Infinity;
  for (const r of [a, b]) {
    const c = Math.cos(r.heading);
    const s = Math.sin(r.heading);
    // Along r's length axis (c, s) and its width axis (-s, c).
    for (let k = 0; k < 2; k++) {
      const ux = k ? -s : c;
      const uy = k ? c : s;
      const ha = halfExtent(a, ux, uy);
      const hb = halfExtent(b, ux, uy);
      const d = ha + hb - Math.abs(dx * ux + dy * uy);
      if (d <= 0) return 0;
      if (d < depth) depth = d;
    }
  }
  return depth;
}

/** Half the length of a rectangle's projection on a unit axis. */
function halfExtent(r: Rect, ux: number, uy: number): number {
  const c = Math.cos(r.heading);
  const s = Math.sin(r.heading);
  return (Math.abs(c * ux + s * uy) * r.length + Math.abs(-s * ux + c * uy) * r.width) / 2;
}

/** How deep two footprints intersect: the deepest intersection of a body of one with a body of the other. */
export function footprintDepth(a: Footprint, b: Footprint): number {
  let depth = 0;
  for (const p of a.bodies) for (const q of b.bodies) depth = Math.max(depth, overlapDepth(p, q));
  return depth;
}

/** Every pair of footprints that intersects by more than `minDepth`, in the order of the list. */
export function findOverlaps(fps: readonly Footprint[], minDepth = MIN_DEPTH): Overlap[] {
  const out: Overlap[] = [];
  // Sorted by x, so that only vehicles near each other are compared.
  // The trailer can swing outside the nominal length-based radius. Bound each
  // rectangle about the actual pose and use the largest reach in this frame.
  let maxReach = 0;
  const order = fps
    .map((f, i) => {
      let r = 0;
      for (const b of f.bodies) {
        const offset = Math.max(Math.abs(b.x - f.position.x), Math.abs(b.y - f.position.y));
        r = Math.max(r, offset + Math.sqrt(b.length ** 2 + b.width ** 2) / 2);
      }
      maxReach = Math.max(maxReach, r);
      return { f, i, r };
    })
    .sort((p, q) => p.f.position.x - q.f.position.x);
  for (let i = 0; i < order.length; i++) {
    const p = order[i];
    for (let k = i + 1; k < order.length; k++) {
      const q = order[k];
      // Nothing farther east than the longest vehicle's reach can touch p.
      if (q.f.position.x - p.f.position.x > p.r + maxReach) break;
      if (Math.abs(q.f.position.y - p.f.position.y) > p.r + q.r) continue;
      const depth = footprintDepth(p.f, q.f);
      if (depth > minDepth) out.push(p.i < q.i ? { a: p.f, b: q.f, depth } : { a: q.f, b: p.f, depth });
    }
  }
  return out;
}

/** A snapshot of one vehicle of an overlap, as reported. */
export interface Party {
  id: number;
  type: string;
  path: string;
  turn: string;
  origin: string;
  front: number;
  speed: number;
  length: number;
  width: number;
  x: number;
  y: number;
  /** Heading as a compass bearing, degrees (0 north, 90 east), as the paths give it. */
  bearing: number;
}

/** One stretch of time during which the same two vehicles overlapped at every sample. */
export interface Episode {
  /** First and last sample at which they overlapped, simulated seconds. */
  from: number;
  to: number;
  /** Deepest intersection in the episode, when it was, and both vehicles then. */
  depth: number;
  at: number;
  a: Party;
  b: Party;
  /** Both vehicles at the first sample. */
  first: { a: Party; b: Party; depth: number };
}

/** Two vehicles that overlapped at least once, with every episode. */
export interface PairRecord {
  ids: [number, number];
  /** The two paths at the deepest sample, as 'A×B' in alphabetical order: the breakdown by pair of movements. */
  movements: string;
  depth: number;
  first: number;
  episodes: Episode[];
}

const party = (f: Footprint): Party => ({
  id: f.id,
  type: f.type,
  path: f.path,
  turn: f.turn,
  origin: f.origin,
  front: round(f.front, 2),
  speed: round(f.speed, 2),
  length: f.length,
  width: f.width,
  x: round(f.position.x, 2),
  y: round(f.position.y, 2),
  bearing: round((((90 - (f.heading * 180) / Math.PI) % 360) + 360) % 360, 1),
});

function round(x: number, places: number): number {
  const k = 10 ** places;
  return Math.round(x * k) / k;
}

/** The pair of paths of an overlap, in alphabetical order. */
export function movementPair(a: { path: string }, b: { path: string }): string {
  return a.path <= b.path ? `${a.path}×${b.path}` : `${b.path}×${a.path}`;
}

/**
 * Collects overlaps over a run and reduces them to distinct pairs of vehicles and to episodes. Feed it the overlaps
 * of every sample, in time order, with the time of the sample; `gap` is the longest interval between two samples
 * that still belong to one episode (a little more than the sampling interval).
 */
export class OverlapLedger {
  private readonly pairs = new Map<string, PairRecord>();
  private samples = 0;
  private overlapping = 0;
  private readonly gap: number;

  constructor(gap = 0.075) {
    this.gap = gap;
  }

  record(t: number, overlaps: readonly Overlap[]): void {
    this.samples++;
    if (overlaps.length) this.overlapping++;
    for (const o of overlaps) {
      const lo = o.a.id < o.b.id ? o.a : o.b;
      const hi = o.a.id < o.b.id ? o.b : o.a;
      const key = `${lo.id}:${hi.id}`;
      let p = this.pairs.get(key);
      if (!p) {
        p = { ids: [lo.id, hi.id], movements: movementPair(lo, hi), depth: 0, first: t, episodes: [] };
        this.pairs.set(key, p);
      }
      let e = p.episodes[p.episodes.length - 1];
      if (!e || t - e.to > this.gap) {
        e = {
          from: t,
          to: t,
          depth: 0,
          at: t,
          a: party(lo),
          b: party(hi),
          first: { a: party(lo), b: party(hi), depth: round(o.depth, 3) },
        };
        p.episodes.push(e);
      }
      e.to = t;
      if (o.depth > e.depth) {
        e.depth = round(o.depth, 3);
        e.at = t;
        e.a = party(lo);
        e.b = party(hi);
      }
      if (o.depth > p.depth) {
        p.depth = round(o.depth, 3);
        p.movements = movementPair(lo, hi);
      }
    }
  }

  /** Every distinct pair, in the order first seen. */
  list(): PairRecord[] {
    return [...this.pairs.values()];
  }

  /** Distinct pairs by pair of paths, most frequent first. */
  byMovements(): { movements: string; pairs: number; episodes: number; depth: number }[] {
    const m = new Map<string, { movements: string; pairs: number; episodes: number; depth: number }>();
    for (const p of this.pairs.values()) {
      const r = m.get(p.movements) ?? { movements: p.movements, pairs: 0, episodes: 0, depth: 0 };
      r.pairs++;
      r.episodes += p.episodes.length;
      r.depth = Math.max(r.depth, p.depth);
      m.set(p.movements, r);
    }
    return [...m.values()].sort((a, b) => b.pairs - a.pairs || a.movements.localeCompare(b.movements));
  }

  summary(): { samples: number; samplesWithOverlap: number; pairs: number; episodes: number; depth: number } {
    let episodes = 0;
    let depth = 0;
    for (const p of this.pairs.values()) {
      episodes += p.episodes.length;
      depth = Math.max(depth, p.depth);
    }
    return { samples: this.samples, samplesWithOverlap: this.overlapping, pairs: this.pairs.size, episodes, depth };
  }
}
