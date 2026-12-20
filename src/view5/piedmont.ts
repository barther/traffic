// View 5.1 is illustrative. LiDAR supplies the tree centres, heights and
// radii. Species, understory, seasonal colour and wind are art direction.
import * as T from 'three4';
import type { Actors } from '../site/actors/actors.ts';
import type { SiteScene } from '../site/scene.ts';
import { insideRing } from '../site/actors/ground.ts';
import { branchModel, Fans } from './branches.ts';
import { spray, tussock, type Habit } from './sprays.ts';
import { materials as daylightMaterials } from './daylight.ts';
export { daylight } from './daylight.ts';

export function materials(actors: Actors, wear: T.Texture) {
  return daylightMaterials(actors, wear, true);
}

type Random = () => number;
type Batch = T.InstancedMesh<T.BufferGeometry, T.Material>;

// Both passes move the tips by the same amount. The renderer owns the wind
// clock so playback speed, pause and simulation seeds never drive the breeze.
function foliage(map: T.Texture, clock: T.Uniform<number>, amplitude: number, groundCover = false) {
  const material = new T.MeshLambertMaterial({
    map,
    side: T.DoubleSide,
    vertexColors: true,
    alphaTest: groundCover ? 0.24 : 0.27,
  });
  const depth = new T.MeshDepthMaterial({
    map,
    depthPacking: T.RGBADepthPacking,
    alphaTest: groundCover ? 0.24 : 0.27,
    side: T.DoubleSide,
  });
  for (const m of [material, depth]) {
    m.customProgramCacheKey = () => (groundCover ? 'piedmont-grass' : 'piedmont-wind');
    m.onBeforeCompile = (s) => {
      s.uniforms.breeze = clock;
      s.uniforms.sway = { value: amplitude };
      s.vertexShader =
        'uniform float breeze,sway;\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          `
        #include <begin_vertex>
        vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
        float wave=sin(.19*p.x+.14*p.z+breeze)+.4*sin(.83*p.z+2.3*breeze);
        transformed.x+=uv.y*uv.y*sway*wave;
        ${groundCover ? 'transformed.y-=smoothstep(22.,49.,distance(cameraPosition,p))*1.1;' : ''}
      `,
        );
      // Avoid black outlines where a mip contains transparent background.
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
        vec4 spray=texture2D(map,vMapUv,-1.35);
        diffuseColor*=spray;
        diffuseColor.rgb/=max(.55,mix(1.,spray.a,.85));
      `,
        )
        .replace(
          '#include <normal_fragment_begin>',
          `
        #include <normal_fragment_begin>
        normal*=faceDirection;
      `,
        );
    };
  }
  return { material, depth };
}

function batch(
  group: T.Group,
  geometry: T.BufferGeometry,
  material: T.Material,
  size: number,
  shadow: boolean,
  depth?: T.Material,
) {
  const mesh: Batch = new T.InstancedMesh(geometry, material, size);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  if (depth) mesh.customDepthMaterial = depth;
  mesh.count = 0;
  group.add(mesh);
  return mesh;
}

function fill(mesh: Batch, matrix: T.Matrix4, tint?: T.Color) {
  mesh.setMatrixAt(mesh.count, matrix);
  if (tint) mesh.setColorAt(mesh.count, tint);
  mesh.count++;
}

