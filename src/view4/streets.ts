import { isGable } from '../site/scene.ts';
import * as T from 'three4';
import type { Ground } from '../site/actors/ground.ts';
import type { Placement } from '../site/actors/placements.ts';

// Illustrative frontage, utility drops and roof plant. Never used as simulation geometry.
export function streets(g: Ground, placements: Placement[]) {
  const buildings = new T.Group(),
    lines = new T.Group();
  const trim = new T.MeshStandardMaterial({ roughness: 0.68 });
  const glass = new T.MeshStandardMaterial({ roughness: 0.17, metalness: 0.64, envMapIntensity: 1.3 });
  const dummy = new T.Object3D();
  const parts = new Map<T.Material, { matrix: T.Matrix4; color: T.Color }[]>();
  function box(x: number, y: number, z: number, w: number, h: number, d: number, a: number, tint: number, mat = trim) {
    dummy.position.set(x, z, -y);
    dummy.rotation.set(0, a, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat)!.push({ matrix: dummy.matrix.clone(), color: new T.Color(tint) });
  }
  for (const [idx, b] of g.data.buildings.entries()) {
    const ring = b.footprint;
    if (Math.hypot(...ring[0]) > 210) continue;
    const base = b.groundZ - g.baseZ;
    const pitched = isGable(b);
    const shade = [0x893d2b, 0x305555, 0x4f5556, 0x7c3225, 0x284653][idx % 5];
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i],
        [ex, ey] = ring[(i + 1) % ring.length];
      const len = Math.hypot(ex - x, ey - y),
        tx = (ex - x) / len,
        ty = (ey - y) / len;
      if (len < 0.2) continue;
      const a = Math.atan2(ty, tx);
      function block(
        u: number,
        v: number,
        off: number,
        w: number,
        h: number,
        d: number,
        c: number,
        m?: T.MeshStandardMaterial,
      ) {
        box(x + u * tx + off * ty, y + u * ty - off * tx, base + v, w, h, d, a, c, m);
      }
      block(len / 2, 0.22, 0.04, len, 0.45, 0.1, 0x796452);
      if (!pitched) block(len / 2, b.height - 0.09, 0.02, len + 0.04, 0.2, 0.17, 0x534941);
      if (len < 2.7) continue;
      const bays = Math.max(1, Math.floor(len / 3.2)),
        pitch = (len - 0.6) / bays;
      const top = Math.min(2.58, (pitched ? (b.eaveHeight ?? b.height) : b.height) - 0.47);
      block(len / 2, top + 0.16, 0.28, len, 0.32, 0.64, shade);
      block(len / 2, top + 0.33, 0.3, len, 0.055, 0.65, 0xe5dcb9);
      for (let k = 0; k < bays; k++) {
        const u = 0.3 + pitch * (k + 0.5),
          w = pitch - 0.36;
        const sill = k % 4 === 1 || bays === 1 ? 0.05 : 0.56;
        const h = top - sill;
        block(u, sill + h * 0.5, 0.06, w, h, 0.14, 0x302e27);
        block(u, sill + h * 0.5, 0.14, w - 0.14, h - 0.12, 0.038, 0x456273, glass);
        block(u, sill + h * 0.5, 0.18, 0.048, h, 0.05, 0xacb0a6);
        block(u, top - 0.41, 0.18, w, 0.058, 0.05, 0xa8a69a);
        block(u, sill, 0.11, w + 0.14, 0.085, 0.25, 0xd6c9af);
        if (sill < 0.2) block(u + 0.12, 1.09, 0.225, 0.04, 0.4, 0.06, 0xe1ddca);
      }
      if (!pitched && len > 10 && b.height >= 3.45) {
        block(len * 0.51, b.height - 0.38, -0.22, len * 0.66, 0.5, 0.5, shade);
        const rx = x + tx * len * 0.39 - ty * 4,
          ry = y + ty * len * 0.39 + tx * 4;
        box(rx, ry, base + b.height + 0.39, 2.7, 0.81, 1.44, a, 0x9d9d96);
        box(rx, ry, base + b.height + 0.81, 2.8, 0.06, 1.5, a, 0xdbd5ca);
        for (let j = 0; j < 7; j++)
          box(rx + ty * 0.74, ry - tx * 0.74, base + b.height + 0.14 + j * 0.08, 2.35, 0.043, 0.03, a, 0x474744);
      }
    }
  }
  for (const [material, list] of parts) {
    const group = new T.InstancedMesh(new T.BoxGeometry(), material, list.length);
    list.forEach((part, i) => {
      group.setMatrixAt(i, part.matrix);
      group.setColorAt(i, part.color);
    });
    group.receiveShadow = group.castShadow = true;
    buildings.add(group);
  }
  const poles = new Map(placements.filter((p) => p.type === 'pole').map((p) => [p.id, p]));
  const existing = new T.Group(),
    proposed = new T.Group();
  lines.add(existing, proposed);
  const cables = new T.MeshStandardMaterial({ color: 0x2a2823 });
  for (const [i, j] of [
    ['pole-northwest', 'utility-pole-13'],
    ['pole-northeast', 'utility-pole-10'],
    ['utility-pole-10', 'utility-pole-15'],
    ['utility-pole-11', 'utility-pole-12'],
    ['utility-pole-11', 'utility-pole-14'],
    ['utility-pole-14', 'utility-pole-17'],
    ['utility-pole-13', 'utility-pole-16'],
  ]) {
    if (!poles.has(i) || !poles.has(j)) continue;
    const changes = poles.get(i)!.proposedXY || poles.get(j)!.proposedXY;
    for (const moved of changes ? [false, true] : [false]) {
      const pole = (n: string) => {
        const p = poles.get(n)!;
        const [x, y] = moved && p.proposedXY ? p.proposedXY : p.xy;
        return new T.Vector3(x, g.y(x, y, p.height) - 0.18, -y);
      };
      const start = pole(i),
        end = pole(j);
      for (const drop of [0, 0.44, 0.56]) {
        const mid = start.clone().lerp(end, 0.5);
        mid.y -= start.distanceTo(end) * (0.042 + drop * 0.012);
        const curve = new T.QuadraticBezierCurve3(start, mid, end);
        const line = new T.Mesh(new T.TubeGeometry(curve, 24, drop === 0 ? 0.022 : 0.014, 5), cables);
        line.position.y = -drop;
        (changes ? (moved ? proposed : existing) : lines).add(line);
      }
    }
  }
  return { buildings, lines, existing, proposed };
}
