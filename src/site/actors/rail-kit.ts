// Building blocks of the rail models made in code (road-diesel.ts, covered-hopper.ts): shaped solids, rods, wheels and
// lettering, gathered into a ModelAsset that Template can batch. Metres, top of rail at y = 0, front at +z.
import * as T from 'three';
import type { ModelAsset } from '../../rendering/three/model-assets.ts';

export type P2 = readonly [number, number];
export type P3 = readonly [number, number, number];
/** A colour (sRGB) or a finished material. */
export type Finish = number | T.Material;

/** Edges sharper than this stay sharp. */
const CREASE = Math.cos((32 * Math.PI) / 180);

/** A rectangle's outline with its corners cut off, counter-clockwise from the lower right. */
export function octagon(x0: number, x1: number, y0: number, y1: number, c: number, top = c): P2[] {
  return [
    [x1 - c, y0],
    [x1, y0 + c],
    [x1, y1 - top],
    [x1 - top, y1],
    [x0 + top, y1],
    [x0, y1 - top],
    [x0, y0 + c],
    [x0 + c, y0],
  ];
}

/** A flat ring cut into triangles that turn the way it does. */
function cap(ring: P3[]): P3[][] {
  const normal = new T.Vector3();
  ring.forEach(([x, y, z], i) => {
    const [a, b, c] = ring[(i + 1) % ring.length];
    normal.x += (y - b) * (z + c);
    normal.y += (z - c) * (x + a);
    normal.z += (x - a) * (y + b);
  });
  const size = normal.toArray().map(Math.abs);
  const drop = size.indexOf(Math.max(...size));
  const flat = ring.map((p) => new T.Vector2(p[(drop + 1) % 3], p[(drop + 2) % 3]));
  const [u, v] = [new T.Vector3(), new T.Vector3()];
  return T.ShapeUtils.triangulateShape(flat, []).map(([i, j, k]) => {
    const [a, b, c] = [ring[i], ring[j], ring[k]];
    u.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    v.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    return u.cross(v).dot(normal) >= 0 ? [a, b, c] : [a, c, b];
  });
}

export class RailKit {
  readonly scene = new T.Group();
  readonly detail: boolean;
  private readonly textures: ModelAsset['textures'] = [];
  private readonly paints = new Map<number, T.MeshStandardMaterial>();
  private readonly cube = new T.BoxGeometry();
  private readonly round: T.CylinderGeometry;
  private readonly plane = new T.PlaneGeometry();
  private wheels = 0;

  constructor(detail: boolean) {
    this.detail = detail;
    this.round = new T.CylinderGeometry(1, 1, 1, detail ? 14 : 7);
  }

  private paint(f: Finish): T.Material {
    if (typeof f !== 'number') return f;
    let m = this.paints.get(f);
    if (!m) this.paints.set(f, (m = new T.MeshStandardMaterial({ color: new T.Color(f).convertSRGBToLinear() })));
    return m;
  }

  /** A lens at an end: `lit` with the headlights of the train (template.ts, by the material's name), or always dark. */
  lamp(at: P3, r: number, lit: boolean): void {
    const m = this.paint(lit ? 0xfff7db : 0x9a9c98);
    if (lit) m.name = 'lamp';
    this.drum(m, at, 'z', r, 0.04);
  }

  add(g: T.BufferGeometry, f: Finish, parent: T.Object3D = this.scene): T.Mesh {
    const m = new T.Mesh(g, this.paint(f));
    parent.add(m);
    return m;
  }

  /** A box by its middle and size. */
  box(f: Finish, x: number, y: number, z: number, w: number, h: number, d: number, parent?: T.Object3D): T.Mesh {
    const m = this.add(this.cube, f, parent);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    return m;
  }

  /** A cylinder along an axis, by its middle. */
  drum(f: Finish, at: P3, axis: 'x' | 'y' | 'z', r: number, length: number, parent?: T.Object3D): T.Mesh {
    const m = this.add(this.round, f, parent);
    m.position.set(...at);
    m.scale.set(r, length, r);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    return m;
  }

