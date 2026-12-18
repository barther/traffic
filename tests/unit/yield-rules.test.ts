// KI-41, KI-42, KI-56 and KI-57, each on its own: the same engine and geometry (3.0.0) with the one correction added,
// against 3.0.0 as it is. Staged situations with no other traffic, so that each shows one rule.
//
//   KI-41  a vehicle that must yield yields to traffic that is physically in the way: a queue released by the same
//          green, a vehicle across the path, a long vehicle's own clearing time, a turn that cannot be completed.
//   KI-42  a southbound driver who leaves Temple Street clear stops at the bar painted north of it.
//   KI-56  a left out of Temple Street held at the red southbound signal does not stop a northbound right on red.
//   KI-57  a driver too late for that bar stops where drivers stopped before KI-42, not in the mouth of Temple Street.
import { describe, expect, it } from 'vitest';
import { loadSite } from '../../scripts/geometry/site-geometry.ts';
import { limitFor, nrOK, templeBlocked } from '../../src/simulation/behavior.ts';
import { northboundInTheWay } from '../../src/simulation/conflicts.ts';
import { acrossAhead, covers, gapNeeded, reach, timeToDrive, toClear } from '../../src/simulation/conflicts.ts';
import type { Simulation } from '../../src/simulation/engine.ts';
import type { Vehicle, VehicleTypeName } from '../../src/simulation/types.ts';
import { behaviorOf, type CorrectionId } from '../../src/simulation/version.ts';
import { observeCompliance } from '../../src/site/compliance.ts';
import { engineWith } from '../site/support/behavior.ts';

const paths = loadSite().paths;

/**
 * 3.0.0 at a stage with no arrivals, with the corrections named. US 78 keeps its green for the whole test (its
 * minimum is put out of reach), so the left arrows and the Sweetwater heads stay red.
 */
function engine(stage: number, add: CorrectionId[] = []): Simulation {
  const sim = engineWith('3.0.0', { add });
  sim.setStage(stage);
  sim.S.flags.external = true;
  sim.K.mainMin = 1e6;
  return sim;
}

/** Puts a vehicle on a path at a position, at rest. */
function place(sim: Simulation, path: string, x: number, type: VehicleTypeName = 'car', turn = ''): Vehicle {
  const entry = sim.TURN[path] ? (path === 'NL' || path === 'ER' ? path : sim.SWITCH[path]!.from) : path;
  const v = sim.add(entry, type, turn ? { turn } : null)!;
  v.path = path;
  v.x = x;
  v.v = 0;
  if (sim.TURN[path]) v.turn = '';
  return v;
}

describe('KI-41, KI-42, KI-56 and KI-57 are switches of 3.0.1', () => {
  it('3.0.1 applies each and no earlier version applies any', () => {
    for (const id of ['KI-41', 'KI-42', 'KI-56', 'KI-57'] as const) {
      expect(behaviorOf('3.0.1').has(id)).toBe(true);
      for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) expect(behaviorOf(v).has(id)).toBe(false);
    }
  });

  it('the model geometry states no crossings, so the rule that reads them does nothing there', () => {
    expect(engineWith('2.0.0', {}).G.crossings).toBeUndefined();
    const G = engine(1).G;
    expect(Object.keys(G.crossings!).sort()).toEqual(['EB0', 'EL', 'NB', 'NL', 'SB', 'SL', 'TL', 'TW', 'WB0', 'WL']);
    // Each crossing is known to both paths, with the two distances exchanged.
    for (const [a, list] of Object.entries(G.crossings!))
      for (const c of list)
        expect(G.crossings![c.path].find((x) => x.path === a)).toEqual({
          path: a,
          at: c.otherAt,
          otherAt: c.at,
          clear: c.otherClear,
          otherClear: c.clear,
        });
    // How far short of a crossing a vehicle is clear of the other path depends on the angle: 1.55 m where the paths
    // are square to each other, more than 4 m where a turn sweeps along the lane it crosses.
    const clears = Object.values(G.crossings!).flatMap((list) => list.map((c) => c.clear));
    expect(Math.min(...clears)).toBeCloseTo(1.55, 2);
    expect(Math.max(...clears)).toBeGreaterThan(4);
    expect(Math.max(...clears)).toBeLessThan(5);
  });
});

