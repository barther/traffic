// Materials, textures, palettes and geometry helpers of the 3D scene (legacy initGL helpers lin, mat, basic, box,
// merge, prof, boxG, wheels, radial, the noise canvas, PAL and PAINTS). Three.js is pinned to r128 (npm three@0.128.0),
// the release the legacy page loaded, so colour handling and lighting are the same; only r128 APIs are used.
import * as THREE from 'three';

/** An sRGB colour converted to linear, as the r128 renderer with sRGB output expects material colours. */
export function lin(c: string | number): THREE.Color {
  return new THREE.Color(c).convertSRGBToLinear();
}

/** Scene palette: sky, ground texture colours, lights and vegetation. */
export interface ScenePalette {
  sky: string;
  land: string;
  land2: string;
  land3: string;
  road: string;
  shoulder: string;
  lot: string;
  mark: string;
  ctr: string;
  ballast: string;
  row: string;
  tie: string;
  rail: string;
  rail3: string;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  sun: string;
  sunI: number;
  lamp: number;
  glow: number;
  expo: number;
  bld: string;
  roof: string;
  tree: string[];
  blob: number;
}

/**
 * The legacy page's two scene palettes. The page shows the daylight scene only (isDark() in the legacy page always
 * returned false; see DARK in render.ts); the night palette is kept with it, unused, exactly as it was. `lamp`, the
 * intensity of the night scene's street lamps, is read by nothing: the lamps are no longer built (scene.ts).
 */
export const PAL: { day: ScenePalette; night: ScenePalette } = {
  day: {
    sky: '#c8d1d3',
    land: '#8a9172',
    land2: '#a29d7c',
    land3: '#6f7f5e',
    road: '#55585a',
    shoulder: '#8f8b80',
    lot: '#9a9892',
    mark: '#e7e5dc',
    ctr: '#c9a63a',
    ballast: '#8d877b',
    row: '#a6a296',
    tie: '#4f463c',
    rail: '#6a7075',
    rail3: '#7b8085',
    hemiSky: '#e8eef2',
    hemiGround: '#7f8468',
    hemi: 0.56,
    sun: '#fff0da',
    sunI: 0.92,
    lamp: 0,
    glow: 0.5,
    expo: 1.0,
    bld: '#b9b3a7',
    roof: '#8d8983',
    tree: ['#5d7350', '#687c56', '#526748'],
    blob: 0.34,
  },
  night: {
    sky: '#121a22',
    land: '#28342b',
    land2: '#313a2d',
    land3: '#1f2a23',
    road: '#303437',
    shoulder: '#3c3b37',
    lot: '#393a3a',
    mark: '#c8ccc8',
    ctr: '#b9962f',
    ballast: '#45423c',
    row: '#4a4842',
    tie: '#2a2622',
    rail: '#8d969c',
    rail3: '#9aa3a9',
    hemiSky: '#6f8cae',
    hemiGround: '#141c18',
    hemi: 0.8,
    sun: '#a9c0de',
    sunI: 0.5,
    lamp: 1.5,
    glow: 1.0,
    expo: 1.15,
    bld: '#4a4f55',
    roof: '#3a3e43',
    tree: ['#24382c', '#2a4032', '#1f3227'],
    blob: 0.22,
  },
};

/** Body colours of cars and truck cabs. */
export const PAINTS = [
  '#e9eaea',
  '#e9eaea',
  '#dfe1e2',
  '#b9bdc1',
  '#b9bdc1',
  '#7d8389',
  '#6a7076',
  '#1d2023',
  '#1d2023',
  '#2e3f55',
  '#5a2a2a',
  '#a79c86',
  '#3c4a3f',
];

/** Freight car and truck box colours. */
const FREIGHT = ['#6e4633', '#485862', '#62664f', '#7f8387', '#523e3a', '#3e5348', '#7a6a4a'];

export function mat(c: string, o?: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial {
  o = o || {};
  o.color = lin(c);
  return new THREE.MeshLambertMaterial(o);
}

export function basic(c: string, o?: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
  o = o || {};
  o.color = lin(c);
  o.toneMapped = false;
  return new THREE.MeshBasicMaterial(o);
}

/** Geometry shared by every box of the scene. */
export interface Kit {
  readonly UNIT: THREE.BoxGeometry;
  /** A unit box scaled to w x h x d at (x, y, z), casting shadows unless noShadow. */
  box(
    w: number,
    h: number,
    d: number,
    mt: THREE.Material,
    x: number,
    y: number,
    z: number,
    noShadow?: boolean,
  ): THREE.Mesh;
}

export function createKit(): Kit {
  const UNIT = new THREE.BoxGeometry(1, 1, 1);
  function box(
    w: number,
    h: number,
    d: number,
    mt: THREE.Material,
    x: number,
    y: number,
    z: number,
    noShadow?: boolean,
  ): THREE.Mesh {
    const b = new THREE.Mesh(UNIT, mt);
    b.scale.set(w, h, d);
    b.position.set(x, y, z);
    if (!noShadow) b.castShadow = true;
    return b;
  }
  return { UNIT, box };
}

/**
 * Merges geometries into one non-indexed geometry with positions and normals. An input that is already non-indexed
 * is used as it is: the legacy code called toNonIndexed() on it too, which returns the same geometry in r128 and
 * only logs a warning.
 */
export function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  list.forEach((g0) => {
    const g = g0.index === null ? g0 : g0.toNonIndexed();
    const pa = g.attributes.position.array;
    const na = g.attributes.normal.array;
    for (let i = 0; i < pa.length; i++) pos.push(pa[i]);
    for (let i = 0; i < na.length; i++) nor.push(na[i]);
  });
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return o;
}

