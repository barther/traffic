// Builds the 3D scene of the reconstructed site from its data (data.ts): the lidar ground surface with the public
// orthoimage on it, the roadway surface painted from the vector roadway geometry and laid on the same ground, the
// railroad track, buildings and vegetation. Everything is placed in the site frame at true scale: X east, Y up
// (metres NAVD88 less the scene's base height), Z south.
//
// Nothing here is simulation: this module draws the place. It has no engine imports.
import * as THREE from 'three';
import type { SiteData, Polygon, Polyline } from './data.ts';
import { gradientAt, heightAt, type TerrainGrid } from './terrain.ts';

/** Scene Y of a site height: the scene is lowered so that the crossing is near Y = 0 (keeps depth precision). */
export interface SiteScene {
  scene: THREE.Scene;
  /** The haze of the perspective views; the overhead view is drawn without it. */
  fog: THREE.Fog;
  /** Site height (m NAVD88) that scene Y = 0 stands for. */
  baseZ: number;
  /** Scene position of a site point at a height above ground. */
  place(x: number, y: number, above?: number): THREE.Vector3;
  sun: THREE.DirectionalLight;
  /** Layers that can be shown or hidden. */
  layers: Record<SiteLayer, THREE.Object3D>;
  stats: Record<string, number>;
}

export type SiteLayer = 'ortho' | 'roadway' | 'rail' | 'buildings' | 'vegetation';

const SKY = 0xc8d3dc;

function srgb(hex: number | string): THREE.Color {
  return new THREE.Color(hex).convertSRGBToLinear();
}

/** A terrain-following sheet over part of the terrain grid, with UVs spanning [x0, x1] x [y0, y1]. */
function groundSheet(
  t: TerrainGrid,
  baseZ: number,
  box: { x0: number; y0: number; x1: number; y1: number },
  step: number,
  lift: number,
): THREE.BufferGeometry {
  const nx = Math.round((box.x1 - box.x0) / step) + 1;
  const ny = Math.round((box.y1 - box.y0) / step) + 1;
  const pos = new Float32Array(nx * ny * 3);
  const nor = new Float32Array(nx * ny * 3);
  const uv = new Float32Array(nx * ny * 2);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = box.x0 + i * step;
      const y = box.y0 + j * step;
      const k = j * nx + i;
      pos[k * 3] = x;
      pos[k * 3 + 1] = heightAt(t, x, y) - baseZ + lift;
      pos[k * 3 + 2] = -y;
      const [gx, gy] = gradientAt(t, x, y);
      const len = Math.hypot(gx, gy, 1);
      nor[k * 3] = -gx / len;
      nor[k * 3 + 1] = 1 / len;
      nor[k * 3 + 2] = gy / len;
      uv[k * 2] = i / (nx - 1);
      uv[k * 2 + 1] = j / (ny - 1);
    }
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let q = 0;
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      // Counter-clockwise seen from above (+Y), with Z running south.
      idx[q++] = a;
      idx[q++] = b;
      idx[q++] = d;
      idx[q++] = a;
      idx[q++] = d;
      idx[q++] = c;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Deterministic noise in [0, 1) from two integers (for pavement variation; no Math.random, so builds repeat). */
