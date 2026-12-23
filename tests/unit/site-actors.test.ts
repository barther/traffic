// The parts of the site scene's actors that are arithmetic and tables, not drawing: which model stands for which
// simulated vehicle and at what scale, which rail model stands for which equipment type, which units of a long train
// are on the site, where the equipment is put, and that the scripted test fixture gets its signal faces and gates
// from the display functions. Drawing itself is checked in the browser (tests/browser/site.spec.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import frame from '../../data/site/frame.json' with { type: 'json' };
import railroad from '../../data/site/railroad.json' with { type: 'json' };
import roadwaySpec from '../../data/site/roadway.json' with { type: 'json' };
import equipment from '../../data/traffic/rail-equipment.json' with { type: 'json' };
import vehicleTypes from '../../data/traffic/vehicle-types.json' with { type: 'json' };
import { displayedIndications } from '../../src/signals/display.ts';
import { buildConsist, TRAIN_OBSERVATIONS } from '../../src/simulation/train-observations.ts';
import type { VehicleTypeName } from '../../src/simulation/types.ts';
import { fixtureConsist, fixtureView } from '../../src/site/actors/fixture.ts';
import {
  appearanceOf,
  bodiesWithin,
  FLEET,
  fleetTable,
  RAIL_MODELS,
  railModelOf,
  trainOffsets,
  type Manifest,
} from '../../src/site/actors/fleet.ts';
import { Line, type Ground } from '../../src/site/actors/ground.ts';
import type { ModelLibrary } from '../../src/site/actors/library.ts';
import {
  estimatePlacements,
  fromData,
  GATE_FROM_TRACK,
  placementsFor,
  type EquipmentFile,
  type GatePlacement,
  type HeadPlacement,
} from '../../src/site/actors/placements.ts';
import { emptyView, headingOfBearing, type SiteView, type VehicleView } from '../../src/site/actors/types.ts';
import { VehicleLayer, type DrawContext } from '../../src/site/actors/vehicles.ts';
import { RIDES, rideLine } from '../../src/site/rides.ts';
import { buildRoadway, type RoadwaySpec } from '../../src/site/roadway.ts';
import { ROOT } from '../support/legacy.ts';

const manifest = JSON.parse(readFileSync(resolve(ROOT, 'public/models/manifest.json'), 'utf8')) as Manifest;
const TYPES = vehicleTypes.types as Record<VehicleTypeName, { len: number; w: number }>;
const registration = (frame.registrations as Record<string, { dx: number; dy: number }>)['usda-naip-2025'];
const roadway = buildRoadway(roadwaySpec as unknown as RoadwaySpec, registration);
const track = new Line(railroad.tracks[0].centreline);
const equipmentPath = resolve(ROOT, 'data/site/equipment.json');
const equipmentFile = ((): EquipmentFile | null => {
  try {
    return JSON.parse(readFileSync(equipmentPath, 'utf8')) as EquipmentFile;
  } catch {
    return null;
  }
})();

describe('road vehicle models', () => {
  it('every model of the mix is in the manifest, and each type has the mix asked for', () => {
    const models = new Set(manifest.models.map((m) => m.model));
    for (const list of Object.values(FLEET)) for (const m of list) expect(models.has(m.model), m.model).toBe(true);
    expect(FLEET.car.map((m) => m.model).sort()).toEqual(['family-sedan', 'hatchback', 'pickup-truck', 'suv']);
    expect(FLEET.bus.map((m) => m.model).sort()).toEqual(['city-bus', 'school-bus']);
    // The single-unit truck has no model of its kind: its stand-in says so. The articulated dump truck that was half
    // of this mix until 3.0.1 is no road truck and is no longer drawn (KI-45).
    expect(FLEET.su.map((m) => m.model).sort()).toEqual(['delivery-van']);
    for (const m of FLEET.su) expect(m.mismatch).toBeTruthy();
  });

  it('a vehicle keeps its model and colour: they follow from its type and id alone', () => {
    for (const type of Object.keys(FLEET) as VehicleTypeName[])
      for (let id = 1; id < 200; id++) expect(appearanceOf(type, id)).toEqual(appearanceOf(type, id));
    // Over many ids the mix comes out near its shares, and paint is mostly neutral.
    const n = 4000;
    const count = new Map<string, number>();
    let neutral = 0;
    for (let id = 1; id <= n; id++) {
      const a = appearanceOf('car', id);
      count.set(a.model.model, (count.get(a.model.model) ?? 0) + 1);
      if (['white', 'black', 'grey', 'silver', 'dark grey'].includes(a.colourName)) neutral++;
    }
    for (const m of FLEET.car) expect(Math.abs(count.get(m.model)! / n - m.share)).toBeLessThan(0.03);
    expect(neutral / n).toBeGreaterThan(0.7);
  });

  it('each model is fitted to the simulated length and width (tests/unit/site-fleet-fit.test.ts measures the result)', () => {
    const rows = fleetTable(manifest, TYPES);
    expect(rows).toHaveLength(9);
    for (const r of rows) {
      expect(r.drawnLength).toBe(TYPES[r.type].len);
      expect(r.drawnWidth).toBe(TYPES[r.type].w);
      expect(r.widthExcess).toBe(0);
    }
    // The worst misfit is still the van standing for a single-unit truck, and the table says so plainly.
    const van = rows.find((r) => r.model === 'delivery-van')!;
    expect(van.distortion).toBeGreaterThan(1.4);
    expect(van.mismatch).toMatch(/no box truck/);
  });
});

