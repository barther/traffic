// The surface things stand on in the scene: the same heights the scene draws its ground and roadway at, so that
// wheels meet the pavement. The core of the site has a finer grid than the rest (data.ts); the roadway layer is drawn
// from the finer one there and from the coarse one elsewhere, and so is this.
import * as THREE from 'three';
import type { SiteData } from '../data.ts';
import { heightAt, inside } from '../terrain.ts';
import type { Line } from '../line.ts';
export { Line } from '../line.ts';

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

  /** Scene, actors and View 4 share a profile even when they construct separate Lines. */
  railProfile(line: Line): RailProfile {
    let tracks = profiles.get(this.data);
    if (!tracks) profiles.set(this.data, (tracks = new WeakMap()));
    let profile = tracks.get(line.points);
    if (!profile) {
      profile = new RailProfile(this, line);
      tracks.set(line.points, profile);
    }
    return profile;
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

const profiles = new WeakMap<SiteData, WeakMap<number[][], RailProfile>>();
export const TRACK_GAUGE = 1.435;

/** A rendering estimate of railhead elevation in metres NAVD88, indexed by track station. */
export class RailProfile {
  readonly step = 0.5;
  private readonly heights: Float64Array;

  constructor(g: Ground, line: Line) {
    const count = Math.ceil(line.length / this.step) + 1;
    const raw = new Float64Array(count);
    const clearance = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const { x, y, tx, ty } = line.at(i * this.step);
      const z = g.terrain(x, y);
      const paved = g.inPavement(x, y);
      // The return changes from ballast to panel at the road. Correct the
      // reference surface BEFORE filtering so that step never reaches a wheel.
      raw[i] = z + (paved ? RAIL_TOP_PAVED : RAIL_TOP);
      if (paved) {
        const dx = (ty * TRACK_GAUGE) / 2,
          dy = (tx * TRACK_GAUGE) / 2;
        const crown = Math.max(z, g.terrain(x + dx, y - dy), g.terrain(x - dx, y + dy));
        clearance.set(i, crown + ROAD_LIFT + 0.012);
      }
    }

    // Suppress individual return noise while retaining the long grade.
    // Gaussian, sigma 8 m, truncated at three standard deviations.
    const sigma = 8 / this.step;
    const weights = Array.from({ length: 3 * sigma + 1 }, (_, i) => Math.exp(-0.5 * (i / sigma) ** 2));
    const z = (this.heights = new Float64Array(count));
    for (let i = 0; i < count; i++) {
      let sum = 0,
        total = 0;
      for (let j = Math.max(0, i - 3 * sigma); j <= Math.min(count - 1, i + 3 * sigma); j++) {
        const weight = weights[Math.abs(j - i)];
        sum += raw[j] * weight;
        total += weight;
      }
      z[i] = sum / total;
    }

    // Spread any extra clearance over the approaches. A pointwise clamp
    // would copy the rough road surface straight back into the running line.
    const lift = new Float64Array(count);
    const reach = 40 / this.step;
    for (const [i, minimum] of clearance) {
      const extra = minimum - z[i];
      if (extra <= 0) continue;
      for (let j = Math.max(0, i - reach); j <= Math.min(count - 1, i + reach); j++) {
        const factor = (1 + Math.cos((Math.PI * (j - i)) / reach)) / 2;
        lift[j] = Math.max(lift[j], extra * factor);
      }
    }
    for (let i = 0; i < count; i++) z[i] += lift[i];
  }

  at(station: number): number {
    const z = this.heights;
    const f = station / this.step;
    const i = Math.max(0, Math.min(z.length - 2, Math.floor(f)));
    return z[i] + (z[i + 1] - z[i]) * (f - i);
  }
}
