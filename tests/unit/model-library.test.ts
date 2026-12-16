// The site scene's model library (src/site/actors/library.ts) when loading goes wrong, with the file loader and the
// template replaced by stand-ins: a template that cannot be made from a file marks the model failed and releases the
// file, and a manifest that could not be fetched is asked for again after a pause.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loads = vi.hoisted(() => ({ disposed: [] as string[], throwFor: new Set<string>() }));

vi.mock('../../src/rendering/three/model-assets.ts', () => ({
  loadModelAsset: (url: string) =>
    Promise.resolve({
      url,
      scene: null,
      extensionsUsed: [],
      textures: [],
      dispose: () => loads.disposed.push(url),
    }),
}));

vi.mock('../../src/site/actors/template.ts', () => ({
  Template: class {
    lastUsed = 0;
    disposed = false;
    constructor(asset: { url: string }) {
      if (loads.throwFor.has(asset.url)) throw new Error(`cannot make a template of ${asset.url}`);
    }
    dispose(): void {
      this.disposed = true;
    }
  },
}));

const { ModelLibrary, MANIFEST_RETRY_MS } = await import('../../src/site/actors/library.ts');

const entry = (model: string, file: string) => ({
  file,
  category: 'infrastructure',
  model,
  lod: 'lod2',
  triangles: 1,
  textures: [],
  bbox: { min: [0, 0, 0], max: [1, 1, 1] },
  size: { length: 1, width: 1, height: 1 },
  longAxis: 'x',
  front: { direction: '+x' },
  lowestY: 0,
});
const MANIFEST = { models: [entry('good', 'good.glb'), entry('bad', 'bad.glb')] };

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('the model library when loading goes wrong', () => {
  let errors: unknown[];
  beforeEach(() => {
    loads.disposed.length = 0;
    loads.throwFor.clear();
    errors = [];
    vi.spyOn(console, 'error').mockImplementation((e: unknown) => void errors.push(e));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('a template that cannot be made marks the model failed and releases its file; the others load', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(MANIFEST))));
    loads.throwFor.add('/models/bad.glb');
    const lib = new ModelLibrary(new THREE.Group());
    await lib.loadManifest();
    expect(lib.get('bad', 'lod2', 0)).toBeNull();
    expect(lib.get('good', 'lod2', 0)).toBeNull();
    await settle();
    expect(lib.stats().failed).toEqual(['bad/lod2: cannot make a template of /models/bad.glb']);
    expect(lib.stats().loading).toBe(0);
    expect(loads.disposed).toEqual(['/models/bad.glb']);
    expect(lib.ready('good', 'lod2')).toBe(true);
    expect(lib.get('good', 'lod2', 1)).not.toBeNull();
  });

  it('a manifest request that fails is logged and made again after a pause, not cached for good', async () => {
    vi.useFakeTimers();
    let answers = 0;
    vi.stubGlobal('fetch', () =>
      Promise.resolve(++answers === 1 ? new Response('busy', { status: 503 }) : new Response(JSON.stringify(MANIFEST))),
    );
    const lib = new ModelLibrary(new THREE.Group());
    await expect(lib.loadManifest()).rejects.toThrow(/answered 503/);
    expect(errors).toEqual(['/models/manifest.json answered 503']);
    // Asked for every frame meanwhile: the same failed request, no new one.
    for (let i = 0; i < 10; i++) expect(lib.get('good', 'lod2', i)).toBeNull();
    await settle();
    expect(answers).toBe(1);
    lib.clear();
    vi.advanceTimersByTime(MANIFEST_RETRY_MS);
    expect(lib.get('good', 'lod2', 11)).toBeNull();
    await vi.waitFor(() => expect(lib.manifest).not.toBeNull());
    expect(answers).toBe(2);
  });
});
