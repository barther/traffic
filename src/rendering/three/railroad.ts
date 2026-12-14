// Railroad hardware of the 3D scene (legacy initGL: the striped gate-arm texture, mkGate and mkTrain). Gates are
// built once; trains are built when the simulation adds one and are positioned every frame by render.ts.
import * as THREE from 'three';
import type { SimConstants, Train } from '../../simulation/types.ts';
import type { Kit, Materials } from './materials.ts';

export interface Gate {
  piv: THREE.Group;
  fl: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[];
  dir: number;
}

export interface TrainCar {
  g: THREE.Group;
  /** Distance from the head of the train to the middle of this unit, m. */
  mid: number;
}

export interface TrainMesh {
  cars: TrainCar[];
}

/** The gate-arm material: red and white stripes. */
export function gateArmMaterial(): THREE.MeshLambertMaterial {
  const sc2 = document.createElement('canvas');
  sc2.width = 64;
  sc2.height = 4;
  const sg = sc2.getContext('2d');
  if (!sg) throw new Error('2D canvas unavailable');
  for (let si = 0; si < 8; si++) {
    sg.fillStyle = si % 2 ? '#f0f0ee' : '#c2281f';
    sg.fillRect(si * 8, 0, 8, 4);
  }
  const stripe = new THREE.CanvasTexture(sc2);
  stripe.encoding = THREE.sRGBEncoding;
  return new THREE.MeshLambertMaterial({ map: stripe });
}

/** The two crossing gates (arms are positioned every frame from the animation state). */
export function buildGates(
  scene: THREE.Scene,
  kit: Kit,
  m: Pick<Materials, 'pole' | 'white' | 'arm'>,
  sph: THREE.SphereGeometry,
  OFF: THREE.Color,
): Gate[] {
  const { box } = kit;
  function mkGate(px: number, py: number, dir: number): Gate {
    const g = new THREE.Group();
    g.position.set(px - 60, 0, py - 100);
    g.add(box(0.16, 4.2, 0.16, m.pole, 0, 2.1, 0));
    const a = box(1.3, 0.2, 0.05, m.white, 0, 3.8, 0);
    const b = box(1.3, 0.2, 0.05, m.white, 0, 3.8, 0);
    a.rotation.z = 0.7;
    b.rotation.z = -0.7;
    g.add(a, b);
    const fl = [-0.42, 0.42].map((x) => {
      const l = new THREE.Mesh(sph, new THREE.MeshBasicMaterial({ color: OFF.clone(), toneMapped: false }));
      l.position.set(x, 2.8, 0);
      g.add(l);
      return l;
    });
    const piv = new THREE.Group();
    piv.position.y = 1.15;
    piv.add(box(4.6, 0.12, 0.09, m.arm, dir * 2.3, 0, 0));
    g.add(piv);
    scene.add(g);
    return { piv: piv, fl: fl, dir: dir };
  }
  return [mkGate(55.6, 84, 1), mkGate(64.4, 92.2, -1)];
}

/** Returns mkTrain: builds the locomotives and cars of a train and adds them to the scene. */
export function trainBuilder(
  scene: THREE.Scene,
  kit: Kit,
  m: Pick<Materials, 'dark' | 'loco' | 'cream' | 'hl' | 'freight'>,
  sph: THREE.SphereGeometry,
  K: SimConstants,
): (tr: Train) => TrainMesh {
  const { box } = kit;
  return function mkTrain(tr: Train): TrainMesh {
    const cars: TrainCar[] = [];
    let off = 0;
    let n = 0;
    while (off < tr.len) {
      const L = n < K.train.locos ? K.train.loco : K.train.car;
      const g = new THREE.Group();
      if (n < K.train.locos) {
        g.add(
          box(19.4, 0.9, 2.5, m.dark, 0, 0.65, 0),
          box(13, 3.0, 2.5, m.loco, -2.8, 2.6, 0),
          box(4, 3.9, 3, m.loco, 6.6, 3.05, 0),
          box(1.5, 2.2, 2.8, m.loco, 9.25, 2.2, 0),
          box(19.4, 0.26, 3.04, m.cream, 0, 1.75, 0, true),
        );
        const hl = new THREE.Mesh(sph, m.hl);
        hl.scale.set(1.6, 1.6, 1.6);
        hl.position.set(10.02, 4.3, 0);
        g.add(hl);
        g.scale.x = L / 20;
      } else {
        const hgt = 3.2 + ((n * 37) % 5) * 0.16;
        g.add(
          box(14.6, 0.8, 2.4, m.dark, 0, 0.6, 0),
          box(15, hgt, 2.9, m.freight[(n * 5 + 2) % m.freight.length], 0, 1 + hgt / 2, 0),
        );
        g.scale.x = L / 15;
      }
      scene.add(g);
      cars.push({ g: g, mid: off + L / 2 });
      off += L + K.train.gap;
      n++;
    }
    return { cars: cars };
  };
}
