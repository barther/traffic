// The model library of the site scene: loads the converted models (public/models, by their manifest) with the
// CSP-safe loader, prepares each as a Template, and hands out the best one available for a level of detail.
//
// Progressive: nothing is loaded until something asks for it. A model's light file (lod2) is loaded first and its
// detailed file (lod1) only when an instance comes near the camera; until a file is there the caller draws the next
// lighter thing (lod2, or a plain box). Detailed templates that have drawn nothing for a while are released again.
//
// Everything on the GPU that vehicles, trains and equipment are drawn with is owned here, per model and never per
// instance, so releasing it is one call (clear) and renderer.info returns to what it was.
import * as THREE from 'three';
import { dressFreight } from './freight.ts';
import { loadModelAsset, type ModelAsset } from '../../rendering/three/model-assets.ts';
import { fileOf, fitOf, type Lod, type Manifest } from './fleet.ts';
import { Template, type SharedMaterials, type TemplateOptions } from './template.ts';

export interface LibraryStats {
  /** Templates ready, by level of detail. */
  lod1: number;
  lod2: number;
  loading: number;
  failed: string[];
  /** Draw calls and triangles of the instances submitted in the last frame (shadow passes not counted). */
  calls: number;
  triangles: number;
  boxes: number;
  /** Bytes of model files fetched so far. */
  bytes: number;
}

type Entry = { state: 'loading' } | { state: 'ready'; template: Template } | { state: 'failed'; error: string };

/** Milliseconds before a manifest request that failed may be made again. */
export const MANIFEST_RETRY_MS = 5000;

/** Seconds a detailed template may go unused before it is released, unless the library is given another time. */
const EVICT_AFTER = 20;

/** Models made in code rather than read from a file of public/models; each is its own chunk of the page. */
const MADE: Readonly<Record<string, ((detail: boolean) => Promise<ModelAsset>) | undefined>> = {
  'diesel-locomotive': (d) => import('./road-diesel.ts').then((m) => m.roadDiesel(d)),
  'rail-covered-hopper': (d) => import('./covered-hopper.ts').then((m) => m.coveredHopper(d, 3)),
  'rail-covered-hopper-2': (d) => import('./covered-hopper.ts').then((m) => m.coveredHopper(d, 2)),
};

export class ModelLibrary {
  manifest: Manifest | null = null;
  readonly shared: SharedMaterials & { box: THREE.Material };
  private readonly entries = new Map<string, Entry>();
  private readonly parent: THREE.Object3D;
  private readonly base: string;
  private generation = 0;
  private manifestRequest: Promise<void> | null = null;
  private bytes = 0;
  private boxes: THREE.InstancedMesh | null = null;
  private boxCount = 0;
  private boxGeometry: THREE.BufferGeometry | null = null;
  private last = { calls: 0, triangles: 0 };
  /** Called when a file has loaded or failed, so the page can report it. */
  onChange: (() => void) | null = null;

  private readonly evictAfter: number;

