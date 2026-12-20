import { expect, it } from 'vitest';
import { branchModel } from '../../src/view5/branches.ts';

function seed() {
  let s = 123;
  return () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 2 ** 32;
}

for (const kind of ['oak', 'gum', 'pine'] as const) {
  it(`keeps the ${kind} model repeatable and grounded at both detail levels`, () => {
    const near = branchModel(kind, true, seed());
    const far = branchModel(kind, false, seed());
    const repeated = branchModel(kind, true, seed());
    for (const layer of ['wood', 'leaves'] as const) {
      expect(near[layer].attributes.position.array).toEqual(repeated[layer].attributes.position.array);
      expect(far[layer].index!.count).toBeLessThan(near[layer].index!.count);
      for (const model of [near, far]) {
        const geometry = model[layer];
        expect(geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
        expect(geometry.attributes.normal.count).toBe(geometry.attributes.position.count);
        expect(geometry.index!.array.every((i) => i < geometry.attributes.position.count)).toBe(true);
        geometry.computeBoundingBox();
      }
    }
    for (const model of [near, far]) {
      expect(model.wood.boundingBox!.min.y).toBeLessThan(0);
      expect(model.wood.boundingBox!.max.y).toBeGreaterThan(model.leaves.boundingBox!.min.y);
      expect(model.leaves.boundingBox!.max.y).toBeCloseTo(16, 3);
      const points = model.leaves.attributes.position;
      let radius = 0;
      for (let i = 0; i < points.count; i++) radius = Math.max(radius, Math.hypot(points.getX(i), points.getZ(i)));
      expect(radius).toBeCloseTo(5, 3);
    }
  });
}