describe('the physics the rules ask about', () => {
  const sim = engine(1);
  const car = (v: number): Vehicle => ({ ...place(sim, 'WB0', 100), v }) as Vehicle;

  it('reach: how far a vehicle could be in a time, accelerating as hard as its type can', () => {
    // From rest a car covers a t²/2 for as long as it is below its top speed: 2.2 m/s² and 11 m/s.
    expect(reach(car(0), 2)).toBeCloseTo(4.4, 6);
    expect(reach(car(0), 5)).toBeCloseTo(27.5, 6);
    expect(reach(car(0), 7)).toBeCloseTo(27.5 + 22, 6);
    // At top speed it is speed times time, which is all the gap rules ever counted.
    expect(reach(car(11), 4.5)).toBeCloseTo(49.5, 6);
    expect(reach(car(5), 4.5)).toBeGreaterThan(5 * 4.5);
  });

  it('timeToDrive is its inverse, and a combination truck needs more than twice the gap the rules gave every vehicle', () => {
    for (const v of [0, 3, 8])
      for (const t of [1, 3, 6]) expect(timeToDrive(car(v), reach(car(v), t))).toBeCloseTo(t, 6);
    const semi = place(sim, 'NL', sim.TURN.NL!.stop, 'semi');
    const auto = place(sim, 'NL', sim.TURN.NL!.stop, 'car');
    // How far each has to go to be clear of the southbound lane it crosses: to the crossing, its length, a sweep.
    const nl = sim.G.crossings!.NL.find((c) => c.path === 'SB')!;
    const cross = nl.at - sim.TURN.NL!.stop;
    expect(toClear(sim.context, auto, 'NL', 'SB')).toBeCloseTo(cross + auto.len + nl.clear, 6);
    expect(toClear(sim.context, semi, 'NL', 'SB')).toBeCloseTo(cross + semi.len + nl.clear, 6);
    // A car needs about the gap the rules always gave it; the truck more than twice that.
    const forCar = gapNeeded(sim.context, auto, toClear(sim.context, auto, 'NL', 'SB'));
    expect(forCar).toBeGreaterThanOrEqual(sim.K.gapLeft);
    expect(forCar).toBeLessThan(sim.K.gapLeft + 1);
    expect(gapNeeded(sim.context, semi, toClear(sim.context, semi, 'NL', 'SB'))).toBeGreaterThan(2 * sim.K.gapLeft);
    expect(gapNeeded(sim.context, undefined, 40)).toBe(sim.K.gapLeft);
    expect(gapNeeded(sim.context, auto, undefined)).toBe(sim.K.gapLeft);
    // A turn into Temple Street is measured from where it leaves Sweetwater Road.
    const sb = place(sim, 'SB', sim.G.twWaitPoint, 'car', 'TW');
    const tw = sim.G.crossings!.TW.find((c) => c.path === 'NB')!;
    expect(toClear(sim.context, sb, 'TW', 'NB')).toBeCloseTo(
      sim.SWITCH.TW!.at - sim.G.twWaitPoint + tw.at + sb.len + tw.clear,
      6,
    );
  });

  it('covers: a vehicle is on its own path from bumper to bumper, and on the path it has just left', () => {
    const s = engine(1);
    const K = s.K;
    const v = place(s, 'SB', K.tlMerge + 3, 'semi');
    v.origin = 'TL';
    // Its front is 3 m past the join; the rest of its 22.4 m is still on the Temple Street turn.
    expect(covers(s.context, v, 'SB', K.tlMerge + 1, 1)).toBe(true);
    expect(covers(s.context, v, 'TL', K.tlEnd - 10, 1)).toBe(true);
    expect(covers(s.context, v, 'TL', K.tlEnd - 25, 1)).toBe(false);
    const short = place(s, 'SB', K.tlMerge + 8, 'car');
    short.origin = 'TL';
    expect(covers(s.context, short, 'TL', K.tlEnd - 1, 0.5)).toBe(false);
  });
});

