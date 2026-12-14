// Vehicle meshes of the 3D scene (legacy initGL: VG, lamps2, mkVehicle): sedan, SUV and pickup at real proportions,
// bus, motorcycle, single-unit truck and tractor-trailer. Each simulated vehicle gets one mesh, built when it first
// appears and positioned every frame by render.ts.
import * as THREE from 'three';
import { boxG, merge, prof, wheels, type Kit, type Materials } from './materials.ts';

/** What a vehicle mesh is built from: a simulated vehicle, or a stand-in for the blocked-exit queue. */
export interface VehicleLike {
  len: number;
  T: { w: number };
  type: string;
  id: number;
  hue: number;
  v?: number;
  tracked?: boolean;
}

export interface VehicleMesh {
  g: THREE.Group;
  /** Body group; pitched under acceleration and braking. */
  inner: THREE.Group;
  /** Tail lamps (material switches to lit when stopped). */
  tl: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Headlight pool (night scene only). */
  pool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  tracked: boolean;
  /** Speed at the previous frame, for the pitch. */
  pv: number;
  pitch: number;
  /**
   * Geometries built for this vehicle alone: its head and tail lamps, its shadow and its headlight pool. Everything
   * else it is drawn with (car bodies, wheels, the unit box, the materials) is shared with other vehicles.
   */
  own: THREE.BufferGeometry[];
}

/**
 * Frees the GPU buffers of a vehicle mesh that has been taken out of the scene. Only its own geometries are disposed;
 * the shared geometries and materials stay in use by the other vehicles. Rendering only: nothing simulated changes.
 */
export function disposeVehicle(o: VehicleMesh): void {
  for (const geo of o.own) geo.dispose();
  o.own.length = 0;
}

export type VehicleMaterials = Pick<
  Materials,
  'dark' | 'glass' | 'hl' | 'tl' | 'bus' | 'busRoof' | 'track' | 'paint' | 'freight' | 'blob' | 'pool'
>;

interface CarShape {
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
  wh: THREE.BufferGeometry;
  bed?: THREE.BufferGeometry;
}

