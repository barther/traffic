// Road vehicles of the site scene, drawn from the view's vehicle list (types.ts). Each simulated vehicle is a model
// chosen from its id (fleet.ts), fitted to the simulated length and width (fit.ts), standing on the drawn road
// surface. An articulated vehicle given as its two bodies (VehicleView.bodies) is drawn as them: the towing unit in
// the first rectangle, the trailer in the second.
//
// What this adds to the simulated pose is picture only, and none of it is read back by anything: interpolation
// between two simulation steps, wheels turned by the distance covered, front wheels steered by the curvature of the
// path actually driven, a trailer that follows its tractor when the view gives no bodies, pitch and bank from the
// terrain under the wheels, lamps.
import * as THREE from 'three';
import { appearanceOf, fleetEntry, type Appearance } from './fleet.ts';
import type { Ground } from './ground.ts';
import { ROAD_LIFT } from './ground.ts';
import type { ModelLibrary } from './library.ts';
import type { InstanceColours, InstancePose, Template } from './template.ts';
import type { SiteView, VehicleTypeName, VehicleView } from './types.ts';

/** Level-of-detail limits, metres from the camera at the scene's normal field of view; each has hysteresis. */
export const LOD = {
  /** Nearer than this a vehicle takes its detailed model... */
  detailIn: 45,
  /** ...and keeps it until it is farther than this. */
  detailOut: 58,
  /** Farther than this a vehicle is a plain box... */
  boxOut: 420,
  /** ...until it is nearer than this again. */
  boxIn: 380,
} as const;

/** Heights of the box that stands for a vehicle whose model is not there (yet), metres. */
const BOX_HEIGHT: Record<VehicleTypeName, number> = { car: 1.5, moto: 1.2, bus: 3.1, su: 3.3, semi: 4.1 };
/** Height of the turn indicators added at a vehicle's corners, metres above the road. */
const INDICATOR_HEIGHT: Record<VehicleTypeName, number> = { car: 0.74, moto: 0.85, bus: 1.0, su: 1.0, semi: 1.1 };

const srgb = (hex: string | number): THREE.Color => new THREE.Color(hex).convertSRGBToLinear();
const BRAKE_OFF = srgb('#5e0f0c');
const BRAKE_ON = srgb('#ff3a26');
const HEAD_ON = srgb('#fff4d8');
const AMBER = srgb('#ffa51e');
const WHITE = new THREE.Color(1, 1, 1);

export interface DrawContext {
  /** Camera position in the scene. */
  eye: THREE.Vector3;
  /** Factor on distances for the level of detail: 1 at the scene's normal field of view, larger when zoomed out. */
  lodScale: number;
  frustum: THREE.Frustum;
  /** Seconds of real time since the scene started, for easing and eviction. */
  now: number;
  /** Real seconds since the last frame. */
  dt: number;
  /** A vehicle not to draw: the one the driver camera sits in. */
  hide: number | null;
}

/** Where a vehicle is drawn this frame, for cameras, picking and tests. */
export interface DrawnVehicle {
  id: number;
  type: VehicleTypeName;
  /** Scene position of the middle of the footprint on the road. */
  position: THREE.Vector3;
  /** Unit vectors of the vehicle in the scene: forward, up, and to its left. */
  forward: THREE.Vector3;
  up: THREE.Vector3;
  left: THREE.Vector3;
  length: number;
  width: number;
  height: number;
  /** 'lod1', 'lod2' or 'box': what it was drawn with. */
  drawnAs: 'lod1' | 'lod2' | 'box' | 'culled' | 'hidden';
  model: string;
  colour: string;
  scale: number;
  steer: number;
  roll: number;
  trailer: number;
  braking: boolean;
  /** Overall length, width (mirror stubs included) and height of the model as drawn, metres. */
  drawnLength: number;
  drawnWidth: number;
  drawnHeight: number;
  /** Whether the vehicle was drawn from the view's bodies (an articulated vehicle), not from its one pose. */
  bodies: boolean;
  /**
   * Drawn from bodies: metres between the trailer's kingpin as the second body has it and the fifth wheel of the
   * first. Zero when the two rectangles are those of articulationOf(); otherwise the trailer is drawn where its
   * rectangle is, and stands off its tractor by this much.
   */
  hitch: number;
}

/** A body of an articulated vehicle at one instant: centre and heading. */
interface BodyPose {
  x: number;
  y: number;
  h: number;
}

