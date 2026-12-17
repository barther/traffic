// Drawn dimensions agree with simulated dimensions (KI-45).
//
// Every model of the fleet is prepared here exactly as the page prepares it (tests/support/model-templates.ts: the
// scene's own Template, with the fit of src/site/actors/fit.ts) and one instance of it is measured vertex by vertex:
// its length and the width of its body are the simulated vehicle's, nothing stands out of the simulated footprint
// but the stub of a folded mirror, its wheels are round and on the ground, and it is no taller than such a vehicle
// is. The articulated combination is two bodies that meet at a kingpin, and drawn from two rectangles it fills them.
// The figures recorded about each model in fleet.ts are checked against the files.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { articulatedBodies } from '../../src/site/actors/articulation.ts';
import { MIRROR_STUB } from '../../src/site/actors/fit.ts';
import {
  articulationOf,
  fileOf,
  FLEET,
  fleetEntry,
  fleetTable,
  SIMULATED,
  type Lod,
} from '../../src/site/actors/fleet.ts';
import type { Ground } from '../../src/site/actors/ground.ts';
import type { ModelLibrary } from '../../src/site/actors/library.ts';
import { REST } from '../../src/site/actors/template.ts';
import type { SiteView, VehicleView } from '../../src/site/actors/types.ts';
import { VehicleLayer, type DrawContext } from '../../src/site/actors/vehicles.ts';
import type { VehicleTypeName } from '../../src/simulation/types.ts';
import { drawnPoints, MANIFEST, templateOf, type BuiltTemplate, type DrawnPoint } from '../support/model-templates.ts';

/** Metres the drawn length may differ from the simulated length. */
const TOLERANCE = 0.01;
/**
 * Metres a side of the drawn body may be short of the side of the simulated footprint (it is never beyond it): the
 * city bus is 2 cm narrower on its left, where it has no door frames.
 */
const SIDE = 0.025;
/** A vertex counts as standing out of the footprint when it is more than this beyond its side (half a centimetre). */
const OUT = 0.005;
/** The tallest each type is believed: a car or pickup, a motorcycle with its rider's seat, a bus, a truck body. */
const TALLEST: Record<VehicleTypeName, number> = { car: 1.9, moto: 1.4, bus: 3.4, su: 3.6, semi: 4.15 };
const LOWEST: Record<VehicleTypeName, number> = { car: 1.3, moto: 1.0, bus: 2.8, su: 2.6, semi: 3.8 };

const MODELS = (Object.keys(FLEET) as VehicleTypeName[]).flatMap((type) =>
  FLEET[type].map((m) => ({ type, model: m.model, spec: m })),
);
const LODS: Lod[] = ['lod2', 'lod1'];

const built = new Map<string, BuiltTemplate>();
const supplied = new Map<string, BuiltTemplate>();
beforeAll(async () => {
  for (const { model } of MODELS)
    for (const lod of LODS) {
      built.set(`${model}/${lod}`, await templateOf(model, lod));
      supplied.set(`${model}/${lod}`, await templateOf(model, lod, false));
    }
}, 120_000);

const extent = (points: readonly DrawnPoint[], axis: 'x' | 'y' | 'z'): [number, number] => [
  Math.min(...points.map((p) => p[axis])),
  Math.max(...points.map((p) => p[axis])),
];