/** Builds the shared vehicle geometry and returns mkVehicle (legacy VG, lamps2, mkVehicle). */
export function vehicleBuilder(kit: Kit, m: VehicleMaterials): (v: VehicleLike, paint?: THREE.Material) => VehicleMesh {
  const { box } = kit;
  // vehicles: sedan, SUV and pickup at real proportions
  const VG: {
    sedan: CarShape;
    suv: CarShape;
    pickup: CarShape;
    bus: { wh: THREE.BufferGeometry };
    moto: { wh: THREE.BufferGeometry };
  } = {
    sedan: {
      body: prof(
        [
          [-2.3, 0.3],
          [2.3, 0.3],
          [2.3, 0.7],
          [2.05, 0.86],
          [0.95, 0.95],
          [-1.55, 0.98],
          [-2.3, 0.93],
        ],
        1.84,
      ),
      glass: prof(
        [
          [0.95, 0.94],
          [0.32, 1.4],
          [-0.95, 1.4],
          [-1.62, 0.96],
        ],
        1.58,
      ),
      roof: prof(
        [
          [0.36, 1.38],
          [0.3, 1.44],
          [-0.93, 1.44],
          [-0.99, 1.38],
        ],
        1.5,
      ),
      wh: wheels(0.33, 1.42, -1.38, 0.82),
    },
    suv: {
      body: prof(
        [
          [-2.3, 0.36],
          [2.3, 0.36],
          [2.3, 0.86],
          [2.02, 1.04],
          [1.05, 1.12],
          [-2.3, 1.12],
        ],
        1.9,
      ),
      glass: prof(
        [
          [1.05, 1.1],
          [0.6, 1.7],
          [-2.18, 1.7],
          [-2.28, 1.1],
        ],
        1.66,
      ),
      roof: prof(
        [
          [0.64, 1.68],
          [0.6, 1.76],
          [-2.18, 1.76],
          [-2.2, 1.68],
        ],
        1.58,
      ),
      wh: wheels(0.37, 1.42, -1.42, 0.85),
    },
    pickup: {
      body: prof(
        [
          [-2.3, 0.4],
          [2.3, 0.4],
          [2.3, 0.92],
          [2.0, 1.08],
          [1.0, 1.14],
          [-2.3, 1.14],
        ],
        1.92,
      ),
      glass: prof(
        [
          [1.0, 1.12],
          [0.62, 1.72],
          [-0.42, 1.72],
          [-0.5, 1.12],
        ],
        1.66,
      ),
      roof: prof(
        [
          [0.66, 1.7],
          [0.62, 1.78],
          [-0.42, 1.78],
          [-0.44, 1.7],
        ],
        1.58,
      ),
      wh: wheels(0.39, 1.45, -1.45, 0.86),
      bed: boxG(1.62, 0.05, 1.5, -1.4, 1.15, 0),
    },
    bus: { wh: wheels(0.48, 4.1, -3.4, 1.05) },
    moto: { wh: merge([wheels(0.3, 0.72, -0.72, 0)]) },
  };
  function lamps2(x: number, y: number, z: number): THREE.BufferGeometry {
    return z
      ? merge([boxG(0.06, 0.16, 0.34, x, y, z), boxG(0.06, 0.16, 0.34, x, y, -z)])
      : boxG(0.06, 0.16, 0.2, x, y, 0);
  }
  return function mkVehicle(v: VehicleLike, paint?: THREE.Material): VehicleMesh {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    const L = v.len;
    const w = v.T.w;
    const pm = v.tracked ? m.track : paint || m.paint[(v.id * 7 + v.hue * 3) % m.paint.length];
    let hy = 0.7;
    let hz = 0.62;
    function add<M extends THREE.Material>(
      geo: THREE.BufferGeometry,
      mt: M,
      cast?: boolean,
    ): THREE.Mesh<THREE.BufferGeometry, M> {
      const q = new THREE.Mesh(geo, mt);
      if (cast) q.castShadow = true;
      inner.add(q);
      return q;
    }
    if (v.type === 'bus') {
      inner.add(
        box(L - 1.5, 2.35, w, m.bus, -0.75, 1.85, 0),
        box(1.5, 1.25, w * 0.92, m.bus, L / 2 - 0.75, 1.3, 0),
        box(L - 2.1, 0.7, w + 0.03, m.glass, -0.9, 2.35, 0, true),
        box(L - 1.6, 0.08, w * 0.92, m.busRoof, -0.75, 3.06, 0, true),
        box(L - 1.5, 0.14, w + 0.04, m.dark, -0.75, 1.25, 0, true),
      );
      add(VG.bus.wh, m.dark);
      if (v.tracked) inner.add(box(L - 1.5, 0.3, w + 0.06, m.track, -0.75, 1.6, 0, true));
      hy = 1.15;
      hz = 0.9;
    } else if (v.type === 'moto') {
      inner.add(box(1.5, 0.42, 0.3, m.dark, 0, 0.62, 0), box(0.42, 0.75, 0.46, pm, -0.12, 1.25, 0));
      add(VG.moto.wh, m.dark);
      hz = 0;
      hy = 0.8;
    } else if (v.type === 'su') {
      const cg = m.freight[v.id % m.freight.length];
      inner.add(
        box(2.1, 1.9, w * 0.92, pm, L / 2 - 1.05, 1.5, 0),
        box(L - 2.4, 2.5, w, cg, -1.2, 2.2, 0),
        box(L - 0.6, 0.5, w * 0.96, m.dark, 0, 0.55, 0, true),
      );
      hy = 1.0;
      hz = 0.9;
    } else if (v.type === 'semi') {
      const tg = m.freight[v.id % m.freight.length];
      inner.add(
        box(2.7, 2.4, w * 0.92, pm, L / 2 - 1.35, 1.75, 0),
        box(1.6, 1.0, w * 0.9, m.dark, L / 2 - 3.4, 0.95, 0, true),
        box(L - 4.4, 2.8, w, tg, -2.2, 2.45, 0),
        box(L - 0.8, 0.5, w * 0.96, m.dark, 0, 0.55, 0, true),
      );
      hy = 1.1;
      hz = 0.9;
    } else {
      const kind = (['sedan', 'suv', 'sedan', 'pickup', 'suv', 'sedan', 'pickup'] as const)[(v.id * 3 + v.hue) % 7];
      const G0 = VG[kind];
      add(G0.body, pm, true);
      add(G0.glass, m.glass, true);
      add(G0.roof, pm);
      add(G0.wh, m.dark);
      if (G0.bed) add(G0.bed, m.dark);
      if (kind !== 'sedan') hy = 0.86;
    }
    const head = add(lamps2(L / 2 + 0.01, hy, hz), m.hl);
    const tl = add(lamps2(-L / 2 - 0.01, hy + 0.06, hz), m.tl);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(L + 1.3, w + 1.1), m.blob);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.03;
    g.add(blob);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(13, 6), m.pool);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(L / 2 + 5.2, 0.07, 0);
    g.add(pool);
    g.add(inner);
    const own = [head.geometry, tl.geometry, blob.geometry, pool.geometry];
    return { g: g, inner: inner, tl: tl, pool: pool, tracked: !!v.tracked, pv: v.v || 0, pitch: 0, own };
  };
}
