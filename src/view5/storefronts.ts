import type * as T from 'three4';
import type { Ground } from '../site/actors/ground.ts';
import { isGable } from '../site/scene.ts';
import { type Fixtures, Lettering, displayGlass, skyline } from './fixtures.ts';

// Edge numbers refer to the CCW LiDAR footprints. The fronts and finishes
// are interpretations of the low commercial buildings, not a tenant survey.
const shops = new Map([
  [3, [23, 25, 30, 31, 32, 36, 44, 48, 50, 54, 56, 58, 60, 62]],
  [9, [6, 10, 13]],
  [8, [0]],
]);
const enamel = [0x17443c, 0x83332d, 0x1f3a47, 0x503e30, 0x465d4c, 0x833a31, 0x293f4b];
const cream = 0xe1d5b5,
  bronze = 0x343532;

export function storefronts(g: Ground, group: T.Group, kit: Fixtures) {
  const graphics = new Lettering();
  const reflection = skyline();
  const panes = ['stock', 'blinds', 'entry', 'display'].map((style) => displayGlass(style, reflection));
  for (const [index, b] of g.data.buildings.entries()) {
    const ring = b.footprint;
    if (Math.hypot(...ring[0]) > 198) continue;
    const detail = [9, 25, 8, 3, 11, 13].includes(index);
    const base = b.groundZ - g.baseZ;
    const flat = !isGable(b);
    const top = base + (flat ? Math.max(2.4, b.height) : Math.max(2.2, b.eaveHeight ?? b.height));
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i],
        [ex, ey] = ring[(i + 1) % ring.length];
      const length = Math.hypot(ex - x, ey - y),
        mid = length / 2;
      if (length < 0.2) continue;
      const tx = (ex - x) / length,
        ty = (ey - y) / length,
        a = Math.atan2(ty, tx);
      const east = (u: number, out: number) => x + tx * u + ty * out;
      const north = (u: number, out: number) => y + ty * u - tx * out;
      const ground = (u: number, out: number) => g.y(east(u, out), north(u, out));
      const floor = ground(mid, 0.18);
      const part = (
        u: number,
        z: number,
        out: number,
        w: number,
        h: number,
        d: number,
        tint: number,
        pitch = 0,
        mat?: T.Material,
      ) => kit.add(east(u, out), north(u, out), z, w, h, d, a, tint, mat, pitch);
      const post = (u: number, z: number, out: number, d: number, h: number, c: number) =>
        kit.cylinder(east(u, out), north(u, out), z, d, h, c);
      if (flat) part(mid, top + 0.045, 0.01, length + 0.035, 0.12, 0.26, detail ? 0xc2b69b : 0x766d5f);
      if (!detail) continue;
      // Foundation, sill course, rain gutter, straps and downpipe.
      part(mid, floor - 0.18, 0, length, 0.68, 0.14, 0x867661);
      if (length < 2.5) continue;
      part(mid, top - 0.2, 0.035, length, 0.12, 0.18, 0x514841);
      if (!flat) part(mid, top - 0.06, 0.12, length, 0.135, 0.35, 0x918675);
      if (length > 4) {
        const h = top - ground(0.18, 0.13) - 0.24;
        post(0.18, top - 0.18 - h / 2, 0.125, 0.113, h, 0x786a58);
        for (const dz of [0.32, h - 0.3]) post(0.18, top - 0.18 - dz, 0.125, 0.144, 0.048, 0xbdb7a7);
      }
      if (!shops.get(index)?.includes(i)) {
        if (length < 6) continue;
        // Corrugated service doors and recessed personnel entrance.
        const h = Math.min(top - floor - 0.38, 2.9),
          w = Math.min(length * 0.38, 3.68);
        part(mid, floor + h / 2, 0.09, w + 0.28, h + 0.23, 0.19, bronze);
        part(mid, floor + h / 2, 0.19, w, h, 0.042, 0x948d7a);
        for (let z = 0.19; z < h; z += 0.2) part(mid, floor + z, 0.222, w, 0.026, 0.026, 0x625d52);
        if (length > 11) {
          part(1.85, floor + 1.09, 0.085, 1.18, 2.22, 0.21, bronze);
          part(1.85, floor + 1.06, 0.207, 1.01, 2.1, 0.07, 0x576262);
          part(2.21, floor + 1, 0.27, 0.14, 0.05, 0.11, 0xddd4bd);
          part(1.85, floor + 2.28, 0.4, 1.48, 0.083, 0.92, 0x554f46, 0.11);
        }
        if (index === 3 && (i === 4 || i === 6)) {
          for (const s of [-1, 1]) post(mid + s * (w / 2 + 0.45), floor + 0.41, 0.78, 0.135, 1.04, 0xc89732);
          const u = length - 2.2,
            z = ground(u, 1.26);
          part(u, z + 0.65, 1.26, 2.06, 1.28, 1.34, 0x334b40);
          part(u, z + 1.34, 1.26, 2.22, 0.14, 1.44, 0x282926, 0.085);
          for (const side of [-1, 1]) part(u + side * 0.81, z + 0.56, 1.97, 0.088, 1.07, 0.08, 0x202f29);
        }
        continue;
      }
      const style = index === 9 ? 0 : index === 8 ? 6 : i === 58 ? 4 : i === 30 ? 3 : i <= 32 ? 1 : 2 + (i % 5);
      const paint = enamel[style];
      const count = Math.max(1, Math.round((length - 0.68) / 3.55));
      const step = (length - 0.7) / count;
      const lintel = Math.min(top - 0.87, floor + 2.62);
      const awning = lintel + 0.19;
      const depth = index === 9 && i === 13 ? 0.53 : 1.11;
      const sign = index === 9 ? i === 10 : index === 3 ? [30, 32, 48, 54, 58].includes(i) : true;
      // Pale cast-stone pilasters and lintel frame the recessed glass.
      part(mid, lintel + 0.025, 0.134, length - 0.12, 0.19, 0.32, cream);
      part(mid, top - 0.05, 0.1, length, 0.155, 0.37, cream);
      if (sign) {
        const w = Math.min(length - 0.63, 6.4);
        const z = top - 0.38;
        part(mid, z, 0.195, w + 0.17, 0.69, 0.29, bronze);
        graphics.sign(east(mid, 0.352), north(mid, 0.352), z, w, 0.585, a, style);
      }
      for (let j = 0; j < count; j++) {
        const u = 0.35 + (j + 0.5) * step,
          w = step - 0.22;
        const door = j === Math.floor(count / 2) && !(index === 9 && i === 13);
        const sill = door ? ground(u, 0.2) + 0.02 : floor + 0.45;
        const h = lintel - sill;
        part(u, sill + h / 2, 0.061, w, h, 0.16, bronze);
        part(
          u,
          sill + h / 2,
          0.159,
          w - 0.11,
          h - 0.11,
          0.05,
          0xffffff,
          0,
          panes[door ? 2 : [0, 1, 3, 0][(j + i) % 4]],
        );
        part(u, lintel - 0.37, 0.205, w, 0.052, 0.048, 0x978c77);
        part(u, sill, 0.14, w + 0.1, 0.102, 0.3, cream);
        if (door) {
          for (const s of [-1, 1]) {
            part(u + s * 0.51, sill + h / 2, 0.2, 0.064, h, 0.082, 0xb2aa97);
            part(u + s * 0.51, sill + 0.55, 0.2, 0.053, 1.08, 0.078, bronze);
          }
          if (sign && w > 2.6)
            graphics.sign(east(u - 0.92, 0.212), north(u - 0.92, 0.212), sill + 1.64, 0.59, 0.19, a, 7);
          part(u, sill + 0.1, 0.211, 1, 0.2, 0.047, 0x83796a);
          part(u + 0.36, sill + 1.04, 0.26, 0.035, 0.43, 0.067, cream);
        } else part(u, sill + h / 2, 0.2, 0.047, h, 0.06, 0xb5aa8c);
        for (const edge of j ? [0.5] : [-0.5, 0.5]) {
          const p = u + edge * step;
          part(p, (floor + lintel) / 2, 0.121, 0.185, lintel - floor + 0.09, 0.33, 0xb4a689);
          part(p, floor + 0.26, 0.14, 0.26, 0.55, 0.37, 0x70645b);
        }
        // Standing-seam shed awnings with a folded edge and support rods.
        part(u, awning, depth / 2, step - 0.015, 0.08, depth + 0.04, paint, 0.24);
        part(u, awning - depth * 0.117 - 0.04, depth, step, 0.154, 0.074, paint);
        part(u, awning - depth * 0.117 - 0.12, depth, step, 0.025, 0.084, cream);
        for (let dx = -step * 0.5; dx < step * 0.5; dx += 0.38)
          part(u + dx, awning + 0.049, depth / 2, 0.026, 0.034, depth, 0x6b7061, 0.24);
        const brace = u - step * 0.45;
        if (!sign || Math.abs(brace - mid) > 3.38)
          part(brace, awning + 0.108, depth * 0.52, 0.035, 0.034, depth * 1.04, bronze, 0.47);
      }
      // A slatted seat and two small planters on the deeper front walks.
      if ((index === 9 && i === 10) || (index === 3 && i === 54)) {
        const u = 2.38,
          z = ground(u, 0.67);
        for (const side of [-1, 1]) {
          part(u + side * 0.66, z + 0.17, 0.7, 0.07, 0.55, 0.51, bronze);
          part(u + side * 0.66, z + 0.63, 0.48, 0.066, 0.52, 0.065, bronze, 0.14);
        }
        for (let k = 0; k < 4; k++) part(u, z + 0.447, 0.52 + k * 0.13, 1.91, 0.052, 0.11, 0x905e36);
        for (let k = 0; k < 3; k++) part(u, z + 0.56 + k * 0.117, 0.49 - k * 0.015, 1.91, 0.094, 0.042, 0x98613d, 0.14);
        for (const v of [0.78, length - 0.92]) {
          const y0 = ground(v, 0.74);
          post(v, y0 + 0.24, 0.74, 0.52, 0.54, 0x8e4531);
          post(v, y0 + 0.5, 0.74, 0.59, 0.08, 0xb5633d);
          post(v, y0 + 0.55, 0.74, 0.46, 0.032, 0x32241b);
          for (let leaf = 0; leaf < 42; leaf++) {
            const angle = leaf * 2.4;
            const dist = 0.28 * Math.sqrt(leaf / 42);
            const height = 0.33 - dist * 0.61 + 0.11 * Math.sin(leaf * 4);
            kit.add(
              east(v + Math.cos(angle) * dist, 0.74 + Math.sin(angle) * dist),
              north(v + Math.cos(angle) * dist, 0.74 + Math.sin(angle) * dist),
              y0 + 0.53 + height / 2,
              0.104,
              height,
              0.091,
              angle,
              leaf % 7 === 0 ? 0xdb9453 : leaf % 3 ? 0x597037 : 0x739547,
              undefined,
              -dist * 1.9,
            );
          }
        }
      }
      if (index === 3 && length > 10 && i >= 48) {
        // Two wall packs below the parapet.
        for (const u of [1.2, length - 1.2]) {
          part(u, top - 0.64, 0.18, 0.39, 0.27, 0.38, bronze);
          part(u, top - 0.74, 0.34, 0.32, 0.104, 0.15, 0xfce4aa);
        }
      }
    }
    if (!flat) continue;
    // Service runs and fan housings are placed over the broad roof areas,
    // away from the shallow projections on the irregular footprints.
    if (index === 3 || index === 9) {
      const a = index === 3 ? 0.307 : 0.38;
      const origin = index === 3 ? [-76, -71] : [31, -35];
      for (const u of index === 3 ? [0, 13, 29, 46, 61, 70] : [0, 10]) {
        const x = origin[0] + Math.cos(a) * u,
          y = origin[1] + Math.sin(a) * u;
        const unit = (v: number, z: number, w: number, h: number, d: number, c: number) =>
          kit.add(x + Math.sin(a) * v, y - Math.cos(a) * v, top + z, w, h, d, a, c);
        unit(0, 0.067, 3.62, 0.14, 2.08, 0x403f39);
        unit(0, 0.53, 3.15, 0.84, 1.64, 0x998e77);
        unit(0, 0.97, 3.24, 0.083, 1.72, 0xd9d4c2);
        for (const side of [-1, 1]) {
          for (let j = 0; j < 8; j++) unit(side * 0.84, 0.23 + j * 0.079, 2.76, 0.048, 0.062, 0x3b4140);
          const cx = x + side * 0.74 * Math.cos(a),
            cy = y + side * 0.74 * Math.sin(a);
          kit.cylinder(cx, cy, top + 1.03, 1.12, 0.062, 0x333b3a);
          kit.cylinder(cx, cy, top + 1.09, 0.19, 0.08, 0x9c9786);
          for (let j = 0; j < 4; j++) kit.add(cx, cy, top + 1.067, 1.06, 0.024, 0.034, a + j * 0.785, 0x878377);
        }
        unit(2.28, 0.085, 0.24, 0.15, 3, 0xa29a84);
        unit(4, 0.17, 0.79, 0.34, 0.7, 0x5b5852);
        unit(4, 0.39, 0.9, 0.11, 0.83, 0xc4bdaf);
      }
    }
  }
  graphics.mount(group);
}
