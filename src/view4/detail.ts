import type { Track } from '../site/actors/trains.ts';
import * as T from 'three4';
import type { SiteScene } from '../site/scene.ts';
import { insideRing, RAIL_TOP, type Ground } from '../site/actors/ground.ts';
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
  ctx.strokeStyle = 'rgba(255,0,0,.14)';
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
  // Green carries distance bands outside the union. Red retains the tire mask.
  const road = g.data.roadway;
  const rings = [...road.pavement, ...road.shoulders, ...road.concrete];
  ctx.globalCompositeOperation = 'lighten';
  ctx.beginPath();
  for (const [ring] of rings) {
    ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }
  for (let i = 28; i > 0; i--) {
    ctx.strokeStyle = 'rgb(0,' + Math.round((255 * (29 - i)) / 28) + ',0)';
    ctx.lineWidth = i * 0.285;
    ctx.stroke();
  }
  const map = new T.CanvasTexture(c);
  // World Z increases southward, like the canvas rows.
  map.flipY = false;
  return map;
}

// The bed follows the rail vertically and feathers into the shoulder at its edges.
export function ballastHeight(g: Ground, w: number, x: number, y: number, railY: number) {
  const top = railY - RAIL_TOP + 0.042;
  const shoulder = Math.max(0, Math.min(1, (Math.abs(w) - 1.35) / 0.77));
  return top + shoulder * (g.y(x, y, 0.027) - top);
}

export function verge(g: Ground, track: Track, r: () => number, group: T.Group, blades = true) {
  const pos: number[] = [],
    colors: number[] = [];
  const stone = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshStandardMaterial({ roughness: 0.91, flatShading: true }),
    5600,
  );
  const dummy = new T.Object3D();
  const profile = g.railProfile(track);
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
      dummy.position.set(a, ballastHeight(g, offset, a, b, profile.at(track.crossing + d) - g.baseZ), -b);
      const s = 0.013 + r() * 0.021;
      dummy.scale.set(s * 1.4, s * 0.69, s);
      dummy.rotation.set(r(), r() * 6, r());
      dummy.updateMatrix();
      stone.setMatrixAt(stone.count, dummy.matrix);
      stone.setColorAt(stone.count++, new T.Color().setHSL(0.07, 0.1, 0.08 + r() * 0.2));
    }
    if (!blades) continue;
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

// A clump can lean up to 0.24 m on each axis from its root. Include the
// edge in the removal area so blades outside the lane cannot overhang it.
function coversGrass(ring: number[][], x: number, y: number) {
  if (insideRing(ring, x, y)) return true;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = ring[i],
      [u, v] = ring[(i + 1) % ring.length];
    const dx = u - a,
      dy = v - b;
    const t = Math.min(1, Math.max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
    if ((x - a - t * dx) ** 2 + (y - b - t * dy) ** 2 < 0.35 ** 2) return true;
  }
  return false;
}

// Only dress exposed edges. Sample both sides to skip internal lane boundaries,
// driveways, and the ballast corridor. The underlying road remains unchanged.
export function roadsides(
  g: Ground,
  track: Track,
  group: T.Group,
  r: () => number,
  lane: SiteScene['proposedLane'],
  widenedAt?: SiteScene['widenedAt'],
  blades = true,
) {
  const existing: number[] = [],
    existingColors: number[] = [];
  const { pavement, concrete, shoulders } = g.data.roadway;
  const rings = [...pavement, ...concrete, ...shoulders].map(([ring]) => ring);
  const paved = (x: number, y: number) => rings.some((ring) => insideRing(ring, x, y));
  const rail = track.at(track.crossing);
  const grass: number[] = [],
    colors: number[] = [];
  const curb = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ roughness: 0.96 }), 3000);
  const obj = new T.Object3D();
  curb.count = 0;
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i],
        [u, v] = ring[(i + 1) % ring.length];
      const len = Math.hypot(u - x, v - y);
      if (len < 0.08) continue;
      const dx = (u - x) / len,
        dy = (v - y) / len,
        n = Math.ceil(len / 0.75),
        step = len / n;
      for (let j = 0; j < n; j++) {
        const a = x + dx * (j + 0.5) * step,
          b = y + dy * (j + 0.5) * step;
        if (Math.hypot(a, b) > 100 || Math.abs((a - rail.x) * rail.ty - (b - rail.y) * rail.tx) < 3.6) continue;
        const sign = paved(a - dy * 0.16, b + dx * 0.16) ? -1 : 1;
        const nx = -dy * sign,
          ny = dx * sign;
        if (paved(a + nx * 0.16, b + ny * 0.16) || !paved(a - nx * 0.16, b - ny * 0.16)) continue;
        const street = b < -13 && Math.abs(b - 0.4 * a + 16) < 18;
        if (widenedAt?.(a, b)) continue;
        if (street && curb.count < 3000) {
          const h0 = g.y(a - dx * step * 0.5, b - dy * step * 0.5),
            h1 = g.y(a + dx * step * 0.5, b + dy * step * 0.5);
          obj.position.set(a + nx * 0.1, (h0 + h1) * 0.5 + 0.025, -b - ny * 0.1);
          obj.rotation.set(0, Math.atan2(dy, dx), Math.atan2(h1 - h0, step), 'YXZ');
          obj.scale.set(step, 0.19, 0.21);
          obj.updateMatrix();
          curb.setMatrixAt(curb.count, obj.matrix);
          curb.setColorAt(curb.count++, new T.Color(0xaba18e).multiplyScalar(0.78 + r() * 0.32));
        }
        if (!blades) continue;
        for (let k = 0; k < 4; k++) {
          const d = 0.33 + r() * 1.6,
            t = (r() - 0.5) * step;
          const px = a + nx * d + dx * t,
            py = b + ny * d + dy * t;
          if (paved(px, py)) continue;
          // Keep the entire tuft together and preserve the random draw order at every stage.
          const covered = widenedAt?.(px, py) || (lane && coversGrass(lane.ring, px, py));
          const z = g.y(px, py),
            h = 0.055 + r() ** 2 * 0.21;
          const tint = new T.Color().setHSL(0.13 + 0.12 * r(), 0.4, 0.09 + r() * 0.11);
          for (let w = 0; w < 6; w++) {
            const X = px + r() * 0.16,
              Z = -py + r() * 0.16;
            (covered ? existing : grass).push(
              X - 0.014,
              z - 0.03,
              Z,
              X + 0.014,
              z - 0.03,
              Z + 0.01,
              X + r() * 0.16 - 0.08,
              z + h * (0.45 + r()),
              Z + r() * 0.16 - 0.08,
            );
            for (const c of [0.28, 0.41, 1.45])
              (covered ? existingColors : colors).push(tint.r * c, tint.g * c, tint.b * c);
          }
        }
      }
    }

  const material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  function mesh(vertices: number[], tints: number[]) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(tints, 3));
    return new T.Mesh(geo, material);
  }
  const existingGrass = mesh(existing, existingColors);
  curb.receiveShadow = true;
  group.add(curb, mesh(grass, colors), existingGrass);
  return existingGrass;
}