// Rasterise exclusions in survey coordinates once, not per blade or frame.
// White excludes everything. Grey is the buffer for larger understory.
function exclusion({ ground, track }: Actors) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1280;
  const c = canvas.getContext('2d')!;
  c.setTransform(4, 0, 0, 4, 640, 640);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  const { pavement, concrete, shoulders } = ground.data.roadway;
  const paths = [...pavement, ...concrete, ...shoulders].map(([ring]) => ring);
  paths.push(...ground.data.buildings.map((b) => b.footprint));
  const line = (ring: number[][]) => {
    c.beginPath();
    for (const [x, y] of ring) c.lineTo(x, y);
  };
  for (const pad of [2.4, 0.32]) {
    c.strokeStyle = c.fillStyle = pad > 1 ? '#777' : '#fff';
    c.lineWidth = pad * 2;
    for (const ring of paths) {
      line(ring);
      c.closePath();
      c.fill();
      c.stroke();
    }
    line(track.points);
    c.lineWidth = pad > 1 ? 12 : 4.18;
    c.stroke();
  }
  const { data } = c.getImageData(0, 0, 1280, 1280);
  return (x: number, y: number) =>
    Math.max(Math.abs(x), Math.abs(y)) >= 160
      ? 255
      : data[4 * (Math.floor(640 + 4 * y) * 1280 + Math.floor(640 + 4 * x))];
}