describe('KI-41: a permissive left and the queue the same green releases', () => {
  /** An eastbound left at its stop line and a westbound car at its own, US 78 green, the left arrow red. */
  function pair(add: CorrectionId[]) {
    const sim = engine(1, add);
    const o = observeCompliance(sim, paths);
    const left = place(sim, 'EL', sim.TURN.EL!.stop);
    const through = place(sim, 'WB0', sim.K.xWB);
    let turnedAt = -1;
    let passedAt = -1;
    for (let i = 0; i < 20 * 40; i++) {
      o.step();
      if (turnedAt < 0 && left.x > sim.TURN.EL!.stop + 0.3) turnedAt = sim.S.t;
      if (passedAt < 0 && through.x - through.len > sim.G.wbConflictForEL) passedAt = sim.S.t;
    }
    return { o, turnedAt, passedAt };
  }

  it('3.0.0: the left starts beside the standing car and the two meet in the intersection', () => {
    const r = pair([]);
    expect(r.turnedAt).toBeGreaterThan(0);
    expect(r.turnedAt).toBeLessThan(r.passedAt);
    expect(r.o.yieldFailures).toHaveLength(1);
    const f = r.o.yieldFailures[0];
    expect([f.a.movement, f.a.entry, f.b.movement, f.b.entry]).toEqual(['EB:EL', 'permissive', 'WB:through', 'green']);
    expect(f.depth).toBeGreaterThan(0.5);
  });

  it('with KI-41: the left waits until the car has passed, then turns; nothing overlaps', () => {
    const r = pair(['KI-41']);
    expect(r.passedAt).toBeGreaterThan(0);
    expect(r.turnedAt).toBeGreaterThan(r.passedAt - 1);
    expect(r.o.yieldFailures).toHaveLength(0);
    expect(r.o.counts().unauthorized).toBe(0);
  });
});

describe('KI-41: nobody drives into a vehicle that is across its path', () => {
  /** A vehicle broken down in the middle of its left turn, across the westbound lanes, and a westbound car on green. */
  function across(add: CorrectionId[]) {
    const sim = engine(1, add);
    const o = observeCompliance(sim, paths);
    const cross = sim.G.crossings!.EL.find((c) => c.path === 'WB0')!;
    const stuck = place(sim, 'EL', cross.at + 1.5, 'su');
    stuck.stall = { x: stuck.x, until: 1e9 };
    const through = place(sim, 'WB0', sim.K.xWB - 60);
    let furthest = 0;
    for (let i = 0; i < 20 * 40; i++) {
      o.step();
      furthest = Math.max(furthest, through.x);
    }
    return { sim, o, cross, through, furthest };
  }

  it('3.0.0: the car drives through the stopped truck', () => {
    const r = across([]);
    expect(r.furthest).toBeGreaterThan(r.cross.otherAt + 10);
    expect(r.o.yieldFailures.length).toBeGreaterThan(0);
  });

  it('with KI-41: the car stops short of it and stays there', () => {
    const r = across(['KI-41']);
    expect(r.furthest).toBeLessThan(r.cross.otherAt - r.cross.otherClear);
    expect(r.through.v).toBe(0);
    expect(r.o.yieldFailures).toHaveLength(0);
  });
});

