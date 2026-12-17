// KI-37: the engine knows where vehicles are on the ground (src/simulation/ground.ts) and keeps the body of each out
// of the body of another whatever path each is on. These are the fast checks of the pieces; the sustained runs that
// count overlaps are in tests/site/occupancy.test.ts.
import { readFileSync } from 'node:fs';
import { ctl4 } from '../../src/signals/controller.ts';
import { describe, expect, it } from 'vitest';
import ground from '../../data/geometry/site-ground.json' with { type: 'json' };
import site from '../../data/geometry/site-geometry.json' with { type: 'json' };
import { audit, setUp, siteContext } from '../../scripts/site/footprint-audit.ts';
import { sweptObjects, sweptPathAudit } from '../../scripts/site/swept-path-audit.ts';
import { combination, layCombination } from '../../src/simulation/bodies.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import {
  bodiesAt,
  groundLeader,
  noteLeg,
  committed,
  junctionOf,
  touching,
  type Box,
} from '../../src/simulation/ground.ts';
import { leaderOf, trMergeU } from '../../src/simulation/routing.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import { behaviorOf } from '../../src/simulation/version.ts';
import { articulatedBodies } from '../../src/site/actors/articulation.ts';
import { articulationOf, type Manifest } from '../../src/site/actors/fleet.ts';
import { findOverlaps } from '../../src/site/footprints.ts';
import { createLiveView } from '../../src/site/live.ts';
import { pose, shiftedPath } from '../../src/site/paths.ts';
import { corrects } from '../support/corrections.ts';
import { ROOT } from '../support/legacy.ts';

const { site: loaded, paths, crossing } = siteContext();

const quiet = (version: '3.0.0' | '3.0.1', stage = 1): Simulation => {
  const sim = createSim({ version });
  sim.setStage(stage);
  sim.S.flags.external = true;
  return sim;
};

describe('the ground the engine reads', () => {
  it('is the line of every path, to within a few centimetres of the path the scene draws', () => {
    const G = createSim({ version: '3.0.1' }).G;
    expect(G.ground!.data).toBe(`${ground.id}@${ground.version}`);
    expect(Object.keys(G.ground!.lines).sort()).toEqual([...Object.keys(paths), 'TR@4'].sort());
    const tr = G.templeRight!;
    const lines: [string, (typeof paths)[string]][] = [
      ...Object.entries(paths),
      ['TR@4', shiftedPath(paths.TR, 'TR', tr.open, tr.full, [tr.shift[0], tr.shift[1]])],
    ];
    let worst = 0;
    for (const [id, path] of lines) {
      const line = G.ground!.lines[id];
      // Thinned: far fewer points than the path, the ends kept.
      expect(line.d.length).toBeLessThan(path.points.length / 4);
      expect(line.d[line.d.length - 1]).toBeCloseTo(path.length, 1);
      for (let i = 1; i < line.d.length; i++) {
        // Between two kept points, the path itself is never far from the straight line between them.
        for (const k of [0.25, 0.5, 0.75]) {
          const d = line.d[i - 1] + (line.d[i] - line.d[i - 1]) * k;
          const p = pose(path, d);
          const x = line.x[i - 1] + (line.x[i] - line.x[i - 1]) * k;
          const y = line.y[i - 1] + (line.y[i] - line.y[i - 1]) * k;
          worst = Math.max(worst, Math.hypot(p.x - x, p.y - y));
        }
      }
    }
    expect(worst).toBeLessThan(0.05);
    // The model geometry is a schematic: it has no ground, and the model versions do not read one.
    expect(createSim({ version: '2.0.0' }).G.ground).toBeUndefined();
    expect(site.occupancy.sideClearance.basis).toBe('assumed');
    expect(site.occupancy.standingClearance.basis).toBe('assumed');
  });

  for (const [stage, abreast] of [
    [1, true],
    [4, false],
  ] as const)
    it(`stage ${stage}: the bodies the engine lays are the bodies the detector tests, through every change of path${abreast ? ', side by side on' : ''}`, () => {
      const { sim, live } = setUp({ simulation: '3.0.1', stage, profile: '2023AM', seed: 5, duration: 0, abreast });
      let worst = { off: 0, turn: 0, id: 0, path: '' };
      let compared = 0;
      const seen = new Set<string>();
      for (let i = 1; i <= 20 * 420; i++) {
        sim.step();
        live.view();
        if (i % 20) continue;
        const fps = new Map(live.footprints().map((f) => [f.id, f]));
        for (const v of sim.S.veh) {
          // A vehicle not yet wholly inside the model, or leaving it, is laid beyond the end of the lane model: on
          // the straight continuation of the line, which the two take from pieces of different length.
          if (v.x - v.len < 0.5 && v.path === v.origin) continue;
          if (v.x > paths[v.path].length) continue;
          const mine = bodiesAt(sim.context, v, v.x);
          const theirs = fps.get(v.id)!.bodies;
          expect(mine.length).toBe(theirs.length);
          seen.add(v.path);
          mine.forEach((b, k) => {
            compared++;
            const off = Math.hypot(b.x - theirs[k].x, b.y - theirs[k].y);
            const turn = Math.abs(
              Math.atan2(Math.sin(b.heading - theirs[k].heading), Math.cos(b.heading - theirs[k].heading)),
            );
            if (off > worst.off) worst = { ...worst, off, id: v.id, path: v.path };
            if (turn > worst.turn) worst = { ...worst, turn };
          });
        }
      }
      expect(compared).toBeGreaterThan(10_000);
      expect(seen.size).toBeGreaterThanOrEqual(14);
      // The two lay the same body by two computations (the engine's marks, the view's poses). The largest difference
      // seen is 6.05 cm, on the southbound right with the side-by-side scenario on (stage 1, seed 5, after the
      // occupancy and compliance work were combined); 6.5 cm is about a tenth of the narrowest gap the detector
      // judges, the 0.6 m side clearance of the flare.
      expect(worst.off, JSON.stringify(worst)).toBeLessThan(0.065);
      expect(worst.turn, JSON.stringify(worst)).toBeLessThan(0.02);
    }, 240_000);
});