describe('rail models', () => {
  it('every catalogue type has a model or a declared stand-in', () => {
    for (const type of Object.keys(equipment.types)) expect(RAIL_MODELS[type], type).toBeDefined();
    const proper = Object.entries(RAIL_MODELS)
      .filter(([, m]) => !m.standIn)
      .map(([k]) => k);
    expect(proper.sort()).toEqual([
      'autorack',
      'boxcar-50',
      'boxcar-60',
      'centerbeam',
      'coal-gondola',
      'covered-hopper',
      'hopper-short',
      'locomotive',
      'tank-car',
      'well-3',
      'well-5',
      'well-single',
    ]);
    for (const [type, m] of Object.entries(RAIL_MODELS)) if (m.standIn) expect(m.needed, type).toBeTruthy();
    expect(railModelOf('something-new').standIn).toBe(true);
    expect(railModelOf('well-5').bodies).toBe(5);
  });

  it('the bodies of a consist add up to its length and are found by distance from the head', () => {
    for (const o of TRAIN_OBSERVATIONS) {
      const consist = buildConsist(o);
      const offsets = trainOffsets(consist.units);
      expect(offsets[offsets.length - 1]).toBeCloseTo(consist.length, 6);
      const all = bodiesWithin(consist.units, offsets, 0, consist.length);
      expect(all.reduce((s, b) => s + b.length, 0)).toBeCloseTo(consist.length, 6);
      expect(all).toHaveLength(consist.locomotives + consist.platforms);
      for (let i = 1; i < all.length; i++) expect(all[i].mid).toBeGreaterThan(all[i - 1].mid);
      // A window on the train returns exactly the bodies that reach into it.
      const from = consist.length * 0.37;
      const to = from + 700;
      const window = bodiesWithin(consist.units, offsets, from, to);
      const expected = all.filter((b) => b.mid + b.length / 2 >= from && b.mid - b.length / 2 <= to);
      expect(window.map((b) => [b.unit, b.body])).toEqual(expected.map((b) => [b.unit, b.body]));
      expect(window.length).toBeLessThan(all.length);
    }
  });

  it('the fixture train is made up and has every type of the catalogue', () => {
    const units = fixtureConsist(40);
    expect(units).toHaveLength(42);
    expect(new Set(units.map((u) => u.type)).size).toBe(Object.keys(equipment.types).length);
  });
});

