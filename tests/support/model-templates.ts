// The converted vehicle models (public/models) prepared for drawing as the page prepares them, but in Node: each file
// is read with glTF-Transform, rebuilt as a three.js scene of the same nodes, names, transforms and vertices (no
// textures: they do not change a shape), and handed to the scene's own Template (src/site/actors/template.ts) with the
// fit the page gives it. What a test then measures is the geometry the page draws, vertex for vertex.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO, type Node as GltfNode } from '@gltf-transform/core';
import * as THREE from 'three';
import type { ModelAsset } from '../../src/rendering/three/model-assets.ts';
import { fileOf, fitOf, type Lod, type Manifest } from '../../src/site/actors/fleet.ts';
import { dressFreight } from '../../src/site/actors/freight.ts';
import { REST, Template, type InstancePose, type SharedMaterials } from '../../src/site/actors/template.ts';
import { ROOT } from './legacy.ts';

export const MANIFEST = JSON.parse(readFileSync(resolve(ROOT, 'public/models/manifest.json'), 'utf8')) as Manifest;

const io = new NodeIO();
const WHITE = new THREE.Color(1, 1, 1);
const COLOURS = { body: WHITE, tint: WHITE, brake: WHITE, head: WHITE, lampA: WHITE, lampB: WHITE };

function shared(): SharedMaterials {
  return {
    flat: new THREE.MeshStandardMaterial({ vertexColors: true }),
    paint: new THREE.MeshStandardMaterial(),
    lamp: new THREE.MeshBasicMaterial(),
  };
}

/** A file of public/models as a three.js scene: nodes, names, transforms, positions, normals and indices. */
async function sceneOf(file: string): Promise<ModelAsset> {
  const doc = await io.read(resolve(ROOT, 'public/models', file));
  const scene = new THREE.Group();
  const textures: ModelAsset['textures'] = [];
  const images = doc.getRoot().listTextures();
  const build = (node: GltfNode): THREE.Object3D => {
    const obj = new THREE.Object3D();
    obj.name = node.getName();
    obj.position.fromArray(node.getTranslation());
    obj.quaternion.fromArray(node.getRotation());
    obj.scale.fromArray(node.getScale());
    const mesh = node.getMesh();
    for (const prim of mesh?.listPrimitives() ?? []) {
      const g = new THREE.BufferGeometry();
      const position = prim.getAttribute('POSITION')!;
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position.getArray()!), 3));
      const normal = prim.getAttribute('NORMAL');
      if (normal) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normal.getArray()!), 3));
      const index = prim.getIndices();
      if (index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(index.getArray()!), 1));
      const from = prim.getMaterial();
      const material = new THREE.MeshStandardMaterial();
      material.name = from?.getName() ?? '';
      const image = from?.getBaseColorTexture();
      if (image) {
        // Only that the material is textured matters to the template, and which image it is.
        material.map = new THREE.Texture();
        textures.push({ texture: material.map, image: images.indexOf(image) } as ModelAsset['textures'][number]);
      }
      obj.add(new THREE.Mesh(g, material));
    }
    for (const child of node.listChildren()) obj.add(build(child));
    return obj;
  };
  for (const node of doc.getRoot().listScenes()[0].listChildren()) scene.add(build(node));
  return { url: file, scene, extensionsUsed: [], textures, dispose: () => undefined };
}

export interface BuiltTemplate {
  template: Template;
  /** Where the template's instanced meshes are added. */
  parent: THREE.Group;
}

/** The template of a model at a level of detail, fitted as the page fits it (or as supplied, with `fitted` false). */
export async function templateOf(model: string, lod: Lod, fitted = true): Promise<BuiltTemplate> {
  const f = fileOf(MANIFEST, model, lod);
  const parent = new THREE.Group();
  const asset = await sceneOf(f.file);
  if (fitted && model.startsWith('rail-well')) dressFreight(asset, model, false);
  const template = new Template(asset, parent, shared(), {
    forward: f.front.direction === '+x' ? '+x' : '+z',
    centre: true,
    castShadow: false,
    fit: fitted ? (box) => fitOf(model, box) : undefined,
  });
  return { template, parent };
}

export interface DrawnPoint {
  x: number;
  y: number;
  z: number;
  /** The template node the point's part hangs from, and its kind ('root', 'spin', 'yaw', ...). */
  node: number;
  kind: string;
  /** Whether the part is the trailer or hangs from it. */
  trailer: boolean;
}

/**
 * Every vertex of one instance of a template as drawn with a pose, in the template's own frame (x to the left, y up,
 * z forward, origin on the ground under the middle of the model), or in the frame `world` puts it.
 */
export function drawnPoints(
  built: BuiltTemplate,
  pose: InstancePose = REST,
  world = new THREE.Matrix4(),
): DrawnPoint[] {
  const { template } = built;
  template.begin();
  template.add(world, pose, COLOURS);
  template.end();
  const parts = (template as unknown as { parts: { node: number; mesh: THREE.InstancedMesh }[] }).parts;
  const out: DrawnPoint[] = [];
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (const part of parts) {
    if (!part.mesh.count) continue;
    part.mesh.getMatrixAt(0, m);
    const position = part.mesh.geometry.attributes.position;
    let trailer = false;
    for (let p = part.node; p > 0; p = template.nodes[p].parent) if (template.nodes[p].kind === 'yaw') trailer = true;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(m);
      out.push({ x: v.x, y: v.y, z: v.z, node: part.node, kind: template.nodes[part.node].kind, trailer });
    }
  }
  return out;
}