describe('KI-41: the observer names the cause when a southbound vehicle holds short of one across its path', () => {
  /**
   * Stage 4: a southbound car is let into the zone, and once it is past Temple Street a truck breaks down in its
   * eastbound left, across the southbound lanes ahead of it.
   */
  function held(add: CorrectionId[]) {
    const sim = engine(4, add);
    // US 78 keeps its usual minimum here, so that the southbound car is let in.
    sim.K.mainMin = engineWith('3.0.0', { add }).K.mainMin;
    const o = observeCompliance(sim, paths);
    const cross = sim.G.crossings!.SB.find((c) => c.path === 'EL')!;
    // Placed at rest short of the zone, so that its start from rest is not a stop in the zone.
    const car = place(sim, 'SB', sim.K.tLine - 40);
    for (let i = 0; i < 20 * 300 && car.x < sim.K.tLine + 5; i++) o.step();
    expect(car.x).toBeGreaterThanOrEqual(sim.K.tLine + 5);
    const stuck = place(sim, 'EL', cross.otherAt + 1, 'su');
    stuck.stall = { x: stuck.x, until: 1e9 };
    o.advance(120);
    const mine = o.zoneStanding().find((z) => z.id === car.id);
    return { sim, car, cross, causes: Object.keys(mine?.byCause ?? {}) };
  }

  it('with KI-41: the car stands in the US 78 box short of the truck, and its stop is put down to the truck', () => {
    const r = held(['KI-41']);
    expect(r.car.path).toBe('SB');
    expect(r.car.v).toBe(0);
    expect(r.car.x).toBeGreaterThan(r.sim.K.xLine + 1);
    expect(r.car.x).toBeLessThan(r.cross.at - r.cross.clear);
    expect(r.causes).toContain('a vehicle is across the lane ahead');
    expect(r.causes).not.toContain('unexplained');
  });
});

describe('KI-41: a vehicle that has passed every crossing is in the way of nobody', () => {
  /**
   * A northbound car standing at the bar before the track, 1.5 m past the intersection: its rear is 3 m inside the
   * junction outline and 5 m past the last lane that crosses its path. An eastbound car waits at its stop line on
   * green, and a southbound left waits at its own for the signal.
   */
  function standing(add: CorrectionId[]) {
    const sim = engine(1, add);
    sim.K.mainMin = 18;
    const K = sim.K;
    const nb = place(sim, 'NB', K.nbRR);
    nb.stall = { x: K.nbRR, until: 1e9 };
    const east = place(sim, 'EB0', K.xEB);
    const left = place(sim, 'SB', K.xLine, 'car', 'SL');
    let eastWent = -1;
    let leftWent = -1;
    let greenAgain = false;
    let sawRed = false;
    for (let i = 0; i < 20 * 150; i++) {
      sim.step();
      if (eastWent < 0 && east.x > K.xEB + 1) eastWent = sim.S.t;
      if (leftWent < 0 && left.path !== 'SB') leftWent = sim.S.t;
      if (sim.S.heads.M.s === 'R') sawRed = true;
      else if (sawRed && sim.S.heads.M.s === 'G') greenAgain = true;
    }
    return { sim, nb, eastWent, leftWent, greenAgain, sawRed };
  }

  it('the standing car is inside the outline and past the last crossing of its path', () => {
    const { sim, nb } = standing([]);
    const last = Math.max(...sim.G.crossings!.NB.filter((c) => c.at < sim.K.nbBoxEnd).map((c) => c.at));
    expect(nb.x - nb.len).toBeLessThan(sim.K.nbBoxEnd);
    expect(nb.x - nb.len - last).toBeGreaterThan(5);
  });

  it('3.0.0: the southbound left never turns, US 78 never gets its green back and the eastbound car never goes', () => {
    const r = standing([]);
    expect(r.eastWent).toBe(-1);
    expect(r.leftWent).toBe(-1);
    expect(r.sawRed).toBe(true);
    expect(r.greenAgain).toBe(false);
  });

  it('with KI-41: the left turns on its green, US 78 gets its green back and the eastbound car goes', () => {
    const r = standing(['KI-41']);
    // Sweetwater is served first (the left is waiting on its detector), then US 78 gets its green back.
    expect(r.leftWent).toBeGreaterThan(0);
    expect(r.greenAgain).toBe(true);
    expect(r.eastWent).toBeGreaterThan(r.leftWent);
    expect(r.eastWent).toBeLessThan(60);
  });
});