describe('every simulated vehicle type is drawn with the simulated length and width', () => {
  it('the mix has a model for every type, and no longer the articulated dump truck', () => {
    expect(Object.keys(FLEET).sort()).toEqual(Object.keys(SIMULATED).sort());
    expect(MODELS.map((m) => m.model)).not.toContain('dump-truck');
    expect(MODELS).toHaveLength(9);
  });

  for (const { type, model, spec } of MODELS)
    for (const lod of LODS)
      it(`${type}: ${model} (${lod}) fills the ${SIMULATED[type].len} m by ${SIMULATED[type].w} m footprint and stays in it`, () => {
        const { template } = built.get(`${model}/${lod}`)!;
        const T = SIMULATED[type];
        const points = drawnPoints(built.get(`${model}/${lod}`)!);
        expect(points.length).toBeGreaterThan(500);
        const [rear, front] = extent(points, 'z');
        const [right, left] = extent(points, 'x');
        const [ground, top] = extent(points, 'y');
        // Length: the simulated length, centred on the pose the vehicle is drawn by.
        expect(front - rear).toBeCloseTo(T.len, 2);
        expect(Math.abs(front - T.len / 2)).toBeLessThan(TOLERANCE);
        expect(Math.abs(rear + T.len / 2)).toBeLessThan(TOLERANCE);
        // Width: the body reaches the sides of the footprint, and nothing but a mirror's stub is beyond them.
        const folded = spec.fit?.bodyHalf !== undefined;
        const stub = folded ? MIRROR_STUB : 0;
        expect(left).toBeLessThanOrEqual(T.w / 2 + stub + 1e-6);
        expect(right).toBeGreaterThanOrEqual(-T.w / 2 - stub - 1e-6);
        const body = points.filter((p) => Math.abs(p.x) <= T.w / 2 + OUT);
        const [bodyRight, bodyLeft] = extent(body, 'x');
        expect(T.w / 2 - bodyLeft).toBeLessThan(SIDE);
        expect(bodyRight + T.w / 2).toBeLessThan(SIDE);
        const beyond = points.filter((p) => Math.abs(p.x) > T.w / 2 + OUT);
        if (!folded) expect(beyond).toHaveLength(0);
        else {
          // What stands out is the mirrors: a small part of the model, over a short stretch of its length.
          expect(beyond.length).toBeGreaterThan(0);
          expect(beyond.length / points.length).toBeLessThan(0.05);
          const [from, to] = extent(beyond, 'z');
          expect(to - from).toBeLessThan(1.2);
          expect(Math.max(...beyond.map((p) => Math.abs(p.x))) - T.w / 2).toBeLessThanOrEqual(MIRROR_STUB + 1e-6);
        }
        // The template says the same of itself (this is what the page reports as drawn).
        expect(template.size.length).toBeCloseTo(T.len, 2);
        expect(template.size.width).toBeCloseTo(T.w + 2 * stub, 2);
        // On the ground, and no taller than such a vehicle is.
        expect(Math.abs(ground)).toBeLessThan(0.03);
        expect(top).toBeLessThanOrEqual(TALLEST[type]);
        expect(top).toBeGreaterThanOrEqual(LOWEST[type]);
        expect(template.size.height).toBeCloseTo(top - ground, 2);
      });

  it('wheels stay round, stand on the road and stay inside the body', () => {
    let wheels = 0;
    for (const { type, model } of MODELS) {
      const b = built.get(`${model}/lod2`)!;
      const points = drawnPoints(b);
      const byNode = new Map<number, DrawnPoint[]>();
      for (const p of points)
        if (p.kind === 'spin' || p.kind === 'steerSpin') byNode.set(p.node, [...(byNode.get(p.node) ?? []), p]);
      for (const [node, ps] of byNode) {
        wheels++;
        const [y0, y1] = extent(ps, 'y');
        const [z0, z1] = extent(ps, 'z');
        const [x0, x1] = extent(ps, 'x');
        const name = `${model} ${b.template.nodes[node].name}`;
        expect((z1 - z0) / (y1 - y0), name).toBeCloseTo(1, 2);
        expect(Math.abs(y0), name).toBeLessThan(0.03);
        expect(b.template.nodes[node].radius * 2, name).toBeCloseTo(y1 - y0, 1);
        expect(Math.max(Math.abs(x0), Math.abs(x1)), name).toBeLessThanOrEqual(SIMULATED[type].w / 2 + OUT);
      }
    }
    expect(wheels).toBeGreaterThan(34);
  });
  it('the school bus has two steering and two rolling wheels at both detail levels', () => {
    for (const lod of ['lod1', 'lod2']) {
      const nodes = built.get('school-bus/' + lod)!.template.nodes;
      expect(nodes.filter((n) => n.kind === 'steerSpin')).toHaveLength(2);
      expect(nodes.filter((n) => n.kind === 'spin')).toHaveLength(2);
    }
  });
});