describe('the tractor and semitrailer', () => {
  it('has the figures of the model the scene draws, to the centimetre', () => {
    const manifest = JSON.parse(readFileSync(`${ROOT}/public/models/manifest.json`, 'utf8')) as Manifest;
    const drawn = articulationOf('semi', manifest)!;
    const mine = combination(22.4, 2.6);
    const flat = (a: typeof mine): number[] => [
      a.length,
      a.width,
      a.tractor.front,
      a.tractor.rear,
      a.trailer.front,
      a.trailer.rear,
      a.kingpin,
      a.frontAxle,
      a.rearAxles,
      a.trailerAxles,
    ];
    flat(drawn).forEach((x, i) => expect(Math.abs(x - flat(mine)[i]), `figure ${i}`).toBeLessThan(0.0051));
  });

  it('is laid by the engine exactly as the scene lays it: tractor on the line, trailer pulled by its kingpin', () => {
    // A line with a tight right turn, as a function of distance: 60 m straight, a quarter circle of 9 m, straight.
    const R = 9;
    const line = (d: number): { x: number; y: number } => {
      if (d <= 60) return { x: d, y: 0 };
      const a = Math.min(d - 60, (Math.PI / 2) * R) / R;
      const over = Math.max(0, d - 60 - (Math.PI / 2) * R);
      return { x: 60 + R * Math.sin(a), y: -R * (1 - Math.cos(a)) - over };
    };
    let folded = 0;
    for (let front = 40; front <= 130; front += 0.7) {
      const theirs = articulatedBodies(combination(22.4, 2.6), line, front);
      const mine = layCombination(22.4, 2.6, (back) => line(front - back));
      mine.forEach((b, k) => {
        expect(Math.hypot(b.x - theirs[k].position.x, b.y - theirs[k].position.y)).toBeLessThan(1e-6);
        expect(Math.abs(b.heading - theirs[k].heading)).toBeLessThan(1e-6);
        expect([b.length, b.width]).toEqual([theirs[k].length, theirs[k].width]);
      });
      folded = Math.max(
        folded,
        Math.abs(Math.atan2(Math.sin(mine[0].heading - mine[1].heading), Math.cos(mine[0].heading - mine[1].heading))),
      );
    }
    // In the turn the trailer lags the tractor by tens of degrees and comes straight again after it.
    expect(folded).toBeGreaterThan(0.6);
    const after = layCombination(22.4, 2.6, (back) => line(200 - back));
    expect(Math.abs(after[0].heading - after[1].heading)).toBeLessThan(0.01);
  });
});

