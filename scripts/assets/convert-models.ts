/**
 * Converts the delivered glTF binary models into plain glTF 2.0 binaries that three.js r128 loads with no decoder, so
 * they load under the site's Content-Security-Policy (docs/engineering/model-assets.md).
 *
 *   node scripts/assets/convert-models.ts <source models dir> [out dir, default public/models]
 *
 * For each file listed in scripts/assets/model-sources.json (the input must match its sha256) it
 *   - decodes EXT_meshopt_compression,
 *   - turns the quantized vertex attributes of KHR_mesh_quantization into 32-bit floats (the node transforms that
 *     carried the dequantization scale are kept as they are: nothing is baked, rescaled or re-oriented),
 *   - transcodes every KTX2 (Basis Universal) texture to an 8-bit PNG of its largest mip level, and
 *   - writes a self-contained GLB that requires no extension, with the same nodes, names, meshes and materials.
 * Optional material extensions stay in the file. It then reads each written file back with no decoder registered,
 * measures it from its vertices and writes <out>/manifest.json.
 *
 * The output is deterministic: no timestamps, and the same input gives the same bytes with the same tool versions (the
 * PNG bytes depend on the zlib build, which the manifest records).
 *
 * The models are generic visual proxies. The simulation's vehicle and train dimensions stay authoritative and nothing
 * here feeds the simulation.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync, zstdDecompressSync } from 'node:zlib';
import { type Accessor, type Document, type Node as GltfNode, NodeIO, type Texture } from '@gltf-transform/core';
import {
  EXTMeshoptCompression,
  KHRMaterialsClearcoat,
  KHRMaterialsEmissiveStrength,
  KHRMaterialsIOR,
  KHRMaterialsSpecular,
  KHRMaterialsTransmission,
  KHRMeshQuantization,
  KHRTextureBasisu,
} from '@gltf-transform/extensions';
import {
  KHR_DF_MODEL_ETC1S,
  KHR_DF_MODEL_UASTC,
  KHR_DF_TRANSFER_SRGB,
  KHR_SUPERCOMPRESSION_BASISLZ,
  KHR_SUPERCOMPRESSION_NONE,
  KHR_SUPERCOMPRESSION_ZSTD,
  read as readKtx2,
} from 'ktx-parse';
import { MeshoptDecoder } from 'meshoptimizer';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SOURCES = join(ROOT, 'scripts/assets/model-sources.json');
const require = createRequire(import.meta.url);

/** Extensions the conversion removes: the three the delivered files require. */
const REMOVED = ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'KHR_texture_basisu'];
/** Optional material extensions that are carried over unchanged. three.js r128 ignores the ones it does not know. */
const MATERIAL_EXTENSIONS = [
  KHRMaterialsClearcoat,
  KHRMaterialsEmissiveStrength,
  KHRMaterialsIOR,
  KHRMaterialsSpecular,
  KHRMaterialsTransmission,
];
const KNOWN = new Set([...REMOVED, ...MATERIAL_EXTENSIONS.map((e) => e.EXTENSION_NAME)]);
const FLOAT = 5126;
const TRIANGLES = 4;

interface SourceModel {
  file: string;
  bytes: number;
  sha256: string;
  creator: string;
  licence: string;
  page: string;
  requiredExtensions: string[];
  copyright: string | null;
  /** Which way the model faces, only where its node names do not say. */
  front?: string;
  frontBasis?: string;
}

interface TextureEntry {
  /** Index of the image in the written file. */
  image: number;
  name: string;
  slots: string[];
  mimeType: string;
  width: number;
  height: number;
  bytes: number;
  /** PNG colour type written: grey, rgb or rgba; null for an image carried over unchanged that was not decoded. */
  channels: 'grey' | 'rgb' | 'rgba' | null;
  /** Mean of each of R, G, B, A over the decoded pixels (0 to 255), to check a browser decoded the same image. */
  mean: [number, number, number, number] | null;
  /** What the image was in the source file. */
  source: { mimeType: string; bytes: number; encoding?: string; supercompression?: string; transfer?: string };
}

type Vec3 = [number, number, number];

interface Measured {
  triangles: number;
  vertices: number;
  meshes: number;
  nodes: number;
  materials: number;
  min: Vec3;
  max: Vec3;
  front: { direction: string | null; basis: string };
}