/** A side profile extruded to width w, centred on z. */
export function prof(pts: [number, number][], w: number): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  pts.forEach((p, i) => {
    if (i) sh.lineTo(p[0], p[1]);
    else sh.moveTo(p[0], p[1]);
  });
  const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  return g;
}

export function boxG(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** Four wheels of radius r on axles at xf and xr, track 2*zw. */
export function wheels(r: number, xf: number, xr: number, zw: number): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  [
    [xf, zw],
    [xf, -zw],
    [xr, zw],
    [xr, -zw],
  ].forEach((p) => {
    const g = new THREE.CylinderGeometry(r, r, 0.24, 14);
    g.rotateX(Math.PI / 2);
    g.translate(p[0], r, p[1]);
    out.push(g);
  });
  return merge(out);
}

/** A soft radial gradient texture (lamp glow, headlight pool, shadow blob). */
export function radial(inner: number, w: number, h: number, dark?: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  const rad = w * (1 - inner) * 0.98;
  g.translate(w * inner, h / 2);
  g.scale(1, (h / 2 / rad) * 0.98);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rad);
  const col = dark ? '0,0,0' : '255,255,255';
  gr.addColorStop(0, 'rgba(' + col + ',1)');
  gr.addColorStop(dark ? 0.55 : 0.35, 'rgba(' + col + ',' + (dark ? 0.75 : 0.35) + ')');
  gr.addColorStop(1, 'rgba(' + col + ',0)');
  g.fillStyle = gr;
  g.fillRect(-w, -w * 4, w * 3, w * 8);
  return new THREE.CanvasTexture(c);
}

/** The 256 x 256 grey noise canvas used for the ground grain (seeded, so it is the same on every load). */
export function makeNoise(): HTMLCanvasElement {
  const noise = document.createElement('canvas');
  noise.width = noise.height = 256;
  const g = noise.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  const im = g.createImageData(256, 256);
  let s = 3;
  for (let i = 0; i < 65536; i++) {
    s = (s * 16807) % 2147483647;
    const vv = 128 + ((s % 81) - 40);
    im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = vv;
    im.data[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return noise;
}

/** Every named material of the scene (legacy m). */
export interface Materials {
  dark: THREE.MeshLambertMaterial;
  glass: THREE.MeshLambertMaterial;
  hl: THREE.MeshBasicMaterial;
  tl: THREE.MeshBasicMaterial;
  tlOn: THREE.MeshBasicMaterial;
  bus: THREE.MeshLambertMaterial;
  busRoof: THREE.MeshLambertMaterial;
  pole: THREE.MeshLambertMaterial;
  housing: THREE.MeshLambertMaterial;
  white: THREE.MeshLambertMaterial;
  red: THREE.MeshLambertMaterial;
  track: THREE.MeshLambertMaterial;
  q: THREE.MeshLambertMaterial;
  loco: THREE.MeshLambertMaterial;
  cream: THREE.MeshLambertMaterial;
  paint: THREE.MeshLambertMaterial[];
  freight: THREE.MeshLambertMaterial[];
  blob: THREE.MeshBasicMaterial;
  road: THREE.MeshLambertMaterial;
  ballast: THREE.MeshLambertMaterial;
  rail: THREE.MeshLambertMaterial;
  bld: THREE.MeshLambertMaterial;
  roof: THREE.MeshLambertMaterial;
  tree: THREE.MeshLambertMaterial;
  wood: THREE.MeshLambertMaterial;
  wire: THREE.MeshLambertMaterial;
  plate: THREE.MeshLambertMaterial;
  border: THREE.MeshLambertMaterial;
  arm: THREE.MeshLambertMaterial;
}

/** The vehicle, signal-hardware and train materials, created first and in the legacy order. */
export type BaseMaterials = Pick<
  Materials,
  | 'dark'
  | 'glass'
  | 'hl'
  | 'tl'
  | 'tlOn'
  | 'bus'
  | 'busRoof'
  | 'pole'
  | 'housing'
  | 'white'
  | 'red'
  | 'track'
  | 'q'
  | 'loco'
  | 'cream'
  | 'paint'
  | 'freight'
>;

export function createBaseMaterials(): BaseMaterials {
  const dark = mat('#17191b');
  const glass = mat('#1b252d');
  const hl = basic('#fff3d0');
  const tl = basic('#5c1310');
  const tlOn = basic('#ff3b2f');
  const bus = mat('#d7a21c');
  const busRoof = mat('#e8dfc4');
  const pole = mat('#5b6268');
  const housing = mat('#131618');
  const white = mat('#e6e7e5');
  const red = mat('#b52f29');
  const track = mat('#0f8f7c');
  const q = mat('#70787e');
  const loco = mat('#1d2226');
  const cream = mat('#d8d2c1');
  const paint = PAINTS.map((c) => mat(c));
  const freight = FREIGHT.map((c) => mat(c));
  return { dark, glass, hl, tl, tlOn, bus, busRoof, pole, housing, white, red, track, q, loco, cream, paint, freight };
}