interface Record_ extends DrawnVehicle {
  appearance: Appearance;
  body: THREE.Color;
  tint: THREE.Color;
  // Previous and current simulated pose (site frame), and the pose last drawn.
  px: number;
  py: number;
  ph: number;
  cx: number;
  cy: number;
  ch: number;
  dx: number;
  dy: number;
  dh: number;
  fresh: boolean;
  detail: boolean;
  boxed: boolean;
  /** Trailer axle point (site frame) and whether it is set. */
  ax: number;
  ay: number;
  hitched: boolean;
  stamp: number;
  view: VehicleView;
  /** The bodies of an articulated vehicle one step earlier and now (empty: the view gives none). */
  pb: BodyPose[];
  cb: BodyPose[];
}

const wrap = (a: number): number => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

const _world = new THREE.Matrix4();
const _extra = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _colours: InstanceColours = {
  body: new THREE.Color(),
  tint: new THREE.Color(),
  brake: new THREE.Color(),
  head: new THREE.Color(),
  lampA: WHITE,
  lampB: WHITE,
};
const _pose: InstancePose = { roll: 0, steer: 0, yaw: 0, stretch: 1 };

/** Instanced quads and boxes the vehicles add to their models: contact shadows and turn indicators. */
class Extras {
  private shadow: THREE.InstancedMesh | null = null;
  private lamps: THREE.InstancedMesh | null = null;
  private texture: THREE.CanvasTexture | null = null;
  private nShadow = 0;
  private nLamp = 0;
  private readonly parent: THREE.Object3D;

  constructor(parent: THREE.Object3D) {
    this.parent = parent;
  }

  begin(): void {
    this.nShadow = 0;
    this.nLamp = 0;
  }