const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const round = (v: number, digits = 4): number => Number(v.toFixed(digits)) + 0;
const fail = (message: string): never => {
  throw new Error(message);
};

// ---------------------------------------------------------------------------------------------------------------
// PNG: written with node:zlib so no image library is needed and the bytes do not depend on one.

const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/**
 * An 8-bit, non-interlaced PNG of RGBA pixels, lossless. Alpha is dropped when every pixel is opaque and the image is
 * written as greyscale when it is also colourless. Each row takes the filter with the smallest sum of absolute
 * residuals (the usual heuristic). No gamma or colour-profile chunk is written, so a browser returns the stored values.
 */
function encodePng(
  rgba: Uint8Array,
  width: number,
  height: number,
): { png: Uint8Array; channels: 'grey' | 'rgb' | 'rgba' } {
  let opaque = true;
  let grey = true;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] !== 255) opaque = false;
    if (rgba[i] !== rgba[i + 1] || rgba[i] !== rgba[i + 2]) grey = false;
    if (!opaque && !grey) break;
  }
  const channels = !opaque ? 'rgba' : grey ? 'grey' : 'rgb';
  const bpp = channels === 'rgba' ? 4 : channels === 'rgb' ? 3 : 1;
  const stride = width * bpp;
  const rows = new Uint8Array(height * stride);
  for (let p = 0, o = 0; p < rgba.length; p += 4) {
    rows[o++] = rgba[p];
    if (bpp >= 3) {
      rows[o++] = rgba[p + 1];
      rows[o++] = rgba[p + 2];
    }
    if (bpp === 4) rows[o++] = rgba[p + 3];
  }
  const raw = new Uint8Array(height * (stride + 1));
  const candidates = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  for (let y = 0; y < height; y++) {
    const at = y * stride;
    let best = 0;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const out = candidates[f];
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? rows[at + x - bpp] : 0;
        const b = y > 0 ? rows[at + x - stride] : 0;
        const c = x >= bpp && y > 0 ? rows[at + x - stride - bpp] : 0;
        const predicted = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c);
        const v = (rows[at + x] - predicted) & 255;
        out[x] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = f;
      }
    }
    raw[y * (stride + 1)] = best;
    raw.set(candidates[best], y * (stride + 1) + 1);
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = channels === 'rgba' ? 6 : channels === 'rgb' ? 2 : 0;
  const parts = [
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    png.set(p, o);
    o += p.length;
  }
  return { png, channels };
}

/**
 * Decodes an 8-bit, non-interlaced greyscale, RGB or RGBA PNG to RGBA, or returns null for any other kind. Used to
 * check every PNG written here against the pixels it was made from and to measure images carried over unchanged.
 */
function decodePng(
  png: Uint8Array,
): { rgba: Uint8Array; width: number; height: number; channels: 'grey' | 'rgb' | 'rgba' } | null {
  if (PNG_SIGNATURE.some((b, i) => png[i] !== b)) return null;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let width = 0;
  let height = 0;
  let bpp = 0;
  const data: Uint8Array[] = [];
  for (let o = 8; o < png.length;) {
    const length = view.getUint32(o);
    const type = String.fromCharCode(png[o + 4], png[o + 5], png[o + 6], png[o + 7]);
    if (type === 'IHDR') {
      width = view.getUint32(o + 8);
      height = view.getUint32(o + 12);
      const colour = png[o + 17];
      if (png[o + 16] !== 8 || png[o + 20] !== 0 || ![0, 2, 6].includes(colour)) return null;
      bpp = colour === 6 ? 4 : colour === 2 ? 3 : 1;
    } else if (type === 'IDAT') data.push(png.subarray(o + 8, o + 8 + length));
    else if (type === 'tRNS') return null;
    o += 12 + length;
  }
  if (!bpp) return null;
  const packed = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
  let at = 0;
  for (const d of data) {
    packed.set(d, at);
    at += d.length;
  }
  const raw = inflateSync(packed);
  const stride = width * bpp;
  if (raw.length !== height * (stride + 1)) return null;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[dst + x - bpp] : 0;
      const b = y > 0 ? rows[dst + x - stride] : 0;
      const c = x >= bpp && y > 0 ? rows[dst + x - stride - bpp] : 0;
      const predicted = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c);
      rows[dst + x] = (raw[src + x] + predicted) & 255;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let p = 0, o = 0; p < rgba.length; p += 4) {
    const r = rows[o++];
    rgba[p] = r;
    rgba[p + 1] = bpp === 1 ? r : rows[o++];
    rgba[p + 2] = bpp === 1 ? r : rows[o++];
    rgba[p + 3] = bpp === 4 ? rows[o++] : 255;
  }
  return { rgba, width, height, channels: bpp === 4 ? 'rgba' : bpp === 3 ? 'rgb' : 'grey' };
}

