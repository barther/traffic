// The model-asset check of the page (?models=check): loads every converted visualization model listed in
// /models/manifest.json with the loader the site would use (rendering/three/model-assets.ts), draws one frame of each
// in a small WebGL canvas of its own, measures what was loaded and disposes of it again. It is a review and test aid
// (tests/browser/model-assets.spec.ts, docs/engineering/model-assets.md), loaded on demand only: the default page
// downloads neither this module nor any model.
//
// It measures files, not traffic: nothing here reads or writes the simulation, and the page's vehicles and trains are
// still built from boxes. The models are generic visual proxies; the simulation's dimensions stay authoritative.
import * as THREE from 'three';
import { loadModelAsset, type ModelAsset } from '../rendering/three/model-assets.ts';

/** `renderer.info` counts: what the renderer holds on the GPU. */
export interface ModelCheckMemory {
  geometries: number;
  textures: number;
  programs: number;
}

export interface ModelCheckTexture {
  /** Index of the image in the file. */
  image: number;
  width: number;
  height: number;
  /** The <img> finished decoding and has pixels. */
  decoded: boolean;
  /** Mean of R, G, B and A over the decoded pixels (0 to 255), read back through a 2D canvas; null if unreadable. */
  mean: [number, number, number, number] | null;
}

export interface ModelCheckEntry {
  file: string;
  loaded: boolean;
  error: string | null;
  /** Milliseconds from the request to the rendered frame. */
  ms: number;
  extensionsUsed: string[];
  /** As drawn: every mesh of the scene. */
  triangles: number;
  vertices: number;
  meshes: number;
  /** Array types of the position attributes; a converted file has only Float32Array. */
  positionTypes: string[];
  /** Metres, in the file's axes, from every vertex with its world transform applied. */
  bbox: { min: number[]; max: number[] } | null;
  size: { length: number; width: number; height: number } | null;
  longAxis: 'x' | 'z' | null;
  /** '+z', '-x', ... from front and rear wheel or bogie node names; null when the file has none. */
  front: string | null;
  lowestY: number | null;
  originFromBoxCentre: { x: number; z: number } | null;
  textures: ModelCheckTexture[];
  /** gl.getError() after the frame (0 is NO_ERROR). */
  glError: number;
  drawCalls: number;
  renderedTriangles: number;
  /** Share of the canvas the frame changed from the clear colour. */
  drawnFraction: number;
  memory: { before: ModelCheckMemory; rendered: ModelCheckMemory; disposed: ModelCheckMemory } | null;
}

export interface ModelCheckResult {
  /** 'absent': /models/manifest.json is not served (the converted binaries are not in the repository). */
  manifest: 'loaded' | 'absent';
  error: string | null;
  /** The WebGL renderer string, when the browser reports one. */
  webgl: string | null;
  models: ModelCheckEntry[];
}

const MANIFEST = 'models/manifest.json';
const WIDTH = 320;
const HEIGHT = 200;
const FRONT = /^(wheel_F[LR]?|bogie_front)$/;
const REAR = /^(wheel_R[LR]?|bogie_rear)$/;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function memory(renderer: THREE.WebGLRenderer): ModelCheckMemory {
  const { geometries, textures } = renderer.info.memory;
  return { geometries, textures, programs: renderer.info.programs?.length ?? 0 };
}

/** The pixels of a decoded image, averaged per channel. */
function imageMean(image: HTMLImageElement, scratch: HTMLCanvasElement): [number, number, number, number] | null {
  scratch.width = image.naturalWidth;
  scratch.height = image.naturalHeight;
  const context = scratch.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.clearRect(0, 0, scratch.width, scratch.height);
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, scratch.width, scratch.height);
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 4; c++) sum[c] += data[i + c];
  const n = data.length / 4;
  return [sum[0] / n, sum[1] / n, sum[2] / n, sum[3] / n];
}

/** Counts, bounding box and facing of a loaded model, from its vertices and node names. */
function measure(asset: ModelAsset, entry: ModelCheckEntry): THREE.Box3 {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const types = new Set<string>();
  const front: number[][] = [];
  const rear: number[][] = [];
  asset.scene.updateMatrixWorld(true);
  asset.scene.traverse((o) => {
    if (FRONT.test(o.name)) front.push(o.getWorldPosition(new THREE.Vector3()).toArray());
    if (REAR.test(o.name)) rear.push(o.getWorldPosition(new THREE.Vector3()).toArray());
    if (!(o instanceof THREE.Mesh)) return;
    const geometry = o.geometry as THREE.BufferGeometry;
    const position = geometry.getAttribute('position');
    types.add(position.array.constructor.name);
    entry.meshes++;
    entry.vertices += position.count;
    entry.triangles += (geometry.index ? geometry.index.count : position.count) / 3;
    for (let i = 0; i < position.count; i++)
      box.expandByPoint(v.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(o.matrixWorld));
  });
  entry.positionTypes = [...types].sort();
  if (box.isEmpty()) return box;
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const long = size.x > size.z ? 0 : 2;
  entry.bbox = { min: box.min.toArray(), max: box.max.toArray() };
  entry.size = { length: long === 0 ? size.x : size.z, width: long === 0 ? size.z : size.x, height: size.y };
  entry.longAxis = long === 0 ? 'x' : 'z';
  entry.lowestY = box.min.y;
  entry.originFromBoxCentre = { x: -centre.x, z: -centre.z };
  const along = (list: number[][]): number => list.reduce((s, p) => s + p[long], 0) / list.length;
  if (front.length && rear.length) entry.front = (along(front) > along(rear) ? '+' : '-') + entry.longAxis;
  return box;
}

