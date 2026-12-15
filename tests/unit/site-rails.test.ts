// The rails of the site scene are drawn with a material that culls back faces, so every face of a rail must be wound
// to face out of the rail: otherwise the top and outer faces are culled and the inside of the far faces is drawn.
import { describe, expect, it } from 'vitest';
import { railGeometry, type TrackPoint } from '../../src/site/scene.ts';

/** A curving centreline over sloping ground, resampled as the scene does it. */
function curve(): TrackPoint[] {
  const pts: TrackPoint[] = [];
  for (let i = 0; i <= 40; i++) {
    const a = i * 0.02;
    const [x, y] = [100 * Math.sin(a), 100 * (1 - Math.cos(a))];
    pts.push({ x, y, z: 0.05 * x, tx: Math.cos(a), ty: Math.sin(a), top: 0.2 });
  }
  return pts;
}

describe('a rail of the site scene', () => {
  for (const side of [-1, 1] as const)
    it(`faces out of the rail on every face (${side < 0 ? 'right' : 'left'} rail)`, () => {
      const g = railGeometry(curve(), side, 1.435, 0);
      const p = g.getAttribute('position');
      const idx = g.getIndex()!;
      const v = (k: number): [number, number, number] => [p.getX(k), p.getY(k), p.getZ(k)];
      let faces = 0;
      for (let t = 0; t < idx.count; t += 3) {
        const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)].map(v);
        const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        // Counter-clockwise winding seen from the front: the front is the side the cross product points to.
        const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        // The middle of the rail between the two sections this face joins.
        const s0 = Math.floor(Math.min(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)) / 4) * 4;
        const mid = [0, 0, 0];
        for (let k = s0; k < s0 + 8; k++) v(k).forEach((x, j) => (mid[j] += x / 8));
        const out = [
          (a[0] + b[0] + c[0]) / 3 - mid[0],
          (a[1] + b[1] + c[1]) / 3 - mid[1],
          (a[2] + b[2] + c[2]) / 3 - mid[2],
        ];
        expect(n[0] * out[0] + n[1] * out[1] + n[2] * out[2], `triangle ${t / 3}`).toBeGreaterThan(0);
        faces++;
      }
      expect(faces).toBe(40 * 4 * 2);
      // The top faces up.
      const normals = g.getAttribute('normal');
      expect(normals.getY(2)).toBeGreaterThan(0);
    });
});
