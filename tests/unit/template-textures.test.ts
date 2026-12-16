import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ModelAsset } from '../../src/rendering/three/model-assets.ts';
import { Template } from '../../src/site/actors/template.ts';

/** A model of two boxes, each with its own textured material: image 0 and image 1 of the file. */
function asset(): { asset: ModelAsset; maps: THREE.Texture[]; images: object[] } {
  const scene = new THREE.Group();
  const images = [
    { width: 2048, height: 2048 },
    { width: 512, height: 512 },
  ];
  const maps = images.map((image) => new THREE.Texture(image as unknown as HTMLImageElement));
  maps.forEach((map, i) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map }));
    mesh.position.z = i * 2;
    scene.add(mesh);
  });
  const textures = maps.map((texture, image) => ({ texture, image }));
  return { asset: { url: 'test.glb', scene, extensionsUsed: [], textures, dispose: () => undefined }, maps, images };
}

const shared = {
  flat: new THREE.MeshStandardMaterial({ vertexColors: true }),
  paint: new THREE.MeshStandardMaterial(),
  lamp: new THREE.MeshBasicMaterial(),
};

describe('a template releases the textures it does not draw', () => {
  it('lets go of an image drawn flat in its mean colour and keeps the one it draws', () => {
    const { asset: a, maps, images } = asset();
    const disposed: THREE.Texture[] = [];
    for (const m of maps) m.addEventListener('dispose', () => disposed.push(m));
    const template = new Template(a, new THREE.Group(), shared, {
      forward: '+z',
      centre: true,
      castShadow: false,
      flatten: new Map([[0, [200, 180, 20]]]),
    });
    expect(template.triangles).toBe(24);
    expect(disposed).toEqual([maps[0]]);
    expect(maps[0].image).toBeNull();
    expect(maps[1].image).toBe(images[1]);
  });

  it('keeps every image of a model drawn with its textures', () => {
    const { asset: a, maps, images } = asset();
    new Template(a, new THREE.Group(), shared, { forward: '+z', centre: true, castShadow: false });
    expect(maps.map((m) => m.image)).toEqual(images);
  });
});
