import * as T from 'three4';
import type { Ground } from '../site/actors/ground.ts';
import { insideRing } from '../site/actors/ground.ts';

// Broken silhouettes and dappled light on the 3D lobes, including their shadows.
function foliage(r: () => number) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 600; i++) {
    const x = r() * 512,
      y = r() * 512,
      shade = 65 + 145 * r();
    for (let j = 0; j < 33; j++) {
      const angle = r() * Math.PI * 2,
        reach = r() * 28;
      const l = Math.round(shade * (0.63 + 0.62 * r()));
      ctx.fillStyle = 'rgb(' + l + ',' + l + ',' + l + ')';
      ctx.beginPath();
      ctx.ellipse(
        (x + Math.cos(angle) * reach + 512) % 512,
        (y + Math.sin(angle) * reach + 512) % 512,
        2 + r() * 5,
        1 + r() * 2,
        r() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  const map = new T.CanvasTexture(c);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}

// Build each crown once in units of crown radius and total tree height.
function crown(pine: boolean, near: boolean, random: () => number) {
  const uv: number[] = [],
    pos: number[] = [],
    color: number[] = [],
    norm: number[] = [];
  const seed = new T.IcosahedronGeometry(1, 0);
  const coords = seed.getAttribute('uv');
  const points = seed.getAttribute('position');
  const count = near ? (pine ? 26 : 22) : 6;
  for (let k = 0; k < count; k++) {
    const f = k / count,
      angle = k * 2.4 + random() * 0.75,
      reach = pine ? 0.22 + 0.48 * f : Math.sin(Math.PI * f) * 0.64;
    const offset = near ? reach * (0.66 + random() * 0.54) : reach * 0.67,
      width = near ? (pine ? 0.33 + 0.22 * f : 0.42 + random() * 0.24) : pine ? 0.4 + f * 0.4 : 0.69;
    const elevation = pine ? 0.94 - f * 0.53 : 0.86 - f * 0.38;
    const shade = 0.72 + random() * 0.4;
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i),
        y = points.getY(i),
        z = points.getZ(i);
      const wobble = 1 + 0.27 * Math.sin(17 * x + 9 * z + 3 * k) * Math.cos(21 * y + 5 * k);
      const radius = width * wobble * (pine ? 1 - y * 0.35 : 1);
      const high = elevation + y * (near ? (pine ? 0.09 : 0.145) : 0.16) * wobble;
      pos.push(Math.sin(angle) * offset + x * radius, high, Math.cos(angle) * offset + z * radius);
      const light = shade * (0.32 + 0.65 * high + 0.28 * y) * (0.8 + 0.35 * random());
      color.push(light, light, light);
      uv.push(coords.getX(i) * 1.5 + k * 0.124, coords.getY(i) * 0.72 + k * 0.251);
      norm.push(x, y + 0.32, z);
    }
  }
  seed.dispose();
  const result = new T.BufferGeometry();
  result.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  result.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  result.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
  result.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  return result;
}

export function woodland(
  g: Ground,
  group: T.Group,
  r: () => number,
  finish?: (material: T.MeshStandardMaterial, layer: string) => void,
) {
  const { pavement, concrete, shoulders } = g.data.roadway;
  const roads = [...pavement, ...concrete, ...shoulders];
  const trees = g.data.trees.filter(({ x, y }) => !roads.some(([ring]) => insideRing(ring, x, y)));
  const bark = new T.InstancedMesh(
    new T.CylinderGeometry(0.25, 1, 1, 6),
    new T.MeshStandardMaterial({ color: 0x514136 }),
    trees.length,
  );
  const leaves = new T.MeshStandardMaterial({
    vertexColors: true,
    map: foliage(r),
    alphaTest: 0.52,
    roughness: 1,
    envMapIntensity: 0.28,
  });
  finish?.(leaves, 'canopy');
  finish?.(bark.material, 'bark');
  const dummy = new T.Object3D();
  const models = [false, true].flatMap((pine) =>
    [false, true].map((near) => {
      const mesh = new T.InstancedMesh(crown(pine, near, r), leaves, trees.length);
      mesh.count = 0;
      mesh.castShadow = near;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    }),
  );
  const crowns = trees.map(({ x, y, height: h, radius }) => {
    const z = g.y(x, y),
      pine = h > radius * 4.1 || r() < 0.2;
    dummy.position.set(x, z + 0.33 * h, -y);
    dummy.scale.set(0.014 * h, 0.73 * h, 0.014 * h);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    const trunk = dummy.matrix.clone();

    dummy.position.set(x, z, -y);
    dummy.scale.set(radius, h, radius);
    dummy.rotation.y = r() * 6.28;
    dummy.updateMatrix();
    return {
      x,
      y,
      pine,
      trunk,
      matrix: dummy.matrix.clone(),
      tint: new T.Color().setHSL(
        (pine ? 0.245 : 0.18) + r() * 0.042,
        0.32 + r() * 0.23,
        (pine ? 0.105 : 0.135) + r() * 0.085,
      ),
    };
  });
  bark.castShadow = true;
  group.add(bark);
  let east = Infinity,
    north = Infinity;
  return (camera: T.Vector3) => {
    if (Math.hypot(camera.x - east, -camera.z - north) < 10) return;
    east = camera.x;
    north = -camera.z;
    bark.count = 0;
    for (const model of models) model.count = 0;
    for (const tree of crowns) {
      const distance = Math.hypot(tree.x - east, tree.y - north);
      if (distance > 335) continue;
      bark.setMatrixAt(bark.count++, tree.trunk);
      const model = models[Number(tree.pine) * 2 + Number(distance < 119)];
      model.setMatrixAt(model.count, tree.matrix);
      model.setColorAt(model.count++, tree.tint);
    }
    for (const model of [bark, ...models]) {
      model.instanceMatrix.needsUpdate = true;
      if (model.instanceColor) model.instanceColor.needsUpdate = true;
      model.boundingSphere = null;
    }
  };
}
