// The engine's state as the 3.0.0 scene draws it (src/site/live.ts): every vehicle on the line of its path, at the
// distance the engine has it; no vehicle jumps, not even where it passes from one path to another; trains drawn from
// the engine's own trains; signals and gates passed through from signals/display.ts.
import { describe, expect, it } from 'vitest';
import { loadSite } from '../../scripts/geometry/site-geometry.ts';
import { crossingSequence } from '../../src/signals/crossing-sequence.ts';
import { displayedIndications } from '../../src/signals/display.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { TRAIN_OBSERVATIONS, FT } from '../../src/simulation/train-observations.ts';
import { createLiveView, sitePaths } from '../../src/site/live.ts';
import { pose, project } from '../../src/site/paths.ts';

const site = loadSite();
const paths = sitePaths(site.roadway);
const centre = paths.SB.rails.find((r) => r.which === 'centre')!;
const cumulative = site.track.centreline.reduce<number[]>(
  (d, p, i, a) => (i ? [...d, d[i - 1] + Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1])] : [0]),
  [],
);
const crossing = project(site.track.centreline as [number, number][], cumulative, centre.xy).at;

describe('the live view of the 3.0.0 engine on the site', () => {
  it('builds the same sixteen paths the engine geometry was derived from', () => {
    expect(Object.keys(paths).sort()).toEqual(Object.keys(site.paths).sort());
    for (const id of Object.keys(paths)) expect(paths[id].length).toBeCloseTo(site.paths[id].length, 9);
  });

  for (const stage of [1, 4]) {
    it(`stage ${stage}: vehicles stay on their paths and never jump, through every change of path`, () => {
      const sim = createSim({ version: '3.0.0' });
      sim.setStage(stage);
      sim.S.flags.traffic = 3;
      sim.S.profile = '2023PM';
      const live = createLiveView(sim, paths, crossing);
      const before = new Map<number, { x: number; y: number }>();
      const used = new Set<string>();
      let worst = { jump: 0, id: -1, path: '', t: 0 };
      const steps = Math.round(900 / sim.K.dt);
      for (let i = 0; i < steps; i++) {
        if (i === Math.round(300 / sim.K.dt)) sim.addTrain(1);
        sim.step();
        const view = live.view();
        expect(view.vehicles.length).toBe(sim.S.veh.length);
        for (const d of view.vehicles) {
          const v = sim.S.veh.find((o) => o.id === d.id)!;
          used.add(v.path);
          const was = before.get(d.id);
          if (was) {
            const jump = Math.hypot(d.position.x - was.x, d.position.y - was.y) - v.v * sim.K.dt * 1.5;
            if (jump > worst.jump) worst = { jump, id: d.id, path: v.path, t: sim.S.t };
          }
          before.set(d.id, { x: d.position.x, y: d.position.y });
        }
      }
      // Every path carried traffic in the hour's mix except the two the profile sends nobody down at this stage.
      expect(used.size).toBeGreaterThanOrEqual(14);
      // Beyond its own travel in a step, no vehicle is drawn more than a hand's breadth from where it was.
      expect(worst.jump, JSON.stringify(worst)).toBeLessThan(0.25);
      // Where one path hands over to another the two lines meet to within a lane's width; the view eases the rest.
      expect(live.worstJoin!.gap, JSON.stringify(live.worstJoin)).toBeLessThan(3.5);
    }, 120_000);
  }

  // 3.0.1 lays a vehicle by its axle points (and a tractor and semitrailer as two bodies): through every change of
  // path no body jumps and none turns faster than its travel along a curve of the site allows.
  for (const [version, stage] of [
    ['3.0.1', 1],
    ['3.0.1', 4],
    ['3.0.0', 1],
  ] as const)
    it(`${version}, stage ${stage}: no body jumps or rotates abruptly, through every change of path`, () => {
      const sim = createSim({ version });
      sim.setStage(stage);
      sim.S.seed = 5;
      sim.S.flags.traffic = 3;
      sim.S.profile = '2023AM';
      if (stage === 1) sim.K.abreast = true;
      const live = createLiveView(sim, paths, crossing, site.roadway);
      const before = new Map<string, { x: number; y: number; heading: number }>();
      const worst = { jump: 0, turn: 0, still: 0, perMetre: 0, jumpAt: '', turnAt: '', perMetreAt: '' };
      const changes = new Set<string>();
      const on = new Map<number, string>();
      // Fifteen minutes at stage 4, where the unified signal serves some movements seldom enough that ten minutes
      // do not always take a vehicle through each of the changes of path counted below.
      for (let i = 0; i < 20 * (stage === 4 ? 900 : 600); i++) {
        if (i === 20 * 200) sim.addTrain(1);
        sim.step();
        live.view();
        for (const f of live.footprints()) {
          const v = sim.S.veh.find((o) => o.id === f.id)!;
          if (on.has(v.id) && on.get(v.id) !== v.path) changes.add(`${on.get(v.id)}>${v.path}`);
          on.set(v.id, v.path);
          // Beyond the end of the lane model a vehicle is on the straight continuation of its path.
          if (v.x > paths[v.path].length || (v.path === v.origin && v.x - v.len < 0)) {
            f.bodies.forEach((_b, k) => before.delete(`${f.id}.${k}`));
            continue;
          }
          f.bodies.forEach((b, k) => {
            const key = `${f.id}.${k}`;
            const was = before.get(key);
            before.set(key, { x: b.x, y: b.y, heading: b.heading });
            if (!was) return;
            const travel = v.v * sim.K.dt;
            const jump = Math.hypot(b.x - was.x, b.y - was.y) - travel * 1.5;
            const turn = Math.abs(Math.atan2(Math.sin(b.heading - was.heading), Math.cos(b.heading - was.heading)));
            const at = `#${f.id} ${f.type} body ${k} on ${v.path} at ${v.x.toFixed(1)} m, ${sim.S.t.toFixed(2)} s`;
            if (jump > worst.jump) Object.assign(worst, { jump, jumpAt: at });
            if (turn > worst.turn) Object.assign(worst, { turn, turnAt: at });
            if (v.v < 0.01 && turn > worst.still) Object.assign(worst, { still: turn });
            if (travel > 0.05 && turn / travel > worst.perMetre)
              Object.assign(worst, { perMetre: turn / travel, perMetreAt: at });
          });
        }
      }
      // The run took vehicles through the turns, the lane openings and both Temple Street junctions.
      expect(changes.size).toBeGreaterThanOrEqual(version === '3.0.1' ? 18 : 14);
      if (version === '3.0.0') {
        // The before: laid by the middle of its length with the heading of the line there, a vehicle turns up to
        // 11 degrees in one step where the line bends, and a standing one can turn. Kept as a measurement.
        expect(worst.turn, JSON.stringify(worst)).toBeGreaterThan(0.15);
        expect(worst.still, JSON.stringify(worst)).toBeGreaterThan(0.005);
        return;
      }
      // No jump: beyond its own travel in a step no body moves more than a hand's breadth.
      expect(worst.jump, JSON.stringify(worst)).toBeLessThan(0.25);
      // No abrupt rotation: at most 6 degrees in a step of 0.05 s, none while standing, and never more per metre
      // travelled than the tightest turn of the site gives a body laid as a chord of it (0.4 rad a metre).
      expect(worst.turn, JSON.stringify(worst)).toBeLessThan(0.105);
      expect(worst.still, JSON.stringify(worst)).toBeLessThan(0.002);
      expect(worst.perMetre, JSON.stringify(worst)).toBeLessThan(0.4);
    }, 240_000);

  it('a vehicle is drawn at the centre of its length on the line of its path, heading along it', () => {
    const sim = createSim({ version: '3.0.0' });
    sim.setStage(1);
    const v = sim.add('SB', 'car')!;
    sim.advance(12);
    const live = createLiveView(sim, paths, crossing);
    const d = live.view().vehicles.find((o) => o.id === v.id)!;
    const p = pose(paths[v.path], v.x - v.len / 2);
    expect([d.position.x, d.position.y]).toEqual([p.x, p.y]);
    expect(d.length).toBe(v.len);
    // Southbound: heading south, a quarter turn clockwise from east.
    expect(Math.sin(d.heading)).toBeLessThan(-0.9);
  });

  it("draws the engine's trains: the observed train, its head at the crossing when the engine says it arrives", () => {
    const sim = createSim({ version: '3.0.0' });
    sim.setStage(1);
    sim.addTrain(-1);
    const tr = sim.S.trains[0];
    const o = TRAIN_OBSERVATIONS.find((x) => x.id === tr.obs)!;
    const live = createLiveView(sim, paths, crossing);
    while (sim.S.t < tr.arriveAt) sim.step();
    const view = live.view();
    const t = view.trains[0];
    expect(t.direction).toBe(-1);
    expect(t.speed).toBe(tr.speed);
    // Westbound: the head comes from the east (higher stations) and is at the near edge of the crossing on arrival.
    expect(t.head - crossing).toBeGreaterThan(3.5 - tr.speed * sim.K.dt);
    expect(t.head - crossing).toBeLessThanOrEqual(4 + 1e-9);
    expect(t.units.reduce((s, u) => s + u.length, 0)).toBeCloseTo(o.lengthFt * FT, 6);
    expect(t.units.filter((u) => u.type !== 'locomotive').length).toBe(o.cars);
    // Signals are the display functions' output and the gates the crossing sequence's, unchanged: with the train at
    // the crossing the arms are down.
    expect(view.signals).toEqual(displayedIndications(sim.S));
    const sequence = crossingSequence(sim.S);
    expect(view.gates).toEqual({ arm: sequence.arm, flasher: sequence.flasher, phase: sequence.phase });
    expect(view.gates).toMatchObject({ arm: 1, phase: 'occupied' });
  });
});