describe('what is recorded about each model is what its file holds', () => {
  it('the body half-widths: beyond them there are only mirrors', () => {
    for (const { model, spec } of MODELS) {
      if (spec.fit?.bodyHalf === undefined) continue;
      const points = drawnPoints(supplied.get(`${model}/lod2`)!);
      const beyond = points.filter((p) => Math.abs(p.x) > spec.fit!.bodyHalf! + 0.005);
      expect(beyond.length, model).toBeGreaterThan(0);
      expect(beyond.length / points.length, model).toBeLessThan(0.05);
      const [from, to] = extent(beyond, 'z');
      expect(to - from, model).toBeLessThan(1.2);
      // And the body does reach them.
      const body = points.filter((p) => Math.abs(p.x) <= spec.fit!.bodyHalf! + 0.005);
      expect(extent(body, 'x')[1], model).toBeGreaterThan(spec.fit!.bodyHalf! - 0.03);
    }
  });

  it('the kept stretches hold the wheels they are there for', () => {
    for (const model of ['delivery-van', 'hatchback']) {
      const b = supplied.get(`${model}/lod2`)!;
      const kept = fleetEntry(model)!.entry.fit!.keep!;
      for (const node of b.template.nodes) {
        if (node.kind !== 'spin' && node.kind !== 'steerSpin') continue;
        const inside = kept.some(([from, to]) => node.rest.z - node.radius >= from && node.rest.z + node.radius <= to);
        expect(inside, `${model} ${node.name}`).toBe(true);
      }
    }
  });

  it('the tractor and trailer: kingpin, ends and axles', () => {
    const b = supplied.get('semi-truck/lod2')!;
    const spec = FLEET.semi[0];
    const a = spec.articulated!;
    const points = drawnPoints(b);
    const tractor = points.filter((p) => !p.trailer);
    const trailer = points.filter((p) => p.trailer);
    expect(b.template.trailer!.kingpin).toBeCloseTo(spec.fit!.kingpin!, 2);
    expect(extent(tractor, 'z')[0]).toBeCloseTo(a.tractorRear, 1);
    expect(extent(trailer, 'z')[1]).toBeCloseTo(a.trailerFront, 1);
    expect(b.template.trailer!.axles).toBeCloseTo(a.trailerAxles, 2);
    expect(b.template.axles!.front).toBeCloseTo(a.frontAxle, 2);
    expect(b.template.axles!.rear).toBeCloseTo(a.rearAxles, 2);
  });
});

describe('the table of model against simulated dimensions', () => {
  const rows = fleetTable(MANIFEST);

  it('every model is drawn at the simulated length and width, and the table says what that took', () => {
    expect(rows).toHaveLength(MODELS.length);
    for (const r of rows) {
      expect(r.drawnLength).toBe(SIMULATED[r.type].len);
      expect(r.drawnWidth).toBe(SIMULATED[r.type].w);
      expect(r.widthExcess).toBe(0);
      expect(r.lengthExcess).toBe(0);
      expect(Math.min(Math.abs(r.mirrorStub), Math.abs(r.mirrorStub - MIRROR_STUB))).toBeLessThan(1e-9);
      expect(r.drawnHeight).toBeLessThanOrEqual(TALLEST[r.type]);
      expect(r.drawnHeight).toBeCloseTo(built.get(`${r.model}/lod2`)!.template.size.height, 2);
      expect(r.distortion).toBeGreaterThanOrEqual(1);
    }
    const by = (model: string): (typeof rows)[number] => rows.find((r) => r.model === model)!;
    // Cars, the motorcycle and the buses keep their proportions within a few per cent (the hatchback's doors more).
    for (const model of ['family-sedan', 'suv', 'pickup-truck', 'city-bus', 'school-bus', 'cruiser-motorcycle'])
      expect(by(model).distortion, model).toBeLessThan(1.1);
    expect(by('hatchback').distortion).toBeLessThan(1.25);
    // The van standing for a single-unit truck and the lengthened trailer take the most, and the table says so.
    expect(by('delivery-van').across).toBeCloseTo(1.232, 2);
    expect(by('delivery-van').distortion).toBeGreaterThan(1.4);
    expect(by('delivery-van').distortion).toBeLessThan(1.6);
    expect(by('delivery-van').mismatch).toMatch(/no box truck/);
    expect(by('semi-truck').across).toBeCloseTo(0.977, 2);
    expect(by('semi-truck').trailer).toBeCloseTo(1.205, 2);
    expect(by('semi-truck').mirrorStub).toBeCloseTo(MIRROR_STUB, 9);
  });

  it('before the fit the same models were up to 1.25 m wider than the simulated vehicle', () => {
    // What 3.0.0 drew: each model scaled evenly to the simulated length (the reproduction of KI-45, from the files).
    const even = rows.map((r) => ({
      model: r.model,
      excess: (r.modelWidth * r.simLength) / r.modelLength - r.simWidth,
    }));
    const by = (model: string): number => even.find((e) => e.model === model)!.excess;
    expect(by('delivery-van')).toBeCloseTo(1.25, 1);
    expect(by('semi-truck')).toBeCloseTo(1.06, 1);
    expect(by('hatchback')).toBeCloseTo(0.28, 1);
    expect(by('pickup-truck')).toBeCloseTo(-0.08, 1);
    // And 3.0.0 drew half of the single-unit trucks as the dump truck, 0.65 m too wide (its file is still supplied).
    const dump = fileOf(MANIFEST, 'dump-truck', 'lod2').size;
    expect((dump.width * 9.1) / dump.length - 2.5).toBeCloseTo(0.65, 1);
    expect((fileOf(MANIFEST, 'semi-truck', 'lod2').size.height * 22.4) / 20.022).toBeCloseTo(4.69, 1);
  });
});