function meanRgba(rgba: Uint8Array): [number, number, number, number] {
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < rgba.length; i += 4) for (let c = 0; c < 4; c++) sum[c] += rgba[i + c];
  const n = rgba.length / 4;
  return [round(sum[0] / n, 3), round(sum[1] / n, 3), round(sum[2] / n, 3), round(sum[3] / n, 3)];
}

// ---------------------------------------------------------------------------------------------------------------
// KTX2 / Basis Universal: the transcoder shipped with three.js r128 (the one its KTX2Loader would run in a browser),
// asked for uncompressed RGBA instead of a GPU block format.

/** The parts of the Basis Universal transcoder module (three/examples/js/libs/basis) used here. */
interface BasisModule {
  initializeBasis(): void;
  getFormatBlockWidth(format: number): number;
  getFormatBlockHeight(format: number): number;
  transcodeUASTCImage(...args: unknown[]): boolean;
  LowLevelETC1SImageTranscoder: new () => {
    decodePalettes(endpoints: number, endpointsData: Uint8Array, selectors: number, selectorsData: Uint8Array): boolean;
    decodeTables(tables: Uint8Array): boolean;
    transcodeImage(...args: unknown[]): boolean;
    delete(): void;
  };
}
/** Basis `transcoder_texture_format::cTFRGBA32`: 8-bit RGBA, not block compressed. */
const BASIS_RGBA32 = 13;
/** KTX2 data format descriptor channel ids. */
const UASTC_CHANNEL_RGBA = 3;
const ETC1S_CHANNEL_AAA = 15;

function basisDirectory(): string {
  return join(dirname(require.resolve('three/package.json')), 'examples/js/libs/basis');
}

function loadBasis(): Promise<BasisModule> {
  const dir = basisDirectory();
  const factory = require(join(dir, 'basis_transcoder.js')) as (module: Record<string, unknown>) => unknown;
  return new Promise((done) => {
    const module: Record<string, unknown> = {
      wasmBinary: readFileSync(join(dir, 'basis_transcoder.wasm')),
      onRuntimeInitialized: () => {
        const basis = module as unknown as BasisModule;
        basis.initializeBasis();
        done(basis);
      },
    };
    factory(module);
  });
}

interface DecodedKtx2 {
  rgba: Uint8Array;
  width: number;
  height: number;
  encoding: 'ETC1S' | 'UASTC';
  supercompression: 'none' | 'BasisLZ' | 'Zstandard';
  transfer: 'sRGB' | 'linear';
}