describe('a departing train', () => {
  it('stays drawn after the engine lets it go, until its last car has left the drawn track', () => {
    const sim = createSim({ version: '3.0.1' });
    sim.setStage(1);
    sim.S.flags.external = true;
    sim.addTrain(1);
    const live = createLiveView(sim, paths, crossing, site.roadway);
    const length = site.track.centreline.reduce(
      (d, p, i, a) => (i ? d + Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) : 0),
      0,
    );
    let droppedWithTailAt: number | null = null;
    let drawnAfterDrop = 0;
    let lastTail = -Infinity;
    for (let i = 0; i < 20 * 900; i++) {
      sim.step();
      const view = live.view();
      if (sim.S.trains.length === 0 && droppedWithTailAt === null && view.trains.length) {
        const tr = view.trains[0];
        droppedWithTailAt = tr.head - tr.direction * tr.units.reduce((s, u) => s + u.length, 0);
      }
      if (droppedWithTailAt !== null && view.trains.length) {
        drawnAfterDrop++;
        const tr = view.trains[0];
        lastTail = tr.head - tr.direction * tr.units.reduce((s, u) => s + u.length, 0);
      }
      if (droppedWithTailAt !== null && !view.trains.length) break;
    }
    // The engine let the train go with its tail still on the drawn track (the finding), and the view kept it.
    expect(droppedWithTailAt).not.toBeNull();
    expect(droppedWithTailAt!).toBeLessThan(length);
    expect(drawnAfterDrop).toBeGreaterThan(20);
    // It was let go only once its tail had passed the end of the track.
    expect(lastTail).toBeGreaterThan(length - 1);
    // A restart clears it at once.
    sim.addTrain(1);
    sim.advance(30);
    expect(live.view().trains.length).toBe(1);
    sim.reset();
    expect(live.view().trains.length).toBe(0);
  }, 120_000);
});