describe('the articulated combination is a tractor and a trailer', () => {
  const a = articulationOf('semi', MANIFEST)!;

  it('only the tractor and trailer is articulated, and its two bodies make up the simulated length', () => {
    for (const type of ['car', 'moto', 'bus', 'su'] as const) expect(articulationOf(type, MANIFEST)).toBeNull();
    expect(a.length).toBe(22.4);
    expect(a.width).toBe(2.6);
    expect(a.tractor.front).toBe(0);
    expect(a.trailer.rear).toBe(22.4);
    // The trailer's front is over the tractor's frame: they overlap at the fifth wheel, where the kingpin is.
    expect(a.trailer.front).toBeLessThan(a.kingpin);
    expect(a.kingpin).toBeLessThan(a.tractor.rear);
    expect(a.tractor.length).toBeGreaterThan(8);
    expect(a.tractor.length).toBeLessThan(9.5);
    // A trailer of about 16.5 m (54 ft); the design vehicle's is 53 ft.
    expect(a.trailer.length).toBeGreaterThan(16);
    expect(a.trailer.length).toBeLessThan(16.8);
    expect(a.frontAxle).toBeLessThan(a.rearAxles);
    expect(a.rearAxles).toBeLessThan(a.trailerAxles);
    // And they are the fitted model's: drawn straight, each body's points are within its stretch of the length.
    const points = drawnPoints(built.get('semi-truck/lod2')!);
    const behind = (p: DrawnPoint): number => a.length / 2 - p.z;
    for (const p of points) {
      const body = p.trailer ? a.trailer : a.tractor;
      expect(behind(p)).toBeGreaterThanOrEqual(body.front - 0.02);
      expect(behind(p)).toBeLessThanOrEqual(body.rear + 0.02);
    }
    expect(a.length / 2 - built.get('semi-truck/lod2')!.template.trailer!.kingpin).toBeCloseTo(a.kingpin, 2);
  });

  /** A line that runs east, turns left through a quarter circle of the given radius, and runs north. */
  const turn =
    (radius: number) =>
    (d: number): { x: number; y: number } => {
      const arc = (Math.PI / 2) * radius;
      if (d <= 0) return { x: d, y: 0 };
      if (d <= arc) return { x: radius * Math.sin(d / radius), y: radius * (1 - Math.cos(d / radius)) };
      return { x: radius, y: radius + (d - arc) };
    };

  it('on a straight the two bodies are in line, and meet at the kingpin', () => {
    const [tractor, trailer] = articulatedBodies(a, turn(20), -30);
    expect(tractor.heading).toBeCloseTo(0, 9);
    expect(trailer.heading).toBeCloseTo(0, 9);
    expect(tractor.position.y).toBeCloseTo(0, 9);
    expect(trailer.position.y).toBeCloseTo(0, 9);
    // Front bumper at -30 m: the tractor's rectangle ends there, the trailer's ends 22.4 m behind it.
    expect(tractor.position.x + tractor.length / 2).toBeCloseTo(-30, 6);
    expect(trailer.position.x - trailer.length / 2).toBeCloseTo(-30 - 22.4, 6);
    expect(tractor.length).toBe(a.tractor.length);
    expect(trailer.width).toBe(2.6);
  });

  it('through a turn the tractor follows the line and the trailer tracks inside it, the same at any frame rate', () => {
    const radius = 18;
    const at = turn(radius);
    const arc = (Math.PI / 2) * radius;
    let inside = 0;
    let previous: number | null = null;
    for (let front = -5; front <= arc + 40; front += 0.5) {
      const [tractor, trailer] = articulatedBodies(a, at, front);
      // The tractor's axles are on the line.
      const mid = (a.tractor.front + a.tractor.rear) / 2;
      for (const axle of [a.frontAxle, a.rearAxles]) {
        const p = {
          x: tractor.position.x + Math.cos(tractor.heading) * (mid - axle),
          y: tractor.position.y + Math.sin(tractor.heading) * (mid - axle),
        };
        const on = at(front - axle);
        // The steered axle where the line has it; the rear axles on the line too, a wheelbase behind it.
        if (axle === a.frontAxle) expect(Math.hypot(p.x - on.x, p.y - on.y)).toBeLessThan(1e-3);
        else {
          const onArc = front - a.rearAxles > 1 && front - a.rearAxles < arc - 1;
          const off = onArc ? radius - Math.hypot(p.x, p.y - radius) : 0;
          expect(Math.abs(off)).toBeLessThan(1e-3);
          expect(Math.hypot(p.x - on.x, p.y - on.y)).toBeLessThan(0.05);
        }
      }
      // The trailer's axles: how far inside the line they run (toward the centre of the turn at (0, radius)).
      const tmid = (a.trailer.front + a.trailer.rear) / 2;
      const axle = {
        x: trailer.position.x + Math.cos(trailer.heading) * (tmid - a.trailerAxles),
        y: trailer.position.y + Math.sin(trailer.heading) * (tmid - a.trailerAxles),
      };
      const along = front - a.trailerAxles;
      if (along > 2 && along < arc - 2) {
        const off = radius - Math.hypot(axle.x, axle.y - radius);
        expect(off).toBeGreaterThan(0);
        inside = Math.max(inside, off);
      }
      // The angle between the two bodies changes smoothly: no jump from one place to the next.
      const angle = Math.atan2(
        Math.sin(tractor.heading - trailer.heading),
        Math.cos(tractor.heading - trailer.heading),
      );
      if (previous !== null) expect(Math.abs(angle - previous)).toBeLessThan(0.05);
      previous = angle;
      expect(Math.abs(angle)).toBeLessThan(1.2);
    }
    // On an 18 m radius the trailer's axles cut the corner by metres, as a 16 m trailer does.
    expect(inside).toBeGreaterThan(2);
    expect(inside).toBeLessThan(6);
    // Well past the turn it is straight behind the tractor again.
    const [tractor, trailer] = articulatedBodies(a, at, arc + 90);
    expect(trailer.heading).toBeCloseTo(tractor.heading, 2);
    // A function of the place alone: asked again, or after other places, the same bodies.
    const once = articulatedBodies(a, at, 21.3);
    articulatedBodies(a, at, 3);
    expect(articulatedBodies(a, at, 21.3)).toEqual(once);
  });

  it('drawn from its two bodies, each body of the model fills its rectangle and stays in it', () => {
    const b = built.get('semi-truck/lod2')!;
    const library = {
      get: () => b.template,
      peek: () => b.template,
      box: () => undefined,
    } as unknown as ModelLibrary;
    const ground = {
      baseZ: 0,
      y: () => 0,
      terrain: () => 0,
    } as unknown as Ground;
    const layer = new VehicleLayer(library, ground, new THREE.Group());
    (layer as unknown as { extras: { addShadow(): void; addLamp(): void } }).extras.addShadow = () => undefined;
    const ctx: DrawContext = {
      eye: new THREE.Vector3(0, 30, 0),
      lodScale: 1,
      frustum: { intersectsSphere: () => true } as unknown as THREE.Frustum,
      now: 0,
      dt: 0.016,
      hide: null,
    };
    const at = turn(18);
    for (const front of [-10, 6, 14, 22, 30, 44]) {
      const bodies = articulatedBodies(a, at, front);
      const centre = at(front - a.length / 2);
      const vehicle: VehicleView = {
        id: 7,
        type: 'semi',
        length: a.length,
        width: a.width,
        speed: 5,
        position: centre,
        heading: 0,
        bodies,
      };
      const view: SiteView = { time: 100 + front, vehicles: [vehicle], trains: [], signals: null, gates: null };
      b.template.begin();
      layer.draw(view, ctx);
      b.template.end();
      const drawn = layer.get(7)!;
      expect(drawn.bodies).toBe(true);
      // The two rectangles meet at the kingpin: nothing is moved to make the trailer fit.
      expect(drawn.hitch).toBeLessThan(0.01);
      expect(drawn.scale).toBeCloseTo(1, 3);
      // Every vertex drawn, in site coordinates (scene x east, scene z south), against its body's rectangle.
      const parts = (b.template as unknown as { parts: { node: number; mesh: THREE.InstancedMesh }[] }).parts;
      const m = new THREE.Matrix4();
      const v = new THREE.Vector3();
      let outside = 0;
      let count = 0;
      const reach = [0, 0];
      for (const part of parts) {
        part.mesh.getMatrixAt(0, m);
        let trailer = false;
        for (let p = part.node; p > 0; p = b.template.nodes[p].parent)
          if (b.template.nodes[p].kind === 'yaw') trailer = true;
        const body = bodies[trailer ? 1 : 0];
        const cos = Math.cos(body.heading);
        const sin = Math.sin(body.heading);
        const position = part.mesh.geometry.attributes.position;
        for (let i = 0; i < position.count; i++) {
          v.fromBufferAttribute(position, i).applyMatrix4(m);
          const dx = v.x - body.position.x;
          const dy = -v.z - body.position.y;
          const along = dx * cos + dy * sin;
          const across = -dx * sin + dy * cos;
          count++;
          reach[trailer ? 1 : 0] = Math.max(reach[trailer ? 1 : 0], Math.abs(along));
          if (Math.abs(along) > body.length / 2 + 0.03 || Math.abs(across) > body.width / 2 + MIRROR_STUB + 0.01)
            outside++;
        }
      }
      expect(count).toBeGreaterThan(5000);
      expect(outside, `front bumper at ${front} m`).toBe(0);
      // And each body reaches the ends of its rectangle.
      expect(reach[0]).toBeGreaterThan(bodies[0].length / 2 - 0.03);
      expect(reach[1]).toBeGreaterThan(bodies[1].length / 2 - 0.03);
    }
    void REST;
  });
});

it('indicator anchors touch fitted body vertices even after the semitrailer pivots', () => {
  for (const { model } of MODELS) {
    const b = built.get(model + '/lod2')!;
    for (const yaw of model === 'semi-truck' ? [0, 0.4] : [0]) {
      const points = drawnPoints(b, { ...REST, yaw });
      for (const end of [-1, 1])
        for (const side of [-1, 1]) {
          const anchor = new THREE.Vector3();
          expect(b.template.indicator(side, end, 0.9, anchor), model).toBe(true);
          expect(
            points.some(
              (p) =>
                Math.hypot(p.x - anchor.x, p.y - anchor.y, p.z - anchor.z) < 0.0001 &&
                (model !== 'semi-truck' || p.trailer === (end === -1)),
            ),
            model,
          ).toBe(true);
        }
    }
  }
});
