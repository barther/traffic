// Builds the 3D scene once (legacy initGL): renderer, lights, ground sheet and texture canvas, roads and track running
// off to the horizon, buildings, trees, detection-zone overlays, signal hardware, crossing gates, vehicle factory, the
// test-vehicle ring, the blocked-exit queue and the HTML labels. Objects, materials and textures are created in the
// legacy order. Per-frame work lives in render.ts.
//
// LEGACY QUIRK, preserved: everything positioned here with placeStraight() is unskewed, because the legacy warp()
// was still the identity while the scene was being built (see geometry/coordinates.ts).
import * as THREE from 'three';
import { SK } from '../../geometry/coordinates.ts';
import type { SimConstants, Train } from '../../simulation/types.ts';
import { createBaseMaterials, createKit, lin, makeNoise, mat, radial, type Materials } from './materials.ts';
import { buildGates, gateArmMaterial, trainBuilder, type Gate, type TrainMesh } from './railroad.ts';
import { buildSignals, placeStraight, type FyaFace, type HeadFace, type Mast, type SignTexture } from './signals.ts';
import { vehicleBuilder, type VehicleLike, type VehicleMesh } from './vehicles.ts';

/** A detection zone drawn on the ground (and its HTML letter label). */
export interface ZoneDef {
  /** Key in S.calls. */
  k: 'a' | 'b' | 'c' | 'd' | 'e';
  x: number;
  y: number;
  w: number;
  h: number;
  /** First stage at which the detector exists. */
  min: number;
  /** An existing loop (drawn in the loop colour). */
  loop?: number;
  lx: number;
  ly: number;
  t: string;
  /** Fails with the upstream detection. */
  f?: number;
}

export const ZONES: readonly ZoneDef[] = [
  { k: 'c', x: 56.95, y: 92.5, w: 2.9, h: 8.5, min: 1, loop: 1, lx: 53.2, ly: 96.7, t: 'C' },
  { k: 'b', x: 56.95, y: 76.3, w: 2.9, h: 7, min: 3, lx: 53.2, ly: 79.8, t: 'B', f: 1 },
  { k: 'a', x: 56.95, y: 47, w: 2.9, h: 15, min: 4, lx: 53.2, ly: 54.5, t: 'A', f: 1 },
  { k: 'd', x: 65.2, y: 67, w: 14, h: 2.8, min: 4, lx: 73, ly: 75.4, t: 'D' },
  { k: 'e', x: 65.2, y: 63.8, w: 14, h: 2.8, min: 4, lx: 73, ly: 61.2, t: 'E' },
];

export interface ZoneOverlay {
  z: ZoneDef;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  mat: THREE.MeshBasicMaterial;
  el: HTMLElement;
}

/** HTML labels laid over the 3D view. */
export interface Labels {
  sw: HTMLElement;
  ss: HTMLElement;
  tp: HTMLElement;
  rr: HTMLElement;
  us: HTMLElement;
  cz: HTMLElement;
  stop: HTMLElement;
  blk: HTMLElement;
  tv: HTMLElement;
}

/** Everything the frame renderer needs from the built scene. */
export interface SceneParts {
  R: THREE.WebGLRenderer;
  scene: THREE.Scene;
  fog: THREE.Fog;
  cam: THREE.PerspectiveCamera;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  lamps: THREE.PointLight[];
  m: Materials;
  big: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
  /** Canvas the ground texture is painted on (by paintStatic, overhead.ts). */
  gcv: HTMLCanvasElement;
  gctx: CanvasRenderingContext2D;
  gtex: THREE.CanvasTexture;
  noise: HTMLCanvasElement;
  templeExt: THREE.Mesh;
  /** Heading of the Temple Street extension. */
  aT: number;
  crown: THREE.InstancedMesh;
  zones: ZoneOverlay[];
  heads: HeadFace[];
  fyas: FyaFace[];
  signs: SignTexture[];
  masts: Mast[];
  stopSign: THREE.Group;
  gates: Gate[];
  vehG: THREE.Group;
  mkVehicle: (v: VehicleLike, paint?: THREE.Material) => VehicleMesh;
  mkTrain: (tr: Train) => TrainMesh;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  queue: THREE.Group;
  labels: Labels;
  COL: THREE.Color[];
  OFF: THREE.Color;
}

export interface SceneHost {
  /** The map box (#mapbox) the WebGL canvas is inserted into. */
  box: HTMLElement;
  /** The 2D map canvas (#map), hidden while the 3D view runs. */
  mapCanvas: HTMLCanvasElement;
  /** Camera-view buttons (#views) and caption (#cap), shown while the 3D view runs. */
  views: HTMLElement;
  cap: HTMLElement;
  /** Container of the HTML labels (#labels). */
  labelLayer: HTMLElement;
  /** The page engine's constants (train consist). */
  K: SimConstants;
}