describe('lines', () => {
  it('a line gives points by distance, continues straight beyond its ends, and finds a crossing', () => {
    const l = new Line([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    expect(l.length).toBe(20);
    expect(l.at(5)).toMatchObject({ x: 5, y: 0, tx: 1, ty: 0 });
    expect(l.at(15)).toMatchObject({ x: 10, y: 5, tx: 0, ty: 1 });
    expect(l.at(-4)).toMatchObject({ x: -4, y: 0 });
    expect(l.at(26)).toMatchObject({ x: 10, y: 16 });
    expect(
      l.crossingWith([
        [5, -5],
        [5, 5],
      ]),
    ).toBeCloseTo(5, 9);
    expect(l.nearest([12, 7])).toBeCloseTo(17, 9);
  });

  it('the track crosses Sweetwater Road, and every ride is a line along lanes of the model', () => {
    const s = track.crossingWith(roadway.alignments.sweetwater.points);
    expect(s).not.toBeNull();
    const at = track.at(s!);
    expect(Math.hypot(at.x, at.y)).toBeLessThan(15);
    for (const ride of RIDES) {
      for (const id of ride.lanes)
        expect(
          roadway.lanes.some((l) => l.spec.id === id),
          id,
        ).toBe(true);
      const line = rideLine(roadway, ride);
      expect(line.length).toBeGreaterThan(100);
      // No kink: the direction never turns more than a few degrees between successive points.
      for (let i = 2; i < line.points.length; i++) {
        const a = line.points[i - 2];
        const b = line.points[i - 1];
        const c = line.points[i];
        const turn = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
        expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))), `${ride.id} at ${i}`).toBeLessThan(0.5);
      }
      expect(ride.speed).toBeGreaterThan(10);
      expect(ride.speedBasis).toBeTruthy();
    }
  });
});

