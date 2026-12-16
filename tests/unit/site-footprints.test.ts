// The footprint-intersection detector (src/site/footprints.ts) and the bodies the live view lays on the ground for
// it (src/site/live.ts): the geometry of the test itself, the reduction to distinct pairs and episodes, and that a
// footprint is the pose the scene is given with the simulated length and width.
import { describe, expect, it } from 'vitest';
import bodies from '../../data/traffic/vehicle-bodies.json' with { type: 'json' };
import { siteContext } from '../../scripts/site/footprint-audit.ts';
import { createSim } from '../../src/simulation/engine.ts';
import {
  corners,
  findOverlaps,
  footprintDepth,
  MIN_DEPTH,
  OverlapLedger,
  overlapDepth,
  type Footprint,
  type Rect,
} from '../../src/site/footprints.ts';
import { createLiveView } from '../../src/site/live.ts';
import { locateOn } from '../../src/site/paths.ts';

const rect = (x: number, y: number, heading: number, length = 4.6, width = 2): Rect => ({
  x,
  y,
  heading,
  length,
  width,
});
const fp = (id: number, r: Rect, path = 'SB'): Footprint => ({
  id,
  type: 'car',
  path,
  turn: '',
  origin: path,
  front: 0,
  speed: 0,
  length: r.length,
  width: r.width,
  position: { x: r.x, y: r.y },
  heading: r.heading,
  bodies: [r],
});

describe('the separating-axis test', () => {
  it('two cars nose to tail with a gap do not intersect, and intersect by exactly what they are pushed together', () => {
    expect(overlapDepth(rect(0, 0, 0), rect(6.8, 0, 0))).toBe(0);
    expect(overlapDepth(rect(0, 0, 0), rect(4.6, 0, 0))).toBe(0);
    expect(overlapDepth(rect(0, 0, 0), rect(4.1, 0, 0))).toBeCloseTo(0.5, 9);
    // Side by side in lanes 3.3 m apart: clear. 1.5 m apart: 0.5 m into each other.
    expect(overlapDepth(rect(0, 0, 0), rect(0, 3.3, 0))).toBe(0);
    expect(overlapDepth(rect(0, 0, 0), rect(0, 1.5, 0))).toBeCloseTo(0.5, 9);
  });

  it('is the same whichever rectangle is named first and whatever way either faces', () => {
    const a = rect(1, 2, 0.4, 12, 2.5);
    const b = rect(4, 5, 2.1, 9.1, 2.5);
    expect(overlapDepth(a, b)).toBeCloseTo(overlapDepth(b, a), 12);
    expect(overlapDepth({ ...a, heading: a.heading + Math.PI }, b)).toBeCloseTo(overlapDepth(a, b), 9);
  });

  it('a car crossing in front of another at a right angle intersects only while its body is over the other', () => {
    const standing = rect(0, 0, 0);
    // Crossing northward along x = 3.5: its near side is at x = 2.5, the standing car's nose at x = 2.3.
    expect(overlapDepth(standing, rect(3.5, 0, Math.PI / 2))).toBe(0);
    expect(overlapDepth(standing, rect(3.1, 0, Math.PI / 2))).toBeCloseTo(0.2, 9);
    // A corner cutting a corner: found although no corner of either lies inside the other's centre line.
    expect(overlapDepth(rect(0, 0, 0), rect(3, 1.9, Math.PI / 4))).toBeGreaterThan(0);
  });

  it('corners are the four corners of the rectangle', () => {
    const c = corners(rect(10, 20, Math.PI / 2, 4, 2));
    expect(c.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])).toEqual([
      [9, 22],
      [9, 18],
      [11, 18],
      [11, 22],
    ]);
  });

  it('an articulated vehicle intersects when either of its bodies does', () => {
    const semi: Footprint = {
      ...fp(1, rect(0, 0, 0, 8.35, 2.6)),
      bodies: [rect(0, 0, 0, 8.35, 2.6), rect(-12, 3, 0.4, 16.15, 2.6)],
    };
    const across = { ...semi, bodies: [semi.bodies[0], rect(0, 12, Math.PI / 2, 16.15, 2.6)] };
    expect(findOverlaps([across, fp(3, rect(0, 18, 0))])).toHaveLength(1);
    expect(footprintDepth(semi, fp(2, rect(-14, 2.5, 0)))).toBeGreaterThan(0.5);
    expect(footprintDepth(semi, fp(2, rect(-14, -2.5, 0)))).toBe(0);
  });
});