/** The largest mip level of a KTX2 Basis Universal texture as RGBA pixels. */
function decodeKtx2(basis: BasisModule, bytes: Uint8Array): DecodedKtx2 {
  const ktx = readKtx2(bytes);
  if (ktx.pixelDepth > 0 || ktx.layerCount > 1 || ktx.faceCount > 1) fail('only plain 2D KTX2 textures are handled');
  const dfd = ktx.dataFormatDescriptor[0];
  const uastc = dfd.colorModel === KHR_DF_MODEL_UASTC;
  if (!uastc && dfd.colorModel !== KHR_DF_MODEL_ETC1S)
    fail(`KTX2 colour model ${dfd.colorModel} is not Basis Universal`);
  const width = ktx.pixelWidth;
  const height = ktx.pixelHeight;
  const hasAlpha = uastc
    ? (dfd.samples[0].channelType & 0xf) === UASTC_CHANNEL_RGBA
    : dfd.samples.length === 2 && (dfd.samples[1].channelType & 0xf) === ETC1S_CHANNEL_AAA;
  const level = ktx.levels[0];
  let data = level.levelData;
  let supercompression: DecodedKtx2['supercompression'] = 'none';
  if (ktx.supercompressionScheme === KHR_SUPERCOMPRESSION_ZSTD) {
    data = zstdDecompressSync(data);
    supercompression = 'Zstandard';
    if (data.length !== level.uncompressedByteLength) fail('Zstandard level has the wrong length');
  } else if (ktx.supercompressionScheme === KHR_SUPERCOMPRESSION_BASISLZ) supercompression = 'BasisLZ';
  else if (ktx.supercompressionScheme !== KHR_SUPERCOMPRESSION_NONE)
    fail(`KTX2 supercompression ${ktx.supercompressionScheme} is not handled`);
  if ((supercompression === 'BasisLZ') === uastc) fail('expected ETC1S with BasisLZ, or UASTC without it');

  const rgba = new Uint8Array(width * height * 4);
  const blocksX = Math.ceil(width / basis.getFormatBlockWidth(BASIS_RGBA32));
  const blocksY = Math.ceil(height / basis.getFormatBlockHeight(BASIS_RGBA32));
  let ok: boolean;
  if (uastc) {
    // Same call as three r128's BasisTextureLoader worker, for level 0 and the RGBA32 target.
    ok = basis.transcodeUASTCImage(
      ...[BASIS_RGBA32, rgba, width * height, data, blocksX, blocksY, width, height, 0],
      ...[0, data.byteLength, 0, hasAlpha, false, 0, 0, -1, -1],
    );
  } else {
    const global = ktx.globalData ?? fail('ETC1S texture without global data');
    const image = global.imageDescs[0];
    const transcoder = new basis.LowLevelETC1SImageTranscoder();
    try {
      ok =
        transcoder.decodePalettes(
          global.endpointCount,
          global.endpointsData,
          global.selectorCount,
          global.selectorsData,
        ) &&
        transcoder.decodeTables(global.tablesData) &&
        transcoder.transcodeImage(
          ...[BASIS_RGBA32, rgba, width * height, data, blocksX, blocksY, width, height, 0],
          ...[image.rgbSliceByteOffset, image.rgbSliceByteLength],
          ...[image.alphaSliceByteOffset, image.alphaSliceByteLength],
          ...[image.imageFlags, hasAlpha, false, 0, 0],
        );
    } finally {
      transcoder.delete();
    }
  }
  if (!ok) fail('the Basis transcoder rejected the texture');
  return {
    rgba,
    width,
    height,
    encoding: uastc ? 'UASTC' : 'ETC1S',
    supercompression,
    transfer: dfd.transferFunction === KHR_DF_TRANSFER_SRGB ? 'sRGB' : 'linear',
  };
}

// ---------------------------------------------------------------------------------------------------------------
// glTF

/** Which material inputs a texture feeds, for the manifest. */
function textureSlots(doc: Document, texture: Texture): string[] {
  const slots = new Set<string>();
  for (const m of doc.getRoot().listMaterials()) {
    if (m.getBaseColorTexture() === texture) slots.add('baseColor');
    if (m.getMetallicRoughnessTexture() === texture) slots.add('metallicRoughness');
    if (m.getNormalTexture() === texture) slots.add('normal');
    if (m.getOcclusionTexture() === texture) slots.add('occlusion');
    if (m.getEmissiveTexture() === texture) slots.add('emissive');
  }
  if (slots.size === 0) slots.add('other');
  return [...slots].sort();
}

/** Every accessor used as a vertex attribute or a morph-target attribute. */
function vertexAccessors(doc: Document): Set<Accessor> {
  const out = new Set<Accessor>();
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      for (const a of prim.listAttributes()) out.add(a);
      for (const target of prim.listTargets()) for (const a of target.listAttributes()) out.add(a);
    }
  return out;
}

/**
 * Replaces integer vertex attributes by 32-bit floats holding the values the integers stand for (a normalized
 * integer divided by its range, as the glTF specification decodes it). Indices are left alone.
 */
function dequantize(doc: Document): number {
  let changed = 0;
  for (const accessor of vertexAccessors(doc)) {
    if (accessor.getComponentType() === FLOAT) continue;
    const size = accessor.getElementSize();
    const out = new Float32Array(accessor.getCount() * size);
    const element: number[] = [];
    for (let i = 0; i < accessor.getCount(); i++) {
      accessor.getElement(i, element);
      for (let k = 0; k < size; k++) out[i * size + k] = element[k];
    }
    accessor.setArray(out).setNormalized(false);
    changed++;
  }
  return changed;
}