export function woodland(actors: Actors, site: SiteScene, group: T.Group, r: Random, lots: number[][][] = []) {
  const { ground: g } = actors;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const clock = new T.Uniform(0);
  const { pavement, concrete, shoulders } = g.data.roadway;
  const roads = [...pavement, ...concrete, ...shoulders];
  const trees = g.data.trees.filter(({ x, y }) => !roads.some(([ring]) => insideRing(ring, x, y)));
  const bark = new T.MeshLambertMaterial({ color: 0x826b54, map: new T.TextureLoader().load('/view4/rough_wood.jpg') });
  bark.map!.wrapT = T.RepeatWrapping;
  const build = (kind: Habit) => {
    const { material, depth } = foliage(spray(kind, r), clock, 0.09);
    return [false, true].map((near) => {
      const { wood, leaves } = branchModel(kind, near, r);
      return {
        trunk: batch(group, wood, bark, trees.length, near),
        crown: batch(group, leaves, material, trees.length, near, depth),
      };
    });
  };
  const models = { oak: build('oak'), gum: build('gum'), pine: build('pine') };
  const dummy = new T.Object3D();
  function pose(x: number, y: number, w: number, h: number) {
    dummy.position.set(x, g.y(x, y), -y);
    dummy.rotation.y = r() * Math.PI * 2;
    dummy.scale.set(w, h, w);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  }
  const canopies = trees.map(({ x, y, height: h, radius }) => {
    const pine = h > 4.1 * radius || r() < 0.16;
    const kind = pine ? 'pine' : h > 3 * radius || r() < 0.28 ? 'gum' : 'oak';
    const tint = new T.Color(pine ? 0xbacac1 : kind === 'gum' ? 0xede5cc : 0xd3deb3).multiplyScalar(0.72 + 0.54 * r());
    return { x, y, model: models[kind], matrix: pose(x, y, radius / 5, h / 16), tint };
  });

  const blocked = exclusion(actors);
  const brush = new Fans();
  for (let i = 0; i < 17; i++)
    brush.add(
      new T.Vector3(0, -0.08, 0),
      i * 2.4,
      1 + r() * 0.56,
      0.2 + r() * 0.88,
      r(),
      0.86 + r() * 0.36,
      (r() - 0.5) * 0.6,
    );
  const hedge = models.oak[0].crown;
  type Plant = { x: number; y: number; matrix: T.Matrix4; tint: T.Color };
  // Apply the new paving after each plant's random draws. Changing a lot
  // must not move all the grass on the other side of the intersection.
  const paved = (x: number, y: number) => lots.length && lots.some((ring) => insideRing(ring, x, y));
  const shrubs: Plant[] = [];
  for (const { x, y, radius } of trees) {
    if (Math.hypot(x, y) > 150) continue;
    for (let j = 0; j < 14; j++) {
      const a = r() * 6.28,
        d = (0.32 + r()) * radius;
      const u = x + Math.cos(a) * d,
        v = y + Math.sin(a) * d;
      if (blocked(u, v)) continue;
      const matrix = pose(u, v, 0.6 + r() * 0.87, 0.65 + r() ** 2 * 2.55);
      const tint = new T.Color(0xdadeab).multiplyScalar(0.65 + r() * 0.62);
      if (!paved(u, v)) shrubs.push({ x: u, y: v, matrix, tint });
    }
  }
  const thicket = batch(group, brush.geometry(), hedge.material, shrubs.length, true, hedge.customDepthMaterial);
  const blades = new Fans();
  for (let i = 0; i < 2; i++) blades.add(new T.Vector3(0, -0.12, 0), (i * Math.PI) / 2, 1, 1, 0.2, 1);
  const grass = foliage(tussock(r), clock, 0.047, true);

  const tufts: Plant[] = [];
  function tuft(x: number, y: number) {
    if (blocked(x, y) > 128) return;
    const patch = 0.5 + 0.25 * Math.sin(0.27 * x + 0.49 * y) + 0.25 * Math.cos(0.8 * x - 0.17 * y);
    if (r() > 0.32 + patch) return;
    const h = 0.106 + (0.16 + r() ** 4 * 0.32) * patch;
    const matrix = pose(x, y, 0.22 + r() * 0.35, h);
    const tint = new T.Color(r() < 0.22 ? 0xf2dbbd : 0xd0e2db).multiplyScalar(0.82 + r() * 0.53);
    if (!paved(x, y)) tufts.push({ x, y, matrix, tint });
  }
  for (let i = 0; i < 117000; i++) tuft((r() - 0.5) * 208, (r() - 0.5) * 208);
  // Less frequent mowing along both outer toes of the ballast bed.
  const { track } = actors;
  for (let i = 0; i < 4500; i++) {
    const p = track.at(track.crossing + (r() - 0.5) * 110);
    const offset = (r() < 0.5 ? -1 : 1) * (2.23 + 2.8 * r() ** 1.5);
    tuft(p.x - p.ty * offset, p.y + p.tx * offset);
  }
  const meadow = batch(group, blades.geometry(), grass.material, tufts.length, false);
  const batches = [
    ...Object.values(models)
      .flat()
      .flatMap((m) => [m.crown, m.trunk]),
    thicket,
    meadow,
  ];
  let east = Infinity,
    north = Infinity,
    proposed = false;
  const lane = site.proposedLane?.ring;
  function cleared(x: number, y: number) {
    return proposed && (site.widenedAt?.(x, y) || (lane && insideRing(lane, x, y)));
  }
  return (camera: T.Vector3) => {
    clock.value = motion.matches ? 0 : performance.now() * 0.0012;
    if (Math.hypot(camera.x - east, -camera.z - north) < 5 && proposed === actors.equipment.unified) return;
    proposed = actors.equipment.unified;
    east = camera.x;
    north = -camera.z;
    for (const m of batches) m.count = 0;
    for (const { x, y, model, matrix, tint } of canopies) {
      const d = Math.hypot(x - east, y - north);
      if (d > 335 || cleared(x, y)) continue;
      const { trunk, crown } = model[Number(d < 125)];
      fill(trunk, matrix);
      fill(crown, matrix, tint);
    }
    for (const { x, y, matrix, tint } of shrubs)
      if ((x - east) ** 2 + (y - north) ** 2 < 125 ** 2 && !cleared(x, y)) fill(thicket, matrix, tint);
    for (const { x, y, matrix, tint } of tufts)
      if ((x - east) ** 2 + (y - north) ** 2 < 58 ** 2 && !cleared(x, y)) fill(meadow, matrix, tint);
    for (const m of batches) {
      // Only upload the visible prefix, especially on mobile.
      if (m.count)
        for (const attribute of [m.instanceMatrix, m.instanceColor]) {
          if (!attribute) continue;
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, m.count * attribute.itemSize);
          attribute.needsUpdate = true;
        }
      m.boundingSphere = null;
    }
  };
}
