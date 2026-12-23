// The rail models made in code: their size, their wheels, solid shapes that face outward, and a light version that is
// light. Lettering is drawn on a canvas, which Node lacks: a stand-in takes the drawing calls.
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import equipment from '../../data/traffic/rail-equipment.json' with { type: 'json' };
import { coveredHopper } from '../../src/site/actors/covered-hopper.ts';
import { RailKit, type P3 } from '../../src/site/actors/rail-kit.ts';
import { roadDiesel } from '../../src/site/actors/road-diesel.ts';
import { Template } from '../../src/site/actors/template.ts';

beforeAll(() => {
  const context = new Proxy({}, { get: () => () => ({ addColorStop: () => undefined }), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
  vi.stubGlobal('Path2D', class {});
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const MODELS = [
  ['locomotive', roadDiesel, equipment.types.locomotive.value, 6],
  ['covered-hopper', (d: boolean) => coveredHopper(d, 3), equipment.types['covered-hopper'].value, 4],
  ['hopper-short', (d: boolean) => coveredHopper(d, 2), equipment.types['hopper-short'].value, 4],
] as const;

describe('rail models made in code', () => {
  for (const [type, make, length, axles] of MODELS)
    it(`${type} is as long as its unit, fits the clearance outline and stands on ${axles} axles`, () => {
      const triangles = [true, false].map((detail) => {
        const template = new Template(
          make(detail),
          new THREE.Group(),
          {
            flat: new THREE.MeshStandardMaterial({ vertexColors: true }),
            paint: new THREE.MeshStandardMaterial(),
            lamp: new THREE.MeshBasicMaterial(),
          },
          { forward: '+z', centre: true, castShadow: false },
        );
        // Drawn at its own proportions: the scene stretches a unit to its length in the data.
        expect(Math.abs(template.size.length / length - 1)).toBeLessThan(0.01);
        // AAR Plate C is 10 ft 8 in wide; a locomotive's mirrors reach a little further. Plate H is 20 ft 3 in high.
        expect(template.size.width).toBeLessThan(3.6);
        expect(template.size.height).toBeGreaterThan(4.3);
        expect(template.size.height).toBeLessThan(5.2);
        expect(template.moves.spin).toBe(axles);
        expect(Math.abs(template.bogies!.front + template.bogies!.rear)).toBeLessThan(0.05);
        return template.triangles;
      });
      expect(triangles[0]).toBeLessThan(30000);
      expect(triangles[1]).toBeLessThan(9000);
    });

  it('closes a shape, facing outward, whichever way its rings are given', () => {
    const k = new RailKit(true);
    // An arch: an end that is not convex.
    const arch: [number, number][] = [
      [-2, 0],
      [-1, 0],
      [-1, 1],
      [1, 1],
      [1, 0],
      [2, 0],
      [2, 2],
      [-2, 2],
    ];
    for (const side of [arch, [...arch].reverse()])
      for (const [x0, x1] of [
        [0, 1],
        [1, 0],
      ]) {
        const g = k.acrossX(0xffffff, side, x0, x1).geometry;
        const p = g.getAttribute('position');
        const at = (i: number): THREE.Vector3 => new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
        let volume = 0;
        for (let i = 0; i < p.count; i += 3) volume += at(i).dot(at(i + 1).cross(at(i + 2))) / 6;
        expect(volume).toBeCloseTo(6, 6);
      }
    const ring = (y: number): P3[] => [
      [0, y, 0],
      [0, y, 1],
      [1, y, 1],
      [1, y, 0],
    ];
    expect(k.loft(0xffffff, [ring(0), ring(1)], { open: true }).geometry.getAttribute('position').count).toBe(24);
  });
});
