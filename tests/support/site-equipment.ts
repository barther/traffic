// The site's roadside equipment as the scene places it, for tests: the lane model, the lidar ground, the equipment
// file and the placements made from them (src/site/actors/placements.ts), with the geometry helpers the tests share.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import equipmentJson from '../../data/site/equipment.json' with { type: 'json' };
import frame from '../../data/site/frame.json' with { type: 'json' };
import railroad from '../../data/site/railroad.json' with { type: 'json' };
import roadwaySpec from '../../data/site/roadway.json' with { type: 'json' };
import terrain from '../../data/site/terrain.json' with { type: 'json' };
import { Line } from '../../src/site/actors/ground.ts';
import {
  placementsFor,
  type CabinetPlacement,
  type EquipmentFile,
  type GatePlacement,
  type HeadPlacement,
  type Placement,
  type PolePlacement,
  type SpanPlacement,
} from '../../src/site/actors/placements.ts';
import { buildRoadway, type RoadwaySpec, type XY } from '../../src/site/roadway.ts';
import { decodeTerrain, heightAt, inside } from '../../src/site/terrain.ts';
import { ROOT } from './legacy.ts';

export const registration = (frame.registrations as Record<string, { dx: number; dy: number }>)['usda-naip-2025'];
export const roadway = buildRoadway(roadwaySpec as unknown as RoadwaySpec, registration);
export const track = new Line(railroad.tracks[0].centreline);
export const equipmentFile = equipmentJson as unknown as EquipmentFile;

type Grid = {
  file: string;
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  z0: number;
  rowOrder: string;
};
const grid = (g: Grid): ReturnType<typeof decodeTerrain> => {
  const b = readFileSync(resolve(ROOT, 'public/site', g.file));
  return decodeTerrain(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, {
    ...g,
    rowOrder: g.rowOrder as 'south-first',
  });
};
const grids = terrain.grids as unknown as { site: Grid; core: Grid };
export const core = grid(grids.core);
export const site = grid(grids.site);

/** The lidar ground the scene stands on (src/site/actors/ground.ts, Ground.terrain): metres NAVD88. */
export const ground = (x: number, y: number): number =>
  inside(core, x, y) ? heightAt(core, x, y) : heightAt(site, x, y);

/** The placements as the page makes them: the equipment file on the lidar ground. */
export const placed = placementsFor(roadway, track, equipmentFile, registration, ground);

const of = <T extends Placement>(type: T['type'], from: Placement[] = placed.placements): T[] =>
  from.filter((p): p is T => p.type === type);
export const heads = of<HeadPlacement>('signal-head');
export const spans = of<SpanPlacement>('span');
export const poles = of<PolePlacement>('pole');
export const gates = of<GatePlacement>('gate');
export const cabinets = of<CabinetPlacement>('cabinet');
export const messengers = spans.filter((s) => s.kind === 'messenger');

export const length = (s: SpanPlacement): number => Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]);

/** Distance in plan from a point to the stretch of a wire between its poles. */
export function fromWire(p: XY, s: SpanPlacement): number {
  const dx = s.to[0] - s.from[0];
  const dy = s.to[1] - s.from[1];
  const t = Math.max(0, Math.min(1, ((p[0] - s.from[0]) * dx + (p[1] - s.from[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - s.from[0] - dx * t, p[1] - s.from[1] - dy * t);
}

/** The angle between two directions, degrees, 0 to 180. */
export function between(a: XY, b: XY): number {
  const cos = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}
