// The 3D view's vehicle meshes free their own GPU geometry when they leave the scene, and only their own: the shared
// car bodies, wheels, unit box and materials stay in use by the other vehicles.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { basic, createKit } from '../../src/rendering/three/materials.ts';
import { disposeVehicle, vehicleBuilder, type VehicleMaterials } from '../../src/rendering/three/vehicles.ts';

describe('3D vehicle meshes', () => {
  const m = {
    dark: basic('#111'),
    glass: basic('#234'),
    hl: basic('#fff'),
    tl: basic('#a00'),
    tlOn: basic('#f00'),
    bus: basic('#ec0'),
    busRoof: basic('#ddd'),
    track: basic('#0af'),
    paint: [basic('#c33'), basic('#3c3')],
    freight: [basic('#888')],
    blob: basic('#000'),
  } as unknown as VehicleMaterials;
  const mk = vehicleBuilder(createKit(), m);
  const disposed = new Set<THREE.BufferGeometry | THREE.Material>();
  const watch = (x: THREE.BufferGeometry | THREE.Material): void => {
    x.addEventListener('dispose', () => disposed.add(x));
  };
  Object.values(m)
    .flat()
    .forEach((x) => watch(x as THREE.Material));

  it.each(['car', 'bus', 'moto', 'su', 'semi'])(
    'a %s disposes its own three geometries (headlamps, tail lamps, shadow) and nothing shared',
    (type) => {
      const o = mk({ len: type === 'semi' ? 20 : type === 'bus' ? 12 : 4.6, T: { w: 2.4 }, type, id: 3, hue: 1, v: 0 });
      const all = new Set<THREE.BufferGeometry>();
      o.g.traverse((x) => {
        if (x instanceof THREE.Mesh) all.add(x.geometry as THREE.BufferGeometry);
      });
      const own = [...o.own];
      expect(own).toHaveLength(3);
      for (const g of all) watch(g);
      disposed.clear();
      disposeVehicle(o);
      expect(disposed).toEqual(new Set(own));
      expect(own.every((g) => all.has(g))).toBe(true);
      expect(o.own).toEqual([]);
    },
  );
});
