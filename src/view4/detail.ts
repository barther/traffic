import type { Track } from '../site/actors/trains.ts';
import * as T from 'three4';
import type { SiteScene } from '../site/scene.ts';
import { RAIL_TOP, type Ground } from '../site/actors/ground.ts';
import type { InstancedMesh } from 'three';

// Plates and fasteners are relative to the actual tie instances, including
// the skipped sleepers in the road. Local X runs across both rails.
export function fasteners(site: SiteScene, group: T.Group) {
  const iron = new T.MeshStandardMaterial({ color: 0x745244, metalness: 0.48, roughness: 0.69 });
  const metal = new T.MeshStandardMaterial({ color: 0x806d58, roughness: 0.49, metalness: 0.62 });
  for (const child of site.layers.rail.children) {
    const ties = child as InstancedMesh;
    if (!ties.isInstancedMesh) continue;
    const plates = new T.InstancedMesh(new T.BoxGeometry(0.34, 0.022, 0.19), iron, 2 * ties.count);
    const bolts = new T.InstancedMesh(new T.CylinderGeometry(0.029, 0.032, 0.041, 6), metal, 8 * ties.count);
    plates.count = bolts.count = 0;
    const world = new T.Matrix4(),
      local = new T.Matrix4();
    for (let i = 0; i < ties.count; i++) {
      world.fromArray(ties.instanceMatrix.array, i * 16);
      if (Math.hypot(world.elements[12], world.elements[14]) > 60) continue;
      for (const x of [-0.7175, 0.7175]) {
        plates.setMatrixAt(plates.count++, local.makeTranslation(x, 0.07, 0).premultiply(world));
        for (const offset of [-0.114, 0.114])
          for (const z of [-0.053, 0.053])
            bolts.setMatrixAt(bolts.count++, local.makeTranslation(x + offset, 0.099, z).premultiply(world));
      }
    }
    plates.receiveShadow = bolts.receiveShadow = true;
    group.add(plates, bolts);
  }
}

// A continuous, soft wear mask in site coordinates. No changes to the surveyed paint.
export function tread(g: Ground) {
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(10, 0, 0, -10, 1024, 1024);
  ctx.strokeStyle = 'rgba(255,255,255,.14)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const lane of g.data.roadway.lanes) {
    if (!lane.spec.travel) continue;
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      const points = lane.centre;
      points.forEach(([x, y], i) => {
        const a = points[Math.max(0, i - 1)],
          b = points[Math.min(points.length - 1, i + 1)];
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          k = (sign * 0.83) / (Math.hypot(dx, dy) || 1);
        ctx.lineTo(x - dy * k, y + dx * k);
      });
      for (const w of [0.89, 0.7, 0.53, 0.35, 0.15]) {
        ctx.lineWidth = w;
        ctx.stroke();
      }
    }
  }
  const map = new T.CanvasTexture(c);
  // World Z increases southward, like the canvas rows.
  map.flipY = false;
  return map;
}

// The bed follows the rail vertically and feathers into the shoulder at its edges.
export function ballastHeight(
  g: Ground,
  p: { x: number; y: number },
  w: number,
  x: number,
  y: number,
  railLift: number,
) {
  const lift = 0.042 + railLift - RAIL_TOP;
  const top = Math.max(g.y(p.x, p.y, lift), g.y(x, y, lift));
  const shoulder = Math.max(0, Math.min(1, (Math.abs(w) - 1.35) / 0.77));
  return top + shoulder * (g.y(x, y, 0.027) - top);
}

export function verge(g: Ground, track: Track, r: () => number, group: T.Group) {
  const pos: number[] = [],
    colors: number[] = [];
  const stone = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshStandardMaterial({ roughness: 0.91, flatShading: true }),
    5600,
  );
  const dummy = new T.Object3D();
  stone.count = 0;
  for (let i = 0; i < 8200; i++) {
    const d = (r() - 0.5) * 83;
    const p = track.at(track.crossing + d);
    const side = r() < 0.5 ? -1 : 1;
    if (Math.abs(d) < 6.4) continue;
    const w = (2.05 + r() ** 1.5 * 3.9) * side;
    const x = p.x - p.ty * w,
      y = p.y + p.tx * w;
    if (g.inPavement(x, y)) continue;
    const z = g.y(x, y);
    if (Math.abs(d) < 24 && stone.count < stone.instanceMatrix.count) {
      const offset = (0.1 + r() * 1.96) * side;
      const shift = w - offset;
      const a = x + p.ty * shift,
        b = y - p.tx * shift;
      if (g.inPavement(a, b) || g.inPavement(p.x, p.y) || Math.abs(Math.abs(offset) - 0.7175) < 0.16) continue;
      dummy.position.set(a, ballastHeight(g, p, offset, a, b, g.railTop(p.x, p.y, p.tx, p.ty)), -b);
      const s = 0.013 + r() * 0.021;
      dummy.scale.set(s * 1.4, s * 0.69, s);
      dummy.rotation.set(r(), r() * 6, r());
      dummy.updateMatrix();
      stone.setMatrixAt(stone.count, dummy.matrix);
      stone.setColorAt(stone.count++, new T.Color().setHSL(0.07, 0.1, 0.08 + r() * 0.2));
    }
    const h = 0.063 + r() ** 3 * 0.22;
    const tint = new T.Color().setHSL(0.16 + r() * 0.095, 0.29 + r() * 0.34, 0.095 + r() * 0.14);
    for (let k = 0; k < 7; k++) {
      const bx = x + r() * 0.25,
        bz = -y + r() * 0.25,
        l = r() * 0.018;
      pos.push(
        bx - l,
        z - 0.035,
        bz,
        bx + l,
        z - 0.035,
        bz + 0.012,
        bx + r() * 0.13 - 0.055,
        z + h * (r() + 0.43),
        bz + r() * 0.12 - 0.06,
      );
      for (const v of [0.29, 0.42, 1.63]) colors.push(tint.r * v, tint.g * v, tint.b * v);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const grass = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }));
  stone.receiveShadow = true;
  group.add(grass, stone);
}