describe('equipment placements', () => {
  // The faces the heads carry: every face of displayedIndications but ML, which is the one face the earlier page's
  // panel shows for both US 78 lefts. No head hangs over "both lefts": each left-turn lane reads its own face (EBL,
  // WBL), and the westbound right lane reads WBR (KI-40).
  const faces = Object.keys(
    displayedIndications({
      heads: Object.fromEntries(
        ['M', 'ML', 'XS', 'XN', 'TS', 'TN', 'TL', 'TR', 'NLA'].map((k) => [k, { s: 'R', since: 0 }]),
      ) as never,
      stage: 4,
    }),
  ).filter((k) => k !== 'ML');

  it('by rule alone: nothing is located, gates stand 4.5 m from the track, every face has a head', () => {
    const all = estimatePlacements(roadway, track);
    // What exists is estimated; the unified signal's equipment, which does not exist, is assumed.
    for (const p of all) expect(p.basis, p.id).toBe(p.condition === 'proposed' ? 'assumed' : 'estimated');
    const gates = all.filter((p): p is GatePlacement => p.type === 'gate');
    expect(gates).toHaveLength(2);
    for (const g of gates) {
      const s = track.nearest(g.xy);
      const at = track.at(s);
      // Distance from the track centreline, measured square to the track: 4.5 m along a road that crosses at 88 degrees.
      expect(Math.hypot(g.xy[0] - at.x, g.xy[1] - at.y)).toBeGreaterThan(GATE_FROM_TRACK - 0.4);
      expect(Math.hypot(g.xy[0] - at.x, g.xy[1] - at.y)).toBeLessThan(GATE_FROM_TRACK + 0.1);
      expect(g.armLength).toBeGreaterThan(3);
    }
    const heads = all.filter((p): p is HeadPlacement => p.type === 'signal-head');
    // Without the equipment file there is no wire over the westbound right-turn lane, so no head reads WBR.
    expect(new Set(heads.map((h) => h.face))).toEqual(new Set(faces.filter((k) => k !== 'WBR')));
    for (const h of heads) expect(faces).toContain(h.face);
    // The unified signal's heads are proposed equipment; the rest exists.
    for (const h of heads) expect(h.condition).toBe(h.face === 'TL' || h.face === 'TR' ? 'proposed' : h.condition);
    expect(
      heads
        .filter((h) => h.condition === 'proposed')
        .map((h) => h.face)
        .sort(),
    ).toEqual(['SB', 'SB', 'TL', 'TR', 'XN']);
    expect(all.filter((p) => p.type === 'stop-sign')).toHaveLength(1);
  });

  it('a left-turn lane has an arrow face and every head looks back along its lane', () => {
    for (const h of estimatePlacements(roadway, track).filter((p): p is HeadPlacement => p.type === 'signal-head'))
      expect(h.kind).toBe(['EBL', 'WBL', 'SBL', 'NLA'].includes(h.face) ? 'left-arrow' : 'ball');
  });

  it.skipIf(!equipmentFile)(
    'with data/site/equipment.json: located items are used as they are; the rest is marked',
    () => {
      const found = placementsFor(roadway, track, equipmentFile, registration);
      const located = equipmentFile!.items!;
      const gates = found.placements.filter((p): p is GatePlacement => p.type === 'gate');
      const masts = located.filter((i) => i.type === 'crossing-gate-mast');
      expect(gates).toHaveLength(masts.length);
      for (const m of masts) {
        const g = gates.find(
          (x) => Math.hypot(x.xy[0] - m.xy[0] - registration.dx, x.xy[1] - m.xy[1] - registration.dy) < 1e-9,
        );
        expect(g, `gate at ${m.xy}`).toBeDefined();
        expect(g!.basis).toBe(m.provenance?.basis);
        // The mast faces the traffic it stops.
        const bearing = (90 - (g!.heading * 180) / Math.PI + 720) % 360;
        expect(Math.abs(((bearing - m.headingDegrees! - 180 + 540) % 360) - 180)).toBeLessThan(1e-6);
        // On the driver's right, with an arm that reaches the road.
        expect(g!.armLength).toBeGreaterThan(3);
        expect(g!.armLength).toBeLessThan(10);
      }
      // Every pole the file locates stands where the file has it, with the file's basis.
      const poles = located.filter((i) => i.type === 'pole' || i.type === 'utility-pole');
      const drawn = found.placements.filter((p) => p.type === 'pole');
      for (const m of poles) {
        const p = drawn.find(
          (x) => Math.hypot(x.xy[0] - m.xy[0] - registration.dx, x.xy[1] - m.xy[1] - registration.dy) < 1e-9,
        );
        expect(p, `pole at ${m.xy}`).toBeDefined();
        expect(p!.basis).toBe(m.provenance?.basis);
        expect(p!.condition).toBe('existing');
      }
      // Nothing the rules add claims to be measured: the heads of the existing signal and its span wires are
      // estimated, those of the proposed signal assumed (tests/unit/site-signals.test.ts has the rest).
      const heads = found.placements.filter((p): p is HeadPlacement => p.type === 'signal-head');
      expect(new Set(heads.map((h) => h.face))).toEqual(new Set(faces));
      for (const h of heads) expect(h.basis).toBe(h.condition === 'proposed' ? 'assumed' : 'estimated');
      for (const p of found.placements)
        if (p.type === 'span') expect(p.basis).toBe(p.condition === 'proposed' ? 'assumed' : 'estimated');
      // Track the mismatch with the unresolved lidar clusters explicitly. They could be signs.
      const offsets: number[] = [];
      for (const g of located.filter((i) => i.type === 'traffic-signal-heads')) {
        const near = Math.min(
          ...heads.map((h) => Math.hypot(h.xy[0] - g.xy[0] - registration.dx, h.xy[1] - g.xy[1] - registration.dy)),
        );
        offsets.push(Math.round(near * 100) / 100);
      }
      expect(offsets).toEqual([3.43, 4.19]);
      // The stop sign is still estimated, and says the file did not find one.
      const stop = found.placements.find((p) => p.type === 'stop-sign')!;
      expect(stop.basis).toBe('estimated');
      if (equipmentFile!.notFound?.some((n) => /stop sign/i.test(n.what))) expect(stop.rule).toMatch(/NOT FOUND/);
      expect(fromData(roadway, equipmentFile!, registration).skipped.every((s) => typeof s === 'string')).toBe(true);
    },
  );
});

