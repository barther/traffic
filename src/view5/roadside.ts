import * as T from 'three4';
import type { Ground } from '../site/actors/ground.ts';
import type { Placement, PolePlacement } from '../site/actors/placements.ts';
import { Fixtures, canvasMap } from './fixtures.ts';

// Same utility connections as View 5.1. Signal messengers, heads, stop signs
// and moving gate assemblies remain entirely under the site renderer.
const spans = [
  ['pole-northwest', 'utility-pole-13'],
  ['pole-northeast', 'utility-pole-10'],
  ['utility-pole-10', 'utility-pole-15'],
  ['utility-pole-11', 'utility-pole-12'],
  ['utility-pole-11', 'utility-pole-14'],
  ['utility-pole-14', 'utility-pole-17'],
  ['utility-pole-13', 'utility-pole-16'],
];
const steel = 0x837e71,
  dark = 0x403c34;

function utilityLine(kit: Fixtures, a: T.Vector3, b: T.Vector3, width: number) {
  const centre = a.clone().lerp(b, 0.5);
  centre.y -= Math.min(2.4, a.distanceTo(b) * 0.043);
  const points = new T.QuadraticBezierCurve3(a, centre, b).getPoints(18);
  for (let i = 1; i < points.length; i++) kit.beam(points[i - 1], points[i], width, 0x201f1c);
}

function hardware(g: Ground, placements: Placement[], kit: Fixtures, moved: boolean, wood: T.Material) {
  const poles = new Map(
    placements.filter((p): p is PolePlacement => p.type === 'pole' && p.condition === 'existing').map((p) => [p.id, p]),
  );
  const tops = new Map<string, T.Vector3>();
  for (const p of poles.values()) {
    const [x, y] = moved && p.proposedXY ? p.proposedXY : p.xy;
    const foot = g.y(x, y),
      top = foot + p.height;
    tops.set(p.id, new T.Vector3(x, top - 0.18, -y));
    // Thin weathered sleeve over the existing post, clear of the hangers.
    kit.cylinder(x, y, foot + p.height * 0.5, 0.352, p.height, 0xc7a77e, wood);
    for (const drop of [0.22, 0.64, 1.32]) kit.cylinder(x, y, top - drop, 0.38, 0.064, steel);
    kit.add(x, y - 0.179, foot + 1.61, 0.098, 0.24, 0.019, 0, 0xe6aa3e);
    if (p.height < 9.6) continue;
    kit.add(x, y, top - 0.36, 2.03, 0.15, 0.16, 0, 0x735332);
    for (const side of [-1, 1]) {
      kit.beam(new T.Vector3(x, top - 1.12, -y), new T.Vector3(x + side * 0.78, top - 0.41, -y), 0.059, steel);
      for (let k = 0; k < 3; k++) kit.cylinder(x + side * 0.84, y, top - 0.27 + k * 0.058, 0.107, 0.046, 0xa5af9e);
    }
    if (!['pole-southeast', 'utility-pole-10', 'utility-pole-11'].includes(p.id)) continue;
    const u = x + 0.47;
    kit.add(x + 0.29, y, top - 1.63, 0.58, 0.86, 0.17, 0, dark);
    kit.cylinder(u, y, top - 1.54, 0.57, 0.92, 0x9ea49c);
    for (const drop of [1.06, 1.91, 2.02]) kit.cylinder(u, y, top - drop, 0.619, 0.055, steel);
    for (let k = 0; k < 4; k++) kit.cylinder(u, y, top - 1.02 + k * 0.061, 0.126, 0.045, 0x564a3c);
    utilityLine(kit, new T.Vector3(u, top - 0.81, -y), new T.Vector3(x + 0.84, top - 0.14, -y), 0.021);
    kit.cylinder(x, y - 0.19, foot + (p.height - 2) / 2, 0.052, p.height - 2, steel);
  }
  for (const [from, to] of spans) {
    const a = tops.get(from),
      b = tops.get(to);
    if (!a || !b) continue;
    for (const offset of [-0.84, 0.84, 0]) {
      const tap = (v: T.Vector3, id: string) => {
        const high = poles.get(id)!.height >= 9.6;
        return v.clone().add(new T.Vector3(high ? offset : offset * 0.16, offset === 0 ? -1.14 : 0, 0));
      };
      utilityLine(kit, tap(a, from), tap(b, to), offset === 0 ? 0.041 : 0.024);
    }
  }
}

