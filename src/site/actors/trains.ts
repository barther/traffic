// Trains of the site scene: each unit of a consist placed by its own distance along the track centreline, so that a
// train bends with the track and has exactly the length of its consist. A train is far longer than the site (2 to
// 2.5 km against 640 m); only the units that are on the site, plus a margin, are looked at and drawn each frame, and
// since drawing is instanced per model nothing is created or freed as a train passes.
//
// Fleet assignments, substitutions and multi-platform liveries are in fleet.ts.
import * as THREE from 'three';
import { bodiesWithin, unit as randomUnit, railShade, trainOffsets, type RailModel } from './fleet.ts';
import { Line, type Ground } from './ground.ts';
import type { ModelLibrary } from './library.ts';
import type { InstanceColours, InstancePose } from './template.ts';
import type { SiteView, TrainUnitView } from './types.ts';
import { LOD, type DrawContext } from './vehicles.ts';

/** Metres beyond either end of the track centreline (the edge of the site) that units are still drawn. */
export const TRACK_MARGIN = 30;

/** Box that stands for a rail unit whose model has not arrived: width and height, metres. */
const BOX = { width: 3.0, height: 4.2 };

const srgb = (hex: string | number): THREE.Color => new THREE.Color(hex).convertSRGBToLinear();
const HEADLIGHT = srgb('#fff4d8');
const LAMP_OFF = srgb('#3a3a36');
const MARKER = srgb('#5e0f0c');

export interface DrawnUnit {
  train: number | string;
  /** Index of the unit in the consist, and of the body within it (the platforms of an articulated car). */
  unit: number;
  body: number;
  type: string;
  model: RailModel['model'];
  standIn: boolean;
  /** Distance of the body's middle along the track centreline, metres. */
  station: number;
  /** Scene position of the body's middle on the rail. */
  position: THREE.Vector3;
  length: number;
  drawnAs: 'lod1' | 'lod2' | 'box';
}

/** A track of the site: its centreline with distances, and where Sweetwater Road crosses it. */
export class Track extends Line {
  /** Distance along the centreline of the Sweetwater Road crossing, metres. */
  readonly crossing: number;

  constructor(centreline: number[][], road: number[][]) {
    super(centreline);
    this.crossing = this.crossingWith(road) ?? this.nearest([0, 0]);
  }
}

const _world = new THREE.Matrix4();
const _f = new THREE.Vector3();
const _l = new THREE.Vector3();
const _u = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _s = new THREE.Vector3();
const _tint = new THREE.Color();
const _colours: InstanceColours = {
  body: new THREE.Color(1, 1, 1),
  tint: _tint,
  brake: MARKER,
  head: new THREE.Color(),
  lampA: MARKER,
  lampB: MARKER,
};
const _pose: InstancePose = { roll: 0, steer: 0, yaw: 0, stretch: 1 };
const _at = { x: 0, y: 0, tx: 1, ty: 0 };

export class TrainLayer {
  readonly tracks: Track[];
  private readonly library: ModelLibrary;
  private readonly ground: Ground;
  /** Cumulative unit lengths of each consist seen, by the identity of its unit list. */
  private readonly offsets = new WeakMap<readonly TrainUnitView[], Float64Array>();
  private readonly detail = new Map<string, boolean>();
  private units: DrawnUnit[] = [];
  /** Units of the trains in the view, and how many of them were drawn in the last frame. */
  total = 0;
  standIns = 0;

  constructor(library: ModelLibrary, ground: Ground, tracks: Track[]) {
    this.library = library;
    this.ground = ground;
    this.tracks = tracks;
  }

  drawn(): DrawnUnit[] {
    return this.units;
  }

  /** Scene position of the top of the rail at a distance along a track. */
  private rail(track: Track, s: number, out: THREE.Vector3): THREE.Vector3 {
    track.at(s, _at);
    return this.ground.place(_at.x, _at.y, this.ground.railTop(_at.x, _at.y, _at.tx, _at.ty), out);
  }

