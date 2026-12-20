import * as T from 'three4';
import type { Habit } from './sprays.ts';

// Tapered limbs with rings perpendicular to the limb, in a reference tree
// 16 m tall with a 5 m crown radius. Instance scales come from the LiDAR.
class Limbs {
  positions: number[] = [];
  indices: number[] = [];
  uv: number[] = [];
  add(a: T.Vector3, b: T.Vector3, radius: number, tip: number, n = 5) {
    const d = b.clone().sub(a);
    const u = new T.Vector3(0, 0, 1).cross(d).normalize();
    const v = d.clone().cross(u).normalize();
    for (let i = 0; i <= n; i++) {
      const angle = (2 * Math.PI * i) / n;
      const radial = u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
      const j = this.positions.length / 3;
      this.positions.push(
        ...a.clone().addScaledVector(radial, radius).toArray(),
        ...b.clone().addScaledVector(radial, tip).toArray(),
      );
      this.uv.push(i / n, 0, i / n, d.length() * 0.55);
      if (i < n) this.indices.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
    }
  }
  geometry() {
    const bark = new T.BufferGeometry();
    bark.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    bark.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    bark.setIndex(this.indices);
    bark.computeVertexNormals();
    return bark;
  }
}

// Orient each fan from its woody stem towards a sunlit tip. Smooth normals
// across the sprays to give the crown volume, including on the reverse face.
export class Fans {
  positions: number[] = [];
  normals: number[] = [];
  tints: number[] = [];
  uv: number[] = [];
  indices: number[] = [];
  add(base: T.Vector3, angle: number, width: number, rise: number, reach: number, light: number, twist = 0) {
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const j = this.positions.length / 3;
    for (const top of [0, 1])
      for (const side of [-1, 1]) {
        const s = side * width * 0.5;
        this.positions.push(
          base.x + dx * reach * top - dz * s,
          base.y + rise * top + twist * side,
          base.z + dz * reach * top + dx * s,
        );
        this.normals.push(dx * 0.6 - dz * side * 0.4, 0.6 + top, dz * 0.6 + dx * side * 0.4);
        this.uv.push(0.5 + side * 0.5, top);
        const l = light * (top ? 1.17 : 0.46);
        this.tints.push(l, l, l);
      }
    this.indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
  }
  geometry() {
    const leaves = new T.BufferGeometry();
    leaves.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    leaves.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3));
    leaves.setAttribute('color', new T.Float32BufferAttribute(this.tints, 3));
    leaves.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    leaves.setIndex(this.indices);
    return leaves;
  }
}

export function branchModel(kind: Habit, near: boolean, r: () => number) {
  const wood = new Limbs(),
    fans = new Fans();
  const pine = kind === 'pine',
    oak = kind === 'oak';
  const node = (h: number) => new T.Vector3((pine ? 0.09 : 0.32) * Math.sin(h * 0.45), h, 0.014 * h);
  const start = pine ? 6.5 : oak ? 2.9 : 3.1;
  const trunk = (h: number) => {
    if (!near) return node(-0.25).lerp(node(14), (h + 0.25) / 14.25);
    if (h <= start) return node(h);
    const lo = h <= 10 ? start : 10,
      hi = h <= 10 ? 10 : 15;
    return node(lo).lerp(node(hi), (h - lo) / (hi - lo));
  };
  if (near) {
    wood.add(trunk(-0.3), trunk(1), 0.47, 0.27, 10);
    wood.add(trunk(1), trunk(start), 0.27, 0.22, 9);
    wood.add(trunk(start), trunk(10), 0.22, 0.135, 7);
    wood.add(trunk(10), trunk(15), 0.135, 0.034);
  } else wood.add(trunk(-0.25), trunk(14), 0.29, 0.055);
  const count = near ? 42 : 19;
  for (let i = 0; i < count; i++) {
    const f = (i + r() * 0.8) / count;
    const a = 2.4 * i + r() * 1.2;
    const height = start + f * (13.9 - start);
    const root = trunk(height);
    const spread =
      (oak ? Math.sin(0.79 + f * 2.18) : pine ? 0.83 - 0.38 * f : 0.86 + 0.21 * Math.sin(4.7 * f) - 0.32 * f ** 2) *
      (0.63 + 0.5 * r());
    const rise = (pine ? 0.18 : oak ? 1.35 : 0.88) * (1 - f) + 1.45 * r() - 0.42;
    const elbow = root
      .clone()
      .add(new T.Vector3(Math.cos(a + 0.23) * 1.48 * spread, rise * 0.32, Math.sin(a + 0.23) * 1.48 * spread));
    const tip = root.clone().add(new T.Vector3(Math.cos(a) * 2.85 * spread, rise, Math.sin(a) * 2.85 * spread));
    if (near) {
      const w = (pine ? 0.063 : 0.125) * (1 - f * 0.7);
      wood.add(root, elbow, w, w * 0.6);
      wood.add(elbow, tip, w * 0.6, 0.018, 4);
    }
    const scale = near ? 0.93 : 1.45;
    const shade = (0.78 + f * 0.32) * (0.74 + 0.52 * r());
    for (const sign of [-1, 1]) {
      const dir = a + sign * (0.27 + 0.54 * r());
      fans.add(
        tip,
        dir,
        (2.6 + 1.77 * r()) * scale,
        (pine ? 0.22 : 0.51) + r() * 2.7,
        (2.35 + r()) * spread,
        shade,
        (r() - 0.5) * 2.8,
      );
      // Secondary shoots lift and droop around the branch end. Crossing
      // their planes breaks up horizontal edges at driver height.
      if (near) {
        const shoot = tip.clone().add(new T.Vector3(Math.cos(dir) * spread, r() * 0.65, Math.sin(dir) * spread));
        fans.add(shoot, dir + sign * 1.3, 2.1 + r(), r() * 3.3 - 1.3, 1.7 * spread, shade, (r() - 0.5) * 1.8);
        fans.add(shoot, dir - sign * 0.43, 1.8 + r(), r() * 2.5 + 0.21, 1.7 * spread, shade, (r() - 0.5) * 1.3);
      }
      if (near)
        fans.add(
          elbow,
          dir + sign * 0.62,
          3.5,
          (pine ? 1.14 : 2.36) + r(),
          2.25 * spread,
          shade * 0.83,
          (r() - 0.5) * 2.45,
        );
    }
    fans.add(root, a, (pine ? 3.2 : 4.2) * scale, (pine ? 2.45 : 3.22) + r(), 2.1 * spread, shade, (r() - 0.5) * 2.75);
  }
  // Fit both detail levels to the same canopy envelope and keep the stem
  // rooted at the origin, even for asymmetrical branching.
  const leaves = fans.geometry(),
    trunkGeometry = wood.geometry();
  const points = leaves.attributes.position;
  let radius = 0,
    height = 0;
  for (let i = 0; i < points.count; i++) {
    radius = Math.max(radius, Math.hypot(points.getX(i), points.getZ(i)));
    height = Math.max(height, points.getY(i));
  }
  for (const geometry of [leaves, trunkGeometry]) geometry.scale(5 / radius, 16 / height, 5 / radius);
  return { wood: trunkGeometry, leaves };
}