describe('the scripted fixture', () => {
  const crossing = track.crossingWith(roadway.alignments.sweetwater.points)!;

  it('takes its faces from the display functions and its gates from the crossing sequence', () => {
    const quiet = fixtureView(roadway, crossing, { time: 12 });
    expect(quiet.trains).toHaveLength(0);
    expect(quiet.gates).toEqual({ arm: 0, flasher: -1, phase: 'idle' });
    expect(quiet.signals).toMatchObject({ M: 'R', ML: 'R', SB: 'G', SBL: 'F', XN: 'G', NLA: 'F', TL: '', TR: '' });
    const train = fixtureView(roadway, crossing, { time: 12.6, train: true, unified: true });
    expect(train.trains).toHaveLength(1);
    // Preemption as displayed: US 78 green with its left-turn faces flashing yellow (KI-01), gates down, flasher 1.
    expect(train.signals).toMatchObject({ M: 'G', ML: 'F', SB: 'R', XN: 'R', TL: 'R', TR: 'R' });
    expect(train.gates).toMatchObject({ arm: 1, flasher: 1 });
  });

  it('puts its vehicles on lanes, the same every time, with simulated dimensions', () => {
    const a = fixtureView(roadway, crossing, { time: 7 });
    expect(a).toEqual(fixtureView(roadway, crossing, { time: 7 }));
    expect(a.vehicles.length).toBeGreaterThan(30);
    expect(new Set(a.vehicles.map((v) => v.id)).size).toBe(a.vehicles.length);
    for (const v of a.vehicles) {
      expect(v.length).toBe(TYPES[v.type].len);
      expect(v.width).toBe(TYPES[v.type].w);
      // On a lane: within half a lane's width of some lane's centreline (the flared southbound lane keeps to its
      // marked part, off the middle of its pavement).
      const near = Math.min(
        ...roadway.lanes
          .filter((l) => l.spec.travel !== 0)
          .map((l) => {
            const line = new Line(l.centre);
            const at = line.at(line.nearest([v.position.x, v.position.y]));
            return Math.hypot(at.x - v.position.x, at.y - v.position.y);
          }),
      );
      expect(near, `vehicle ${v.id}`).toBeLessThan(1.9);
    }
    // Every simulated type is in it.
    expect(new Set(a.vehicles.map((v) => v.type))).toEqual(new Set(['car', 'moto', 'bus', 'su', 'semi']));
  });
});