describe('KI-41: a left out of Temple Street that cannot be completed (stop control)', () => {
  /** A vehicle at the Temple Street stop sign turning left while the southbound signal at US 78 is red. */
  function temple(type: VehicleTypeName, add: CorrectionId[]) {
    const sim = engine(1, add);
    const o = observeCompliance(sim, paths);
    const v = sim.add('TL', type, { turn: 'L' })!;
    v.x = sim.K.tStop - 5;
    // A northbound car that comes by once the Temple Street vehicle has had time to turn.
    let nb: Vehicle | null = null;
    let acrossFor = 0;
    for (let i = 0; i < 20 * 150; i++) {
      if (i === 20 * 45) nb = place(sim, 'NB', sim.K.nbBoxEnd + 1);
      o.step();
      const cross = sim.G.crossings!.TL.find((c) => c.path === 'NB')!;
      if (v.v < 0.05 && covers(sim.context, v, 'TL', cross.at, cross.clear)) acrossFor += sim.K.dt;
    }
    return { sim, o, v, nb: nb!, acrossFor };
  }

  it('3.0.0: a combination truck turns, stops at the bar at the track with its trailer across the northbound lane, and a northbound car drives through it', () => {
    const r = temple('semi', []);
    expect(r.v.path).toBe('SB');
    expect(r.v.x).toBeCloseTo(r.sim.K.rrLine, 1);
    expect(r.acrossFor).toBeGreaterThan(30);
    expect(r.o.yieldFailures.length).toBeGreaterThan(0);
  });

  it('with KI-41: the truck does not start a left it cannot finish; after a minute it turns right, as a blocked driver does', () => {
    const r = temple('semi', ['KI-41']);
    expect(r.acrossFor).toBe(0);
    expect(r.o.yieldFailures).toHaveLength(0);
    expect(['TR', 'NB']).toContain(r.v.path);
    expect(r.sim.S.log.some((l) => /gave up on the left turn/.test(l.text))).toBe(true);
  });

  it('with KI-41: a bus, which can stand at that bar clear of the northbound lane, still turns left', () => {
    const r = temple('bus', ['KI-41']);
    expect(r.v.path).toBe('SB');
    expect(r.acrossFor).toBe(0);
    expect(r.o.yieldFailures).toHaveLength(0);
  });
});