/** Builds the scene; null when WebGL is not available (the page then shows the flat map). May throw. */
export function buildScene(host: SceneHost): SceneParts | null {
  let R: THREE.WebGLRenderer;
  try {
    R = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  if (!R.getContext()) return null;
  R.outputEncoding = THREE.sRGBEncoding;
  R.toneMapping = THREE.ACESFilmicToneMapping;
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFSoftShadowMap;
  const el = R.domElement;
  el.id = 'gl';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', host.mapCanvas.getAttribute('aria-label') || '');
  host.box.insertBefore(el, host.mapCanvas);
  host.mapCanvas.hidden = true;
  host.views.hidden = false;
  host.cap.hidden = false;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 16 / 9, 2, 2400);
  const fog = new THREE.Fog(0xffffff, 260, 900);
  scene.fog = fog;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.position.set(-70, 170, 110);
  sun.target.position.set(15, 0, -8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -130;
  sc.right = 130;
  sc.top = 130;
  sc.bottom = -130;
  sc.near = 10;
  sc.far = 520;
  sun.shadow.bias = -0.0005;
  sun.shadow.radius = 3;
  scene.add(hemi, sun, sun.target);
  const lamps = [
    [50, 99],
    [71, 122],
    [68, 61],
    [51, 81],
    [30, 119],
    [100, 97],
  ].map((p) => {
    const l = new THREE.PointLight(0xffd7a0, 0, 70, 1.2);
    l.position.set(p[0] - 60, 10, p[1] - 100);
    scene.add(l);
    return l;
  });
  const kit = createKit();
  const { UNIT, box } = kit;
  const at = placeStraight;
  const base = createBaseMaterials();
  // textures
  const glowTex = radial(0.5, 64, 64);
  const poolTex = radial(0.12, 128, 64);
  const blobTex = radial(0.5, 64, 64, true);
  const pool = new THREE.MeshBasicMaterial({
    map: poolTex,
    color: lin('#ffe9b8'),
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const blob = new THREE.MeshBasicMaterial({
    map: blobTex,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    toneMapped: false,
  });
  const noise = makeNoise();
  // ground: one painted sheet covering the intersection and its approaches
  const big = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), mat('#888888'));
  big.rotation.x = -Math.PI / 2;
  big.position.y = -0.08;
  big.receiveShadow = true;
  scene.add(big);
  const gcv = document.createElement('canvas');
  gcv.width = 2260;
  gcv.height = 1920;
  const gtex = new THREE.CanvasTexture(gcv);
  gtex.encoding = THREE.sRGBEncoding;
  gtex.anisotropy = R.capabilities.getMaxAnisotropy();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(282.5, 240), new THREE.MeshLambertMaterial({ map: gtex }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(21.25, 0, 0);
  ground.receiveShadow = true;
  scene.add(ground);
  const road = mat('#444444');
  const ballast = mat('#999999');
  const rail = mat('#666666');
  function ext(
    x: number,
    y: number,
    ang: number,
    len: number,
    w: number,
    mt: THREE.Material,
    h?: number,
    hgt?: number,
  ): THREE.Mesh {
    const s = new THREE.Mesh(UNIT, mt);
    s.scale.set(len, hgt || 0.04, w);
    s.position.set(x + (Math.cos(ang) * len) / 2 - 60, (h || 0) - 0.03, y + (Math.sin(ang) * len) / 2 - 100);
    s.rotation.y = -ang;
    s.receiveShadow = true;
    scene.add(s);
    return s;
  }
  const aT = Math.atan2(-SK.t, 1);
  const aE = Math.atan2(-SK.e, 1);
  const aW = Math.atan2(-SK.w, -1);
  const aS = Math.atan2(1, SK.s);
  ext(60, -20, -Math.PI / 2, 900, 6.5, road);
  ext(-60, 109.65, Math.PI, 900, 14.1, road);
  ext(222.5, 111.45 - SK.e * 155.6, aE, 900, 14.3, road);
  ext(61.8 + SK.s * 101.4, 220, aS, 900, 10.15, road);
  const templeExt = ext(222.5, 70 - SK.t * 159.25, aT, 900, 6.4, road);
  ext(222.5, 88.1, 0, 900, 5.6, ballast);
  ext(-60, 88.1 - SK.w * 116.75, aW, 900, 5.6, ballast);
  [87.38, 88.82].forEach((y) => {
    ext(56.75, y, 0, 1100, 0.07, rail, 0.13, 0.17);
    ext(56.75, y, aW, 1100, 0.07, rail, 0.13, 0.17);
  });
  // buildings (approximate footprints from the capture) and vegetation
  const bld = mat('#cccccc');
  const roof = mat('#999999');
  [
    [82, 135, 21, 4.6, 21],
    [40.3, 131, 13, 4.4, 24],
    [10.5, 130, 38, 4.2, 12],
    [98, 36, 30, 5, 16],
  ].forEach((b) => {
    const g = box(b[2], b[3], b[4], bld, b[0] - 60, b[3] / 2, b[1] - 100);
    g.receiveShadow = true;
    scene.add(g);
    scene.add(box(b[2] - 0.8, 0.25, b[4] - 0.8, roof, b[0] - 60, b[3] + 0.1, b[1] - 100, true));
  });
  let seed = 7;
  function rnd(): number {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const pts: number[][] = [];
  let tries = 0;
  while (pts.length < 120 && tries < 4000) {
    tries++;
    const q = rnd();
    let X: number;
    let Y: number;
    if (q < 0.4) {
      X = -150 + rnd() * 198;
      Y = -120 + rnd() * 196;
      if (Y > 78 + SK.w * (X - 56.75) - 3) continue;
    } else if (q < 0.6) {
      X = 76 + rnd() * 240;
      Y = 73.2 - SK.t * (X - 63.25) + 3 + rnd() * 5;
    } else if (q < 0.8) {
      X = -150 + rnd() * 170;
      Y = 150 + rnd() * 110;
    } else {
      X = 118 + rnd() * 200;
      Y = 128 + rnd() * 130;
    }
    pts.push([X - 60, Y - 100, 0.8 + rnd() * 0.8, Math.floor(rnd() * 3), rnd()]);
  }
  const tree = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), tree, pts.length);
  const M4 = new THREE.Matrix4();
  pts.forEach((p, i) => {
    M4.makeScale(2.6 * p[2] * (0.85 + p[4] * 0.4), 2.3 * p[2], 2.6 * p[2] * (1.15 - p[4] * 0.3));
    M4.setPosition(p[0], 2.0 * p[2], p[1]);
    crown.setMatrixAt(i, M4);
  });
  crown.castShadow = true;
  scene.add(crown);
  // detection zones (optional overlay)
  const zoneParts = ZONES.map((z) => {
    const mt = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false });
    const g = new THREE.PlaneGeometry(z.w, z.h);
    g.rotateX(-Math.PI / 2);
    const p = new THREE.Mesh(g, mt);
    at(p, z.x + z.w / 2, z.y + z.h / 2, 0.05, 0);
    scene.add(p);
    return { z: z, mesh: p, mat: mt };
  });
  // signal heads, arrow faces, sign boards, span wires, masts and the Temple stop sign
  const sig = buildSignals(scene, kit, base, glowTex);
  // crossing gates
  const arm = gateArmMaterial();
  const gates = buildGates(scene, kit, { pole: base.pole, white: base.white, arm }, sig.sph, sig.OFF);
  const m: Materials = { ...base, pool, blob, road, ballast, rail, bld, roof, tree, ...sig.materials, arm };
  const mkVehicle = vehicleBuilder(kit, m);
  const vehG = new THREE.Group();
  scene.add(vehG);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1, 40),
    new THREE.MeshBasicMaterial({
      color: lin('#19b79f'),
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  scene.add(ring);
  // the blocked-exit queue: four stopped cars past US 78
  const queue = new THREE.Group();
  [156.1, 162.9, 169.7, 176.5].forEach((y, i) => {
    const q = mkVehicle({ len: 4.6, T: { w: 2 }, type: 'car', id: i, hue: i % 3, v: 0 }, m.q);
    at(q.g, 58.4, y, 0, Math.PI / 2);
    q.pool.visible = false;
    q.tl.material = m.tlOn;
    queue.add(q.g);
  });
  scene.add(queue);
  const mkTrain = trainBuilder(scene, kit, m, sig.sph, host.K);
  // labels
  const L$ = host.labelLayer;
  function lbl(cls: string, txt: string): HTMLElement {
    const e = document.createElement('span');
    e.className = 'lbl ' + cls;
    e.textContent = txt;
    e.hidden = true;
    L$.appendChild(e);
    return e;
  }
  const labels: Labels = {
    sw: lbl('street', 'N Sweetwater Rd'),
    ss: lbl('street', 'S Sweetwater Rd'),
    tp: lbl('street', 'Temple St'),
    rr: lbl('street', 'Norfolk Southern'),
    us: lbl('street', 'US 78 / Veterans Memorial Hwy'),
    cz: lbl('note', 'Clear zone, no standing'),
    stop: lbl('', 'Stop control'),
    blk: lbl('alert', 'Exit blocked'),
    tv: lbl('note', 'Test vehicle'),
  };
  const zones: ZoneOverlay[] = zoneParts.map((z) => ({ ...z, el: lbl('zone' + (z.z.loop ? ' loop' : ''), z.z.t) }));
  const gctx = gcv.getContext('2d');
  if (!gctx) throw new Error('2D canvas unavailable');
  return {
    R,
    scene,
    fog,
    cam,
    hemi,
    sun,
    lamps,
    m,
    big,
    gcv,
    gctx,
    gtex,
    noise,
    templeExt,
    aT,
    crown,
    zones,
    heads: sig.heads,
    fyas: sig.fyas,
    signs: sig.signs,
    masts: sig.masts,
    stopSign: sig.stopSign,
    gates,
    vehG,
    mkVehicle,
    mkTrain,
    ring,
    queue,
    labels,
    COL: sig.COL,
    OFF: sig.OFF,
  };
}
