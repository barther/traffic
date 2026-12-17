// A model prepared for drawing many times: its meshes merged into a few parts and each part drawn with one
// InstancedMesh, so that the number of draw calls depends on how many different models are in view and not on how
// many vehicles there are, and so that no instance owns anything on the GPU. Geometry and materials are shared by
// construction; adding or removing a vehicle allocates and frees nothing.
//
// What survives the merge is what moves: wheels, steering, a trailer. Every mesh is baked into the frame of
// the nearest moving node above it (or the model's root) and merged there with the other meshes of the same role:
//
//   flat      every untextured material, its colour baked into the vertices, drawn with one shared material;
//   paint     the body paint, drawn white so that each instance takes its own colour;
//   textured  a material with a colour texture, kept as the file has it (each instance may shade it);
//   brake, head, lampA, lampB   lamps, drawn unlit in the colour each instance gives them.
//
// The template's own frame is normalized: +Z forward, +X to the model's left, +Y up, origin on the ground under the
// middle of the model (vehicles) or at the file's origin (roadside equipment).
//
// A road vehicle's model is also made to fit its simulated footprint here, once (options.fit, fit.ts): the vertices
// of its bodies are moved so that the template is as long and as wide as the simulated vehicle, its wheels are moved
// with them and stay round. size, axles and trailer then describe the fitted model, and an instance is drawn at
// scale 1.
import * as THREE from 'three';
import type { ModelAsset } from '../../rendering/three/model-assets.ts';
import type { Fit, ModelBox } from './fit.ts';

export type PartRole = 'flat' | 'paint' | 'textured' | 'brake' | 'head' | 'lampA' | 'lampB';

export type NodeKind =
  /** The model's root. */
  | 'root'
  | 'wellTruck'
  /** Turns about its axle (local X) with distance travelled. */
  | 'spin'
  /** Turns about the vertical through it with the steering angle (a steering knuckle, an articulated front frame). */
  | 'steer'
  /** A front wheel with no knuckle node of its own: steers and spins. */
  | 'steerSpin'
  /** Steers about its own Y axis (a motorcycle's raked fork). */
  | 'steerLocal'
  /** A trailer, turning about its kingpin. */
  | 'yaw';

export interface TemplateNode {
  name: string;
  kind: NodeKind;
  parent: number;
  /** Local transform under the parent node, at rest. */
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
  /** +1 or -1: whether the node's local X points to the model's left (a mirrored wheel spins the other way). */
  sign: number;
  /** Radius of a wheel, in the units of the normalized frame (metres of the unscaled model). */
  radius: number;
  /** Position at rest in the normalized frame. */
  rest: THREE.Vector3;
}

interface Part {
  node: number;
  role: PartRole;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  mesh: THREE.InstancedMesh;
  capacity: number;
  count: number;
  triangles: number;
}

/** How one instance stands this frame. */
export interface InstancePose {
  /** Distance rolled, in metres of the unscaled model (the caller divides by its scale). */
  roll: number;
  /** Steering angle of the front wheels, radians, positive to the left. */
  steer: number;
  /** Angle of a trailer to its tractor, radians, positive when the trailer's tail swings to the left. */
  yaw: number;
  /** Stretch along the model's length (rail units); wheels stay round. */
  stretch: number;
  /** Select one set of road numbers or reporting marks. */
  railVariant?: number;
  /** Shared trucks belong to the following platform at its leading joint. */
  sharedFront?: boolean;
  sharedRear?: boolean;
  /**
   * Where a trailer's kingpin is moved to from its place on the towing unit, metres of the model to the left and
   * forward: zero when the two bodies the trailer is drawn from meet at the kingpin, which they should.
   */
  hitchX?: number;
  hitchZ?: number;
}

export const REST: Readonly<InstancePose> = { roll: 0, steer: 0, yaw: 0, stretch: 1 };

export interface InstanceColours {
  body: THREE.Color;
  tint: THREE.Color;
  brake: THREE.Color;
  head: THREE.Color;
  lampA: THREE.Color;
  lampB: THREE.Color;
}

