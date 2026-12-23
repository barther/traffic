/**
 * Builds the roadside equipment models of the site scene (crossing gate, gate bracket, signal heads) from
 * the CAD parts in scripts/assets/equipment, and records them in public/models/manifest.json.
 *
 *   node scripts/assets/build-equipment-models.ts
 *
 * Each part is an STL (millimetres, z up) exported from the Partdown source of the same name in equipment/cad. A part
 * is welded, simplified to within the error of its level of detail, given normals that stay sharp across creases, and
 * carried into metres, y up. Untextured materials only, so the files need no extension and no decoder. The output is
 * deterministic.
 *
 * Visual proxies: positions, sizes over all and signal states come from the scene, and the simulation reads none of
 * this. Details are typical of such equipment and were not surveyed (docs/engineering/model-assets.md).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const PARTS = join(ROOT, 'scripts/assets/equipment/stl');
const OUT = join(ROOT, 'public/models');
/** source.archive of the manifest entries written here; convert-models.ts carries such entries over. */
const ARCHIVE = 'scripts/assets/equipment';

type Vec3 = [number, number, number];
/** CAD axes (x right, y away, z up) to the model's. */
type Frame = (x: number, y: number, z: number) => Vec3;
/** +z along the direction of travel, +x to the driver's left: the frame equipment.ts stands a gate in. */
const gate: Frame = (x, y, z) => [-x, z, y];
/** The same turned half round about the mast, for the sign on the back. */
const gateBack: Frame = (x, y, z) => [x, z, -y];
/** The front toward +z: signal faces. */
const facing: Frame = (x, y, z) => [x, z, -y];

interface Piece {
  part: string;
  material: string;
  colour: string;
  frame: Frame;
}
const MODELS: Record<string, Piece[]> = {
  'crossing-gate': [
    { part: 'gate_base', material: 'concrete', colour: '#8f8b80', frame: gate },
    { part: 'gate_mast', material: 'galvanized', colour: '#8f9596', frame: gate },
    { part: 'gate_mechanism', material: 'mechanism', colour: '#7f8688', frame: gate },
    { part: 'crossbuck', material: 'sign_white', colour: '#dcdbd4', frame: gate },
    { part: 'crossbuck_text', material: 'sign_black', colour: '#141414', frame: gate },
    { part: 'crossbuck', material: 'sign_white', colour: '#dcdbd4', frame: gateBack },
    { part: 'crossbuck_text', material: 'sign_black', colour: '#141414', frame: gateBack },
    { part: 'flasher_housing', material: 'housing', colour: '#17191a', frame: gate },
    // template.ts lights these two in turn, by material name.
    { part: 'flasher_left', material: 'lamp_L', colour: '#a3140e', frame: gate },
    { part: 'flasher_right', material: 'lamp_R', colour: '#a3140e', frame: gate },
  ],
  'crossing-gate-bracket': [{ part: 'gate_counterweight', material: 'bracket', colour: '#6c7375', frame: gate }],
  'signal-head-3': [{ part: 'head_3', material: 'housing', colour: '#1d1f1e', frame: facing }],
  'signal-head-4': [{ part: 'head_4', material: 'housing', colour: '#1d1f1e', frame: facing }],
};
/** Largest distance a simplified surface may lie from the part's, millimetres. */
const ERROR = { lod1: 0.8, lod2: 6 } as const;
/** Edges sharper than this stay sharp. */
const CREASE = Math.cos((35 * Math.PI) / 180);

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const round = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;

function linear(hex: string): [number, number, number, number] {
  const channel = (i: number): number => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5), 1];
}