describe('KI-37 is a switch of 3.0.1', () => {
  it('3.0.1 applies it; earlier versions do not', () => {
    expect(corrects('3.0.1', 'KI-37')).toBe(true);
    for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) expect(corrects(v, 'KI-37')).toBe(false);
  });

  it('on the model geometry, which has no ground, it changes nothing, to the bit', () => {
    const run = (on: boolean): string => {
      const sim = createSim({ version: '2.0.0' });
      if (on) {
        const B = behaviorOf('2.0.0');
        sim.context.B = { ...B, has: (id) => id === 'KI-37' || B.has(id) };
      }
      sim.S.seed = 9;
      sim.S.profile = '2053PM';
      sim.setStage(4);
      sim.S.flags.traffic = 3;
      for (let i = 0; i < 20 * 400; i++) {
        if (i === 20 * 150) sim.addTrain(1);
        sim.step();
      }
      return JSON.stringify([
        sim.S.t,
        sim.S.counters,
        sim.S.perf.delay,
        sim.S.veh.map((v) => [v.id, v.path, v.x, v.v]),
      ]);
    };
    // The only thing the switch does without a ground is choose the leader by its rear, which in one file is the same.
    expect(run(true)).toBe(run(false));
  }, 60_000);
});

describe('KI-37: the vehicle ahead is the one whose rear is nearest', () => {
  it('a car in the bay does not hide a longer vehicle beyond it in the through lane', () => {
    const leader = (version: '3.0.0' | '3.0.1'): { path: string; rear: number } => {
      const sim = quiet(version);
      const semi = sim.add('EB0', 'semi')!;
      const inBay = sim.add('WB0', 'car')!;
      const behind = sim.add('NB', 'car')!;
      // Placed by hand: the semi at the stop line, a car beside its trailer in the bay, a car coming up behind.
      Object.assign(semi, { path: 'EB0', x: sim.K.xEB });
      Object.assign(inBay, { path: 'EL', x: sim.SWITCH.EL!.full! - 2 });
      Object.assign(behind, { path: 'EB0', x: sim.SWITCH.EL!.at - 10 });
      const L = leaderOf(sim.context, behind)!;
      return { path: L.path, rear: L.x - L.len };
    };
    const K = createSim({ version: '3.0.1' }).K;
    // 3.0.1: the semi, whose rear is the nearer. 3.0.0: the car in the bay, whose front is.
    expect(leader('3.0.1')).toEqual({ path: 'EB0', rear: K.xEB - 22.4 });
    expect(leader('3.0.0').path).toBe('EL');
    expect(leader('3.0.0').rear).toBeGreaterThan(leader('3.0.1').rear + 3);
  });
});