describe('reduction to distinct pairs and episodes', () => {
  it('finds every intersecting pair once, whatever the order of the list', () => {
    const list = [fp(1, rect(0, 0, 0)), fp(2, rect(4.2, 0, 0)), fp(3, rect(40, 0, 0)), fp(4, rect(4.3, 1.5, 0))];
    const found = findOverlaps(list).map((o) => [o.a.id, o.b.id].sort().join(':'));
    expect(found.sort()).toEqual(['1:2', '1:4', '2:4']);
    expect(findOverlaps([...list].reverse()).length).toBe(3);
    // Touching edges are not an intersection.
    expect(findOverlaps([fp(1, rect(0, 0, 0)), fp(2, rect(4.6 + MIN_DEPTH / 2, 0, 0))])).toEqual([]);
  });

  it('one pair overlapping twice is one pair with two episodes, reported at its deepest', () => {
    const ledger = new OverlapLedger(0.075);
    const a = fp(7, rect(0, 0, 0), 'EB0');
    const at = (x: number) => findOverlaps([a, fp(9, rect(x, 0, 0), 'ER')]);
    ledger.record(10.0, at(4.5));
    ledger.record(10.05, at(4.0));
    ledger.record(10.1, at(4.4));
    ledger.record(10.15, at(9));
    ledger.record(20.0, at(4.3));
    const pairs = ledger.list();
    expect(pairs.length).toBe(1);
    expect(pairs[0].ids).toEqual([7, 9]);
    expect(pairs[0].movements).toBe('EB0×ER');
    expect(pairs[0].episodes.map((e) => [e.from, e.to, e.depth, e.at])).toEqual([
      [10.0, 10.1, 0.6, 10.05],
      [20.0, 20.0, 0.3, 20.0],
    ]);
    expect(ledger.summary()).toEqual({ samples: 5, samplesWithOverlap: 4, pairs: 1, episodes: 2, depth: 0.6 });
    expect(ledger.byMovements()).toEqual([{ movements: 'EB0×ER', pairs: 1, episodes: 2, depth: 0.6 }]);
    // What is reported of each vehicle: identity, movement, position, heading, dimensions, speed.
    expect(pairs[0].episodes[0].b).toEqual({
      id: 9,
      type: 'car',
      path: 'ER',
      turn: '',
      origin: 'ER',
      front: 0,
      speed: 0,
      length: 4.6,
      width: 2,
      x: 4,
      y: 0,
      bearing: 90,
    });
  });
});

describe('the bodies the live view lays on the ground', () => {
  const { site, paths, crossing } = siteContext();

  it('3.0.0 (tangent): one rectangle, the pose the scene is given, with the simulated length and width', () => {
    const sim = createSim({ version: '3.0.0' });
    sim.setStage(1);
    sim.S.flags.traffic = 3;
    const live = createLiveView(sim, paths, crossing, site.roadway);
    expect(live.poses).toBe('tangent');
    for (let i = 0; i < 4000; i++) {
      sim.step();
      live.view();
    }
    const view = live.view();
    const fps = live.footprints();
    expect(fps.length).toBe(sim.S.veh.length);
    expect(fps.length).toBeGreaterThan(20);
    for (const f of fps) {
      const v = sim.S.veh.find((o) => o.id === f.id)!;
      const d = view.vehicles.find((o) => o.id === f.id)!;
      expect(f.bodies).toEqual([{ x: d.position.x, y: d.position.y, heading: d.heading, length: v.len, width: v.T.w }]);
      expect([f.path, f.turn, f.origin, f.front, f.speed]).toEqual([v.path, v.turn, v.origin, v.x, v.v]);
    }
  });

  it('axles: both axle points of every body are on the line the vehicle drives, and a trailer hangs from the kingpin', () => {
    const sim = createSim({ version: '3.0.0' });
    sim.setStage(1);
    sim.S.flags.external = true;
    const live = createLiveView(sim, paths, crossing, site.roadway, { poses: 'axles' });
    const semi = sim.add('WB0', 'semi', { turn: 'WL' })!;
    const bus = sim.add('NB', 'bus', { turn: 'NR' })!;
    const S = bodies.semi;
    let turned = 0;
    for (let i = 0; i < 20 * 120 && sim.S.veh.length; i++) {
      sim.step();
      const view = live.view();
      for (const f of live.footprints()) {
        const v = sim.S.veh.find((o) => o.id === f.id)!;
        const d = view.vehicles.find((o) => o.id === f.id)!;
        // The scene is given the leading body's heading and a centre that puts its nose at the front bumper.
        expect(d.heading).toBe(f.bodies[0].heading);
        expect(f.bodies.map((b) => b.width)).toEqual(f.bodies.map(() => v.T.w));
        if (v !== semi && v !== bus) continue;
        if (v === bus) {
          expect(f.bodies.length).toBe(1);
          expect(f.bodies[0].length).toBe(12);
        } else {
          expect(f.bodies.map((b) => b.length)).toEqual([S.tractorRear.value, 22.4 - S.trailerFront.value]);
          // Hinged: the kingpin of the tractor and of the trailer are the same point.
          const pin = (b: (typeof f.bodies)[0], back: number) => [
            b.x - Math.cos(b.heading) * back,
            b.y - Math.sin(b.heading) * back,
          ];
          const t = pin(f.bodies[0], S.kingpin.value - S.tractorRear.value / 2);
          const r = pin(f.bodies[1], S.kingpin.value - (S.trailerFront.value + 22.4) / 2);
          expect(Math.hypot(t[0] - r[0], t[1] - r[1])).toBeLessThan(0.01);
        }
        // On a path of its own (not mid-handover), the axle points lie on that path's line.
        if (v.path === v.origin || sim.TURN[v.path]) {
          const b = f.bodies[0];
          const a = v === bus ? 0.2 * 12 : S.steerAxle.value;
          const front = [
            b.x + Math.cos(b.heading) * (b.length / 2 - a),
            b.y + Math.sin(b.heading) * (b.length / 2 - a),
          ];
          if (v.x - a > 1 && (!sim.TURN[v.path] || v.x - b.length > 0))
            expect(locateOn(paths[v.path], front as [number, number]).off).toBeLessThan(0.02);
        }
        if (sim.TURN[v.path] && v.x > sim.TURN[v.path]!.stop) turned++;
      }
    }
    expect(turned).toBeGreaterThan(50);
  });
});