describe('KI-42: where a southbound driver stops to leave Temple Street clear (stages 1 to 3)', () => {
  /** A queue standing back from the bar at the track into the boxed lane, and a southbound car arriving behind it. */
  function arrive(add: CorrectionId[], turn = '') {
    const sim = engine(1, add);
    const K = sim.K;
    const first = place(sim, 'SB', K.rrLine);
    first.stall = { x: K.rrLine, until: 1e9 };
    place(sim, 'SB', K.rrLine - 6.8);
    place(sim, 'SB', K.rrLine - 13.6);
    const v = place(sim, 'SB', K.tLine - 60, 'car', turn);
    sim.advance(60);
    return { v, K, G: sim.G };
  }

  it('3.0.0: 2.6 m past the painted bar, where a left into Temple Street begins', () => {
    const r = arrive([]);
    expect(r.v.x).toBeCloseTo(r.G.twWaitPoint, 2);
    expect(r.v.x - r.K.tLine).toBeGreaterThan(2.5);
  });

  it('with KI-42: at the bar', () => {
    const r = arrive(['KI-42']);
    expect(r.v.x).toBeCloseTo(r.K.tLine, 2);
  });

  it('with KI-42: a driver turning left into Temple Street still pulls up to the turn', () => {
    const r = arrive(['KI-42'], 'TW');
    expect(r.v.path === 'TW' || r.v.x > r.K.tLine + 2).toBe(true);
  });

  /** The same queue, and a southbound car already close to the bar and moving: `short` metres short at `speed`. */
  function late(add: CorrectionId[], short: number, speed: number) {
    const sim = engine(1, add);
    const K = sim.K;
    const first = place(sim, 'SB', K.rrLine);
    first.stall = { x: K.rrLine, until: 1e9 };
    place(sim, 'SB', K.rrLine - 6.8);
    place(sim, 'SB', K.rrLine - 13.6);
    const v = place(sim, 'SB', K.tLine - short);
    v.v = speed;
    sim.advance(30);
    return { v, K, G: sim.G, hard: sim.S.counters.hard };
  }

  for (const [short, speed] of [
    [2, 6],
    [3, 7],
  ])
    it(`KI-42 alone: a driver ${short} m short of the bar at ${speed} m/s, too late for it, stops in the mouth of Temple Street`, () => {
      const r = late(['KI-42'], short, speed);
      expect(r.v.x - r.G.twWaitPoint).toBeGreaterThan(1);
    });

  for (const [short, speed] of [
    [2, 6],
    [3, 7],
  ])
    it(`with KI-57: the same driver stops where drivers stopped before KI-42 (${short} m, ${speed} m/s)`, () => {
      const r = late(['KI-42', 'KI-57'], short, speed);
      expect(r.v.x).toBeCloseTo(r.G.twWaitPoint, 2);
      expect(r.hard).toBe(0);
    });

  it('KI-76: braking just beyond the north bar uses the downstream fallback', () => {
    const r = late(['KI-42', 'KI-57', 'KI-76'], 2.65, 6);
    expect(r.v.x).toBeCloseTo(r.G.twWaitPoint, 1);
  });
  it('with KI-57: a driver with room to stop still stops at the bar', () => {
    const r = late(['KI-42', 'KI-57'], 10, 10);
    expect(r.v.x).toBeCloseTo(r.K.tLine, 2);
  });
});

describe('KI-56: a left out of Temple Street held at the red southbound signal (stages 1 to 3)', () => {
  /**
   * A southbound left onto US 78 standing at the red southbound signal, having come out of Temple Street or down
   * Sweetwater Road, and a northbound car stopped at its red signal to turn right on red into the same lane.
   */
  function rightOnRed(add: CorrectionId[], origin: 'TL' | 'SB'): { turned: number | null; red: boolean } {
    const sim = engine(1, add);
    const K = sim.K;
    const left = place(sim, 'SB', K.xLine, 'car', 'SL');
    left.origin = origin;
    const right = place(sim, 'NB', K.nbLine - 0.1, 'car', 'NR');
    let turned: number | null = null;
    for (let i = 0; i < 20 * 60 && turned === null; i++) {
      sim.step();
      if (right.path !== 'NB') turned = sim.S.t;
    }
    // Both signals stayed red: US 78 keeps its green for the whole test.
    return { turned, red: sim.S.heads.XS.s === 'R' && sim.S.heads.XN.s === 'R' };
  }

  it('with KI-41: a left that came down Sweetwater Road is held, and the right turns on red', () => {
    const r = rightOnRed(['KI-41'], 'SB');
    expect(r.red).toBe(true);
    expect(r.turned).not.toBeNull();
  });

  it('with KI-41: a left out of Temple Street at the same place keeps the right waiting for the whole minute', () => {
    const r = rightOnRed(['KI-41'], 'TL');
    expect(r.red).toBe(true);
    expect(r.turned).toBeNull();
  });

  it('with KI-41 and KI-56: the left out of Temple Street is held like the other, and the right turns as soon', () => {
    const r = rightOnRed(['KI-41', 'KI-56'], 'TL');
    expect(r.red).toBe(true);
    expect(r.turned).toBe(rightOnRed(['KI-41'], 'SB').turned);
  });
});