/** The JSON chunk of a GLB, for the facts about the source file that are reported as they were delivered. */
function glbJson(glb: Uint8Array): {
  asset?: { generator?: string };
  extensionsUsed?: string[];
  extensionsRequired?: string[];
} {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== 0x4e4f534a) fail('not a glTF binary');
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))));
}

const apply = (m: ArrayLike<number>, x: number, y: number, z: number): Vec3 => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

/** Counts and the bounding box of a document as a renderer draws it: every mesh of the default scene, in world space. */
function measure(doc: Document, declared: SourceModel): Measured {
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0] ?? fail('no scene');
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  let nodes = 0;
  const front: Vec3[] = [];
  const rear: Vec3[] = [];
  scene.traverse((node: GltfNode) => {
    nodes++;
    if (/^(wheel_F[LR]?|bogie_front)$/.test(node.getName())) front.push(node.getWorldTranslation() as Vec3);
    if (/^(wheel_R[LR]?|bogie_rear)$/.test(node.getName())) rear.push(node.getWorldTranslation() as Vec3);
    const mesh = node.getMesh();
    if (!mesh) return;
    const matrix = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== TRIANGLES) fail('only triangle lists are handled');
      const position = prim.getAttribute('POSITION') ?? fail('primitive without POSITION');
      const indices = prim.getIndices();
      meshes++;
      triangles += (indices ? indices.getCount() : position.getCount()) / 3;
      vertices += position.getCount();
      const p: number[] = [];
      for (let i = 0; i < position.getCount(); i++) {
        position.getElement(i, p);
        const w = apply(matrix, p[0], p[1], p[2]);
        for (let k = 0; k < 3; k++) {
          if (w[k] < min[k]) min[k] = w[k];
          if (w[k] > max[k]) max[k] = w[k];
        }
      }
    }
  });
  const long = max[0] - min[0] > max[2] - min[2] ? 0 : 2;
  const along = (list: Vec3[]): number => list.reduce((s, v) => s + v[long], 0) / list.length;
  let facing: Measured['front'] = { direction: null, basis: 'not determined: no front or rear node names' };
  if (front.length && rear.length)
    facing = {
      direction: (along(front) > along(rear) ? '+' : '-') + 'xyz'[long],
      basis: 'front and rear wheel or bogie node names',
    };
  else if (declared.front)
    facing = { direction: declared.front, basis: `model-sources.json: ${declared.frontBasis ?? 'declared'}` };
  return { triangles, vertices, meshes, nodes, materials: root.listMaterials().length, min, max, front: facing };
}

function readSources(): { licenceStatement: string; models: SourceModel[] } {
  return JSON.parse(readFileSync(SOURCES, 'utf8')) as { licenceStatement: string; models: SourceModel[] };
}

const version = (pkg: string): string =>
  (JSON.parse(readFileSync(join(ROOT, 'node_modules', pkg, 'package.json'), 'utf8')) as { version: string }).version;

