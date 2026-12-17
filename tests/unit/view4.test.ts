import * as Old from 'three';
import * as T from 'three4';
import { it, expect } from 'vitest';
import { resolutionControl } from '../../src/view4/resolution.ts';
import { bridge } from '../../src/view4/bridge.ts';
import type { SiteScene } from '../../src/site/scene.ts';

it('ignores tab gaps and recovers at 30 Hz', () => {
  const tick = resolutionControl();
  let t = 0;
  tick(t, false);
  for (let i = 0; i < 29; i++) tick((t += 33), false);
  expect(tick((t += 30000), false)).toBe(1);
  expect(tick((t += 33), false)).toBe(1);
  for (let i = 0; i < 30; i++) tick((t += 55), false);
  expect(tick(t, true)).toBeCloseTo(0.9);
  for (let i = 0; i < 31; i++) tick((t += 1000 / 30), false);
  expect(tick(t, false)).toBe(1);
});

it('keeps PBR maps and uploads only changed instance attributes', () => {
  const scene = new Old.Scene();
  const map = new Old.Texture();
  const mat = new Old.MeshStandardMaterial({
    normalMap: map,
    roughnessMap: map,
    metalnessMap: map,
    aoMap: map,
    emissiveMap: map,
    emissiveIntensity: 0.6,
  });
  const src = new Old.InstancedMesh(new Old.BoxGeometry(), mat, 1);
  src.setColorAt(0, new Old.Color(0xff0000));
  scene.add(src);
  const modern = new T.Scene();
  const sync = bridge({ scene, layers: {} } as SiteScene, modern, new T.Texture());
  sync();
  const dst = modern.children[0] as T.InstancedMesh;
  const out = dst.material as T.MeshStandardMaterial;
  expect(out.normalMap).toBeInstanceOf(T.Texture);
  expect([out.roughnessMap, out.metalnessMap, out.aoMap, out.emissiveMap].every((m) => m === out.normalMap)).toBe(true);
  expect(out.emissiveIntensity).toBe(0.6);
  const version = dst.instanceMatrix.version;
  const colour = dst.instanceColor!.version;
  sync();
  expect(dst.instanceMatrix.version).toBe(version);
  expect(dst.instanceColor!.version).toBe(colour);
  src.setColorAt(0, new Old.Color(0x00ff00));
  src.instanceColor!.needsUpdate = true;
  sync();
  expect(dst.instanceMatrix.version).toBe(version);
  expect(dst.instanceColor!.version).toBe(colour + 1);
  expect(dst.instanceColor!.getY(0)).toBe(1);
});
