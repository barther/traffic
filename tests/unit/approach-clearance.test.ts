import { limitFor, nrOK } from '../../src/simulation/behavior.ts';
import { readCalls } from '../../src/simulation/detection.ts';
import { ctl4, go, mainDone } from '../../src/signals/controller.ts';
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { bodiesAt, touching } from '../../src/simulation/ground.ts';
import { leaderOf } from '../../src/simulation/routing.ts';

function setup(version: '3.1.7' | '3.1.8' = '3.1.8') {
  const sim = createSim({ version });
  sim.S.profile = '2023AM';
  sim.setStage(4);
  sim.S.flags.traffic = 0;
  return sim;
}

describe('KI-95: eastbound right-turn taper', () => {
  it.each(['3.1.7', '3.1.8'] as const)('replays the stationary truck pair from AM 123457 in %s', (version) => {
    const sim = setup(version);
    const c = sim.context;
    const truck = sim.add('EB0', 'su')!;
    Object.assign(truck, { x: 257.75, v: 0 });
    const right = sim.add('ER', 'semi')!;
    Object.assign(right, { path: 'ER', turn: '', x: 262.09375, v: 0 });
    // The trailer is still in the taper. A car behind it must still queue.
    const car = sim.add('EB0', 'car')!;
    car.x = sim.SWITCH.ER!.at - car.T.gap;
    expect(leaderOf(c, car)?.path).toBe('ER');
    for (let i = 0; i < 12 / sim.K.dt; i++) {
      sim.step();
      const trailer = bodiesAt(c, right, right.x);
      expect(bodiesAt(c, truck, truck.x).some((a) => trailer.some((b) => touching(a, b, 0)))).toBe(false);
    }
    if (version === '3.1.7') {
      expect(truck.x).toBe(257.75);
      expect(right.x).toBe(262.09375);
    } else {
      expect(truck.x).toBeGreaterThan(sim.SWITCH.ER!.full! + truck.len);
      expect(right.x - right.len).toBeGreaterThan(sim.SWITCH.ER!.full!);
    }
  });
});

describe('KI-96: northbound right on red during protected turns', () => {
  it.each(['3.1.7', '3.1.8'] as const)('checks both entries into the eastbound receiving lane in %s', (version) => {
    const { sim, right } = rightOnRed(version, 'car');
    const left = sim.add('SB', 'car', { turn: 'SL' })!;
    Object.assign(left, { x: sim.K.tLine, v: 0 });
    const { heads } = sim.S;
    heads.TS.s = 'R';
    heads.TSL = { s: 'R', since: 0 };
    expect(nrOK(sim.context, right)).toBe(true);
    heads.TSL.s = 'G';
    expect(nrOK(sim.context, right)).toBe(version === '3.1.7');
    left.turn = 'TW';
    expect(nrOK(sim.context, right)).toBe(true);
    left.turn = 'SL';
    left.x += 2;
    heads.TSL.s = 'R';
    expect(nrOK(sim.context, right)).toBe(version === '3.1.7');
  });

  it('holds an adjacent large right at red, then lets an unavoidable right clear first', () => {
    const { sim, right } = rightOnRed('3.1.8', 'su');
    const left = sim.add('NL', 'car')!;
    Object.assign(left, { path: 'NL', turn: '', x: sim.TURN.NL!.stop, v: 0 });
    sim.S.heads.NLA.s = 'G';
    expect(nrOK(sim.context, right)).toBe(false);
    expect(limitFor(sim.context, left)).toBeGreaterThan(left.x);
    right.v = 2;
    expect(limitFor(sim.context, left)).toBe(left.x);
    sim.S.heads.NLA.s = 'R';
    right.v = 0;
    expect(nrOK(sim.context, right)).toBe(true);
  });
});

function rightOnRed(version: '3.1.7' | '3.1.8', type: 'car' | 'su') {
  const sim = setup(version);
  const right = sim.add('NB', type, { turn: 'NR' })!;
  Object.assign(right, { x: sim.K.nbLine, v: 0, rtT: 1 });
  sim.S.heads.XN.s = 'R';
  sim.S.heads.M.s = 'R';
  return { sim, right };
}

describe('KI-97: allow time for queued phases', () => {
  it('reserves a change interval for a protected southbound call with Temple waiting', () => {
    const sim = setup();
    const { context: c, S, K } = sim;
    S.t = 100;
    S.heads.M = { s: 'G', since: S.t - K.mainMin };
    S.lastM = S.t;
    const left = sim.add('WL', 'car')!;
    Object.assign(left, { path: 'WL', turn: '', x: sim.TURN.WL!.stop, v: 0, st: 37 });
    const temple = sim.add('TL', 'car')!;
    Object.assign(temple, { x: K.tStop, v: 0 });
    readCalls(c);
    expect(mainDone(c)).toBe(false);
    const south = sim.add('SB', 'car', { turn: 'SL' })!;
    Object.assign(south, { x: K.tLine, v: 0 });
    readCalls(c);
    expect(mainDone(c)).toBe(true);
    S.heads.M.since += K.dt;
    expect(mainDone(c)).toBe(false);
    S.heads.M.since -= K.dt;
    S.preEndT = S.t - 1;
    expect(mainDone(c)).toBe(false);
  });

  it.each(['car', 'su'] as const)('accounts for a staggered Temple start beside a %s', (type) => {
    const sim = setup();
    const { context: c, S, K } = sim;
    S.t = 100;
    go(c, 'SW');
    S.heads.M.s = 'R';
    S.heads.TS.s = S.heads.XN.s = 'G';
    S.rings = { south: false, north: false, through: S.t - K.entryMin, lastNorth: S.t, lastSouth: S.t };
    const north = sim.add('NB', 'car')!;
    Object.assign(north, { x: K.nbLine, v: 0 });
    const left = sim.add('TL', 'car')!;
    Object.assign(left, { x: K.tStop, v: 0, st: 70 });
    const right = sim.add('TR', type)!;
    Object.assign(right, { path: 'TR', turn: '', x: K.trStop, v: 0, st: 20 });
    ctl4(c, readCalls(c));
    expect(S.st4).toBe(type === 'su' ? 'CLR' : 'SW');
  });
});