  /** A round bar through points: square in section in the light model. */
  rod(f: Finish, r: number, ...points: P3[]): void {
    for (let i = 1; i < points.length; i++) {
      const a = new T.Vector3(...points[i - 1]);
      const b = new T.Vector3(...points[i]);
      const m = this.add(this.detail ? (this.bar ??= new T.CylinderGeometry(1, 1, 1, 6)) : this.cube, f);
      m.position.addVectors(a, b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      const w = this.detail ? r : 2 * r;
      m.scale.set(w, a.distanceTo(b), w);
    }
  }
  private bar?: T.CylinderGeometry;

  /**
   * A solid through rings of as many points each, closed at both ends, or only its skin (rings that turn the
   * same way about the middle).
   * `uv` lays a texture over it from the side.
   */
  loft(f: Finish, rings: P3[][], o: { open?: boolean; uv?: (p: P3) => P2 } = {}): T.Mesh {
    const tri: P3[][] = [];
    const n = rings[0].length;
    for (let r = 1; r < rings.length; r++)
      for (let i = 0; i < n; i++) {
        const [a, b, c, d] = [rings[r - 1][i], rings[r - 1][(i + 1) % n], rings[r][(i + 1) % n], rings[r][i]];
        tri.push([a, b, c], [a, c, d]);
      }
    if (!o.open) {
      tri.push(...cap(rings[0]).map(([a, b, c]): P3[] => [a, c, b]), ...cap(rings[rings.length - 1]));
    }
    // Wound outward: a closed solid has a positive volume.
    let volume = 0;
    for (const [a, b, c] of tri)
      volume +=
        a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    const faces = tri
      .map(([a, b, c]) => (volume < 0 ? [a, c, b] : [a, b, c]))
      .map((corners) => {
        const [a, b, c] = corners.map((p) => new T.Vector3(...p));
        return { corners, normal: b.sub(a).cross(c.sub(a)) };
      })
      .filter((x) => x.normal.lengthSq() > 1e-14);
    const key = (p: P3): string => p.map((v) => Math.round(v * 1e4)).join();
    const around = new Map<string, T.Vector3[]>();
    for (const { corners, normal } of faces)
      for (const p of corners) {
        const list = around.get(key(p));
        if (list) list.push(normal);
        else around.set(key(p), [normal]);
      }
    const position: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const sum = new T.Vector3();
    for (const { corners, normal } of faces)
      for (const p of corners) {
        sum.set(0, 0, 0);
        for (const m of around.get(key(p))!) if (m.dot(normal) >= CREASE * m.length() * normal.length()) sum.add(m);
        sum.normalize();
        position.push(...p);
        normals.push(sum.x, sum.y, sum.z);
        uvs.push(...(o.uv ? o.uv(p) : [0, 0]));
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(position), 3));
    g.setAttribute('normal', new T.BufferAttribute(new Float32Array(normals), 3));
    g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uvs), 2));
    return this.add(g, f);
  }

  /** A section in x and y carried along z. */
  alongZ(f: Finish, section: readonly P2[], z0: number, z1: number): T.Mesh {
    return this.loft(
      f,
      [z0, z1].map((z) => section.map(([x, y]) => [x, y, z] as P3)),
    );
  }

  /** A side view in z and y carried across x. */
  acrossX(f: Finish, side: readonly P2[], x0: number, x1: number): T.Mesh {
    return this.loft(
      f,
      [x0, x1].map((x) => side.map(([z, y]) => [x, y, z] as P3)),
    );
  }

  /** A box with every edge cut off, so that the edges catch the light; a plain box in the light model. */
  block(f: Finish, x: number, y: number, z: number, w: number, h: number, d: number, c: number): void {
    if (!this.detail) {
      this.box(f, x, y, z, w, h, d);
      return;
    }
    const ring = (inset: number, at: number): P3[] =>
      octagon(x - w / 2 + inset, x + w / 2 - inset, y - h / 2 + inset, y + h / 2 - inset, c).map(([a, b]) => [
        a,
        b,
        at,
      ]);
    this.loft(f, [ring(c, z - d / 2), ring(0, z - d / 2 + c), ring(0, z + d / 2 - c), ring(c, z + d / 2)]);
  }

  /** A knuckle coupler reaching to `z` at the end `e`: a head with an open jaw. */
  coupler(y: number, e: number, z: number): void {
    const cast = 0x57483f;
    this.block(cast, -0.09, y, e * (z - 0.2), 0.24, 0.3, 0.4, 0.05);
    this.block(cast, 0.13, y, e * (z - 0.29), 0.2, 0.3, 0.22, 0.05);
    this.block(0x6b5a4f, 0.15, y, e * (z - 0.11), 0.1, 0.24, 0.17, 0.035);
  }

  /** A pair of wheels on an axle, as a node that turns. */
  wheelset(z: number, r: number, tread: Finish, face: Finish): void {
    const node = new T.Group();
    node.name = `wheelset_${++this.wheels}`;
    node.position.set(0, r, z);
    this.scene.add(node);
    this.drum(face, [0, 0, 0], 'x', 0.09, 2.1, node);
    // Tread, flange toward the middle of the track, and a dished plate with a hub.
    const profile = [
      [0.1, 0.095],
      [0.15, 0.09],
      [r * 0.5, 0.045],
      [r * 0.83, 0.05],
      [r * 0.86, 0.068],
      [r, 0.068],
      [r + 0.004, -0.04],
      [r + 0.028, -0.05],
      [r + 0.026, -0.07],
      [r * 0.86, -0.07],
      [r * 0.5, -0.05],
    ].map(([a, b]) => new T.Vector2(a, b));
    this.lathe ??= [
      new T.LatheGeometry(profile.slice(0, 5), this.detail ? 28 : 10),
      new T.LatheGeometry(profile.slice(4), this.detail ? 28 : 10),
    ];
    for (const s of [-1, 1])
      this.lathe.forEach((g, i) => {
        const m = this.add(g, i ? tread : face, node);
        m.position.x = s * 0.785;
        m.rotation.z = (-s * Math.PI) / 2;
      });
  }
  private lathe?: T.LatheGeometry[];

  /** A drawn texture; `ground` fills it first, otherwise only what is drawn shows. */
  sign(
    w: number,
    h: number,
    ground: string | null,
    draw: (c: CanvasRenderingContext2D) => void,
  ): T.MeshStandardMaterial {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d')!;
    if (ground) {
      c.fillStyle = ground;
      c.fillRect(0, 0, w, h);
    }
    draw(c);
    const map = new T.CanvasTexture(canvas);
    map.encoding = T.sRGBEncoding;
    map.anisotropy = 4;
    this.textures.push({ texture: map, image: this.textures.length });
    return new T.MeshStandardMaterial({ map, roughness: 0.75, alphaTest: ground ? 0 : 0.35 });
  }

  /** A sign facing out: to the side (+1 left, -1 right) or to an end. */
  decal(m: T.Material, at: P3, w: number, h: number, toward: 'side' | 'end', s = 1, lean = 0): void {
    const mesh = this.add(this.plane, m);
    mesh.position.set(...at);
    mesh.scale.set(w, h, 1);
    if (toward === 'side') mesh.rotation.y = (s * Math.PI) / 2;
    else mesh.rotation.set(-lean, s > 0 ? 0 : Math.PI, 0);
  }

  asset(url: string): ModelAsset {
    const { scene, textures } = this;
    return {
      scene,
      textures,
      extensionsUsed: [],
      url,
      dispose() {
        for (const { texture } of textures) texture.dispose();
        scene.traverse((o) => {
          if (o instanceof T.Mesh) {
            o.geometry.dispose();
            o.material.dispose();
          }
        });
      },
    };
  }
}