/** Materials every template draws with; owned by the library. */
export interface SharedMaterials {
  flat: THREE.Material;
  paint: THREE.Material;
  lamp: THREE.Material;
}

export interface TemplateOptions {
  /** Which way the file's model faces. */
  forward: '+z' | '+x';
  /** Put the origin on the ground under the middle of the model (vehicles); otherwise keep the file's origin. */
  centre: boolean;
  castShadow: boolean;
  /** Nodes left out with everything under them (a part the scene draws itself). */
  omit?: RegExp;
  /**
   * Makes the model fit a simulated footprint: given the overall size of the model at rest, the fit to apply to it
   * (fit.ts), or null for none. Only with `centre`.
   */
  fit?: (box: ModelBox) => Fit | null;
}

const WHEEL = /^(wheel_[FRM][LR]?|trailer_wheel_\d+[LR]|wheelset_\d+)$/;
const FRONT_WHEEL = /^wheel_F[LR]$/;

function kindOf(name: string, underSteer: boolean): NodeKind | null {
  if (name.startsWith('well_truck_')) return 'wellTruck';
  if (/^steer_F[LR]$/.test(name) || name === 'front_frame') return 'steer';
  if (name === 'fork') return 'steerLocal';
  if (name === 'trailer') return 'yaw';
  if (WHEEL.test(name)) return FRONT_WHEEL.test(name) && !underSteer ? 'steerSpin' : 'spin';
  return null;
}

function roleOf(material: THREE.Material): PartRole | null {
  const n = material.name;
  if (/^(light_rear|red)(_body)?$/.test(n) || n === 'Tail lamps, red') return 'brake';
  if (/^(light_front|lamp|projector)(_body)?$/.test(n) || n === 'Lamps, clear') return 'head';
  if (n === 'lampred' || n === 'lamp_L') return 'lampA';
  if (n === 'lampred2' || n === 'lamp_R') return 'lampB';
  if (/^paint(_body)?(\.\d+)?$/.test(n)) return 'paint';
  return null;
}

interface Piece {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array | null;
  colour: THREE.Color | null;
  index: ArrayLike<number> | null;
}

const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const _m2 = new THREE.Matrix4();
const _n2 = new THREE.Matrix3();
const _w = new THREE.Vector3();

/** A mesh's geometry carried into another frame. */
function bake(mesh: THREE.Mesh, matrix: THREE.Matrix4, colour: THREE.Color | null, withUv: boolean): Piece {
  const g = mesh.geometry;
  const src = g.attributes.position as THREE.BufferAttribute;
  const position = new Float32Array(src.count * 3);
  for (let i = 0; i < src.count; i++) {
    _v.fromBufferAttribute(src, i).applyMatrix4(matrix);
    position[i * 3] = _v.x;
    position[i * 3 + 1] = _v.y;
    position[i * 3 + 2] = _v.z;
  }
  const normal = new Float32Array(src.count * 3);
  const ns = g.attributes.normal as THREE.BufferAttribute | undefined;
  if (ns) {
    _n.getNormalMatrix(matrix);
    for (let i = 0; i < src.count; i++) {
      _v.fromBufferAttribute(ns, i).applyMatrix3(_n).normalize();
      normal[i * 3] = _v.x;
      normal[i * 3 + 1] = _v.y;
      normal[i * 3 + 2] = _v.z;
    }
  }
  let uv: Float32Array | null = null;
  if (withUv) {
    const us = g.attributes.uv as THREE.BufferAttribute | undefined;
    uv = new Float32Array(src.count * 2);
    if (us) for (let i = 0; i < src.count; i++) uv.set([us.getX(i), us.getY(i)], i * 2);
  }
  let index: ArrayLike<number> | null = g.index ? (g.index.array as ArrayLike<number>) : null;
  if (matrix.determinant() < 0) {
    // A mirrored node turns its triangles inside out: wind them the other way.
    const n = index ? index.length : src.count;
    const flipped = new Uint32Array(n);
    for (let i = 0; i < n; i += 3) {
      flipped[i] = index ? index[i] : i;
      flipped[i + 1] = index ? index[i + 2] : i + 2;
      flipped[i + 2] = index ? index[i + 1] : i + 1;
    }
    index = flipped;
  }
  return { position, normal, uv, colour, index };
}