  draw(view: SiteView, ctx: DrawContext): void {
    const units: DrawnUnit[] = [];
    const seen = new Set<string>();
    this.total = 0;
    this.standIns = 0;
    for (const train of view.trains) {
      const track = this.tracks[train.track ?? 0];
      if (!track) continue;
      let offsets = this.offsets.get(train.units);
      if (!offsets) {
        offsets = trainOffsets(train.units);
        this.offsets.set(train.units, offsets);
      }
      this.total += train.units.length;
      const dir = train.direction;
      let service = 0;
      for (const c of String(train.id)) service = Math.imul(service, 31) + c.charCodeAt(0);
      // Distances behind the head that lie on the site: station = head - dir * distance.
      const a = -TRACK_MARGIN;
      const b = track.length + TRACK_MARGIN;
      const from = dir > 0 ? train.head - b : a - train.head;
      const to = dir > 0 ? train.head - a : b - train.head;
      for (const body of bodiesWithin(train.units, offsets, Math.max(0, from), to)) {
        const station = train.head - dir * body.mid;
        if (station < a || station > b) continue;
        const key = `${train.id}/${body.unit}/${body.body}`;
        seen.add(key);
        this.rail(track, station, _p);
        const dist = _p.distanceTo(ctx.eye) * ctx.lodScale;
        const wasDetail = this.detail.get(key) ?? false;
        const detail = dist < (wasDetail ? LOD.detailOut + 15 : LOD.detailIn + 15);
        this.detail.set(key, detail);
        const template = this.library.get(body.model.model, detail ? 'lod1' : 'lod2', ctx.now);
        // The body rides on its two bogies: each on the rail at its own distance along the track.
        const stretch = template ? body.length / template.size.length : 1;
        _pose.sharedFront = body.body > 0;
        _pose.sharedRear = body.body + 1 < body.model.bodies;
        const fz = _pose.sharedFront
          ? body.length / 2
          : template?.bogies
            ? template.bogies.front * stretch
            : body.length * 0.32;
        const rz = _pose.sharedRear
          ? -body.length / 2
          : template?.bogies
            ? template.bogies.rear * stretch
            : -body.length * 0.32;
        this.rail(track, station + dir * fz, _p);
        this.rail(track, station + dir * rz, _q);
        _f.subVectors(_p, _q).normalize();
        _l.set(_f.z, 0, -_f.x).normalize();
        _u.crossVectors(_f, _l).normalize();
        _p.lerpVectors(_q, _p, -rz / (fz - rz || 1));
        if (body.model.standIn) this.standIns++;
        const diesel = body.type === 'locomotive';
        const index = body.unit * 8 + body.body;
        const shade = railShade(body.type, index);
        const age = randomUnit(index, service);
        if (diesel) _tint.setRGB(1, 1, 1);
        else
          _tint
            .setRGB(shade, shade * (0.85 + 0.19 * age), shade * (0.69 + 0.41 * age))
            .convertSRGBToLinear()
            .multiplyScalar(0.56 + 0.54 * age);
        const unit: DrawnUnit = {
          train: train.id,
          unit: body.unit,
          body: body.body,
          type: body.type,
          model: body.model.model,
          standIn: body.model.standIn,
          station,
          position: _p.clone(),
          length: body.length,
          drawnAs: 'box',
        };
        units.push(unit);
        if (template) {
          // The second unit runs long hood forward. Keep the wheel roll in
          // its local frame and leave the lead and remote facing forward.
          const reverse = diesel && body.unit === 1;
          if (reverse) {
            _l.negate();
            _f.negate();
          }
          _world.makeBasis(_l, _u, _f).setPosition(_p);
          _pose.railVariant = diesel
            ? ((service >>> 0) + (body.unit === 0 ? 0 : reverse ? 1 : 2)) % 3
            : (body.unit + body.body + (service >>> 0)) % 3;
          _pose.stretch = stretch;
          _pose.roll = (reverse ? -1 : 1) * dir * train.head;
          // The leading locomotive's headlight is lit; the others' lamps are dark.
          _colours.head.copy(body.unit === 0 ? HEADLIGHT : LAMP_OFF);
          template.add(_world, _pose, _colours);
          unit.drawnAs = detail && this.library.peek(body.model.model, 'lod1') === template ? 'lod1' : 'lod2';
        } else {
          _world
            .makeBasis(_l, _u, _f)
            .scale(_s.set(BOX.width, BOX.height, body.length - 0.6))
            .setPosition(_p);
          this.library.box(_world, _tint.multiplyScalar(0.45));
        }
      }
    }
    for (const key of this.detail.keys()) if (!seen.has(key)) this.detail.delete(key);
    this.units = units;
  }

  clear(): void {
    this.units = [];
    this.detail.clear();
    this.total = 0;
    this.standIns = 0;
  }
}