describe('a restart or a change of stage', () => {
  // reset() numbers vehicles from 1 again. What the view kept for an earlier vehicle (its path and changes of path)
  // must not be applied to a new one that gets its id: a view kept across the restart draws every vehicle where a
  // view made afresh does.
  for (const advance of [0, 2, 8, 20])
    it(`draws the new vehicles where a fresh view does, ${advance} s after the restart`, () => {
      const sim = createSim({ version: '3.0.1' });
      sim.setStage(1);
      sim.S.flags.traffic = 3;
      sim.S.profile = '2023AM';
      const live = createLiveView(sim, paths, crossing, site.roadway);
      for (let i = 0; i < 20 * 50; i++) {
        sim.step();
        live.view();
      }
      sim.setStage(1);
      sim.add('SB', 'car', { cautious: true, tracked: true });
      sim.advance(advance);
      const kept = live.view();
      const fresh = createLiveView(sim, paths, crossing, site.roadway).view();
      expect(kept.vehicles.length).toBe(fresh.vehicles.length);
      for (const v of kept.vehicles) {
        const f = fresh.vehicles.find((o) => o.id === v.id)!;
        expect(Math.hypot(v.position.x - f.position.x, v.position.y - f.position.y), `vehicle ${v.id}`).toBeLessThan(
          1e-9,
        );
      }
    });
});

describe('a halted run', () => {
  it('draws its trains where the engine stopped, whatever the fraction of a step the driver passes', () => {
    const sim = createSim({ version: '3.0.1' });
    sim.setStage(1);
    const live = createLiveView(sim, paths, crossing, site.roadway);
    sim.addTrain(1);
    sim.advance(60);
    expect(live.view(1).trains.length).toBe(1);
    // The engine halts (as it does on a strike) and takes no more steps; the driver's fraction keeps cycling.
    sim.S.halt = 'test halt';
    expect(live.view(0.25).alpha).toBe(1);
    const heads = [0, 0.3, 0.7, 1].map((alpha) => live.view(alpha).trains[0].head);
    for (const h of heads) expect(h).toBe(heads[3]);
  });
});

describe('brake lights', () => {
  it('are on while a vehicle slows and while it stands, and off while it keeps its speed or speeds up', () => {
    const sim = createSim({ version: '3.0.1' });
    sim.setStage(1);
    sim.S.flags.traffic = 3;
    sim.S.profile = '2023PM';
    const live = createLiveView(sim, paths, crossing, site.roadway);
    const was = new Map<number, { v: number; t: number }>();
    let slowing = 0;
    let moving = 0;
    for (let i = 0; i < 20 * 300; i++) {
      sim.step();
      // Two frames of one step: the second shows what the first did.
      live.view(0.5);
      for (const d of live.view(1).vehicles) {
        const v = sim.S.veh.find((o) => o.id === d.id)!;
        const before = was.get(d.id);
        was.set(d.id, { v: v.v, t: sim.S.t });
        if (before === undefined) continue;
        const accel = (v.v - before.v) / (sim.S.t - before.t);
        expect(d.braking, `#${d.id} at ${v.v} m/s, ${accel} m/s²`).toBe(v.v < 0.05 || accel < -0.3);
        if (v.v >= 0.05 && accel < -0.3) slowing++;
        if (v.v >= 0.05 && accel >= 0) moving++;
      }
    }
    // Both happened, many times over.
    expect(slowing).toBeGreaterThan(100);
    expect(moving).toBeGreaterThan(100);
  }, 120_000);
});