describe('KI-73: simultaneous westbound left and northbound right by articulated trucks', () => {
  function pair(stage: number, remove: CorrectionId[]) {
    const sim = engineWith('3.0.1', { remove });
    sim.setStage(stage);
    const S = sim.S;
    S.flags.external = true;
    S.t = 10;
    S.ph = 'ML';
    S.st4 = 'ML';
    S.heads.M.s = 'R';
    S.heads.ML.s = 'G';
    S.heads.ML.since = S.lastL = S.t;
    const left = sim.add('WL', 'semi')!;
    const right = sim.add('NB', 'semi', { turn: 'NR' })!;
    left.x = sim.TURN.WL!.stop;
    right.x = sim.K.nbLine;
    left.v = right.v = 0;
    right.rtT = 1;
    // The driver turning on red would start just before the one on the arrow.
    left.rf = 1.1;
    right.rf = 0.85;
    sim.advance(3);
    const positionAtStart = right.x;
    sim.advance(57);
    return { left, right, positionAtStart, line: sim.K.nbLine };
  }

  it.each([1, 4])('stage %i: the protected left clears, then the right can finish', (stage) => {
    const before = pair(stage, ['KI-73', 'KI-81', 'KI-82']);
    expect(before.left).toMatchObject({ path: 'WL', v: 0 });
    expect(before.right).toMatchObject({ path: 'NR', v: 0 });
    // Check the original yield rule alone and with the wider tractor paths and KI-82.
    for (const after of [pair(stage, ['KI-81', 'KI-82']), pair(stage, ['KI-82']), pair(stage, [])]) {
      expect(after.positionAtStart).toBe(after.line);
      expect(after.left.path).toBe('SB');
      expect(after.right.path).toBe('EB0');
    }
  });
});

describe('follow-up of the 3.0.1 conflict review', () => {
  it('KI-73: yield to a semi with a permissive gap before it starts', () => {
    const sim = engine(1, ['KI-73']);
    const right = place(sim, 'NB', sim.K.nbLine, 'semi', 'NR');
    right.rtT = 1;
    const left = place(sim, 'WL', sim.TURN.WL!.stop, 'semi');
    expect(nrOK(sim.context, right)).toBe(false);
    left.x = sim.G.wlLoop[0] - 1;
    expect(nrOK(sim.context, right)).toBe(true);
  });
  it('KI-74: brake for a block beyond a moving leader after entry', () => {
    const sim = engine(1, ['KI-37', 'KI-74']);
    const v = place(sim, 'EB0', sim.K.xEB + 2);
    v._look = {
      t: sim.S.t,
      x: v.x,
      path: v.path,
      reach: 100,
      found: { path: 'ER', x: v.x + 5, len: 0, v: 6, block: v.x + 9 },
    };
    expect(limitFor(sim.context, v)).toBeCloseTo(v.x + 9 - v.T.gap);
    expect(v._lv).toBe(6);
  });
  it('KI-75: a semi still occupies the conflict after its front passes', () => {
    const sim = engine(1, ['KI-75']);
    const at = sim.G.nbTempleConflict;
    const semi = place(sim, 'NB', at + 3, 'semi');
    expect(northboundInTheWay(sim.context, semi, at, 2, 4)).toBe(true);
    semi.x = at + semi.len + 1;
    expect(northboundInTheWay(sim.context, semi, at, 2, 4)).toBe(false);
    const turn = place(sim, 'TL', sim.K.tStop, 'car', 'R');
    semi.x = sim.G.trMergeExisting + 3;
    expect(templeBlocked(sim.context, turn, false)).toBe(true);
    semi.x = sim.K.nbTLine + semi.len + 3;
    expect(templeBlocked(sim.context, turn, false)).toBe(true);
    turn.turn = 'L';
    expect(templeBlocked(sim.context, turn, false)).toBe(false);
    semi.x = sim.K.nbTLine + semi.len - 1;
    expect(templeBlocked(sim.context, turn, false)).toBe(true);
  });
  it('reset discards a previous phase hold', () => {
    const sim = engineWith('3.0.1', {});
    sim.step();
    expect(sim.S.held).toBeDefined();
    sim.reset();
    expect(sim.S.held).toBeUndefined();
  });
});

