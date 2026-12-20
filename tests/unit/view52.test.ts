import { expect, it } from 'vitest';
import * as T from 'three4';
import { Fixtures } from '../../src/view5/fixtures.ts';

it('keeps both ends of inclined utility wires on their anchors in one instanced draw', () => {
  const kit = new Fixtures(),
    group = new T.Group();
  const anchors = [
    new T.Vector3(-11.31, 8.52, 12.47),
    new T.Vector3(-18.36, 6.2, 29.12),
    new T.Vector3(-25.41, 7.32, 45.77),
  ];
  kit.beam(anchors[0], anchors[1], 0.03, 0x202020);
  kit.beam(anchors[1], anchors[2], 0.03, 0x202020);
  kit.mount(group);
  expect(group.children).toHaveLength(1);
  const batch = group.children[0] as T.InstancedMesh;
  expect(batch.count).toBe(2);
  const matrix = new T.Matrix4();
  for (let i = 0; i < 2; i++) {
    batch.getMatrixAt(i, matrix);
    for (const end of [0, 1]) {
      const actual = new T.Vector3(0, 0, end - 0.5).applyMatrix4(matrix);
      expect(actual.distanceTo(anchors[i + end])).toBeLessThan(0.00001);
    }
  }
});

it('places storefront details outside a counterclockwise wall in survey coordinates', () => {
  const kit = new Fixtures(),
    group = new T.Group();
  const a = Math.atan2(-4, -10);
  kit.add(30, -25, 2.3, 6, 1, 0.5, a, 0xffffff);
  kit.mount(group);
  const m = new T.Matrix4();
  (group.children[0] as T.InstancedMesh).getMatrixAt(0, m);
  const centre = new T.Vector3().applyMatrix4(m);
  expect(centre.x).toBe(30);
  expect(centre.z).toBe(25);
  const front = new T.Vector3(0, 0, 0.5).applyMatrix4(m).sub(centre);
  expect(front.x).toBeCloseTo(Math.sin(a) * 0.25);
  expect(front.z).toBeCloseTo(Math.cos(a) * 0.25);
});