function hash(i: number, j: number): number {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Paints one tile of the roadway layer: asphalt inside the roadway polygons, with wear and patching, then the
 * markings. Everything outside the polygons is left transparent, so the orthoimage shows there.
 */
function paintRoadway(
  data: SiteData,
  box: { x0: number; y0: number; x1: number; y1: number },
  pxPerM: number,
): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.round((box.x1 - box.x0) * pxPerM);
  cv.height = Math.round((box.y1 - box.y0) * pxPerM);
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  // Site metres to canvas pixels: x east to the right, y north up.
  ctx.setTransform(pxPerM, 0, 0, -pxPerM, -box.x0 * pxPerM, box.y1 * pxPerM);
  const trace = (ring: Polyline, close: boolean): void => {
    ring.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    if (close) ctx.closePath();
  };
  const fillAll = (polys: Polygon[], style: string): void => {
    ctx.beginPath();
    for (const poly of polys) for (const ring of poly) trace(ring, true);
    ctx.fillStyle = style;
    ctx.fill('evenodd');
  };
  const R = data.roadway;
  fillAll(R.shoulders, '#8f8c85');
  fillAll(R.pavement, '#6a6b6c');
  fillAll(R.concrete, '#a9a59b');
  // Wear: lighter wheel paths and darker centres are not drawn (they would be invented); only a fine mottling and
  // sparse patches, clipped to the pavement.
  ctx.save();
  ctx.beginPath();
  for (const poly of R.pavement) for (const ring of poly) trace(ring, true);
  ctx.clip('evenodd');
  const cell = 0.5;
  for (let y = box.y0; y < box.y1; y += cell)
    for (let x = box.x0; x < box.x1; x += cell) {
      const n = hash(Math.round(x / cell), Math.round(y / cell));
      ctx.fillStyle = n > 0.5 ? `rgba(255,255,255,${(n - 0.5) * 0.045})` : `rgba(0,0,0,${(0.5 - n) * 0.06})`;
      ctx.fillRect(x, y, cell, cell);
    }
  ctx.restore();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  for (const m of R.markings) {
    ctx.beginPath();
    trace(m.line, false);
    ctx.strokeStyle = m.color === 'yellow' ? '#c9a227' : '#e8e6df';
    ctx.lineWidth = m.width;
    ctx.setLineDash(m.dash ?? []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  fillAll(
    R.stopBars.map((b) => [b.ring]),
    '#e8e6df',
  );
  // Pavement symbols, drawn in their own frame: +y along the direction of travel, x to the driver's right.
  for (const sym of R.symbols) {
    ctx.save();
    ctx.translate(sym.xy[0], sym.xy[1]);
    ctx.rotate((-sym.headingDegrees * Math.PI) / 180);
    ctx.fillStyle = '#e8e6df';
    ctx.strokeStyle = '#e8e6df';
    ctx.lineWidth = 0.18;
    ctx.lineCap = 'butt';
    const shaft = (): void => ctx.fillRect(-0.09, -1.5, 0.18, 2.2);
    const head = (x: number, y: number, ang: number): void => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0.9);
      ctx.lineTo(-0.42, 0);
      ctx.lineTo(0.42, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    const turn = (side: number): void => {
      // A shaft that bends to one side: side -1 is the driver's left.
      ctx.beginPath();
      ctx.moveTo(0, -1.5);
      ctx.lineTo(0, 0.1);
      ctx.quadraticCurveTo(0, 0.7, side * 0.6, 0.7);
      ctx.stroke();
      head(side * 0.6, 0.7, side < 0 ? Math.PI / 2 : -Math.PI / 2);
    };
    if (sym.type === 'rxr') {
      // The railroad crossing symbol: an X the length of a car with an R either side of it, elongated along the
      // lane so that it reads from a driver's eye, and a transverse line before and after.
      ctx.lineWidth = 0.4;
      ctx.beginPath();
      ctx.moveTo(-1.2, -3.05);
      ctx.lineTo(1.2, 3.05);
      ctx.moveTo(1.2, -3.05);
      ctx.lineTo(-1.2, 3.05);
      ctx.stroke();
      ctx.lineWidth = 0.16;
      ctx.lineJoin = 'round';
      for (const x0 of [-1.22, 0.74]) {
        // An R 0.48 m wide and 1.8 m long: stem, bowl, leg. +y is away from the driver, the top of the letter.
        ctx.beginPath();
        ctx.moveTo(x0, -0.9);
        ctx.lineTo(x0, 0.9);
        ctx.lineTo(x0 + 0.34, 0.9);
        ctx.quadraticCurveTo(x0 + 0.5, 0.9, x0 + 0.5, 0.5);
        ctx.quadraticCurveTo(x0 + 0.5, 0.1, x0 + 0.34, 0.1);
        ctx.lineTo(x0, 0.1);
        ctx.moveTo(x0 + 0.26, 0.1);
        ctx.lineTo(x0 + 0.5, -0.9);
        ctx.stroke();
      }
      ctx.fillRect(-1.3, -4.6, 2.6, 0.6);
      ctx.fillRect(-1.3, 4.0, 2.6, 0.6);
    } else if (sym.type.startsWith('arrow')) {
      if (sym.type.includes('through')) {
        shaft();
        head(0, 0.7, 0);
      }
      if (sym.type.includes('left')) turn(-1);
      if (sym.type.includes('right')) turn(1);
    }
    ctx.restore();
  }
  return cv;
}

function roadwayLayer(data: SiteData, baseZ: number, maxAnisotropy: number): THREE.Group {
  const group = new THREE.Group();
  const R = data.roadway;
  const TILE = 160;
  // Bounds of everything paved, so that tiles with no roadway in them are not made at all.
  const boxes = [...R.pavement, ...R.shoulders, ...R.concrete].map((poly) => {
    const xs = poly[0].map((p) => p[0]);
    const ys = poly[0].map((p) => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  for (let y0 = R.extent.y0; y0 < R.extent.y1; y0 += TILE)
    for (let x0 = R.extent.x0; x0 < R.extent.x1; x0 += TILE) {
      const box = { x0, y0, x1: Math.min(x0 + TILE, R.extent.x1), y1: Math.min(y0 + TILE, R.extent.y1) };
      if (!boxes.some((b) => b.x1 > box.x0 && b.x0 < box.x1 && b.y1 > box.y0 && b.y0 < box.y1)) continue;
      // Full detail (5 cm a pixel) around the intersection, a third of it further out.
      const core = Math.max(Math.abs(box.x0), Math.abs(box.x1), Math.abs(box.y0), Math.abs(box.y1)) <= 160;
      const fine = data.terrainFine;
      const tex = new THREE.CanvasTexture(paintRoadway(data, box, core ? 20 : 7));
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = maxAnisotropy;
      const mesh = new THREE.Mesh(
        groundSheet(core && fine ? fine : data.terrain, baseZ, box, core ? 0.5 : 1, 0.02),
        new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.93, metalness: 0, alphaTest: 0.02 }),
      );
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      group.add(mesh);
    }
  return group;
}

/** Whether a point is inside a ring (even-odd rule). */
function insideRing(ring: Polyline, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** The two rails and the ties of a track, along its centreline, standing on the terrain. */
function trackLayer(data: SiteData, t: TerrainGrid, baseZ: number): THREE.Group {
  const group = new THREE.Group();
  const GAUGE = 1.435;
  const railMat = new THREE.MeshStandardMaterial({ color: srgb('#6b6660'), roughness: 0.45, metalness: 0.7 });
  const tieMat = new THREE.MeshStandardMaterial({ color: srgb('#4a4037'), roughness: 1 });
  const paved = [...data.roadway.spec.junctions.map((j) => j.ring), ...data.roadway.spec.surfaces.map((x) => x.ring)];
  for (const track of data.tracks) {
    const line = track.centreline;
    // Resample every 2 m with heights and tangents.
    const pts: { x: number; y: number; z: number; tx: number; ty: number }[] = [];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(len / 2));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const x = a[0] + ((b[0] - a[0]) * k) / n;
        const y = a[1] + ((b[1] - a[1]) * k) / n;
        pts.push({ x, y, z: heightAt(t, x, y), tx: (b[0] - a[0]) / len, ty: (b[1] - a[1]) / len });
      }
    }
    for (const side of [-1, 1]) {
      const pos: number[] = [];
      const idx: number[] = [];
      const W = 0.07;
      const H = 0.17;
      pts.forEach((p, i) => {
        // Left of travel is (-ty, tx).
        const cx = p.x + (-p.ty * side * GAUGE) / 2;
        const cy = p.y + (p.tx * side * GAUGE) / 2;
        const base = p.z - baseZ + 0.02;
        for (const [o, h] of [
          [-W / 2, 0],
          [W / 2, 0],
          [W / 2, H],
          [-W / 2, H],
        ])
          pos.push(cx + -p.ty * o, base + h, -(cy + p.tx * o));
        if (i) {
          const a = (i - 1) * 4;
          const b = i * 4;
          for (let s = 0; s < 4; s++) {
            const s2 = (s + 1) % 4;
            idx.push(a + s, b + s, b + s2, a + s, b + s2, a + s2);
          }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, railMat);
      m.castShadow = true;
      group.add(m);
    }
    // Ties every 0.5 m, as one instanced mesh.
    const total = pts.length;
    const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.12, 0.22), tieMat, (total - 1) * 4);
    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    const UP = new THREE.Vector3(0, 1, 0);
    let n = 0;
    for (let i = 1; i < total; i++)
      for (let k = 0; k < 4; k++) {
        const a = pts[i - 1];
        const b = pts[i];
        const f = k / 4;
        const x = a.x + (b.x - a.x) * f;
        const y = a.y + (b.y - a.y) * f;
        // Where the road crosses, the ties are under the crossing surface.
        if (paved.some((ring) => insideRing(ring, x, y))) continue;
        // The tie's long axis (local X) lies across the track.
        // Rotating about Y by q takes local X to (cos q, 0, -sin q); across the track is (-ty, tx) in the site
        // frame, which is (-ty, 0, -tx) in the scene.
        Q.setFromAxisAngle(UP, Math.atan2(a.tx, -a.ty));
        M.compose(new THREE.Vector3(x, heightAt(t, x, y) - baseZ + 0.0, -y), Q, new THREE.Vector3(1, 1, 1));
        ties.setMatrixAt(n++, M);
      }
    ties.count = n;
    ties.receiveShadow = true;
    group.add(ties);
  }
  return group;
}

/** Buildings as extruded footprints with flat roofs at their lidar heights. */
function buildingLayer(
  data: SiteData,
  baseZ: number,
  roofColor: (x: number, y: number) => THREE.Color | null,
): THREE.Group {
  const group = new THREE.Group();
  for (const b of data.buildings) {
    const ring = b.footprint;
    if (ring.length < 3) continue;
    const shape = new THREE.Shape(ring.map((p) => new THREE.Vector2(p[0], p[1])));
    const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(2.4, b.height), bevelEnabled: false });
    // Extruded along +Z in shape space (x, y, z): turn it to scene axes (x, z up, -y).
    g.rotateX(-Math.PI / 2);
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const roof = roofColor(cx, cy) ?? srgb('#8f8d88');
    const wall = roof.clone().lerp(srgb('#b8b2a6'), 0.65);
    const mesh = new THREE.Mesh(g, [
      new THREE.MeshStandardMaterial({ color: roof, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: wall, roughness: 0.95 }),
    ]);
    mesh.position.y = b.groundZ - baseZ;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Trees as irregular rounded crowns on trunks, instanced; sizes from the lidar canopy. */
function vegetationLayer(
  data: SiteData,
  t: TerrainGrid,
  baseZ: number,
  leafColor: (x: number, y: number) => THREE.Color | null,
): THREE.Group {
  const group = new THREE.Group();
  const trees = data.trees;
  if (!trees.length) return group;
  // A crown is a smooth, slightly irregular ellipsoid; a tree is two or three of them overlapping, so that a canopy
  // reads as foliage and not as a ball on a stick.
  const crownGeo = new THREE.SphereGeometry(1, 10, 7);
  const p = crownGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const s = 0.88 + 0.24 * hash(Math.round(p.getX(i) * 9 + 11), Math.round(p.getY(i) * 13 + p.getZ(i) * 5));
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  crownGeo.computeVertexNormals();
  const LOBES = 3;
  const crowns = new THREE.InstancedMesh(
    crownGeo,
    new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }),
    trees.length * LOBES,
  );
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.5, 0.7, 1, 7),
    new THREE.MeshStandardMaterial({ color: srgb('#4b4034'), roughness: 1 }),
    trees.length,
  );
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  trees.forEach((tr, i) => {
    const ground = heightAt(t, tr.x, tr.y) - baseZ;
    const r = Math.max(1.5, tr.radius);
    // Foliage from about a third of the height (lower for a wide crown) to the top.
    const clear = Math.min(tr.height * 0.42, Math.max(1.2, tr.height - 2.2 * r));
    const crownH = tr.height - clear;
    const base = (leafColor(tr.x, tr.y) ?? srgb('#55613f')).lerp(srgb('#4f5a3c'), 0.55);
    for (let k = 0; k < LOBES; k++) {
      const a = hash(i, 11 + k) * Math.PI * 2;
      const off = k === 0 ? 0 : r * 0.38;
      const scale = k === 0 ? 1 : 0.72 + 0.16 * hash(i, 23 + k);
      const cy = ground + clear + crownH * (k === 0 ? 0.52 : 0.38 + 0.2 * hash(i, 31 + k));
      Q.setFromAxisAngle(UP, a);
      M.compose(
        new THREE.Vector3(tr.x + Math.cos(a) * off, cy, -(tr.y + Math.sin(a) * off)),
        Q,
        new THREE.Vector3(r * scale, (crownH / 2) * scale, r * scale),
      );
      crowns.setMatrixAt(i * LOBES + k, M);
      crowns.setColorAt(i * LOBES + k, base.clone().multiplyScalar(0.8 + 0.3 * hash(i, 3 + k)));
    }
    const trunkH = clear + crownH * 0.35;
    const tw = Math.min(0.55, 0.12 + tr.height * 0.016);
    Q.setFromAxisAngle(UP, 0);
    M.compose(new THREE.Vector3(tr.x, ground + trunkH / 2, -tr.y), Q, new THREE.Vector3(tw, trunkH, tw));
    trunks.setMatrixAt(i, M);
  });
  crowns.castShadow = true;
  crowns.receiveShadow = true;
  trunks.castShadow = true;
  group.add(crowns, trunks);
  return group;
}

