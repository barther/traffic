// The surface things stand on in the scene: the same heights the scene draws its ground and roadway at, so that
// wheels meet the pavement. The core of the site has a finer grid than the rest (data.ts); the roadway layer is drawn
// from the finer one there and from the coarse one elsewhere, and so is this.
import * as THREE from 'three';
import type { SiteData } from '../data.ts';
import { heightAt, inside } from '../terrain.ts';

/** Height the roadway layer is drawn above the terrain, metres (scene.ts). */
export const ROAD_LIFT = 0.02;
/** Height of the top of the rail above the terrain, metres (scene.ts: the rail's base lift and its section). */
export const RAIL_TOP = 0.19;
/** The same where the track lies in pavement (a crossing): the rail is flush with the road surface. */
export const RAIL_TOP_PAVED = 0.04;

/** Whether a point is inside a ring (even-odd rule). */
export function insideRing(ring: number[][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export class Ground {
  readonly data: SiteData;
  /** Site height (m NAVD88) of scene Y = 0. */
  readonly baseZ: number;

  /** Outlines of the pavement a track can lie in: the junctions and the crossing surfaces. */
  private readonly paved: number[][][];

  constructor(data: SiteData, baseZ: number) {
    this.data = data;
    this.baseZ = baseZ;
    this.paved = [...data.roadway.spec.junctions.map((j) => j.ring), ...data.roadway.spec.surfaces.map((x) => x.ring)];
  }

  /** Whether a point of a track is under the road surface (a crossing). */
  inPavement(x: number, y: number): boolean {
    return this.paved.some((ring) => insideRing(ring, x, y));
  }

  /**
   * Height of the top of the rail above the terrain at a point of a track whose direction there is (tx, ty): the
   * rail's own height on open track, flush with the road where the track is in pavement, eased over 24 m between.
   * Intersect the tangent with the paving edges so a moving bogie sees a continuous profile.
   */
  railTop(x: number, y: number, tx: number, ty: number): number {
    if (this.inPavement(x, y)) return RAIL_TOP_PAVED;
    let distance = 24;
    for (const ring of this.paved)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j],
          b = ring[i];
        const dx = b[0] - a[0],
          dy = b[1] - a[1];
        const cross = tx * dy - ty * dx;
        if (Math.abs(cross) < 1e-9) continue;
        const u = ((a[0] - x) * ty - (a[1] - y) * tx) / cross;
        if (u >= 0 && u <= 1) distance = Math.min(distance, Math.abs(((a[0] - x) * dy - (a[1] - y) * dx) / cross));
      }
    const t = distance / 24;
    return RAIL_TOP_PAVED + (RAIL_TOP - RAIL_TOP_PAVED) * t * t * (3 - 2 * t);
  }

  /** Terrain height at a site point, metres NAVD88: the fine grid where it reaches, the site grid elsewhere. */
  terrain(x: number, y: number): number {
    const fine = this.data.terrainFine;
    return fine && inside(fine, x, y) ? heightAt(fine, x, y) : heightAt(this.data.terrain, x, y);
  }

  /** Scene Y of the terrain at a site point, plus a height above it. */
  y(x: number, y: number, above = 0): number {
    return this.terrain(x, y) - this.baseZ + above;
  }

  /** Scene position of a site point at a height above the terrain. */
  place(x: number, y: number, above = 0, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(x, this.y(x, y, above), -y);
  }
}

/** A line through the site with distances along it: a track centreline, or a ride along lane centrelines. */
export class Line {
  readonly points: number[][];
  readonly stations: number[];
  readonly length: number;

  constructor(points: number[][]) {
    this.points = points;
    this.stations = [0];
    for (let i = 1; i < points.length; i++)
      this.stations.push(
        this.stations[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
      );
    this.length = this.stations[this.stations.length - 1];
  }

  /**
   * The point at a distance along the line and the unit direction there. Beyond either end the line continues
   * straight, in the direction of its last segment.
   */
  at(s: number, out: { x: number; y: number; tx: number; ty: number } = { x: 0, y: 0, tx: 1, ty: 0 }): typeof out {
    const st = this.stations;
    let lo = 1;
    let hi = st.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (st[mid] < s) lo = mid + 1;
      else hi = mid;
    }
    const a = this.points[lo - 1];
    const b = this.points[lo];
    const len = st[lo] - st[lo - 1] || 1;
    out.tx = (b[0] - a[0]) / len;
    out.ty = (b[1] - a[1]) / len;
    const d = s - st[lo - 1];
    out.x = a[0] + out.tx * d;
    out.y = a[1] + out.ty * d;
    return out;
  }

  /** Distance along the line of its point nearest to p. */
  nearest(p: number[]): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
      const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
      if (d < bestD) {
        bestD = d;
        best = this.stations[i - 1] + t * Math.sqrt(len2);
      }
    }
    return best;
  }

  /** Distance along this line at which it crosses another line (the first crossing found), or null. */
  crossingWith(other: number[][]): number | null {
    for (let i = 1; i < this.points.length; i++) {
      const p = this.points[i - 1];
      const r = [this.points[i][0] - p[0], this.points[i][1] - p[1]];
      for (let j = 1; j < other.length; j++) {
        const q = other[j - 1];
        const s = [other[j][0] - q[0], other[j][1] - q[1]];
        const den = r[0] * s[1] - r[1] * s[0];
        if (Math.abs(den) < 1e-12) continue;
        const t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / den;
        const u = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return this.stations[i - 1] + t * Math.hypot(r[0], r[1]);
      }
    }
    return null;
  }
}