describe('the site scene reads the simulation and never runs it', () => {
  const files = (dir: string): string[] =>
    readdirSync(resolve(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : [],
    );

  it('src/site/actors imports only types from the simulation, and from the signals only the display functions and the crossing sequence', () => {
    const problems: string[] = [];
    for (const file of files('src/site/actors')) {
      const text = readFileSync(resolve(ROOT, file), 'utf8');
      for (const m of text.matchAll(/^(import|export)\s+(type\s+)?[^;]*?from\s+'([^']+)';/gms)) {
        const [, , typeOnly, from] = m;
        if (/\/simulation\//.test(from) && !typeOnly) problems.push(`${file}: value import from ${from}`);
        if (/\/signals\//.test(from) && !typeOnly && !/\/signals\/(display|crossing-sequence)\.ts$/.test(from))
          problems.push(`${file}: import from ${from}`);
      }
      // Nothing the renderer is handed is written to.
      if (/\b(view|signals|gates|v)\.[A-Za-z.]+\s*=[^=]/.test(text.replace(/\/\/.*$/gm, '')))
        problems.push(`${file}: assigns to a view`);
    }
    expect(problems).toEqual([]);
  });
});

describe('vehicles between simulation steps', () => {
  // The layer with nothing to draw with (no model, so every vehicle is a box) and flat ground: only its arithmetic.
  const boxes: THREE.Matrix4[] = [];
  const library = {
    get: () => null,
    peek: () => null,
    box: (m: THREE.Matrix4) => void boxes.push(m.clone()),
  } as unknown as ModelLibrary;
  const ground = {
    baseZ: 300,
    terrain: () => 300,
    y: (_x: number, _y: number, above = 0) => above,
  } as unknown as Ground;
  const ctx = (): DrawContext => ({
    eye: new THREE.Vector3(0, 50, 0),
    lodScale: 1,
    frustum: new THREE.Frustum(),
    now: 0,
    dt: 0.016,
    hide: null,
  });
  const car = (id: number, x: number, heading = 0): VehicleView => ({
    id,
    type: 'car',
    length: 4.6,
    width: 2,
    speed: 10,
    position: { x, y: 0 },
    heading,
  });
  const view = (time: number, alpha: number | undefined, vehicles: VehicleView[]): SiteView => ({
    time,
    alpha,
    step: 0.05,
    vehicles,
    trains: [],
    signals: null,
    gates: null,
  });

  it('draws a vehicle between its previous pose and its current one by alpha, as the earlier renderer did', () => {
    const layer = new VehicleLayer(library, ground, new THREE.Group());
    layer.draw(view(1, 1, [car(1, 10)]), ctx());
    expect(layer.get(1)!.position.x).toBeCloseTo(10, 9);
    // One step later, half way through the frame: half way between the two poses.
    layer.draw(view(1.05, 0.5, [car(1, 10.5)]), ctx());
    expect(layer.get(1)!.position.x).toBeCloseTo(10.25, 9);
    layer.draw(view(1.05, 1, [car(1, 10.5)]), ctx());
    expect(layer.get(1)!.position.x).toBeCloseTo(10.5, 9);
    // The wheels have turned by the distance drawn, and the scene's Z is south: a vehicle at y north is at -y.
    expect(layer.get(1)!.roll).toBeCloseTo(0.5, 9);
    expect(layer.get(1)!.position.z).toBeCloseTo(0, 9);
    expect(layer.get(1)!.forward.x).toBeCloseTo(1, 9);
  });

  it('a vehicle seen for the first time, or after several steps at once, starts from where its own speed puts it', () => {
    const layer = new VehicleLayer(library, ground, new THREE.Group());
    // New at alpha 0: drawn one step of its own speed behind its pose (10 m/s for 0.05 s).
    layer.draw(view(2, 0, [car(7, 20)]), ctx());
    expect(layer.get(7)!.position.x).toBeCloseTo(19.5, 9);
    // Ten steps in one frame: not interpolated across all ten, but across the last.
    layer.draw(view(2.5, 0, [car(7, 25)]), ctx());
    expect(layer.get(7)!.position.x).toBeCloseTo(24.5, 9);
    // A vehicle that leaves the view is forgotten, and the view is never written to.
    const frozen = Object.freeze(view(2.55, 1, Object.freeze([Object.freeze(car(8, 0))]) as VehicleView[]));
    layer.draw(frozen, ctx());
    expect(layer.get(7)).toBeNull();
    expect(layer.drawn().map((v) => v.id)).toEqual([8]);
  });

  it('after a restart (simulated time gone back) an id that comes back is a new vehicle, with nothing of the old', () => {
    const layer = new VehicleLayer(library, ground, new THREE.Group());
    for (let i = 0; i <= 20; i++) layer.draw(view(300 + i * 0.05, 1, [car(1, 100 + i * 0.5)]), ctx());
    expect(layer.get(1)!.roll).toBeCloseTo(10, 6);
    // Restarted: vehicle 1 is another car, elsewhere. Its wheels start from rest, not from the old car's 10 m.
    layer.draw(view(0.05, 1, [car(1, 5)]), ctx());
    layer.draw(view(0.1, 1, [car(1, 5.5)]), ctx());
    expect(layer.get(1)!.roll).toBeCloseTo(0.5, 6);
    expect(layer.get(1)!.position.x).toBeCloseTo(5.5, 9);
  });

  it('headings are counter-clockwise from east; a compass bearing converts', () => {
    expect(headingOfBearing(90)).toBeCloseTo(0, 12);
    expect(headingOfBearing(0)).toBeCloseTo(Math.PI / 2, 12);
    expect(Math.cos(headingOfBearing(180))).toBeCloseTo(0, 12);
    expect(Math.sin(headingOfBearing(180))).toBeCloseTo(-1, 12);
    // A vehicle heading north (bearing 0) faces the scene's -Z.
    const layer = new VehicleLayer(library, ground, new THREE.Group());
    layer.draw(view(0, 1, [car(1, 0, headingOfBearing(0))]), ctx());
    expect(layer.get(1)!.forward.z).toBeCloseTo(-1, 9);
    expect(layer.get(1)!.left.x).toBeCloseTo(-1, 9);
    expect(emptyView(4)).toEqual({ time: 4, vehicles: [], trains: [], signals: null, gates: null });
  });

  it('lights the brake lamps as the view says, or from its acceleration, or when the vehicle stands', () => {
    const layer = new VehicleLayer(library, ground, new THREE.Group());
    layer.draw(
      view(3, 1, [
        { ...car(1, 0), braking: true },
        { ...car(2, 10), accel: -1.2 },
        { ...car(3, 20), accel: 0.4 },
        { ...car(4, 30), speed: 0 },
        car(5, 40),
      ]),
      ctx(),
    );
    expect([1, 2, 3, 4, 5].map((id) => layer.get(id)!.braking)).toEqual([true, true, false, true, false]);
  });
});
