// Loads a converted visualization model (docs/engineering/model-assets.md) with three.js r128's GLTFLoader in a way
// the site's Content-Security-Policy allows: no WebAssembly, no worker, no eval and no fetch() of a blob: or data:
// URL. It reads only plain glTF 2.0 binaries, as scripts/assets/convert-models.ts writes them (float vertex
// attributes, PNG or JPEG textures, no required extension); a file that still needs a decoder is refused.
//
// The one thing r128 does that the policy blocks is its texture path in Chromium: GLTFLoader hands embedded images to
// ImageBitmapLoader, which fetch()es a blob: URL, and connect-src 'self' refuses that. The plugin below loads every
// texture through TextureLoader instead, which sets the blob: URL on an <img>; img-src allows blob:. That is also the
// path r128 itself takes in Firefox, so every browser runs the same code.
//
// Nothing here knows about the simulation. The models are generic visual proxies and the page's vehicles are still
// built from boxes (vehicles.ts, railroad.ts).
import * as THREE from 'three';
import {
  GLTFLoader,
  type GLTF,
  type GLTFLoaderPlugin,
  type GLTFParser,
} from 'three/examples/jsm/loaders/GLTFLoader.js';

/** A texture of a loaded model and the glTF image it was decoded from. */
export interface ModelTexture {
  texture: THREE.Texture;
  /** Index of the image in the file's `images` list. */
  image: number;
}

export interface ModelAsset {
  url: string;
  /** The model as the file describes it: its own axes (y up), units (metres), node names, hierarchy and transforms. */
  scene: THREE.Group;
  /** `extensionsUsed` of the file. three.js r128 ignores the material extensions it does not implement. */
  extensionsUsed: string[];
  /** Every texture the loader created for this model. */
  textures: ModelTexture[];
  /**
   * Releases every geometry, material and texture the loader created for this model, and takes the model out of its
   * parent. The caller removes nothing else by hand. Safe to call twice.
   */
  dispose(): void;
}

/** The parts of a glTF document read here. */
interface GltfJson {
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  textures?: { source?: number }[];
  images?: { mimeType?: string; uri?: string; bufferView?: number }[];
}

const NATIVE_IMAGES = ['image/png', 'image/jpeg'];

/** Why a document cannot be loaded without a decoder, or null when it can. */
function refusal(json: GltfJson): string | null {
  if (json.extensionsRequired?.length) return `it requires ${json.extensionsRequired.join(', ')}`;
  for (const image of json.images ?? [])
    if (image.bufferView === undefined || !NATIVE_IMAGES.includes(image.mimeType ?? ''))
      return 'it has an image that is not an embedded PNG or JPEG';
  return null;
}

const failure = (url: string, reason: unknown): Error =>
  new Error(`Model ${url} did not load: ${reason instanceof Error ? reason.message : 'the request failed'}`);

/** Loads one converted model. Rejects, creating nothing, when the file is missing or is not a plain glTF binary. */
export function loadModelAsset(url: string): Promise<ModelAsset> {
  const textures: ModelTexture[] = [];
  // Once the load has failed, a texture that arrives late is released at once: nothing will ever hold it.
  let failed = false;
  const loader = new GLTFLoader();
  loader.register((parser: GLTFParser): GLTFLoaderPlugin => {
    const json = parser.json as GltfJson;
    const images = new THREE.TextureLoader();
    const plugin: GLTFLoaderPlugin & { name: string } = {
      name: 'SWEETWATER_img_textures',
      beforeRoot() {
        const why = refusal(json);
        return why === null
          ? null
          : Promise.reject(new Error(`${why}; convert it with scripts/assets/convert-models.ts`));
      },
      loadTexture(index: number) {
        const image = json.textures?.[index]?.source;
        const source = image === undefined ? undefined : json.images?.[image];
        if (image === undefined || source === undefined) return null;
        return parser.loadTextureImage(index, source, images).then((texture) => {
          if (failed) texture.dispose();
          else textures.push({ texture, image });
          return texture;
        });
      },
    };
    return plugin;
  });
  return new Promise<ModelAsset>((resolve, reject) => {
    const disposeTextures = (): void => {
      for (const t of textures) t.texture.dispose();
    };
    loader.load(
      url,
      (gltf: GLTF) => {
        const json = gltf.parser.json as GltfJson;
        resolve(modelAsset(url, gltf.scene, json.extensionsUsed ?? [], textures));
      },
      undefined,
      (e: unknown) => {
        failed = true;
        disposeTextures();
        reject(failure(url, e));
      },
    );
  });
}

function modelAsset(url: string, scene: THREE.Group, extensionsUsed: string[], textures: ModelTexture[]): ModelAsset {
  let disposed = false;
  return {
    url,
    scene,
    extensionsUsed,
    textures,
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.parent?.remove(scene);
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const used = new Set<THREE.Texture>(textures.map((t) => t.texture));
      scene.traverse((o) => {
        const mesh = o as Partial<THREE.Mesh>;
        if (mesh.geometry) geometries.add(mesh.geometry);
        for (const m of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [])
          materials.add(m);
      });
      for (const m of materials)
        for (const value of Object.values(m)) if (value instanceof THREE.Texture) used.add(value);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of used) t.dispose();
    },
  };
}
