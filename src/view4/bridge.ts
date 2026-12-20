// Keep the two Three releases on opposite sides of a buffer boundary. The site
// owns placement, LOD, paint tiles and animation. Only r180 owns GPU resources.
import type * as Old from 'three';
import * as T from 'three4';
import type { SiteScene } from '../site/scene.ts';
import { surface } from './materials.ts';

export function bridge(site: SiteScene, scene: T.Scene, tracks: T.Texture, finish = surface) {
  const buffers = new WeakMap<Old.BufferGeometry, T.BufferGeometry>();
  const materials = new WeakMap<Old.Material, T.Material>();
  const textures = new WeakMap<Old.Texture, T.Texture>();
  const versions = new WeakMap<Old.Texture, number>();
  function texture(t: Old.Texture | null) {
    if (!t) return null;
    let target = textures.get(t);
    if (!target) {
      target = new T.Texture(t.image);
      target.colorSpace = t.encoding === 3001 ? T.SRGBColorSpace : T.NoColorSpace;
      target.flipY = t.flipY;
      target.wrapS = t.wrapS as T.Wrapping;
      target.wrapT = t.wrapT as T.Wrapping;
      target.repeat.set(t.repeat.x, t.repeat.y);
      target.anisotropy = Math.min(t.anisotropy, 8);
      textures.set(t, target);
      t.addEventListener('dispose', () => target!.dispose());
    }
    if (versions.get(t) !== t.version) {
      target.needsUpdate = true;
      versions.set(t, t.version);
    }
    return target;
  }
  function convert(g: Old.BufferGeometry) {
    let geo = buffers.get(g);
    if (geo) return geo;
    geo = new T.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) {
      geo.setAttribute(name, new T.BufferAttribute(a.array as T.TypedArray, a.itemSize, a.normalized));
    }
    if (g.index) geo.setIndex(new T.BufferAttribute(g.index.array as T.TypedArray, 1));
    buffers.set(g, geo);
    g.addEventListener('dispose', () => geo!.dispose());
    return geo;
  }
  function material(m: Old.MeshStandardMaterial, layer: string) {
    const map = texture(m.map);
    let target = materials.get(m);
    if (target) return target;
    const props = {
      map,
      alphaMap: texture(m.alphaMap),
      alphaTest: m.alphaTest,
      opacity: m.opacity,
      transparent: m.transparent,
      color: new T.Color(m.color.r, m.color.g, m.color.b),
      vertexColors: m.vertexColors,
      side: m.side as T.Side,
      depthWrite: m.depthWrite,
      polygonOffset: m.polygonOffset,
      polygonOffsetFactor: m.polygonOffsetFactor,
      polygonOffsetUnits: m.polygonOffsetUnits,
      toneMapped: m.toneMapped,
    };
    if (m.isMeshStandardMaterial) {
      const standard = new T.MeshStandardMaterial({
        ...props,
        normalMap: texture(m.normalMap),
        normalScale: new T.Vector2(m.normalScale.x, m.normalScale.y),
        roughnessMap: texture(m.roughnessMap),
        metalnessMap: texture(m.metalnessMap),
        aoMap: texture(m.aoMap),
        aoMapIntensity: m.aoMapIntensity,
        emissive: new T.Color(m.emissive.r, m.emissive.g, m.emissive.b),
        emissiveMap: texture(m.emissiveMap),
        emissiveIntensity: m.emissiveIntensity,
        roughness: m.roughness,
        metalness: m.metalness,
      });
      finish(standard, layer, tracks);
      target = standard;
    } else target = new T.MeshBasicMaterial(props);
    materials.set(m, target);
    m.addEventListener('dispose', () => target!.dispose());
    return target;
  }
  const uploaded = new WeakMap<T.InstancedBufferAttribute, number>();
  function sync(source: Old.BufferAttribute, target: T.InstancedBufferAttribute) {
    if (uploaded.get(target) === source.version) return;
    target.array.set(source.array);
    target.needsUpdate = true;
    uploaded.set(target, source.version);
  }
  const objects = new Map<Old.Mesh, T.Mesh>();
  const layers = new Map<Old.Object3D, string>(Object.entries(site.layers).map(([k, v]) => [v, k]));
  // Only the fleet fallback uses an instanced unit box directly under actors.
  // Start the grace period when the batch appears, even after a slow site load.
  let boxesAt: number | undefined;
  const alive = new Set<Old.Mesh>();
  function visit(o: Old.Object3D, layer = '') {
    layer = layers.get(o) ?? (o.name === 'actors' ? 'actors' : layer);
    if (layer === 'vegetation') return;
    const mesh = o as Old.InstancedMesh;
    if (mesh.isMesh) {
      alive.add(mesh);
      const mat = material(mesh.material as Old.MeshStandardMaterial, layer);
      let dst = objects.get(mesh);
      if (!dst) {
        const geo = convert(mesh.geometry);
        dst = mesh.isInstancedMesh ? new T.InstancedMesh(geo, mat, mesh.instanceMatrix.count) : new T.Mesh(geo, mat);
        dst.matrixAutoUpdate = false;
        dst.frustumCulled = !mesh.isInstancedMesh && mesh.frustumCulled;
        dst.renderOrder = mesh.renderOrder;
        dst.receiveShadow = true;
        dst.castShadow = mesh.castShadow || layer === 'buildings';
        scene.add(dst);
        objects.set(mesh, dst);
      }
      // Both versions share the position array, but each owns its GPU upload counter.
      if (layer === 'ortho') {
        const source = mesh.geometry.attributes.position as Old.BufferAttribute;
        const target = dst.geometry.attributes.position as T.BufferAttribute;
        if (target.version !== source.version) target.version = source.version;
      }
      dst.visible = mesh.visible;
      if (
        mesh.isInstancedMesh &&
        mesh.parent?.name === 'actors' &&
        mesh.geometry.type === 'BoxGeometry' &&
        (mesh.material as Old.MeshStandardMaterial).roughness === 0.8 &&
        mesh.count
      ) {
        boxesAt ??= performance.now();
        if (performance.now() - boxesAt < 2500) dst.visible = false;
      }
      for (let p = mesh.parent; p && dst.visible; p = p.parent) dst.visible = p.visible;
      dst.matrix.fromArray(mesh.matrixWorld.elements);
      dst.matrixWorldNeedsUpdate = true;
      if (mesh.isInstancedMesh) {
        const inst = dst as T.InstancedMesh;
        inst.count = mesh.count;
        if (inst.count && dst.visible) {
          sync(mesh.instanceMatrix, inst.instanceMatrix);
          if (mesh.instanceColor) {
            inst.instanceColor ??= new T.InstancedBufferAttribute(new Float32Array(mesh.instanceColor.count * 3), 3);
            sync(mesh.instanceColor, inst.instanceColor);
          }
        }
      }
    }
    for (const c of o.children) visit(c, layer);
  }
  return () => {
    alive.clear();
    site.scene.updateMatrixWorld();
    visit(site.scene);
    for (const [m, obj] of objects)
      if (!alive.has(m)) {
        scene.remove(obj);
        if (obj instanceof T.InstancedMesh) obj.dispose();
        objects.delete(m);
      }
  };
}