describe('KI-37: a taper is entered only where there is width beside the through file', () => {
  /** A through car standing beside the taper of a turn lane, and a turning car sent after it. Deepest overlap seen. */
  function taper(version: '3.0.0' | '3.0.1', lane: 'EL' | 'WL' | 'ER' | 'WR' | 'NL') {
    const { sim, live } = setUp({ simulation: version, stage: 1, profile: 'none', seed: 1, duration: 0 });
    const sw = createSim({ version: '3.0.1' }).SWITCH[lane]!;
    const through = sim.add(sw.from, 'car')!;
    // Standing with its rear a few metres past the opening, where the lane has little width yet.
    through.stall = { x: sw.at + 3 + through.len, until: 1e9 };
    sim.advance(45);
    const turning = sim.add(version === '3.0.0' && (lane === 'ER' || lane === 'NL') ? lane : sw.from, 'car', {
      turn: version === '3.0.0' && (lane === 'ER' || lane === 'NL') ? '' : lane,
    })!;
    let depth = 0;
    let furthest = 0;
    for (let i = 0; i < 20 * 60; i++) {
      sim.step();
      live.view();
      for (const o of findOverlaps(live.footprints())) depth = Math.max(depth, o.depth);
      if (sim.S.veh.includes(turning)) furthest = Math.max(furthest, turning.x);
    }
    return { depth, furthest, through: through.x, rear: through.x - through.len, sw };
  }

  for (const lane of ['EL', 'WL', 'ER', 'WR', 'NL'] as const)
    it(`${lane}: the turning vehicle waits behind the through vehicle; before, it drove through its corner`, () => {
      const after = taper('3.0.1', lane);
      expect(after.depth).toBe(0);
      // It stands behind the through vehicle, not beside it: there is no width for it there.
      expect(after.furthest).toBeLessThan(after.rear);
      expect(after.furthest).toBeGreaterThan(after.rear - 4);
      const before = taper('3.0.0', lane);
      expect(before.depth).toBeGreaterThan(0.3);
      expect(before.furthest).toBeGreaterThan(before.through);
    }, 60_000);
});

