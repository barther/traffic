import { insideRing } from '../site/actors/ground.ts';
import { ballastHeight, fasteners, verge } from './detail.ts';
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
    for (let k = 0; k < 56; k++) {
      const angle = r() * 6.283,
        d = Math.sqrt(r()) * rad;
      const h = light * (0.6 + r() * 0.8 - ((d * Math.cos(angle)) / rad) * 0.3);
      ctx.fillStyle = 'rgb(' + Math.round(149 * h) + ',' + Math.round(181 * h) + ',' + Math.round(71 * h) + ')';
      ctx.beginPath();
      ctx.ellipse(
        x + Math.sin(angle) * d,
        y + d * Math.cos(angle),
        4 + r() * 9,
        2 + r() * 5,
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
  const { buildings, lines, existing, proposed } = streets(g, actors.equipment.placements);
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
  const profile = g.railProfile(track);
  const rows = Array.from({ length: Math.floor(track.length * 4) + 1 }, (_, i) => {
    const p = track.at(i / 4);
    return { p, road: g.inPavement(p.x, p.y), d: i / 4 };
  });
  function ribbon(columns: number[], road: boolean, mat: T.Material) {
    const positions: number[] = [],
      uv: number[] = [],
      indices: number[] = [];
    function row(p: (typeof rows)[number]['p'], d: number) {
      const start = positions.length / 3;
      const railY = profile.at(d) - g.baseZ;
      for (const w of columns) {
        const x = p.x - w * p.ty,
          y = p.y + w * p.tx;
        const top = road ? railY - (mat === rubber ? 0.012 : 0.007) : ballastHeight(g, w, x, y, railY);
        positions.push(x, top, -y);
        uv.push(d * 0.48, w * 0.48);
      }
      return start;
    }
    let prev = -1;
    for (let i = 0; i < rows.length - 1; i++) {
      const { p, d, road: paved } = rows[i];
      if (paved !== road) {
        prev = -1;
        continue;
      }
      const gap = mat === panel && i % 8 === 0;
      const a = prev < 0 ? row(p, d) : prev;
      const b = gap ? row(track.at(d + 0.238), d + 0.238) : row(rows[i + 1].p, rows[i + 1].d);
      for (let k = 0; k < columns.length - 1; k += mat === panel ? 2 : 1)
        indices.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
      prev = gap ? -1 : b;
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
  ribbon(
    Array.from({ length: 17 }, (_, i) => (i - 8) * 0.265),
    false,
    ballast,
  );
  fasteners(site, bed);
  verge(g, track, r, grove);
  ribbon([-1.47, 1.47], true, rubber);
  ribbon([-1.45, -0.84, -0.59, 0.59, 0.84, 1.45], true, panel);
  return (visible: boolean) => {
    buildings.visible = site.layers.buildings.visible;
    lines.visible = visible;
    proposed.visible = actors.equipment.unified;
    existing.visible = !proposed.visible;
    grove.visible = site.layers.vegetation.visible;
    bed.visible = site.layers.rail.visible;
  };
}
