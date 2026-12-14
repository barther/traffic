// Leg angles of the true layout (legacy page SK and warp). The simulation and the overhead map work in straightened
// coordinates: Sweetwater runs north-south and every cross street east-west. The 3D scene bends each leg back to the
// angle fitted from the map capture with a shear that is zero at the intersection's edge and grows with distance.
//
// LEGACY QUIRK, preserved (docs/architecture/legacy-inventory.md, item 6): the legacy warp() returned its input
// unchanged while the page's WebGL state was still null, which was the case for every placement made while the 3D
// scene was being built. Signal poles, span wires, sign boards, masts, the stop sign, the detection-zone overlays and
// the blocked-exit queue were therefore placed in straight coordinates, while the ground texture, vehicles, trains and
// labels (placed every frame) are skewed. The scene builder reproduces this by placing with straight() and the frame
// renderer by placing with warp().
import type { Pose } from './paths.ts';

/** Shear of each leg: Temple (t), US 78 east (e), US 78 west (w), Sweetwater south (s). */
export const SK = Object.freeze({ t: 0.144, e: 0.0667, w: 0.078, s: 0.0528 });

/** Model coordinates to true-layout coordinates, including the heading (legacy warp once the 3D scene existed). */
export function warp(x: number, y: number, a?: number): Pose {
  const c = Math.cos(a || 0);
  const s = Math.sin(a || 0);
  if (x > 63.25 && y > 57 && y < 80) return { x: x, y: y - SK.t * (x - 63.25), a: Math.atan2(s - SK.t * c, c) };
  if (x > 66.9 && y > 97 && y < 121) return { x: x, y: y - SK.e * (x - 66.9), a: Math.atan2(s - SK.e * c, c) };
  if (x < 56.75 && y > 84 && y < 92.5) return { x: x, y: y + SK.w * (x - 56.75), a: Math.atan2(s + SK.w * c, c) };
  if (y > 118.6 && x > 50 && x < 76) return { x: x + SK.s * (y - 118.6), y: y, a: Math.atan2(s, c + SK.s * s) };
  return { x: x, y: y, a: a || 0 };
}

/** What the legacy warp() returned while the 3D scene was being built: the input, unskewed (see the note above). */
export function straight(x: number, y: number, a?: number): Pose {
  return { x: x, y: y, a: a || 0 };
}