async function main(): Promise<void> {
  const [sourceArg, outArg] = process.argv.slice(2);
  if (!sourceArg) {
    console.error('usage: node scripts/assets/convert-models.ts <source models dir> [out dir, default public/models]');
    process.exit(2);
  }
  const sourceDir = resolve(sourceArg);
  const outDir = resolve(outArg ?? join(ROOT, 'public/models'));
  const sources = readSources();

  // Every input is checked before anything is written.
  // The supplied North American fleet and the equipment models (build-equipment-models.ts) are already plain glTF.
  // Keep those checked-in binaries (including the repaired bus wheels) when rebuilding the converted set.
  const curated = join(ROOT, 'public/models');
  const catalog = JSON.parse(readFileSync(join(curated, 'manifest.json'), 'utf8')) as {
    models: { file: string; source: { archive?: string; bytes: number }; output: { sha256: string } }[];
  };
  const supplied = catalog.models
    .filter((m) => m.source.archive !== undefined)
    .map((model) => {
      const bytes = readFileSync(join(curated, model.file));
      if (sha256(bytes) !== model.output.sha256) fail(model.file + ': supplied model hash mismatch');
      return { model, bytes };
    });
  const inputs = sources.models.map((model) => {
    const path = join(sourceDir, model.file);
    if (!existsSync(path)) fail(`${model.file}: missing from ${sourceDir}`);
    const bytes = new Uint8Array(readFileSync(path));
    if (sha256(bytes) !== model.sha256) fail(`${model.file}: sha256 differs from scripts/assets/model-sources.json`);
    return { model, bytes };
  });

  await MeshoptDecoder.ready;
  const basis = await loadBasis();
  const reader = new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu, ...MATERIAL_EXTENSIONS])
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  /** Reads the written files back: it knows no decoder, so it fails on anything that still needs one. */
  const plain = new NodeIO().registerExtensions(MATERIAL_EXTENSIONS);
  const generator = `sweetwater scripts/assets/convert-models.ts (glTF-Transform ${version('@gltf-transform/core')})`;

  const models: { file: string }[] = [];
  let sourceTotal = 0;
  let outputTotal = 0;
  for (const { model, bytes } of inputs) {
    const doc = await reader.readBinary(bytes);
    const root = doc.getRoot();
    const sourceJson = glbJson(bytes);
    const sourceUsed = sourceJson.extensionsUsed ?? [];
    const sourceRequired = sourceJson.extensionsRequired ?? [];
    for (const name of sourceUsed) if (!KNOWN.has(name)) fail(`${model.file}: extension ${name} is not handled`);
    if (root.listAnimations().length || root.listSkins().length)
      fail(`${model.file}: animations and skins are not handled`);
    const sourceGenerator = sourceJson.asset?.generator ?? null;

    const dequantized = dequantize(doc);

    const textures: TextureEntry[] = [];
    root.listTextures().forEach((texture, image) => {
      const original = texture.getImage() ?? fail(`${model.file}: texture ${image} has no image data`);
      const sourceMime = texture.getMimeType();
      const entry: TextureEntry = {
        image,
        name: texture.getName(),
        slots: textureSlots(doc, texture),
        mimeType: sourceMime,
        width: 0,
        height: 0,
        bytes: original.length,
        channels: null,
        mean: null,
        source: { mimeType: sourceMime, bytes: original.length },
      };
      if (sourceMime === 'image/ktx2') {
        const decoded = decodeKtx2(basis, original);
        const { png, channels } = encodePng(decoded.rgba, decoded.width, decoded.height);
        const back = decodePng(png);
        if (!back || back.rgba.length !== decoded.rgba.length || back.rgba.some((v, i) => v !== decoded.rgba[i]))
          fail(`${model.file}: texture ${image} did not survive PNG encoding`);
        texture.setImage(png).setMimeType('image/png');
        Object.assign(entry, {
          mimeType: 'image/png',
          width: decoded.width,
          height: decoded.height,
          bytes: png.length,
        });
        Object.assign(entry, { channels, mean: meanRgba(decoded.rgba) });
        Object.assign(entry.source, {
          encoding: decoded.encoding,
          supercompression: decoded.supercompression,
          transfer: decoded.transfer,
        });
      } else if (sourceMime === 'image/png' || sourceMime === 'image/jpeg') {
        // Already a format browsers decode: carried over byte for byte.
        const size = texture.getSize() ?? fail(`${model.file}: texture ${image} has no readable size`);
        const decoded = sourceMime === 'image/png' ? decodePng(original) : null;
        Object.assign(entry, { width: size[0], height: size[1] });
        if (decoded) Object.assign(entry, { channels: decoded.channels, mean: meanRgba(decoded.rgba) });
      } else fail(`${model.file}: texture ${image} is ${sourceMime}, which is not handled`);
      textures.push(entry);
    });

    for (const extension of root.listExtensionsUsed())
      if (REMOVED.includes(extension.extensionName)) extension.dispose();
    const asset = root.getAsset();
    asset.generator = generator;
    asset.extras = {
      convertedFrom: { file: model.file, sha256: model.sha256, generator: sourceGenerator, page: model.page },
      licence: model.licence,
    };

    const output = await plain.writeBinary(doc);

    // Read the written file back with no decoder and measure that, not the document it was written from.
    const written = await plain.readBinary(output);
    const outRoot = written.getRoot();
    const used = outRoot
      .listExtensionsUsed()
      .map((e) => e.extensionName)
      .sort();
    const required = outRoot
      .listExtensionsRequired()
      .map((e) => e.extensionName)
      .sort();
    if (required.length) fail(`${model.file}: the output still requires ${required.join(', ')}`);
    for (const accessor of vertexAccessors(written))
      if (accessor.getComponentType() !== FLOAT) fail(`${model.file}: the output still has integer vertex attributes`);
    for (const texture of outRoot.listTextures())
      if (!['image/png', 'image/jpeg'].includes(texture.getMimeType()))
        fail(`${model.file}: the output has a non-native image`);
    const m = measure(written, model);
    const size = [0, 1, 2].map((k) => m.max[k] - m.min[k]);
    const long = size[0] > size[2] ? 0 : 2;
    const centre = [0, 1, 2].map((k) => (m.min[k] + m.max[k]) / 2);
    const name = model.file.replace(/^.*\//, '').replace(/\.glb$/, '');
    const lod = /-(lod\d)$/.exec(name)?.[1] ?? null;

    const path = join(outDir, model.file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, output);
    sourceTotal += bytes.length;
    outputTotal += output.length;
    const converted = {
      file: model.file,
      category: model.file.split('/')[0],
      model: lod ? name.slice(0, -lod.length - 1) : name,
      lod,
      source: {
        bytes: bytes.length,
        sha256: model.sha256,
        creator: model.creator,
        licence: model.licence,
        page: model.page,
        copyright: model.copyright,
        generator: sourceGenerator,
        extensionsUsed: [...sourceUsed].sort(),
        extensionsRequired: [...sourceRequired].sort(),
      },
      output: { bytes: output.length, sha256: sha256(output), extensionsUsed: used, extensionsRequired: required },
      triangles: m.triangles,
      vertices: m.vertices,
      meshes: m.meshes,
      nodes: m.nodes,
      materials: m.materials,
      dequantizedAccessors: dequantized,
      textures,
      // Metres, in the file's own axes (glTF: y up), from every vertex with its node transforms applied.
      bbox: { min: m.min.map((v) => round(v)), max: m.max.map((v) => round(v)) },
      size: { length: round(size[long]), width: round(size[long === 0 ? 2 : 0]), height: round(size[1]) },
      longAxis: 'xyz'[long],
      front: m.front,
      lowestY: round(m.min[1]),
      // Where the file's origin is relative to the centre of the box, along x and z.
      originFromBoxCentre: { x: round(-centre[0]), z: round(-centre[2]) },
    };
    models.push(converted);
    console.log(
      `${model.file}: ${bytes.length} -> ${output.length} bytes, ${m.triangles} triangles, ${textures.length} textures`,
    );
  }

  for (const { model, bytes } of supplied) {
    const dest = join(outDir, model.file);
    if (outDir !== curated) {
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes);
    }
    sourceTotal += model.source.bytes;
    outputTotal += bytes.length;
    models.push(model);
  }
  models.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const manifest = {
    id: 'model-assets',
    description:
      'Converted visualization models written by scripts/assets/convert-models.ts from the files listed in scripts/assets/model-sources.json. Plain glTF 2.0 binaries: no required extension, float vertex attributes, PNG textures. Generic visual proxies: the simulation dimensions stay authoritative and the simulation does not read this file. School bus and North American freight cars supplied as plain GLBs in sweetwater-new-models.zip. The lighter bus uses the detailed bus wheel meshes to retain round wheel profiles.',
    licenceStatement: sources.licenceStatement,
    tools: {
      '@gltf-transform/core': version('@gltf-transform/core'),
      '@gltf-transform/extensions': version('@gltf-transform/extensions'),
      meshoptimizer: version('meshoptimizer'),
      'ktx-parse': version('ktx-parse'),
      'basis transcoder': `three ${version('three')} (examples/js/libs/basis)`,
      zlib: process.versions.zlib,
    },
    totals: { files: models.length, sourceBytes: sourceTotal, outputBytes: outputTotal },
    models,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${models.length} files: ${sourceTotal} -> ${outputTotal} bytes; manifest.json written to ${outDir}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