function merge(pieces: Piece[], withUv: boolean, withColour: boolean): THREE.BufferGeometry {
  let vertices = 0;
  let indices = 0;
  for (const p of pieces) {
    vertices += p.position.length / 3;
    indices += p.index ? p.index.length : p.position.length / 3;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const uv = withUv ? new Float32Array(vertices * 2) : null;
  const colour = withColour ? new Float32Array(vertices * 3) : null;
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let v = 0;
  let k = 0;
  for (const p of pieces) {
    const n = p.position.length / 3;
    position.set(p.position, v * 3);
    normal.set(p.normal, v * 3);
    if (uv && p.uv) uv.set(p.uv, v * 2);
    if (colour) {
      const c = p.colour ?? _c.setRGB(1, 1, 1);
      for (let i = 0; i < n; i++) colour.set([c.r, c.g, c.b], (v + i) * 3);
    }
    if (p.index) for (let i = 0; i < p.index.length; i++) index[k++] = p.index[i] + v;
    else for (let i = 0; i < n; i++) index[k++] = v + i;
    v += n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (colour) g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

export class Template {
  readonly nodes: TemplateNode[] = [];
  /** Size of the unscaled model at rest, metres: length along its forward axis. */
  readonly size = { length: 0, width: 0, height: 0 };
  /** Forward position (normalized frame) of the front axle and of the rear axle or axle group; null with no wheels. */
  axles: { front: number; rear: number } | null = null;
  /** Forward position of a trailer's kingpin and of the middle of its axles; null when the model has no trailer. */
  trailer: { kingpin: number; axles: number } | null = null;
  /** Forward positions of a rail vehicle's two bogies; null otherwise. */
  bogies: { front: number; rear: number } | null = null;
  /** What the model lets a renderer move, for the report. */
  readonly moves = { spin: 0, steer: 0, yaw: 0 };
  /** The fit applied to the model (fit.ts), or null: drawn in its own proportions. */
  fit: Fit | null = null;
  /** Overall size of the model as supplied, before any fit. */
  readonly supplied = { length: 0, width: 0, height: 0 };
  /** Where each omitted node stood, in the normalized frame, by name. */
  readonly omitted = new Map<string, THREE.Vector3>();
  triangles = 0;
  /** Scene time this template last drew an instance, for eviction. */
  lastUsed = 0;
  private readonly wellCar: boolean;
  private readonly anchors = new Map<number, { node: number; point: THREE.Vector3 }>();
  // Find the nearest body vertex in the fitted rest pose once per corner. Store it in the
  // owning part's frame so a trailer lamp follows the hitch and yaw on every instance.
  indicator(side: number, end: number, height: number, out: THREE.Vector3): boolean {
    const key = side + 3 * end;
    let anchor = this.anchors.get(key);
    if (!anchor) {
      const rest = [this.normal];
      for (const n of this.nodes.slice(1))
        rest.push(new THREE.Matrix4().compose(n.pos, n.quat, n.scale).premultiply(rest[n.parent]));
      const target = new THREE.Vector3(side * this.size.width * 0.42, height, end * this.size.length * 0.5);
      const local = new THREE.Vector3(),
        point = new THREE.Vector3();
      let best = Infinity;
      for (const p of this.parts) {
        if (p.node !== 0 && this.nodes[p.node].kind !== 'yaw') continue;
        const vertices = p.geometry.getAttribute('position');
        for (let i = 0; i < vertices.count; i++) {
          local.fromBufferAttribute(vertices as THREE.BufferAttribute, i);
          point.copy(local).applyMatrix4(rest[p.node]);
          const d = point.distanceToSquared(target) - (p.role === (end > 0 ? 'head' : 'brake') ? 0.065 : 0);
          if (d < best) {
            best = d;
            anchor = { node: p.node, point: local.clone() };
          }
        }
      }
      if (!anchor) return false;
      this.anchors.set(key, anchor);
    }
    out.copy(anchor.point).applyMatrix4(this.world[anchor.node]);
    return true;
  }
  private readonly parts: Part[] = [];
  private readonly normal = new THREE.Matrix4();
  /** Turns a direction of the normalized frame into the file's frame. */
  private readonly fromNormal = new THREE.Quaternion();
  private readonly local: THREE.Matrix4[] = [];
  private readonly world: THREE.Matrix4[] = [];
  private readonly parent: THREE.Object3D;
  private readonly asset: ModelAsset;
  private disposed = false;

  constructor(asset: ModelAsset, parent: THREE.Object3D, shared: SharedMaterials, o: TemplateOptions) {
    this.asset = asset;
    this.parent = parent;
    const scene = asset.scene;
    scene.updateMatrixWorld(true);
    const objects: THREE.Object3D[] = [scene];
    this.nodes.push({
      name: 'root',
      kind: 'root',
      parent: -1,
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      scale: new THREE.Vector3(1, 1, 1),
      sign: 1,
      radius: 1,
      rest: new THREE.Vector3(),
    });
    const groups = new Map<string, { node: number; role: PartRole; material: THREE.Material; pieces: Piece[] }>();
    const inverse = new THREE.Matrix4();
    const visit = (obj: THREE.Object3D, parent: number, underSteer: boolean): void => {
      if (o.omit?.test(obj.name)) {
        if (!this.omitted.has(obj.name))
          this.omitted.set(obj.name, new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld));
        return;
      }
      let at = parent;
      const kind = obj === scene ? null : kindOf(obj.name, underSteer);
      if (kind) {
        inverse.copy(objects[parent].matrixWorld).invert();
        _m.multiplyMatrices(inverse, obj.matrixWorld);
        const node: TemplateNode = {
          name: obj.name,
          kind,
          parent,
          pos: new THREE.Vector3(),
          quat: new THREE.Quaternion(),
          scale: new THREE.Vector3(),
          sign: _v.setFromMatrixColumn(obj.matrixWorld, 0).x >= 0 ? 1 : -1,
          radius: 0,
          rest: new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld),
        };
        _m.decompose(node.pos, node.quat, node.scale);
        at = this.nodes.length;
        this.nodes.push(node);
        objects.push(obj);
      }
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry?.attributes.position) {
        const material = (
          Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
        ) as THREE.MeshStandardMaterial;
        let role = roleOf(material);
        let colour: THREE.Color | null = null;
        let keep: THREE.Material | null = null;
        if (!role) {
          if (material.map) {
            role = 'textured';
            keep = material;
          } else {
            role = 'flat';
            colour = material.color.clone();
          }
        }
        inverse.copy(objects[at].matrixWorld).invert();
        _m.multiplyMatrices(inverse, mesh.matrixWorld);
        const key = `${at}|${role}|${keep ? keep.uuid : ''}`;
        let group = groups.get(key);
        if (!group) {
          const shade = role === 'flat' ? shared.flat : role === 'paint' ? shared.paint : (keep ?? shared.lamp);
          group = { node: at, role, material: shade, pieces: [] };
          groups.set(key, group);
        }
        group.pieces.push(bake(mesh, _m, colour, role === 'textured'));
      }
      for (const child of obj.children) visit(child, at, underSteer || kind === 'steer');
    };
    visit(scene, 0, false);

    // The box of the model at rest, in the file's frame, and from it the normalized frame.
    const box = new THREE.Box3();
    const span = new Map<number, THREE.Box3>();
    for (const group of groups.values()) {
      const own = span.get(group.node) ?? new THREE.Box3();
      span.set(group.node, own);
      for (const p of group.pieces)
        for (let i = 0; i < p.position.length; i += 3) {
          _v.set(p.position[i], p.position[i + 1], p.position[i + 2]);
          own.expandByPoint(_v);
          box.expandByPoint(_v.applyMatrix4(objects[group.node].matrixWorld));
        }
    }
    const turn = new THREE.Matrix4();
    if (o.forward === '+x') turn.makeRotationY(-Math.PI / 2);
    box.applyMatrix4(turn);
    const shift = new THREE.Matrix4();
    if (o.centre) shift.makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    this.normal.multiplyMatrices(shift, turn);
    this.fromNormal.setFromRotationMatrix(turn).invert();
    this.size.length = box.max.z - box.min.z;
    this.size.width = box.max.x - box.min.x;
    this.size.height = o.centre ? box.max.y - box.min.y : box.max.y;

    Object.assign(this.supplied, this.size);

    for (const p of this.omitted.values()) p.applyMatrix4(this.normal);
    // Wheels: radius from their own geometry.
    this.nodes.forEach((node, i) => {
      if (i === 0) return;
      node.rest.applyMatrix4(this.normal);
      const b = span.get(i);
      const s = _v.setFromMatrixScale(objects[i].matrixWorld).x;
      if (node.kind === 'spin' || node.kind === 'steerSpin') {
        if (b) node.radius = (Math.max(b.max.y - b.min.y, b.max.z - b.min.z) / 2) * s;
        if (!(node.radius > 0.05)) node.kind = 'root';
        else this.moves.spin++;
      }
      if (node.kind === 'steer' || node.kind === 'steerSpin' || node.kind === 'steerLocal') this.moves.steer++;
      if (node.kind === 'yaw') this.moves.yaw++;
    });
    const fit = o.centre ? (o.fit?.(this.size) ?? null) : null;
    if (fit) this.applyFit(fit, [...groups.values()], objects, span);
    // Axle positions, for the steering geometry and for standing on the road.
    const wheels: { z: number; front: boolean; trailer: boolean }[] = [];
    this.nodes.forEach((node) => {
      if (node.kind !== 'spin' && node.kind !== 'steerSpin') return;
      let p = node.parent;
      let trailer = false;
      let steered = node.kind === 'steerSpin';
      while (p > 0) {
        if (this.nodes[p].kind === 'yaw') trailer = true;
        if (this.nodes[p].kind === 'steer' || this.nodes[p].kind === 'steerLocal') steered = true;
        p = this.nodes[p].parent;
      }
      wheels.push({ z: node.rest.z, front: steered, trailer });
    });
    const mean = (list: { z: number }[]): number => list.reduce((a, w) => a + w.z, 0) / list.length;
    const own = wheels.filter((w) => !w.trailer);
    const front = own.filter((w) => w.front);
    const rear = own.filter((w) => !w.front);
    if (front.length && rear.length) this.axles = { front: mean(front), rear: mean(rear) };
    else if (own.length > 1) {
      // No steered wheel by name (rail): the foremost and rearmost wheels.
      const zs = own.map((w) => w.z);
      this.axles = { front: Math.max(...zs), rear: Math.min(...zs) };
    }
    const yaw = this.nodes.find((n) => n.kind === 'yaw');
    const towed = wheels.filter((w) => w.trailer);
    if (yaw && towed.length) this.trailer = { kingpin: yaw.rest.z, axles: mean(towed) };
    this.wellCar = this.nodes.some((node) => node.kind === 'wellTruck');
    const sets = wheels.filter((w) => !w.trailer);
    if (this.nodes.some((n) => /^wheelset_/.test(n.name)) && sets.length >= 4) {
      const zs = sets.map((w) => w.z).sort((a, b) => a - b);
      const half = zs.length / 2;
      this.bogies = {
        rear: mean(zs.slice(0, half).map((z) => ({ z }))),
        front: mean(zs.slice(half).map((z) => ({ z }))),
      };
    }

    for (const group of groups.values()) {
      const geometry = merge(group.pieces, group.role === 'textured', group.role === 'flat');
      // Keep the casting and normal detail, replace the imported chevrons with galvanized
      // steel and dark flasher housings. Coordinates are metres in the gate's root frame.
      if (/^level-crossing-gate_body[12]$/.test(group.material.name)) {
        const steel = group.material as THREE.MeshStandardMaterial;
        steel.map = null;
        steel.metalnessMap = null;
        steel.roughnessMap = null;
        steel.color.set(0xffffff);
        steel.metalness = 0.35;
        steel.roughness = 0.53;
        steel.vertexColors = true;
        const pos = geometry.getAttribute('position');
        const colours = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const hood = Math.abs(pos.getY(i) - 2.7) < 0.33 && Math.abs(pos.getX(i)) > 0.12;
          const shade = hood ? 0.022 : 0.54;
          colours.set([shade * 0.95, shade, shade * 1.04], i * 3);
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      }
      const lit = group.role === 'flat' || group.role === 'paint' || group.role === 'textured';
      const part: Part = {
        node: group.node,
        role: group.role,
        geometry,
        material: group.material,
        mesh: null as unknown as THREE.InstancedMesh,
        capacity: 0,
        count: 0,
        triangles: geometry.index!.count / 3,
      };
      this.triangles += part.triangles;
      this.grow(part, 4, lit && o.castShadow);
      this.parts.push(part);
    }
    for (let i = 0; i < this.nodes.length; i++) {
      this.local.push(new THREE.Matrix4());
      this.world.push(new THREE.Matrix4());
    }
    // The file's own geometries are not drawn: release them now.
    scene.traverse((obj) => (obj as Partial<THREE.Mesh>).geometry?.dispose());
    // Omitted parts and replaced finishes may have large textures. Release unreferenced images now.
    const shown = new Set<THREE.Texture>();
    for (const group of groups.values())
      if (group.role === 'textured')
        for (const value of Object.values(group.material)) if (value instanceof THREE.Texture) shown.add(value);
    for (const { texture } of asset.textures)
      if (!shown.has(texture)) {
        texture.dispose();
        texture.image = null;
      }
  }

  /**
   * Deforms the model to a fit (fit.ts), once: the vertices of every body are moved in the normalized frame, each
   * moving node is carried to where the fit puts its origin, and the wheels are carried with their body, scaled
   * evenly and not deformed. Afterwards size, the nodes' rest positions and the wheels' radii are the fitted model's.
   */
  private applyFit(
    fit: Fit,
    groups: readonly { node: number; pieces: Piece[] }[],
    objects: THREE.Object3D[],
    span: Map<number, THREE.Box3>,
  ): void {
    const nodes = this.nodes;
    const rootInverse = new THREE.Matrix4().copy(objects[0].matrixWorld).invert();
    // Each node's frame at rest in the normalized frame, before and after.
    const before = objects.map((obj) =>
      new THREE.Matrix4().multiplyMatrices(this.normal, _m.multiplyMatrices(rootInverse, obj.matrixWorld)),
    );
    const after = before.map((m) => m.clone());
    const wheel = (i: number): boolean => nodes[i].kind === 'spin' || nodes[i].kind === 'steerSpin';
    /** Whether a node is the trailer or part of it. */
    const towed = (i: number): boolean => {
      for (let p = i; p > 0; p = nodes[p].parent) if (nodes[p].kind === 'yaw') return true;
      return false;
    };
    for (let i = 1; i < nodes.length; i++) {
      const at = nodes[i].rest;
      // The kingpin belongs to the towing unit; what hangs from it to the trailer.
      const onTrailer = towed(i) && nodes[i].kind !== 'yaw';
      const to = new THREE.Vector3(fit.x(at.x), fit.y(at.y), fit.z(at.z, onTrailer));
      if (wheel(i)) {
        // The wheel keeps its shape and its place in the body: its outer face stays where the body's side goes.
        const b = span.get(i);
        let outer = Math.abs(at.x);
        if (b)
          for (const x of [b.min.x, b.max.x])
            for (const y of [b.min.y, b.max.y])
              for (const z of [b.min.z, b.max.z])
                outer = Math.max(outer, Math.abs(_v.set(x, y, z).applyMatrix4(before[i]).x));
        const side = Math.abs(fit.x(Math.sign(at.x || 1) * outer)) - fit.wheel * (outer - Math.abs(at.x));
        to.x = Math.sign(at.x) * Math.max(0, side);
        to.y = at.y * fit.wheel;
        after[i]
          .makeTranslation(to.x, to.y, to.z)
          .multiply(_m.makeScale(fit.wheel, fit.wheel, fit.wheel))
          .multiply(_m.makeTranslation(-at.x, -at.y, -at.z))
          .multiply(before[i]);
        nodes[i].radius *= fit.wheel;
      } else after[i].makeTranslation(to.x - at.x, to.y - at.y, to.z - at.z).multiply(before[i]);
      nodes[i].rest.copy(to);
    }
    // The bodies: every vertex to where the fit puts it, and back into its node's (moved) frame.
    for (const group of groups) {
      const i = group.node;
      if (wheel(i)) continue;
      const onTrailer = towed(i);
      const back = _m2.copy(after[i]).invert();
      const normalTo = new THREE.Matrix3().getNormalMatrix(before[i]);
      const normalBack = _n2.getNormalMatrix(back);
      for (const piece of group.pieces) {
        const p = piece.position;
        const n = piece.normal;
        for (let k = 0; k < p.length; k += 3) {
          _v.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(before[i]);
          const along = fit.dz(_v.z, onTrailer);
          _v.set(fit.x(_v.x), fit.y(_v.y), fit.z(_v.z, onTrailer)).applyMatrix4(back);
          p[k] = _v.x;
          p[k + 1] = _v.y;
          p[k + 2] = _v.z;
          // A surface stretched along one axis turns its normal away from that axis.
          _w.set(n[k], n[k + 1], n[k + 2]).applyMatrix3(normalTo);
          _w.set(_w.x / fit.sx, _w.y / fit.sy, _w.z / along)
            .applyMatrix3(normalBack)
            .normalize();
          n[k] = _w.x;
          n[k + 1] = _w.y;
          n[k + 2] = _w.z;
        }
      }
    }
    // The nodes' transforms under their parents, from the moved frames.
    const fileFrame = new THREE.Matrix4().copy(this.normal).invert();
    for (let i = 1; i < nodes.length; i++) {
      const parent = nodes[i].parent;
      // The root's own frame is the file's: this.normal carries it into the normalized frame when it is drawn.
      const up = parent === 0 ? fileFrame : _m2.copy(after[parent]).invert();
      _m.multiplyMatrices(up, after[i]).decompose(nodes[i].pos, nodes[i].quat, nodes[i].scale);
    }
    // What the model measures now.
    const box = new THREE.Box3();
    for (const group of groups)
      for (const piece of group.pieces)
        for (let k = 0; k < piece.position.length; k += 3)
          box.expandByPoint(
            _v.set(piece.position[k], piece.position[k + 1], piece.position[k + 2]).applyMatrix4(after[group.node]),
          );
    this.size.length = box.max.z - box.min.z;
    this.size.width = box.max.x - box.min.x;
    this.size.height = box.max.y - box.min.y;
    this.fit = fit;
  }

  /** Draw calls this template makes when it has instances, and the triangles of one instance. */
  get drawCalls(): number {
    return this.parts.length;
  }

  private grow(part: Part, capacity: number, castShadow: boolean): void {
    const old = part.mesh as THREE.InstancedMesh | null;
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = castShadow;
    mesh.count = 0;
    mesh.visible = false;
    if (part.role !== 'flat') {
      mesh.instanceColor = new THREE.BufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    if (old) {
      (mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
      if (old.instanceColor && mesh.instanceColor)
        (mesh.instanceColor.array as Float32Array).set(old.instanceColor.array as Float32Array);
      mesh.castShadow = old.castShadow;
      mesh.receiveShadow = old.receiveShadow;
      this.parent.remove(old);
      old.dispose();
    }
    part.mesh = mesh;
    part.capacity = capacity;
    this.parent.add(mesh);
  }

  /** Starts a frame: no instances. */
  begin(): void {
    for (const p of this.parts) p.count = 0;
  }

  /** Adds one instance for this frame. `world` places the normalized frame in the scene (scale included). */
  add(world: THREE.Matrix4, pose: InstancePose, colours: InstanceColours): void {
    if (this.disposed) return;
    const nodes = this.nodes;
    this.local[0].copy(this.normal);
    for (let i = 1; i < nodes.length; i++) {
      const node = nodes[i];
      _q.copy(node.quat);
      _s.copy(node.scale);
      switch (node.kind) {
        case 'spin':
          _q.multiply(_q2.setFromAxisAngle(X, (node.sign * pose.roll) / node.radius));
          break;
        case 'steer':
          _q.premultiply(_q2.setFromAxisAngle(Y, pose.steer));
          break;
        case 'steerSpin':
          _q.premultiply(_q2.setFromAxisAngle(Y, pose.steer));
          _q.multiply(_q2.setFromAxisAngle(X, (node.sign * pose.roll) / node.radius));
          break;
        case 'steerLocal':
          _q.multiply(_q2.setFromAxisAngle(Y, pose.steer));
          break;
        case 'yaw':
          _q.premultiply(_q2.setFromAxisAngle(Y, pose.yaw));
          break;
        default:
          break;
      }
      if (pose.sharedFront && this.bogies && node.rest.z > 0 && (node.kind === 'spin' || node.kind === 'wellTruck')) {
        _v.copy(node.pos);
        _v.z += this.size.length / 2 - this.bogies.front;
        _m.compose(_v, _q, _s);
      } else if (node.kind === 'yaw' && (pose.hitchX || pose.hitchZ)) {
        // The offset is given in the normalized frame; the node stands in the file's.
        _v.set(pose.hitchX ?? 0, 0, pose.hitchZ ?? 0)
          .applyQuaternion(this.fromNormal)
          .add(node.pos);
        _m.compose(_v, _q, _s);
      } else _m.compose(node.pos, _q, _s);
      this.local[i].multiplyMatrices(this.local[node.parent], _m);
    }
    for (let i = 0; i < nodes.length; i++) {
      const w = this.world[i];
      if (pose.stretch === 1) w.multiplyMatrices(world, this.local[i]);
      else {
        // Stretched along the length: bodies and frames stretch, wheels only move with them and stay round.
        const kind = nodes[i].kind;
        if (kind === 'spin' || kind === 'steerSpin' || kind === 'wellTruck') {
          _m.copy(this.local[i]);
          if (this.wellCar && this.bogies) {
            // Translate each complete truck about its centre. Both axles keep
            // their original spacing relative to the bearings, including at a joint.
            const front = nodes[i].rest.z > 0;
            const centre = front ? (pose.sharedFront ? this.size.length / 2 : this.bogies.front) : this.bogies.rear;
            _m.elements[14] += centre * (pose.stretch - 1);
          } else _m.elements[14] *= pose.stretch;
        } else _m.makeScale(1, 1, pose.stretch).multiply(this.local[i]);
        w.multiplyMatrices(world, _m);
      }
    }
    for (const part of this.parts) {
      if (
        pose.sharedRear &&
        nodes[part.node].rest.z < 0 &&
        (nodes[part.node].kind === 'spin' || nodes[part.node].kind === 'wellTruck')
      )
        continue;
      const variant = part.material.userData.railVariant;
      if (variant !== undefined && variant !== pose.railVariant) continue;
      if (part.count === part.capacity) this.grow(part, part.capacity * 2, part.mesh.castShadow);
      const mesh = part.mesh;
      mesh.setMatrixAt(part.count, this.world[part.node]);
      if (mesh.instanceColor) {
        const c =
          part.role === 'paint'
            ? colours.body
            : part.role === 'textured'
              ? colours.tint
              : part.role === 'brake'
                ? colours.brake
                : part.role === 'head'
                  ? colours.head
                  : part.role === 'lampA'
                    ? colours.lampA
                    : colours.lampB;
        mesh.instanceColor.setXYZ(part.count, c.r, c.g, c.b);
      }
      part.count++;
    }
  }

  /** Ends a frame: what was added is what is drawn. Returns the number of draw calls and triangles this makes. */
  end(): { calls: number; triangles: number; instances: number } {
    let calls = 0;
    let triangles = 0;
    let instances = 0;
    for (const p of this.parts) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (!p.count) continue;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      calls++;
      triangles += p.triangles * p.count;
      instances = Math.max(instances, p.count);
    }
    return { calls, triangles, instances };
  }

  /** Releases everything the template and the file it was made from hold on the GPU. Safe to call twice. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const p of this.parts) {
      this.parent.remove(p.mesh);
      p.mesh.dispose();
      p.geometry.dispose();
    }
    this.parts.length = 0;
    this.asset.dispose();
  }
}
