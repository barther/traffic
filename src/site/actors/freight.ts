// Finish the supplied GLBs in their native +z frame before Template merges them.
// The castings use the actual positions of the four animated axle nodes.
import * as T from 'three';
import type { ModelAsset } from '../../rendering/three/model-assets.ts';

export function dressFreight(asset: ModelAsset, model: string, detail: boolean) {
  const axles: T.Vector3[] = [];
  const scene = asset.scene;
  const stack = model.startsWith('rail-well');
  const oldFrames: T.Mesh[] = [];
  scene.traverse((o) => {
    if (/^wheelset_\d+$/.test(o.name)) axles.push(o.position);
    const m = (o as T.Mesh).material as T.MeshStandardMaterial;
    if (m?.name === 'wheel_tread' || m?.name === 'wheel_steel')
      m.color.setHex(m.name === 'wheel_tread' ? 0x696460 : 0x393332).convertSRGBToLinear();
    if (stack && (m?.name === 'truck_steel' || m?.name === 'brake_rust')) oldFrames.push(o as T.Mesh);
    if (m?.name === 'truck_steel') m.color.setHex(0x343133).convertSRGBToLinear();
  });
  if (axles.length !== 4) return;
  axles.sort((a, b) => a.z - b.z);
  // Well platforms share a truck at each internal articulation. Separate the
  // castings from the fixed sill so they can travel with the axle pair.
  if (oldFrames.length) {
    // Detached GLB parts will be invisible to Template and asset disposal. Keep
    // resources still used by another mesh. The asset owns the textures.
    const geometries = new Set(oldFrames.map((frame) => frame.geometry));
    const materials = new Set(oldFrames.flatMap((frame) => frame.material));
    for (const frame of oldFrames) frame.parent?.remove(frame);
    scene.traverse((object) => {
      if (!(object instanceof T.Mesh)) return;
      geometries.delete(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material])
        materials.delete(material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }
  const trucks = stack
    ? [-1, 1].map((sign, i) => {
        const node = new T.Group();
        node.name = 'well_truck_' + i;
        node.position.z = (sign * (axles[3].z + axles[2].z)) / 2;
        scene.add(node);
        return node;
      })
    : null;
  const cube = new T.BoxGeometry();
  const bearing = new T.CylinderGeometry(1, 1, 1, 12);
  const steel = new T.MeshStandardMaterial({ color: new T.Color(0x403936).convertSRGBToLinear() });
  const rust = new T.MeshStandardMaterial({ color: new T.Color(0x755440).convertSRGBToLinear() });
  const dark = new T.MeshStandardMaterial({ color: new T.Color(0x242227).convertSRGBToLinear() });
  function piece(
    mat: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    g: T.BufferGeometry = cube,
  ) {
    const m = new T.Mesh(g, mat);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    const truck = mat.userData.railVariant === undefined ? trucks?.[z > 0 ? 1 : 0] : undefined;
    if (truck) {
      m.position.z -= truck.position.z;
      truck.add(m);
    } else scene.add(m);
    return m;
  }
  for (const s of [-1, 1]) {
    for (const i of [0, 2]) {
      const z = (axles[i].z + axles[i + 1].z) / 2,
        y = axles[i].y;
      piece(steel, s * 1.07, y + 0.22, z, 0.26, 0.19, 2.28);
      piece(dark, s * 1.1, y - 0.015, z, 0.24, 0.42, 0.59);
      for (const e of [-1, 1]) {
        piece(steel, s * 1.1, y - 0.09, z + e * 0.49, 0.24, 0.13, 0.67).rotation.x = -e * 0.44;
        if (detail)
          for (let j = 0; j < 6; j++) piece(rust, s * 1.21, y - 0.19 + j * 0.066, z + e * 0.135, 0.11, 0.035, 0.21);
      }
    }
    for (const { y, z } of axles) {
      piece(steel, s * 1.09, y + 0.06, z, 0.26, 0.4, 0.42);
      piece(rust, s * 1.24, y, z, 0.132, 0.13, 0.132, bearing).rotation.z = Math.PI / 2;
    }
  }
  if (trucks) {
    for (const truck of trucks) {
      piece(dark, 0, 0.81, truck.position.z, 2.18, 0.29, 0.56);
      piece(steel, 0, 1.03, truck.position.z, 0.78, 0.24, 0.69);
      const coupler = new T.Mesh(cube, rust);
      coupler.position.set(0, 0.93, Math.sign(truck.position.z) * 9.91);
      coupler.scale.set(0.36, 0.28, 0.78);
      scene.add(coupler);
    }
  }
  if (!stack) {
    const end = new T.Box3().setFromObject(scene).max.z;
    // Continuous centre sill and knuckle faces at the ends of the car pitch.
    piece(dark, 0, 1.05, 0, 0.49, 0.25, 2 * end - 1.4);
    for (const s of [-1, 1]) {
      piece(steel, 0, 0.9, s * (end - 0.49), 0.27, 0.24, 0.91);
      piece(rust, 0, 0.91, s * (end - 0.15), 0.44, 0.32, 0.3);
      if (!detail) continue;
      piece(dark, 0.47, 0.75, s * (end - 0.38), 0.068, 0.51, 0.08).rotation.z = 0.34;
      const x = model === 'rail-boxcar' ? 1.665 : 1.52;
      for (const dz of [1.12, 1.57]) piece(steel, x * s, 1.7, s * (end - dz), 0.046, 1.71, 0.047);
      for (let j = 0; j < 6; j++) piece(steel, x * s, 0.91 + 0.32 * j, s * (end - 1.345), 0.052, 0.035, 0.46);
    }
  }
  if (!detail) return;
  if (model === 'rail-boxcar') {
    const oxide = new T.MeshStandardMaterial({ color: new T.Color(0x87382c).convertSRGBToLinear() });
    for (const s of [-1, 1]) {
      // Plug door rails, recessed panels, locking rods and latch handles.
      piece(oxide, s * 1.643, 2.86, 0, 0.052, 2.9, 3.07);
      for (const y of [1.36, 4.34]) piece(steel, s * 1.68, y, -s * 1.43, 0.067, 0.075, 6.25);
      for (let j = 0; j < 8; j++) piece(rust, s * 1.682, 1.61 + j * 0.35, 0, 0.045, 0.048, 3.05);
      for (const z of [-1.27, 1.27]) {
        piece(steel, s * 1.713, 2.86, z, 0.056, 2.9, 0.054);
        piece(dark, s * 1.75, 2.27, z * 0.78, 0.057, 0.082, 0.64);
        for (const y of [1.55, 2.57, 3.92]) piece(steel, s * 1.725, y, z, 0.07, 0.098, 0.24);
      }
    }
  }
  // Width to the outer rib, height and distance from centre of lettering.
  const faces: Record<string, number[]> = {
    'rail-boxcar': [1.65, 2.72, 5.26],
    'rail-gondola': [1.62, 2.32, 5.15],
    'rail-covered-hopper': [1.63, 3.04, 5.58],
    'rail-autorack': [1.64, 3.87, 7.55],
    'rail-well-car': [1.3, 4.67, 3.5],
    'rail-well-car-b': [1.3, 4.67, 3.5],
  };
  const face = faces[model];
  if (!face) return;
  const [x, y, z] = face;
  const plane = new T.PlaneGeometry();
  const marks = ['NS', 'TTX', 'SOU'];
  for (const [i, mark] of marks.entries()) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 192;
    const c = canvas.getContext('2d')!;
    c.fillStyle = model === 'rail-well-car-b' || model === 'rail-covered-hopper' ? '#223653' : '#f4efe4';
    if (stack) {
      c.font = 'italic bold 95px sans-serif';
      c.fillText(['PACIFIC', 'HORIZON', 'ATLANTIC'][i], 6, 130, 493);
    } else {
      c.font = 'bold 82px monospace';
      c.fillText(mark + ' ' + (142308 + i * 25719 + Math.round(z * 100)), 4, 80);
      c.font = 'bold 34px monospace';
      c.fillText('LD LMT   219400', 7, 137);
      c.fillText('LT WT     66600', 7, 177);
    }
    const map = new T.CanvasTexture(canvas);
    map.encoding = T.sRGBEncoding;
    map.anisotropy = 4;
    asset.textures.push({ image: asset.textures.length, texture: map });
    const label = new T.MeshStandardMaterial({ map, alphaTest: 0.35, roughness: 0.85 });
    label.userData.railVariant = i;
    for (const s of [-1, 1])
      piece(label, x * s, y, z * s, stack ? 4 : 2.12, stack ? 1.5 : 0.8, 1, plane).rotation.y = (s * Math.PI) / 2;
  }
}