  private grow(old: THREE.InstancedMesh | null, make: (capacity: number) => THREE.InstancedMesh): THREE.InstancedMesh {
    const mesh = make(old ? old.instanceMatrix.count * 2 : 32);
    mesh.frustumCulled = false;
    if (old) {
      (mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
      this.parent.remove(old);
      old.dispose();
    }
    this.parent.add(mesh);
    return mesh;
  }

  /** A soft dark patch under a vehicle: a quad `matrix` places on the road, one unit square in its XZ plane. */
  addShadow(matrix: THREE.Matrix4): void {
    if (!this.shadow || this.nShadow === this.shadow.instanceMatrix.count)
      this.shadow = this.grow(this.shadow, (capacity) => {
        if (!this.texture) {
          const cv = document.createElement('canvas');
          cv.width = cv.height = 64;
          const ctx = cv.getContext('2d');
          if (!ctx) throw new Error('2D canvas unavailable');
          // Dark under the body, fading out over the last third toward the edge of the quad.
          const img = ctx.createImageData(64, 64);
          for (let j = 0; j < 64; j++)
            for (let i = 0; i < 64; i++) {
              const u = Math.abs((i + 0.5) / 32 - 1);
              const v = Math.abs((j + 0.5) / 32 - 1);
              const edge = Math.max(0, 1 - Math.max(u, v)) / 0.34;
              const a = Math.min(1, edge) ** 1.6;
              img.data.set([0, 0, 0, Math.round(255 * a)], (j * 64 + i) * 4);
            }
          ctx.putImageData(img, 0, 0);
          this.texture = new THREE.CanvasTexture(cv);
        }
        const geometry = this.shadow?.geometry ?? new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
        const material =
          (this.shadow?.material as THREE.Material | undefined) ??
          new THREE.MeshBasicMaterial({
            map: this.texture,
            color: 0x000000,
            transparent: true,
            opacity: 0.5,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
        const mesh = new THREE.InstancedMesh(geometry, material, capacity);
        mesh.renderOrder = 2;
        return mesh;
      });
    this.shadow.setMatrixAt(this.nShadow++, matrix);
  }

  /** A lit amber lamp: a unit box `matrix` places and sizes. */
  addLamp(matrix: THREE.Matrix4): void {
    if (!this.lamps || this.nLamp === this.lamps.instanceMatrix.count)
      this.lamps = this.grow(this.lamps, (capacity) => {
        const geometry = this.lamps?.geometry ?? new THREE.BoxGeometry(1, 1, 1);
        const material =
          (this.lamps?.material as THREE.Material | undefined) ??
          new THREE.MeshBasicMaterial({ color: AMBER, toneMapped: false });
        return new THREE.InstancedMesh(geometry, material, capacity);
      });
    this.lamps.setMatrixAt(this.nLamp++, matrix);
  }

  end(): number {
    let calls = 0;
    for (const [mesh, n] of [
      [this.shadow, this.nShadow],
      [this.lamps, this.nLamp],
    ] as const) {
      if (!mesh) continue;
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (n) calls++;
    }
    return calls;
  }

  dispose(): void {
    for (const mesh of [this.shadow, this.lamps]) {
      if (!mesh) continue;
      this.parent.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
    this.texture?.dispose();
    this.shadow = this.lamps = null;
    this.texture = null;
  }
}

export class VehicleLayer {
  private readonly records = new Map<number, Record_>();
  private readonly library: ModelLibrary;
  private readonly ground: Ground;
  private readonly extras: Extras;
  private time = NaN;
  private stamp = 0;
  /** Draw calls of the contact shadows and indicators in the last frame. */
  extraCalls = 0;

  constructor(library: ModelLibrary, ground: Ground, parent: THREE.Object3D) {
    this.library = library;
    this.ground = ground;
    this.extras = new Extras(parent);
  }

  /** The vehicles as last drawn. */
  drawn(): DrawnVehicle[] {
    return [...this.records.values()];
  }

  get(id: number): DrawnVehicle | null {
    return this.records.get(id) ?? null;
  }

  /** Takes in the view: a new simulated time moves every vehicle's current pose to its previous one. */
  private ingest(view: SiteView): void {
    // Simulated time gone back (a restart or a change of stage) numbers the vehicles from 1 again: an id that comes
    // back is another vehicle, and keeps nothing of the one before (its wheels, steering, trailer).
    if (view.time < this.time) this.records.clear();
    const step = view.step ?? 0.05;
    const advanced = view.time - this.time;
    const newStep = view.time !== this.time;
    const consecutive = advanced > 0 && advanced <= step * 1.5;
    this.stamp++;
    for (const v of view.vehicles) {
      let r = this.records.get(v.id);
      if (!r || r.type !== v.type) {
        const appearance = appearanceOf(v.type, v.id);
        r = {
          id: v.id,
          type: v.type,
          appearance,
          model: appearance.model.model,
          colour: appearance.colour,
          body: srgb(appearance.model.tint === 'paint' ? appearance.colour : '#ffffff'),
          tint: srgb(appearance.model.tint === 'shade' ? appearance.colour : '#ffffff'),
          position: new THREE.Vector3(),
          forward: new THREE.Vector3(1, 0, 0),
          up: new THREE.Vector3(0, 1, 0),
          left: new THREE.Vector3(0, 0, -1),
          length: v.length,
          width: v.width,
          height: BOX_HEIGHT[v.type],
          drawnAs: 'box',
          scale: 1,
          steer: 0,
          roll: 0,
          trailer: 0,
          braking: false,
          drawnLength: v.length,
          drawnWidth: v.width,
          drawnHeight: BOX_HEIGHT[v.type],
          bodies: false,
          hitch: 0,
          pb: [],
          cb: [],
          px: 0,
          py: 0,
          ph: 0,
          cx: v.position.x,
          cy: v.position.y,
          ch: v.heading,
          dx: 0,
          dy: 0,
          dh: 0,
          fresh: true,
          detail: false,
          boxed: false,
          ax: 0,
          ay: 0,
          hitched: false,
          stamp: 0,
          view: v,
        };
        this.records.set(v.id, r);
      }
      if (newStep || r.fresh) {
        if (consecutive && !r.fresh) {
          r.px = r.cx;
          r.py = r.cy;
          r.ph = r.ch;
        } else {
          // No pose one step earlier is known (a new vehicle, or several steps were taken at once): the one the
          // vehicle's own speed and heading give.
          r.px = v.position.x - Math.cos(v.heading) * v.speed * step;
          r.py = v.position.y - Math.sin(v.heading) * v.speed * step;
          r.ph = v.heading;
        }
      }
      const bodies = (v.bodies ?? []).map((b) => ({ x: b.position.x, y: b.position.y, h: b.heading }));
      if (newStep || r.pb.length !== bodies.length) {
        // The bodies one step earlier: those of the last view, or, with none known, where its own speed puts each.
        r.pb =
          consecutive && r.cb.length === bodies.length
            ? r.cb
            : bodies.map((b) => ({
                x: b.x - Math.cos(b.h) * v.speed * step,
                y: b.y - Math.sin(b.h) * v.speed * step,
                h: b.h,
              }));
      }
      r.cb = bodies;
      r.cx = v.position.x;
      r.cy = v.position.y;
      r.ch = v.heading;
      r.length = v.length;
      r.width = v.width;
      r.view = v;
      r.stamp = this.stamp;
    }
    for (const [id, r] of this.records) if (r.stamp !== this.stamp) this.records.delete(id);
    this.time = view.time;
  }

  draw(view: SiteView, ctx: DrawContext): void {
    this.ingest(view);
    this.extras.begin();
    const a = Math.min(1, Math.max(0, view.alpha ?? 1));
    const g = this.ground;
    const blink = Math.floor(view.time * 3) % 2 === 0;
    const ease = 1 - Math.exp(-ctx.dt * 7);
    for (const r of this.records.values()) {
      const v = r.view;
      let x = r.px + (r.cx - r.px) * a;
      let y = r.py + (r.cy - r.py) * a;
      let h = r.ph + wrap(r.ch - r.ph) * a;

      // Level of detail, with hysteresis, and the template it gives.
      const dist = Math.hypot(x - ctx.eye.x, -y - ctx.eye.z, g.y(x, y) - ctx.eye.y) * ctx.lodScale;
      r.detail = dist < (r.detail ? LOD.detailOut : LOD.detailIn);
      r.boxed = dist > (r.boxed ? LOD.boxIn : LOD.boxOut);
      // Pose calculation (including the driver's hidden vehicle) can use
      // resident geometry. Only a visible model should request or pin detail.
      const template: Template | null = r.boxed
        ? null
        : ((r.detail ? this.library.peek(r.model, 'lod1') : null) ?? this.library.peek(r.model, 'lod2'));
      // A fitted model is as long as the simulated vehicle: the scale is 1 but for rounding.
      const s = template ? v.length / template.size.length : 1;
      r.scale = s;
      r.height = template ? template.size.height * s : BOX_HEIGHT[v.type];
      r.drawnLength = template ? template.size.length * s : v.length;
      r.drawnWidth = template ? template.size.width * s : v.width;
      r.drawnHeight = r.height;

      // An articulated vehicle given as its two bodies: the model's origin (the middle of the combination when it
      // is straight) goes where the towing unit's rectangle puts it, and the trailer where its own rectangle is.
      const joint = template?.trailer && template.fit ? fleetEntry(r.model)?.entry.articulated : undefined;
      const two = joint && r.cb.length >= 2 && r.pb.length === r.cb.length;
      r.bodies = !!two;
      r.hitch = 0;
      let trailerYaw = 0;
      let hitchX = 0;
      let hitchZ = 0;
      if (two && template?.fit && template.trailer) {
        const fit = template.fit;
        const lerp = (k: number): BodyPose => ({
          x: r.pb[k].x + (r.cb[k].x - r.pb[k].x) * a,
          y: r.pb[k].y + (r.cb[k].y - r.pb[k].y) * a,
          h: r.pb[k].h + wrap(r.cb[k].h - r.pb[k].h) * a,
        });
        const tractor = lerp(0);
        const trailer = lerp(1);
        // Along the fitted model, forward of its middle: the middle of each body, and the kingpin.
        const tractorMid = ((v.length / 2 / s + fit.z(joint.tractorRear)) / 2) * s;
        const trailerMid = ((fit.z(joint.trailerFront, true) - v.length / 2 / s) / 2) * s;
        const kingpin = template.trailer.kingpin * s;
        h = tractor.h;
        x = tractor.x - Math.cos(h) * tractorMid;
        y = tractor.y - Math.sin(h) * tractorMid;
        trailerYaw = wrap(trailer.h - h);
        // Where the trailer's rectangle has its kingpin, against where the towing unit has its fifth wheel.
        const kx = trailer.x + Math.cos(trailer.h) * (kingpin - trailerMid) - (x + Math.cos(h) * kingpin);
        const ky = trailer.y + Math.sin(trailer.h) * (kingpin - trailerMid) - (y + Math.sin(h) * kingpin);
        hitchZ = kx * Math.cos(h) + ky * Math.sin(h);
        hitchX = -kx * Math.sin(h) + ky * Math.cos(h);
        r.hitch = Math.hypot(kx, ky);
      }
      const cos = Math.cos(h);
      const sin = Math.sin(h);

      // Motion since the last frame: distance along the heading turns the wheels, change of heading steers them.
      const wheelbase = template?.axles ? (template.axles.front - template.axles.rear) * s : v.length * 0.6;
      if (r.fresh) {
        r.fresh = false;
        r.hitched = false;
      } else {
        let ds = (x - r.dx) * cos + (y - r.dy) * sin;
        if (Math.abs(ds) > 6) {
          ds = 0;
          r.hitched = false;
        }
        r.roll += ds;
        if (Math.abs(ds) > 0.003) {
          const target = Math.max(-0.6, Math.min(0.6, Math.atan((wheelbase * wrap(h - r.dh)) / ds)));
          r.steer += (target - r.steer) * ease;
        }
      }
      r.dx = x;
      r.dy = y;
      r.dh = h;

      // A trailer follows its kingpin: its axles are pulled toward it and never slide sideways. Only when the view
      // gives the vehicle as one pose: with two bodies the trailer is where its body is.
      r.trailer = 0;
      if (two) {
        r.trailer = trailerYaw;
        r.hitched = false;
      } else if (template?.trailer) {
        const kingpin = template.trailer.kingpin * s;
        const reach = (template.trailer.kingpin - template.trailer.axles) * s;
        const kx = x + cos * kingpin;
        const ky = y + sin * kingpin;
        if (!r.hitched) {
          r.ax = kx - cos * reach;
          r.ay = ky - sin * reach;
          r.hitched = true;
        }
        const tx = kx - r.ax;
        const ty = ky - r.ay;
        const len = Math.hypot(tx, ty) || 1;
        r.ax = kx - (tx / len) * reach;
        r.ay = ky - (ty / len) * reach;
        r.trailer = Math.max(-1.2, Math.min(1.2, wrap(Math.atan2(ty, tx) - h)));
      }

      // Standing on the road: heights under the two axles give the pitch, under the two sides the bank.
      const front = template?.axles ? template.axles.front * s : v.length * 0.3;
      const rear = template?.axles ? template.axles.rear * s : -v.length * 0.3;
      const zf = g.terrain(x + cos * front, y + sin * front);
      const zr = g.terrain(x + cos * rear, y + sin * rear);
      const half = Math.max(0.3, v.width * 0.4);
      const zl = g.terrain(x - sin * half, y + cos * half);
      const zt = g.terrain(x + sin * half, y - cos * half);
      const pitch = v.pitch ?? Math.atan2(zf - zr, front - rear);
      const bank = v.type === 'moto' ? 0 : Math.atan2(zl - zt, 2 * half);
      const z = v.position.z;
      const height =
        z !== undefined && Number.isFinite(z) ? z : zr + ((zf - zr) * -rear) / (front - rear || 1) + ROAD_LIFT;
      r.position.set(x, height - g.baseZ, -y);
      r.forward.set(cos * Math.cos(pitch), Math.sin(pitch), -sin * Math.cos(pitch));
      _a.set(-sin, 0, -cos);
      _b.crossVectors(r.forward, _a).normalize();
      r.left.copy(_a).multiplyScalar(Math.cos(bank)).addScaledVector(_b, Math.sin(bank)).normalize();
      r.up.crossVectors(r.forward, r.left).normalize();
      r.braking = v.braking ?? (v.accel !== undefined ? v.accel < -0.3 : v.speed < 0.05);

      if (ctx.hide === r.id) {
        r.drawnAs = 'hidden';
        continue;
      }
      _sphere.center.copy(r.position).addScaledVector(r.up, 1);
      _sphere.radius = v.length * 0.6 + 2;
      if (!ctx.frustum.intersectsSphere(_sphere)) {
        r.drawnAs = 'culled';
        continue;
      }
      if (!r.boxed) this.library.get(r.model, r.detail ? 'lod1' : 'lod2', ctx.now);
      if (template) {
        _world
          .makeBasis(r.left, r.up, r.forward)
          .scale(_a.set(s, s, s))
          .setPosition(r.position);
        _pose.roll = r.roll / s;
        _pose.steer = r.steer;
        _pose.yaw = r.trailer;
        _pose.hitchX = hitchX / s;
        _pose.hitchZ = hitchZ / s;
        _colours.body.copy(r.body);
        _colours.tint.copy(r.tint);
        _colours.brake.copy(r.braking ? BRAKE_ON : BRAKE_OFF);
        _colours.head.copy(HEAD_ON);
        template.add(_world, _pose, _colours);
        r.drawnAs = r.detail && this.library.peek(r.model, 'lod1') === template ? 'lod1' : 'lod2';
      } else {
        _world
          .makeBasis(r.left, r.up, r.forward)
          .scale(_a.set(v.width, BOX_HEIGHT[v.type], v.length))
          .setPosition(r.position);
        this.library.box(_world, r.appearance.model.tint === 'paint' ? r.body : _colours.tint.setRGB(0.4, 0.4, 0.4));
        r.drawnAs = 'box';
      }
      if (r.drawnAs !== 'box') {
        const w = (template ? Math.min(template.size.width * s, v.width + 0.5) : v.width) + 0.7;
        if (template?.trailer && r.trailer !== 0) {
          // An articulated vehicle: one patch under the tractor, one under the trailer where it has swung to.
          const kingpin = template.trailer.kingpin * s;
          this.patch(kingpin - 2, v.length / 2, w, r.forward, r.left, r.up, r.position);
          _c.copy(r.forward).multiplyScalar(Math.cos(r.trailer)).addScaledVector(r.left, Math.sin(r.trailer));
          _d.crossVectors(r.up, _c);
          _e.copy(r.position).addScaledVector(r.forward, kingpin);
          this.patch(-(kingpin + v.length / 2), 1, w, _c, _d, r.up, _e);
        } else this.patch(-v.length / 2, v.length / 2, w, r.forward, r.left, r.up, r.position);
      }
      if (v.turnSignal && blink && r.drawnAs !== 'box') {
        const side = v.turnSignal === 'left' ? 1 : -1;
        const small = v.type === 'moto';
        const across = side * (small ? 0.2 : Math.max(0.12, v.width / 2 - 0.14));
        for (const along of [v.length / 2 - 0.04, -v.length / 2 + 0.04]) {
          _b.copy(r.position)
            .addScaledVector(r.left, across)
            .addScaledVector(r.up, INDICATOR_HEIGHT[v.type])
            .addScaledVector(r.forward, along);
          _extra
            .makeBasis(r.left, r.up, r.forward)
            .scale(small ? _a.set(0.09, 0.05, 0.09) : _a.set(0.24, 0.1, 0.09))
            .setPosition(_b);
          this.extras.addLamp(_extra);
        }
      }
    }
    this.extraCalls = this.extras.end();
  }

  /** A contact shadow from `from` to `to` metres along `forward` from `at`, `width` wide. */
  private patch(
    from: number,
    to: number,
    width: number,
    forward: THREE.Vector3,
    left: THREE.Vector3,
    up: THREE.Vector3,
    at: THREE.Vector3,
  ): void {
    _extra
      .makeBasis(left, up, forward)
      .scale(_a.set(width, 1, to - from + 0.8))
      .setPosition(
        _b
          .copy(at)
          .addScaledVector(forward, (from + to) / 2)
          .addScaledVector(up, 0.03),
      );
    this.extras.addShadow(_extra);
  }

  /** The vehicle a ray hits first (its box of simulated length and width and drawn height), or null. */
  pick(ray: THREE.Ray): number | null {
    let best: number | null = null;
    let bestT = Infinity;
    for (const r of this.records.values()) {
      if (r.drawnAs === 'hidden') continue;
      _a.copy(ray.origin).sub(r.position);
      const o = [_a.dot(r.left), _a.dot(r.up), _a.dot(r.forward)];
      const d = [ray.direction.dot(r.left), ray.direction.dot(r.up), ray.direction.dot(r.forward)];
      const lo = [-r.width / 2 - 0.15, 0, -r.length / 2];
      const hi = [r.width / 2 + 0.15, r.height, r.length / 2];
      let t0 = 0;
      let t1 = Infinity;
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        if (Math.abs(d[k]) < 1e-9) {
          if (o[k] < lo[k] || o[k] > hi[k]) t1 = -1;
          continue;
        }
        const u = (lo[k] - o[k]) / d[k];
        const w = (hi[k] - o[k]) / d[k];
        t0 = Math.max(t0, Math.min(u, w));
        t1 = Math.min(t1, Math.max(u, w));
      }
      if (t0 <= t1 && t0 < bestT) {
        bestT = t0;
        best = r.id;
      }
    }
    return best;
  }

  /** Forgets every vehicle and releases what this layer holds on the GPU. */
  clear(): void {
    this.records.clear();
    this.extras.dispose();
    this.time = NaN;
  }
}