export function buildSiteScene(data: SiteData, renderer: THREE.WebGLRenderer): SiteScene {
  const t = data.terrain;
  const baseZ = Math.round(heightAt(t, 0, 0));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY).convertSRGBToLinear();
  const fog = new THREE.Fog(new THREE.Color(SKY).convertSRGBToLinear().getHex(), 500, 2600);
  scene.fog = fog;
  const hemi = new THREE.HemisphereLight(srgb('#dfe8f0'), srgb('#6f6a5f'), 0.5);
  const sun = new THREE.DirectionalLight(srgb('#fff4e2'), 0.95);
  // Early afternoon: sun in the south-west, 52 degrees up.
  sun.position.set(-220, 380, 190);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -230;
  sc.right = 230;
  sc.top = 230;
  sc.bottom = -230;
  sc.near = 50;
  sc.far = 1100;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.4;
  scene.add(hemi, sun, sun.target);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const ex = data.orthoExtent;
  const orthoTex = new THREE.Texture(data.ortho);
  orthoTex.encoding = THREE.sRGBEncoding;
  orthoTex.anisotropy = maxAniso;
  orthoTex.needsUpdate = true;
  const groundBox = {
    x0: Math.max(ex.x0, t.x0),
    y0: Math.max(ex.y0, t.y0),
    x1: Math.min(ex.x1, t.x0 + (t.nx - 1) * t.cell),
    y1: Math.min(ex.y1, t.y0 + (t.ny - 1) * t.cell),
  };
  const ground = new THREE.Mesh(
    groundSheet(t, baseZ, groundBox, Math.max(1, t.cell), 0),
    new THREE.MeshStandardMaterial({ map: orthoTex, roughness: 1, metalness: 0 }),
  );
  ground.receiveShadow = true;
  // The orthoimage's own UVs: the sheet spans groundBox, the image spans its extent.
  const uv = ground.geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const x = groundBox.x0 + uv.getX(i) * (groundBox.x1 - groundBox.x0);
    const y = groundBox.y0 + uv.getY(i) * (groundBox.y1 - groundBox.y0);
    uv.setXY(i, (x - ex.x0) / (ex.x1 - ex.x0), (y - ex.y0) / (ex.y1 - ex.y0));
  }
  // A plain apron beyond the data, so the horizon is not the edge of a tile.
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(9000, 9000),
    new THREE.MeshStandardMaterial({ color: srgb('#6f7458'), roughness: 1 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -6;
  scene.add(apron);

  // Colours sampled from the orthoimage, for roofs and crowns.
  const sampler = document.createElement('canvas');
  sampler.width = data.ortho.width;
  sampler.height = data.ortho.height;
  const sctx = sampler.getContext('2d');
  let pixels: ImageData | null = null;
  if (sctx) {
    sctx.drawImage(data.ortho, 0, 0);
    pixels = sctx.getImageData(0, 0, sampler.width, sampler.height);
  }
  const sample = (x: number, y: number, r: number): THREE.Color | null => {
    if (!pixels) return null;
    let R = 0;
    let G = 0;
    let B = 0;
    let n = 0;
    for (let dy = -r; dy <= r; dy += r || 1)
      for (let dx = -r; dx <= r; dx += r || 1) {
        const px = Math.round(((x + dx - ex.x0) / (ex.x1 - ex.x0)) * (pixels.width - 1));
        const py = Math.round((1 - (y + dy - ex.y0) / (ex.y1 - ex.y0)) * (pixels.height - 1));
        if (px < 0 || py < 0 || px >= pixels.width || py >= pixels.height) continue;
        const k = (py * pixels.width + px) * 4;
        R += pixels.data[k];
        G += pixels.data[k + 1];
        B += pixels.data[k + 2];
        n++;
      }
    return n ? new THREE.Color(R / n / 255, G / n / 255, B / n / 255).convertSRGBToLinear() : null;
  };

  const layers: Record<SiteLayer, THREE.Object3D> = {
    ortho: ground,
    roadway: roadwayLayer(data, baseZ, maxAniso),
    rail: trackLayer(data, data.terrainFine ?? t, baseZ),
    buildings: buildingLayer(data, baseZ, (x, y) => sample(x, y, 2)),
    vegetation: vegetationLayer(data, t, baseZ, (x, y) => sample(x, y, 1)),
  };
  for (const l of Object.values(layers)) scene.add(l);
  return {
    scene,
    fog,
    baseZ,
    place: (x, y, above = 0) => new THREE.Vector3(x, heightAt(t, x, y) - baseZ + above, -y),
    sun,
    layers,
    stats: {
      terrainCells: t.nx * t.ny,
      buildings: data.buildings.length,
      trees: data.trees.length,
      tracks: data.tracks.length,
      lanes: data.roadway.lanes.length,
      markings: data.roadway.markings.length,
      stopBars: data.roadway.stopBars.length,
      symbols: data.roadway.symbols.length,
    },
  };
}