/** A binary STL as welded positions (millimetres) and triangles. */
function readStl(bytes: Uint8Array): { position: Float32Array; index: Uint32Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triangles = view.getUint32(80, true);
  if (bytes.length !== 84 + 50 * triangles) throw new Error('not a binary STL');
  const seen = new Map<string, number>();
  const position: number[] = [];
  const index: number[] = [];
  for (let t = 0; t < triangles; t++) {
    const corners = [0, 1, 2].map((c) => {
      const p = [0, 1, 2].map((k) => view.getFloat32(84 + 50 * t + 12 + 12 * c + 4 * k, true));
      const key = p.map((v) => Math.round(v * 1000)).join();
      let at = seen.get(key);
      if (at === undefined) {
        seen.set(key, (at = position.length / 3));
        position.push(...p);
      }
      return at;
    });
    if (new Set(corners).size === 3) index.push(...corners);
  }
  return { position: new Float32Array(position), index: new Uint32Array(index) };
}

/** Positions in metres in the model's frame, with a normal for each smooth group of faces round a vertex. */
function shade(position: Float32Array, index: Uint32Array, frame: Frame) {
  const at = (i: number): Vec3 => {
    const p = frame(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
    return [p[0] / 1000, p[1] / 1000, p[2] / 1000];
  };
  const faces: { unit: Vec3; area: number }[] = [];
  const around = new Map<number, number[]>();
  for (let f = 0; f < index.length; f += 3) {
    const [a, b, c] = [at(index[f]), at(index[f + 1]), at(index[f + 2])];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const area = Math.hypot(...n);
    faces.push({ unit: area ? [n[0] / area, n[1] / area, n[2] / area] : [0, 0, 0], area });
    for (let k = 0; k < 3; k++) {
      const list = around.get(index[f + k]) ?? [];
      list.push(f / 3);
      around.set(index[f + k], list);
    }
  }
  const outPosition: number[] = [];
  const outNormal: number[] = [];
  const outIndex: number[] = [];
  const made = new Map<string, number>();
  for (let i = 0; i < index.length; i++) {
    const own = faces[Math.floor(i / 3)];
    if (!own.area) continue;
    const sum: Vec3 = [0, 0, 0];
    for (const f of around.get(index[i])!) {
      const { unit, area } = faces[f];
      if (unit[0] * own.unit[0] + unit[1] * own.unit[1] + unit[2] * own.unit[2] < CREASE) continue;
      for (let k = 0; k < 3; k++) sum[k] += unit[k] * area;
    }
    const length = Math.hypot(...sum);
    const normal = sum.map((v) => v / length);
    const key = `${index[i]}|${normal.map((v) => Math.round(v * 500)).join()}`;
    let v = made.get(key);
    if (v === undefined) {
      made.set(key, (v = outPosition.length / 3));
      outPosition.push(...at(index[i]));
      outNormal.push(...normal);
    }
    outIndex.push(v);
  }
  return {
    position: new Float32Array(outPosition),
    normal: new Float32Array(outNormal),
    index: outPosition.length / 3 > 65535 ? new Uint32Array(outIndex) : new Uint16Array(outIndex),
  };
}

async function main(): Promise<void> {
  await MeshoptSimplifier.ready;
  const io = new NodeIO();
  const generator = 'sweetwater scripts/assets/build-equipment-models.ts';
  const entries: { file: string; source: { bytes: number }; output: { bytes: number } }[] = [];
  for (const [model, pieces] of Object.entries(MODELS))
    for (const lod of ['lod1', 'lod2'] as const) {
      const doc = new Document();
      const buffer = doc.createBuffer();
      const scene = doc.createScene(model);
      const root = doc.createNode(model);
      scene.addChild(root);
      const materials = new Map<string, ReturnType<Document['createMaterial']>>();
      const min: Vec3 = [Infinity, Infinity, Infinity];
      const max: Vec3 = [-Infinity, -Infinity, -Infinity];
      let triangles = 0;
      let vertices = 0;
      const sources = new Map<string, Uint8Array>();
      for (const { part, material, colour, frame } of pieces) {
        const bytes = new Uint8Array(readFileSync(join(PARTS, `${part}.stl`)));
        sources.set(part, bytes);
        const raw = readStl(bytes);
        const [index] = MeshoptSimplifier.simplify(raw.index, raw.position, 3, 0, ERROR[lod], ['ErrorAbsolute']);
        const mesh = shade(raw.position, index, frame);
        for (let i = 0; i < mesh.position.length; i++) {
          min[i % 3] = Math.min(min[i % 3], mesh.position[i]);
          max[i % 3] = Math.max(max[i % 3], mesh.position[i]);
        }
        triangles += mesh.index.length / 3;
        vertices += mesh.position.length / 3;
        let finish = materials.get(material);
        if (!finish) {
          finish = doc
            .createMaterial(material)
            .setBaseColorFactor(linear(colour))
            .setRoughnessFactor(0.65)
            .setMetallicFactor(0);
          materials.set(material, finish);
        }
        const accessor = (type: 'VEC3' | 'SCALAR', array: Float32Array | Uint16Array | Uint32Array) =>
          doc
            .createAccessor()
            .setType(type)
            .setArray(array as Float32Array<ArrayBuffer>)
            .setBuffer(buffer);
        const primitive = doc
          .createPrimitive()
          .setAttribute('POSITION', accessor('VEC3', mesh.position))
          .setAttribute('NORMAL', accessor('VEC3', mesh.normal))
          .setIndices(accessor('SCALAR', mesh.index))
          .setMaterial(finish);
        root.addChild(doc.createNode(part).setMesh(doc.createMesh(part).addPrimitive(primitive)));
      }
      const asset = doc.getRoot().getAsset();
      asset.generator = generator;
      const output = await io.writeBinary(doc);
      const file = `infrastructure/${model}-${lod}.glb`;
      writeFileSync(join(OUT, file), output);
      const parts = [...sources].sort(([a], [b]) => (a < b ? -1 : 1));
      const size = [0, 1, 2].map((k) => max[k] - min[k]);
      const long = size[0] > size[2] ? 0 : 2;
      const entry = {
        file,
        category: 'infrastructure',
        model,
        lod,
        source: {
          creator: 'Sweetwater equipment CAD',
          licence: 'Project work, under the terms of this repository',
          generator,
          bytes: parts.reduce((sum, [, b]) => sum + b.length, 0),
          /** Of the parts' hashes, in order of name. */
          sha256: sha256(new TextEncoder().encode(parts.map(([name, b]) => `${name} ${sha256(b)}\n`).join(''))),
          archive: ARCHIVE,
          parts: parts.map(([name]) => `${name}.stl`),
        },
        output: { bytes: output.length, sha256: sha256(output), extensionsUsed: [], extensionsRequired: [] },
        triangles,
        vertices,
        meshes: pieces.length,
        nodes: pieces.length + 1,
        materials: materials.size,
        dequantizedAccessors: 0,
        textures: [],
        bbox: { min: min.map(round), max: max.map(round) },
        size: { length: round(size[long]), width: round(size[2 - long]), height: round(size[1]) },
        longAxis: 'xyz'[long],
        front: { direction: null, basis: 'not determined: no front or rear node names' },
        lowestY: round(min[1]),
        originFromBoxCentre: { x: round(-(min[0] + max[0]) / 2), z: round(-(min[2] + max[2]) / 2) },
      };
      entries.push(entry);
      console.log(`${file}: ${triangles} triangles, ${output.length} bytes`);
    }

  const path = join(OUT, 'manifest.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as {
    totals: { files: number; sourceBytes: number; outputBytes: number };
    models: ((typeof entries)[number] & { source: { archive?: string } })[];
  };
  const models = [...manifest.models.filter((m) => m.source.archive !== ARCHIVE), ...entries];
  models.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  manifest.models = models;
  manifest.totals = {
    files: models.length,
    sourceBytes: models.reduce((sum, m) => sum + m.source.bytes, 0),
    outputBytes: models.reduce((sum, m) => sum + m.output.bytes, 0),
  };
  writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