  constructor(parent: THREE.Object3D, evictAfter = EVICT_AFTER, base = '/models/') {
    this.parent = parent;
    this.base = base;
    this.evictAfter = evictAfter;
    this.shared = {
      flat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 }),
      paint: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.22 }),
      lamp: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      box: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
    };
  }

  /**
   * Fetches the manifest once. Models can be asked for before it has arrived: they are simply not there yet. A request
   * that fails is logged, and the manifest is asked for again by the first caller after MANIFEST_RETRY_MS, so a
   * transient failure does not leave the scene without models for good.
   */
  loadManifest(): Promise<void> {
    this.manifestRequest ??= fetch(`${this.base}manifest.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`${this.base}manifest.json answered ${r.status}`);
        return r.json() as Promise<Manifest>;
      })
      .then((m) => {
        this.manifest = m;
        this.onChange?.();
      })
      .catch((e: unknown) => {
        console.error(e instanceof Error ? e.message : String(e));
        // Clearing model instances does not cancel the shared manifest retry.
        setTimeout(() => {
          this.manifestRequest = null;
        }, MANIFEST_RETRY_MS);
        throw e;
      });
    return this.manifestRequest;
  }

  private options(model: string, lod: Lod): TemplateOptions {
    if (MADE[model]) return { forward: '+z', centre: true, castShadow: true };
    const f = fileOf(this.manifest!, model, lod);
    const vehicle = f.category !== 'infrastructure';
    return {
      forward: f.front.direction === '+x' ? '+x' : '+z',
      centre: vehicle,
      castShadow: true,
      // A road vehicle's model is made as long and as wide as the simulated vehicle it draws (fleet.ts, fit.ts).
      fit: f.category === 'road' ? (box) => fitOf(model, box) : undefined,
    };
  }

  private start(model: string, lod: Lod): void {
    const key = `${model}/${lod}`;
    if (!this.manifest || this.entries.has(key)) return;
    const made = MADE[model];
    const file = made ? null : fileOf(this.manifest, model, lod);
    // A model with one file serves both levels: share the entry.
    const actual = file ? `${model}/${file.lod === 'lod1' ? 'lod1' : 'lod2'}` : key;
    if (actual !== key && this.entries.has(actual)) {
      this.entries.set(key, this.entries.get(actual)!);
      return;
    }
    const entry: Entry = { state: 'loading' };
    this.entries.set(key, entry);
    const generation = this.generation;
    // Every key that shares the entry (a model with one file serves both levels) is given the same new entry, so that
    // the keys still share one: eviction (end, trim) keeps a template another level draws with by that identity.
    const settle = (next: Entry): void => {
      for (const [k, e] of this.entries) if (e === entry) this.entries.set(k, next);
    };
    const failed = (e: unknown): void => {
      const error = e instanceof Error ? e.message : String(e);
      settle({ state: 'failed', error });
      console.error(error);
      this.onChange?.();
    };
    const assetReady = made ? made(lod === 'lod1') : loadModelAsset(this.base + file!.file);
    assetReady.then(
      (asset) => {
        if (generation !== this.generation) {
          asset.dispose();
          return;
        }
        let template: Template;
        try {
          if (!made && model.startsWith('rail-') && model !== 'rail-tank-wagon')
            dressFreight(asset, model, lod === 'lod1');
          template = new Template(asset, this.parent, this.shared, this.options(model, lod));
        } catch (e) {
          asset.dispose();
          failed(e);
          return;
        }
        settle({ state: 'ready', template });
        if (file) this.bytes += this.sizeOf(file.file);
        this.onChange?.();
      },
      (e: unknown) => {
        if (generation !== this.generation) return;
        failed(e);
      },
    );
  }

  private sizeOf(file: string): number {
    const m = this.manifest?.models.find((x) => x.file === file) as { output?: { bytes?: number } } | undefined;
    return m?.output?.bytes ?? 0;
  }

  /**
   * The template to draw a model with now, given the level of detail wanted: that level if it is loaded, otherwise the
   * light one, otherwise null (draw a box). Starts loading whatever is missing.
   */
  get(model: string, want: Lod, now: number): Template | null {
    if (!this.manifest) {
      // A failure is logged by loadManifest; until the manifest is there, boxes are drawn.
      this.loadManifest().catch(() => undefined);
      return null;
    }
    let found: Template | null = null;
    const light = this.entries.get(`${model}/lod2`);
    if (!light) this.start(model, 'lod2');
    else if (light.state === 'ready') found = light.template;
    if (want === 'lod1' && found) {
      const fine = this.entries.get(`${model}/lod1`);
      if (!fine) this.start(model, 'lod1');
      else if (fine.state === 'ready') found = fine.template;
    }
    if (found) found.lastUsed = now;
    return found;
  }

  /** Starts loading the light file of every model named, without waiting for a vehicle to need it. */
  preload(models: readonly string[]): void {
    this.loadManifest().then(
      () => models.forEach((m) => this.start(m, 'lod2')),
      () => undefined,
    );
  }

  /** Whether a model's file at a level is loaded. */
  ready(model: string, lod: Lod): boolean {
    return this.entries.get(`${model}/${lod}`)?.state === 'ready';
  }

  /** The loaded template of a model at a level, without asking for it to be loaded or marking it used. */
  peek(model: string, lod: Lod): Template | null {
    const e = this.entries.get(`${model}/${lod}`);
    return e?.state === 'ready' ? e.template : null;
  }

  private templates(): Set<Template> {
    const out = new Set<Template>();
    for (const e of this.entries.values()) if (e.state === 'ready') out.add(e.template);
    return out;
  }

  begin(): void {
    for (const t of this.templates()) t.begin();
    this.boxCount = 0;
  }

  /** A plain box, for a vehicle beyond the far limit or one whose model has not arrived. */
  box(world: THREE.Matrix4, colour: THREE.Color): void {
    if (!this.boxes || this.boxCount === this.boxes.instanceMatrix.count) {
      const old = this.boxes;
      const capacity = old ? old.instanceMatrix.count * 2 : 16;
      this.boxGeometry ??= new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      const mesh = new THREE.InstancedMesh(this.boxGeometry, this.shared.box, capacity);
      mesh.instanceColor = new THREE.BufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      if (old) {
        (mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
        (mesh.instanceColor.array as Float32Array).set(old.instanceColor!.array as Float32Array);
        this.parent.remove(old);
        old.dispose();
      }
      this.boxes = mesh;
      this.parent.add(mesh);
    }
    this.boxes.setMatrixAt(this.boxCount, world);
    this.boxes.instanceColor!.setXYZ(this.boxCount, colour.r, colour.g, colour.b);
    this.boxCount++;
  }

  /** Ends the frame, and releases detailed templates that have not been drawn for a while. */
  end(now: number): void {
    let calls = 0;
    let triangles = 0;
    for (const t of this.templates()) {
      const r = t.end();
      calls += r.calls;
      triangles += r.triangles;
    }
    if (this.boxes) {
      this.boxes.count = this.boxCount;
      this.boxes.visible = this.boxCount > 0;
      this.boxes.instanceMatrix.needsUpdate = true;
      this.boxes.instanceColor!.needsUpdate = true;
      if (this.boxCount) {
        calls++;
        triangles += 12 * this.boxCount;
      }
    }
    this.last = { calls, triangles };
    for (const [key, e] of this.entries) {
      if (e.state !== 'ready' || !key.endsWith('/lod1') || now - e.template.lastUsed < this.evictAfter) continue;
      // A model with one file is its own light level: keep it.
      if (this.entries.get(key.replace(/lod1$/, 'lod2')) === e) continue;
      e.template.dispose();
      this.entries.delete(key);
      this.onChange?.();
    }
  }

  /** What each loaded template is and what it lets a renderer move: for the model table and the tests. */
  describe(): {
    model: string;
    lod: string;
    drawCalls: number;
    triangles: number;
    length: number;
    width: number;
    height: number;
    spin: number;
    steer: number;
    yaw: number;
  }[] {
    const seen = new Set<Template>();
    const out = [];
    for (const [key, e] of this.entries) {
      if (e.state !== 'ready' || seen.has(e.template)) continue;
      seen.add(e.template);
      const [model, lod] = key.split('/');
      const t = e.template;
      out.push({ model, lod, drawCalls: t.drawCalls, triangles: t.triangles, ...t.size, ...t.moves });
    }
    return out;
  }

  /** Releases every detailed template that drew nothing in the frame just ended; it loads again when asked for. */
  trim(now: number): void {
    for (const [key, e] of this.entries) {
      if (e.state !== 'ready' || !key.endsWith('/lod1') || e.template.lastUsed >= now) continue;
      if (this.entries.get(key.replace(/lod1$/, 'lod2')) === e) continue;
      e.template.dispose();
      this.entries.delete(key);
    }
  }

  stats(): LibraryStats {
    const s: LibraryStats = {
      lod1: 0,
      lod2: 0,
      loading: 0,
      failed: [],
      calls: this.last.calls,
      triangles: this.last.triangles,
      boxes: this.boxCount,
      bytes: this.bytes,
    };
    const seen = new Set<Entry>();
    for (const [key, e] of this.entries) {
      if (seen.has(e)) continue;
      seen.add(e);
      if (e.state === 'loading') s.loading++;
      else if (e.state === 'failed') s.failed.push(`${key}: ${e.error}`);
      else if (key.endsWith('/lod1')) s.lod1++;
      else s.lod2++;
    }
    return s;
  }

  /**
   * Releases every loaded model and everything drawn with it. Files still on their way are dropped when they arrive.
   * The library can be used again afterwards: models load again when asked for.
   */
  clear(): void {
    this.generation++;
    for (const t of this.templates()) t.dispose();
    this.entries.clear();
    if (this.boxes) {
      this.parent.remove(this.boxes);
      this.boxes.dispose();
      this.boxes = null;
    }
    this.boxGeometry?.dispose();
    this.boxGeometry = null;
    this.boxCount = 0;
    for (const m of Object.values(this.shared)) m.dispose();
    this.last = { calls: 0, triangles: 0 };
  }
}