describe('KI-78 southbound clearance under braking', () => {
  function queue(stage: number, speed: number, remove: CorrectionId[] = []) {
    const sim = engineWith('3.0.1', { remove });
    sim.setStage(stage);
    sim.S.flags.external = true;
    const { K, S } = sim;
    const southbound = stage === 4 ? S.heads.TS : S.heads.XS;
    S.heads.M.s = 'R';
    southbound.s = 'G';
    const lead = place(sim, 'SB', K.trkS + 10);
    const car = place(sim, 'SB', K.rrLine - 1);
    lead.x = K.trkS + car.len + car.T.gap + lead.len - 0.4;
    lead.v = speed;
    car.cautious = true;
    return { sim, K, car, southbound, limit: () => limitFor(sim.context, car) };
  }

  it('uses the Stage 4 XS rule without KI-79 and switches to Temple only with KI-79', () => {
    const off = queue(4, 3.9, ['KI-79']);
    const current = queue(4, 3.9);
    for (const q of [off, current]) {
      q.sim.S.heads.XS.s = 'R';
      expect(q.limit() > q.K.rrLine).toBe(q === current);
      q.sim.S.heads.M.s = 'G';
      expect(q.limit()).toBe(q.K.rrLine);
      q.southbound.s = 'R';
      q.sim.S.heads.XS.s = 'G';
      expect(q.limit() > q.K.rrLine).toBe(q !== current);
    }
  });

  for (const stage of [1, 2, 3, 4]) {
    it('releases a moving queue only with projected storage at stage ' + stage, () => {
      const q = queue(stage, 3.9);
      expect(q.limit()).toBeGreaterThan(q.K.rrLine);
      expect(queue(stage, 3.9, ['KI-78']).limit()).toBe(q.K.rrLine);
      expect(queue(stage, 0).limit()).toBe(q.K.rrLine);
      expect(queue(stage, 1).limit()).toBe(q.K.rrLine);
      q.sim.S.pre = { start: q.sim.S.t - 60, phase: 'hold', clearAt: q.sim.S.t + 60 };
      expect(q.limit()).toBe(q.K.rrLine);
      q.sim.S.pre = null;
      q.sim.S.flags.blocked = true;
      q.sim.K.blockAt = q.K.boxS + 1;
      expect(q.limit()).toBe(q.K.rrLine);
      q.sim.S.flags.blocked = false;
      q.southbound.s = 'R';
      // All-red alone does not authorize a release.
      expect(q.limit()).toBe(q.K.rrLine);
      q.sim.S.heads.M.s = 'G';
      expect(q.limit()).toBe(q.K.rrLine);
      q.sim.S.heads.M.s = 'R';
      q.southbound.s = 'G';
      q.car.mustStop = true;
      expect(q.limit()).toBe(q.K.rrLine);
    });
  }
});

it('KI-83: a semi joining EB0 from NR does not strand a committed WL upstream of the join', () => {
  for (const fixed of [false, true]) {
    const sim = engineWith('3.0.1', { remove: fixed ? [] : ['KI-83'] });
    sim.setStage(4);
    const left = place(sim, 'WL', 384.64);
    const truck = place(sim, 'EB0', 342.5, 'semi');
    truck.from = 'NR';
    const nr = sim.TURN.NR!;
    expect(covers(sim.context, truck, 'NR', nr.end - 2, 0.1)).toBe(true);
    expect(covers(sim.context, truck, 'EB0', nr.at, 0.1)).toBe(true);
    expect(covers(sim.context, truck, 'EB0', 333.6, 2.55)).toBe(!fixed);
    if (fixed) expect(acrossAhead(sim.context, left)).toBeNull();
    else expect(acrossAhead(sim.context, left)).toBeCloseTo(387.02);
    delete truck.from;
    expect(acrossAhead(sim.context, left)).toBeCloseTo(387.02);
  }
});