describe('KI-37: junctions', () => {
  it('a junction is entered at its stop line and left when the rear has left it', () => {
    const sim = quiet('3.0.1');
    const K = sim.K;
    const v = sim.add('EB0', 'bus')!;
    expect(junctionOf(sim.context, v)).toEqual({ line: K.xEB, clear: sim.G.ebBoxEnd + 12 });
    expect(committed(sim.context, v)).toBe(0);
    v.x = K.xEB + 5;
    expect(committed(sim.context, v)).toBeCloseTo(sim.G.ebBoxEnd + 12 - v.x, 9);
    v.x = sim.G.ebBoxEnd + 12.1;
    expect(committed(sim.context, v)).toBe(0);
    // Northbound out of US 78 the bar before the track is 1.5 m past the intersection: the junction ends beyond the track.
    const n = sim.add('NB', 'car')!;
    expect(K.nbRR - K.nbBoxEnd).toBeLessThan(2);
    expect(junctionOf(sim.context, n)).toEqual({ line: K.nbLine, clear: K.nbTrkB + n.len });
    const el = sim.add('EB0', 'car', { turn: 'EL' })!;
    el.path = 'EL';
    expect(junctionOf(sim.context, el)!.clear).toBeCloseTo(sim.TURN.EL!.end + (K.nbTrkB - sim.TURN.EL!.at) + el.len, 9);
  });

  it('a bus turning right does not enter while a car stands where its body would swing, and goes when the car has gone', () => {
    // The swept-path audit names the place: a bus turning right from northbound Sweetwater against the westbound left.
    expect(sweptPathAudit(1)).toContainEqual({ movement: 'NR', type: 'bus', standing: 'WL', clearance: 0 });
    const { sim, live } = setUp({ simulation: '3.0.1', stage: 1, profile: 'none', seed: 1, duration: 0 });
    const K = sim.K;
    const car = sim.add('WB0', 'car', { turn: 'WL' })!;
    car.stall = { x: sim.TURN.WL!.stop, until: 1e9 };
    sim.advance(60);
    expect(car.path).toBe('WL');
    const bus = sim.add('NB', 'bus', { turn: 'NR' })!;
    let depth = 0;
    const run = (seconds: number): void => {
      for (let i = 0; i < 20 * seconds; i++) {
        sim.step();
        live.view();
        for (const o of findOverlaps(live.footprints())) depth = Math.max(depth, o.depth);
      }
    };
    run(150);
    // Held at its own stop line, whatever its signal showed in that time, and not committed.
    expect(bus.path).toBe('NB');
    expect(bus.x).toBeLessThanOrEqual(K.nbLine + 1e-6);
    expect(bus.x).toBeGreaterThan(K.nbLine - 1);
    expect(bus.cT).toBeUndefined();
    car.stall = undefined;
    run(150);
    expect(sim.S.veh.includes(bus) ? bus.path : 'EB0').toBe('EB0');
    expect(depth).toBe(0);
    // 3.0.0 on the same script: the bus turns through the standing car.
    const b = setUp({ simulation: '3.0.0', stage: 1, profile: 'none', seed: 1, duration: 0 });
    const c0 = b.sim.add('WB0', 'car', { turn: 'WL' })!;
    c0.stall = { x: b.sim.TURN.WL!.stop, until: 1e9 };
    b.sim.advance(60);
    b.sim.add('NB', 'bus', { turn: 'NR' });
    let before = 0;
    for (let i = 0; i < 20 * 150; i++) {
      b.sim.step();
      b.live.view();
      for (const o of findOverlaps(b.live.footprints())) before = Math.max(before, o.depth);
    }
    expect(before).toBeGreaterThan(0.2);
  }, 120_000);

  it('a Temple Street right turn does not pull out beside a semi whose rear still covers the merge (stop control)', () => {
    // The independent review: templeBlocked and northboundInTheWay read a northbound vehicle's FRONT, so a long one
    // whose front is past the merge no longer holds a Temple Street right turn though its trailer still covers the
    // merge. On 3.0.1 the ground rule (KI-37) holds the turn at the stop sign while the semi stands there.
    const script = (simulation: '3.0.0' | '3.0.1') => {
      const { sim, live } = setUp({ simulation, stage: 1, profile: 'none', seed: 1, duration: 0 });
      const merge = trMergeU(sim.context);
      const car = sim.add('TR', 'car')!;
      const semi = sim.add('NB', 'semi')!;
      // Standing with its front 10 m past the merge and its rear 12.4 m short of it, for 90 s.
      semi.x = merge + 10;
      semi.v = 0;
      semi.stall = { x: merge + 10, until: 90 };
      let left: { t: number; semiRear: number; semiV: number } | null = null;
      let depth = 0;
      for (let i = 0; i < 20 * 120; i++) {
        sim.step();
        live.view();
        if (!left && car.x > sim.K.tStop + 0.5)
          left = { t: sim.S.t, semiRear: semi.x - semi.len - merge, semiV: semi.v };
        for (const o of findOverlaps(live.footprints())) depth = Math.max(depth, o.depth);
      }
      return { left: left!, depth };
    };
    const before = script('3.0.0');
    // 3.0.0: the car leaves the stop sign while the semi stands across the merge.
    expect(before.left.t).toBeLessThan(60);
    expect(before.left.semiRear).toBeLessThan(0);
    expect(before.left.semiV).toBe(0);
    // 3.0.1: it waits until the semi has moved off (and so may follow it in), and nothing overlaps.
    const after = script('3.0.1');
    expect(after.left.t).toBeGreaterThan(90);
    expect(after.left.semiV).toBeGreaterThan(1);
    expect(after.depth).toBe(0);
  }, 120_000);

  it('the separating-axis test of the engine agrees with the detector', () => {
    const box = (x: number, y: number, heading: number, length = 4.6, width = 2): Box => ({
      x,
      y,
      heading,
      length,
      width,
      ux: Math.cos(heading),
      uy: Math.sin(heading),
      r: Math.hypot(length, width) / 2,
    });
    expect(touching(box(0, 0, 0), box(4.5, 0, 0))).toBe(true);
    expect(touching(box(0, 0, 0), box(4.7, 0, 0))).toBe(false);
    expect(touching(box(0, 0, 0), box(0, 2.2, 0))).toBe(false);
    expect(touching(box(0, 0, 0), box(0, 2.2, 0), 0.5)).toBe(true);
    expect(touching(box(0, 0, 0), box(3.1, 0, Math.PI / 2))).toBe(true);
    expect(touching(box(0, 0, 0), box(3.5, 0, Math.PI / 2))).toBe(false);
  });
});

describe('the live view at stage 4 (KI-36): the Temple Street right turn is drawn in the proposed lane', () => {
  it('its line and the line it joins meet, so nothing has to be eased', () => {
    const sim = createSim({ version: '3.0.1' });
    sim.setStage(4);
    sim.S.flags.traffic = 3;
    const live = createLiveView(sim, paths, crossing, loaded.roadway);
    for (let i = 0; i < 20 * 300; i++) {
      sim.step();
      live.view();
    }
    expect(live.worstJoin!.gap).toBeLessThan(0.5);
  }, 240_000);
});