function cabinets(g: Ground, placements: Placement[], kit: Fixtures) {
  for (const p of placements) {
    if (p.type !== 'cabinet') continue;
    const [x, y] = p.xy,
      [w, d] = p.size,
      z = g.y(x, y),
      h = p.height;
    kit.add(x, y, z + 0.086, w + 0.23, 0.21, d + 0.21, 0, 0xafa899);
    kit.add(x, y, z + h + 0.045, w + 0.112, 0.093, d + 0.11, 0, 0x676d6d);
    for (const s of [-1, 1]) {
      const front = y + s * (d / 2 + 0.021);
      kit.add(x, front, z + h * 0.53, w - 0.12, h - 0.34, 0.044, 0, 0x5f6461);
      kit.add(x, front + s * 0.026, z + h * 0.53, w - 0.155, h - 0.39, 0.037, 0, 0xa3a6a0);
      kit.add(x + w * 0.32, front + s * 0.06, z + h * 0.48, 0.046, 0.23, 0.047, 0, dark);
      kit.add(x - w * 0.16, front + s * 0.053, z + h * 0.64, 0.21, 0.118, 0.016, 0, 0xc2892c);
      for (let i = 0; i < 6; i++)
        kit.add(x + s * (w / 2 + 0.012), y, z + h - 0.24 - i * 0.051, 0.04, 0.028, d * 0.64, 0, dark);
    }
  }
}

function serviceYards(g: Ground, kit: Fixtures) {
  // Fence at the rear service area, never over the carriageway.
  const map = canvasMap(128, 128, (c) => {
    c.strokeStyle = '#87857d';
    c.lineWidth = 2.1;
    for (let x = -128; x < 256; x += 32) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + 96, 128);
      c.moveTo(x, 0);
      c.lineTo(x - 96, 128);
      c.stroke();
    }
  });
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(6, 3);
  const mesh = new T.MeshStandardMaterial({ map, side: T.DoubleSide, alphaTest: 0.21 });
  const plane = new T.PlaneGeometry();
  for (const [x, y, angle] of [
    [-74, -91, 0.3],
    [56, -39, 1.94],
    [-15, 95, 1.93],
  ]) {
    for (let j = 0; j < 6; j++) {
      const a = x + j * 3 * Math.cos(angle),
        b = y + j * 3 * Math.sin(angle),
        z = g.y(a, b);
      kit.cylinder(a, b, z + 0.87, 0.071, 1.89, steel);
      if (!j) continue;
      const u = a - 3 * Math.cos(angle),
        v = b - 3 * Math.sin(angle),
        h = g.y(u, v);
      kit.add((a + u) / 2, (b + v) / 2, (z + h) / 2 + 0.88, 3, 1.73, 1, angle, 0xffffff, mesh, 0, plane);
      kit.beam(new T.Vector3(a, z + 1.72, -b), new T.Vector3(u, h + 1.72, -v), 0.047, steel);
    }
  }
  for (const [x, y, a] of [
    [-84, -62, 0.31],
    [-54, -52, 0.31],
    [26, -25, 0.38],
    [41, -19, 0.38],
    [12, 99, 0.37],
  ]) {
    const z = g.y(x, y);
    kit.add(x, y, z + 0.012, 0.91, 0.034, 0.48, a, 0x372f27);
    for (let j = -6; j <= 6; j++) {
      const u = j * 0.065;
      kit.add(x + u * Math.cos(a), y + u * Math.sin(a), z + 0.037, 0.031, 0.029, 0.45, a, steel);
    }
  }
}

export function roadside(g: Ground, placements: Placement[], kit: Fixtures) {
  const lines = new T.Group(),
    existing = new T.Group(),
    proposed = new T.Group();
  lines.add(existing, proposed);
  serviceYards(g, kit);
  const woodMap = new T.TextureLoader().load('/view4/rough_wood.jpg');
  woodMap.colorSpace = T.SRGBColorSpace;
  woodMap.wrapT = T.RepeatWrapping;
  woodMap.repeat.set(1, 3);
  const wood = new T.MeshStandardMaterial({ map: woodMap, roughness: 0.96 });
  const common = new Fixtures();
  cabinets(g, placements, common);
  const moves = placements.some((p) => p.type === 'pole' && p.proposedXY);
  if (moves) {
    for (const moved of [false, true]) {
      const hardwareKit = new Fixtures();
      hardware(g, placements, hardwareKit, moved, wood);
      hardwareKit.mount(moved ? proposed : existing);
    }
  } else hardware(g, placements, common, false, wood);
  common.mount(lines);
  return { lines, existing, proposed };
}
