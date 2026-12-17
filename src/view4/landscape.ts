import { insideRing } from '../site/actors/ground.ts';
import { fasteners, verge } from './detail.ts';
import { streets } from './streets.ts';
import type { Actors } from '../site/actors/actors.ts';
import type { SiteScene } from '../site/scene.ts';
import * as T from 'three4';
import { tile } from './materials.ts';

function randomStream() {
  let s = 7521;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// A lobed spray of leaves. Cluster shadows are baked into the lower leaves.
function spray() {
  const r = randomStream();
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 115; i++) {
    const a = r() * 6.283,
      l = Math.sqrt(r()) * 191;
    const x = 256 + l * Math.sin(a),
      y = 256 + l * Math.cos(a),
      rad = 18 + r() * 52;
    const light = (0.85 - y / 780) * 0.7 + r() * 0.26;
    for (let k = 0; k < 380; k++) {
      const angle = r() * 6.283,
        d = Math.sqrt(r()) * rad;
      const h = light * (0.6 + r() * 0.8 - ((d * Math.cos(angle)) / rad) * 0.3);
      ctx.fillStyle = 'rgb(' + Math.round(149 * h) + ',' + Math.round(181 * h) + ',' + Math.round(71 * h) + ')';
      ctx.beginPath();
      ctx.ellipse(
        x + Math.sin(angle) * d,
        y + d * Math.cos(angle),
        2 + r() * 5,
        1 + r() * 2,
        r() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

export function landscape(scene: T.Scene, actors: Actors, site: SiteScene) {
  const { ground: g, track } = actors;
  const r = randomStream(),
    dummy = new T.Object3D();
  const grove = new T.Group(),
    bed = new T.Group();
  const { buildings, lines } = streets(g, actors.equipment.placements);
  scene.add(grove, bed, buildings, lines);
  const paved = [...g.data.roadway.pavement, ...g.data.roadway.concrete];
  const trees = g.data.trees.filter(({ x, y }) => !paved.some(([ring]) => insideRing(ring, x, y)));
  const leaves = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshStandardMaterial({ map: spray(), alphaTest: 0.38, side: T.DoubleSide, roughness: 1 }),
    trees.length * 25,
  );
  const bark = new T.InstancedMesh(
    new T.CylinderGeometry(0.32, 1, 1, 7),
    new T.MeshStandardMaterial({ color: 0x57473a }),
    trees.length,
  );
  let j = 0;
  trees.forEach(({ x, y, height: h, radius }, i) => {
    const z = g.y(x, y);
    const wide = radius * 1.05;
    dummy.position.set(x, z + h * 0.32, -y);
    dummy.scale.set(h * 0.014, h * 0.69, h * 0.014);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    bark.setMatrixAt(i, dummy.matrix);
    const tint = new T.Color().setHSL(0.18 + r() * 0.065, 0.19 + r() * 0.21, 0.39 + r() * 0.24);
    const n = Math.hypot(x, y) < 145 ? 21 : 5;
    for (let k = 0; k < n; k++) {
      const a = k * 2.4,
        f = k / n,
        rr = wide * Math.sin(f * Math.PI) * 0.67;
      dummy.position.set(x + Math.cos(a) * rr, z + h * (0.83 - 0.46 * f), -y + Math.sin(a) * rr);
      dummy.scale.set(wide * (n === 5 ? 2.24 : 1.38), h * (n === 5 ? 0.64 : 0.4), 1);
      dummy.rotation.set(r() * 1.45 - 0.72, a, r() * 0.74 - 0.37, 'YXZ');
      dummy.updateMatrix();
      leaves.setMatrixAt(j, dummy.matrix);
      leaves.setColorAt(j++, tint);
    }
  });
  leaves.count = j;
  leaves.castShadow = bark.castShadow = true;
  leaves.receiveShadow = true;
  grove.add(bark, leaves);

  // Follow the survey at sub-metre intervals, including each edge of the bed.
  const gravel = tile('gravel_stones');
  gravel.colorSpace = T.SRGBColorSpace;
  const ballast = new T.MeshStandardMaterial({ map: gravel, roughness: 0.94, color: 0xb0a39b });
  const rubber = new T.MeshStandardMaterial({ color: 0x353437, roughness: 0.78 });
  const concrete = new T.TextureLoader().load('/view4/asphalt_04.jpg');
  concrete.wrapS = concrete.wrapT = T.RepeatWrapping;
  concrete.colorSpace = T.SRGBColorSpace;
  const panel = new T.MeshStandardMaterial({ map: concrete, color: 0xb7aba2, roughness: 0.92 });
  function ribbon(left: number, right: number, road: boolean, mat: T.Material) {
    const positions: number[] = [],
      uv: number[] = [],
      indices: number[] = [];
    for (let i = 0; i < Math.floor(track.length * 4); i++) {
      const s = i * 0.25;
      const a = track.at(s);
      if (g.inPavement(a.x, a.y) !== road) continue;

      const base = positions.length / 3;
      for (const d of [s, s + (road && i % 8 === 0 && mat === panel ? 0.238 : 0.25)]) {
        const p = track.at(d);
        for (const w of [left, right]) {
          const x = p.x - w * p.ty,
            y = p.y + w * p.tx;
          const lift = road ? (mat === rubber ? 0.028 : 0.033) : 0.042;
          positions.push(x, g.y(x, y, lift), -y);
          uv.push(d * 0.48, w * 0.48);
        }
      }
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    const geom = new T.BufferGeometry();
    geom.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    const mesh = new T.Mesh(geom, mat);
    mesh.receiveShadow = true;
    bed.add(mesh);
  }
  for (let i = -8; i < 8; i++) ribbon(i * 0.265, (i + 1) * 0.265, false, ballast);
  fasteners(site, bed);
  verge(g, track, r, grove);
  ribbon(-1.47, 1.47, true, rubber);
  for (const [a, b] of [
    [-1.45, -0.84],
    [-0.59, 0.59],
    [0.84, 1.45],
  ])
    ribbon(a, b, true, panel);
  return (visible: boolean) => {
    buildings.visible = site.layers.buildings.visible;
    lines.visible = visible;
    grove.visible = site.layers.vegetation.visible;
    bed.visible = site.layers.rail.visible;
  };
}