/** Looks straight down on the box, long side across the canvas. */
function frame(camera: THREE.OrthographicCamera, box: THREE.Box3): void {
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const half = Math.max(size.x / (WIDTH / HEIGHT), size.z) * 0.55 + 0.05;
  camera.left = (-half * WIDTH) / HEIGHT;
  camera.right = (half * WIDTH) / HEIGHT;
  camera.top = half;
  camera.bottom = -half;
  camera.near = 0.1;
  camera.far = size.y + 200;
  camera.up.set(0, 0, -1);
  camera.position.set(centre.x, box.max.y + 100, centre.z);
  camera.lookAt(centre);
  camera.updateProjectionMatrix();
}

/** Share of the pixels just drawn that differ from the first (a corner, always the clear colour). */
function drawnFraction(gl: WebGLRenderingContext | WebGL2RenderingContext): number {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let changed = 0;
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i] !== pixels[0] || pixels[i + 1] !== pixels[1] || pixels[i + 2] !== pixels[2]) changed++;
  return changed / (WIDTH * HEIGHT);
}

async function checkOne(
  file: string,
  url: string,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.OrthographicCamera,
  scratch: HTMLCanvasElement,
): Promise<ModelCheckEntry> {
  const entry: ModelCheckEntry = {
    file,
    loaded: false,
    error: null,
    ms: 0,
    extensionsUsed: [],
    triangles: 0,
    vertices: 0,
    meshes: 0,
    positionTypes: [],
    bbox: null,
    size: null,
    longAxis: null,
    front: null,
    lowestY: null,
    originFromBoxCentre: null,
    textures: [],
    glError: 0,
    drawCalls: 0,
    renderedTriangles: 0,
    drawnFraction: 0,
    memory: null,
  };
  const before = memory(renderer);
  const started = performance.now();
  let asset: ModelAsset | null = null;
  try {
    asset = await loadModelAsset(url);
    entry.loaded = true;
    entry.extensionsUsed = asset.extensionsUsed;
    scene.add(asset.scene);
    const box = measure(asset, entry);
    for (const { texture, image } of asset.textures) {
      const element = texture.image as Partial<HTMLImageElement> | undefined;
      const decoded = element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0;
      entry.textures.push({
        image,
        width: element?.naturalWidth ?? 0,
        height: element?.naturalHeight ?? 0,
        decoded,
        mean: decoded ? imageMean(element, scratch) : null,
      });
    }
    entry.textures.sort((a, b) => a.image - b.image);
    const gl = renderer.getContext();
    while (gl.getError() !== gl.NO_ERROR);
    frame(camera, box);
    renderer.render(scene, camera);
    entry.glError = gl.getError();
    entry.drawCalls = renderer.info.render.calls;
    entry.renderedTriangles = renderer.info.render.triangles;
    entry.drawnFraction = drawnFraction(gl);
    entry.ms = Math.round(performance.now() - started);
    const rendered = memory(renderer);
    asset.dispose();
    entry.memory = { before, rendered, disposed: memory(renderer) };
  } catch (e) {
    entry.error = message(e);
    asset?.dispose();
  }
  return entry;
}

/**
 * Runs the check and reports it under `root`. Never rejects: a missing manifest, a browser without WebGL and a model
 * that fails to load are all results.
 */
export async function runModelCheck(root: HTMLElement): Promise<ModelCheckResult> {
  const result: ModelCheckResult = { manifest: 'absent', error: null, webgl: null, models: [] };
  const section = document.createElement('section');
  section.id = 'model-check';
  const heading = document.createElement('h2');
  heading.textContent = 'Model asset check';
  const note = document.createElement('p');
  note.textContent =
    'Loads each converted visualization model, draws one frame and releases it. A check of files: the models are ' +
    'generic visual proxies, the simulation does not use them and its vehicle and train dimensions stay authoritative.';
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const status = document.createElement('p');
  status.id = 'model-check-status';
  section.append(heading, note, canvas, status);
  root.append(section);
  const finish = (text: string): ModelCheckResult => {
    status.textContent = text;
    return result;
  };

  let files: string[];
  try {
    const response = await fetch(new URL(MANIFEST, document.baseURI));
    // A server that answers unknown paths with the page itself (Vite preview does) is "absent" too.
    if (!response.ok || !(response.headers.get('Content-Type') ?? '').includes('json'))
      return finish('No converted models here: /models/manifest.json is not served.');
    const manifest = (await response.json()) as { models: { file: string }[] };
    files = manifest.models.map((m) => m.file);
    result.manifest = 'loaded';
  } catch (e) {
    result.error = `manifest: ${message(e)}`;
    return finish(result.error);
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  } catch (e) {
    result.error = `WebGL: ${message(e)}`;
    return finish(result.error);
  }
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.setClearColor(0xdfe6ee, 1);
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  result.webgl = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(3, 6, 4);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1), sun);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const scratch = document.createElement('canvas');

  for (const file of files) {
    status.textContent = `${result.models.length + 1} of ${files.length}: ${file}`;
    const url = new URL(`models/${file}`, document.baseURI).href;
    result.models.push(await checkOne(file, url, renderer, scene, camera, scratch));
  }
  renderer.dispose();
  const loaded = result.models.filter((m) => m.loaded && m.error === null).length;
  return finish(`${loaded} of ${files.length} models loaded, drawn and released.`);
}