export type { Vehicle };

it('KI-67: an eastbound right that has moved up from far away blocks the shared taper', () => {
  const sim = quiet('3.0.1');
  const a = sim.add('EB0', 'car')!;
  a.x = sim.SWITCH.ER!.at - 3;
  const b = sim.add('ER', 'car')!;
  b.path = 'ER';
  b.v = 0;
  groundLeader(sim.context, a, 20);
  expect(b._g?.x).toBe(0);
  // A small move far upstream still leaves the cached envelope out of reach.
  b.x = 1;
  a._look = undefined;
  groundLeader(sim.context, a, 20);
  expect(b._g?.x).toBe(0);
  a._look = undefined;
  b.x = a.x + 8;
  expect(groundLeader(sim.context, a, 20)).not.toBeNull();
});

it('KI-68: a Temple right keeps its identity while sharing the lane', () => {
  const sim = quiet('3.0.1', 4);
  expect(sim.add('TR', 'car')).toMatchObject({ path: 'TL', origin: 'TR', turn: 'R' });
});

it('KI-69: the first arrow-clearing vehicle is admitted as a left turn', () => {
  const sim = quiet('3.0.1', 4);
  sim.startTest('arrow-clearing');
  sim.advance(1.5);
  expect(sim.S.veh.find((v) => v.turn === 'EL')?.route).toEqual(['EL']);
});

it.each(['MAIN', 'CLR'] as const)('KI-71: %s serves only usable left calls during gate rise', (phase) => {
  for (const wl of [false, true]) {
    const sim = quiet('3.0.1', 4);
    const S = sim.S;
    S.t = 100;
    S.preEndT = 99;
    S.st4 = phase;
    S.heads.M.s = phase === 'MAIN' ? 'G' : 'R';
    ctl4(sim.context, {
      el: true,
      wl,
      a: false,
      b: false,
      c: false,
      d: false,
      e: false,
      nb: false,
      nl: false,
      fb: false,
      recall: false,
    });
    expect(S.st4).toBe(wl ? 'ML' : 'MAIN');
  }
});

it('KI-72: the projected Temple right body matches its placement across the join', () => {
  const sim = quiet('3.0.1', 4);
  const v = sim.add('TR', 'car')!;
  v.path = 'TR';
  v.x = sim.K.trEnd - 1;
  const projected = bodiesAt(sim.context, v, sim.K.trEnd + 2)[0];
  v.path = 'NB';
  v.x = sim.K.trMerge + 0.1;
  noteLeg(sim.context, v, 'TR');
  const ahead = bodiesAt(sim.context, v, sim.K.trMerge + 2)[0];
  v.x = sim.K.trMerge + 2;
  const actual = bodiesAt(sim.context, v, v.x)[0];
  for (const box of [projected, ahead]) {
    expect(box.x).toBeCloseTo(actual.x, 7);
    expect(box.y).toBeCloseTo(actual.y, 7);
  }
});

it('the footprint audit removes shared lanes from the engine and live view together', () => {
  const options = { simulation: '3.0.1', stage: 4, profile: 'none', seed: 1, duration: 1 } as const;
  const { sim } = setUp({ ...options, without: ['KI-36'] });
  expect(sim.SWITCH.TR).toBeUndefined();
  expect(sim.behavior.has('KI-36')).toBe(false);
  expect(() => audit({ ...options, every: NaN })).toThrow(/every/);
});

it('KI-68: the unified Temple scorecard serves both turns', () => {
  const sim = createSim({ version: '3.0.1' });
  sim.setStage(4);
  sim.startTest('temple');
  sim.advance(120);
  expect(sim.S.test?.status).toBe('pass');
});

it('the stage 4 swept audit checks the proposed right lane against registered equipment', () => {
  const pole = sweptObjects(4).find((r) => r.type === 'semi' && r.movement === 'TR' && r.object === 'utility-pole');
  expect(pole?.inside).toBeGreaterThan(0.8);
});
