import { crossingEdges } from '../site/path-a-drawing.ts';
import type { woodland as piedmont } from '../view5/piedmont.ts';
import { woodland } from './trees.ts';
import { ballastHeight, fasteners, roadsides, verge } from './detail.ts';
import { streets } from './streets.ts';
import type { Actors } from '../site/actors/actors.ts';
import type { SiteScene } from '../site/scene.ts';
import * as T from 'three4';
import { tile } from './materials.ts';

function randomStream() {
  let s = 7521;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export function landscape(
  scene: T.Scene,
  actors: Actors,
  site: SiteScene,
  finish?: (material: T.MeshStandardMaterial, layer: string) => void,
  plants?: typeof piedmont,
  streetLayer = streets,
) {
  const { ground: g, track } = actors;
  const r = randomStream();
  const grove = new T.Group(),
    bed = new T.Group();
  const { buildings, lines, existing, proposed } = streetLayer(g, actors.equipment.placements);
  scene.add(grove, bed, buildings, lines);
  const updateTrees = plants?.(actors, site, grove, randomStream()) ?? woodland(g, grove, randomStream(), finish);

  // Follow the survey at sub-metre intervals, including each edge of the bed.
  const gravel = tile('gravel_stones');
  gravel.colorSpace = T.SRGBColorSpace;
  const ballast = new T.MeshStandardMaterial({ map: gravel, roughness: 0.94, color: 0xb0a39b });
  const rubber = new T.MeshStandardMaterial({ color: 0x353437, roughness: 0.78 });
  const concrete = new T.TextureLoader().load('/view4/asphalt_04.jpg');
  concrete.wrapS = concrete.wrapT = T.RepeatWrapping;
  concrete.colorSpace = T.SRGBColorSpace;
  const panel = new T.MeshStandardMaterial({ map: concrete, color: 0xb7aba2, roughness: 0.92 });
  finish?.(ballast, 'ballast');
  finish?.(panel, 'panel');
  finish?.(rubber, 'rubber');
  const profile = g.railProfile(track);
  const rows = Array.from({ length: Math.floor(track.length * 4) + 1 }, (_, i) => {
    const p = track.at(i / 4);
    return { p, road: g.inPavement(p.x, p.y), d: i / 4 };
  });
  const widened = new T.Group();
  bed.add(widened);
  function ribbon(columns: number[], road: boolean, mat: T.Material, wide = false) {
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
      const extension =
        actors.pathA && !paved && d - track.crossing > crossingEdges[0] && d - track.crossing < crossingEdges[1];
      if (wide ? !extension : paved !== road) {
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
    (wide ? widened : bed).add(mesh);
  }
  ribbon(
    Array.from({ length: 17 }, (_, i) => (i - 8) * 0.265),
    false,
    ballast,
  );
  fasteners(site, bed);
  verge(g, track, r, grove, !plants);
  const vergeBefore = new T.Group(),
    vergeAfter = new T.Group();
  grove.add(vergeBefore, vergeAfter);
  const existingGrass = roadsides(g, track, vergeBefore, r, site.proposedLane, undefined, !plants);
  ribbon([-1.47, 1.47], true, rubber);
  ribbon([-1.45, -0.84, -0.59, 0.59, 0.84, 1.45], true, panel);
  if (actors.pathA) {
    ribbon([-1.47, 1.47], true, rubber, true);
    ribbon([-1.45, -0.84, -0.59, 0.59, 0.84, 1.45], true, panel, true);
  }
  return (visible: boolean, camera: T.Vector3) => {
    const wide = actors.pathA && actors.equipment.unified;
    if (wide && !vergeAfter.children.length)
      roadsides(g, track, vergeAfter, randomStream(), null, site.widenedAt, !plants).visible = false;
    vergeBefore.visible = !wide;
    vergeAfter.visible = wide;
    widened.visible = wide;
    updateTrees(camera);
    buildings.visible = site.layers.buildings.visible;
    lines.visible = visible;
    proposed.visible = actors.equipment.unified;
    existing.visible = !proposed.visible;
    existingGrass.visible = existing.visible;
    grove.visible = site.layers.vegetation.visible;
    bed.visible = site.layers.rail.visible;
  };
}
