import timing from '../../data/timing/path-a.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { applyPlan } from '../../src/ui/controls.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { limitFor, nrOK } from '../../src/simulation/behavior.ts';
import { readCalls } from '../../src/simulation/detection.ts';
import { ctl4, go, mainDone } from '../../src/signals/controller.ts';
import { updateHeads } from '../../src/signals/indications.ts';
import { movementPermission } from '../../src/signals/permissions.ts';
import { sbArrowFace } from '../../src/signals/display.ts';
import { callObservedTrain } from '../../src/signals/preemption.ts';
import { sweptObjects, sweptPathAudit } from '../../scripts/site/swept-path-audit.ts';
import { bodiesAt, noteLeg, onLine, touching } from '../../src/simulation/ground.ts';
import { pathAData } from '../../scripts/geometry/site-geometry.ts';
import { leaderOf } from '../../src/simulation/routing.ts';
import { bay } from '../../src/simulation/path-a.ts';

function proposed(profile = '2023AM') {
  const sim = createSim({ version: '3.1.0' });
  sim.S.profile = profile;
  sim.setStage(4);
  return sim;
}
describe('Path A', () => {
  it.each(['3.1.0', '3.1.1', '3.1.2', '3.1.6', '3.1.7'] as const)(
    'preserves selected plans outside Stage 4 in %s',
    (version) => {
      const sim = createSim({ version });
      for (const stage of [1, 2, 3]) {
        sim.setStage(stage);
        applyPlan(sim.K, stage === 2 ? 'S2023AM' : 'P2023PM', sim.behavior);
        const selected = { ...sim.K };
        sim.setStage(stage);
        expect(sim.K).toEqual(selected);
        sim.K.mainMax = 123;
        sim.setStage(stage);
        expect(sim.K.mainMax).toBe(123);
        sim.setStage(4);
        expect(sim.K.mainMax).not.toBe(123);
        sim.setStage(4);
        sim.setStage(stage);
        expect(sim.K).toEqual({ ...selected, mainMax: 123 });
      }
    },
  );
  it('restores the original site and stage 1 traces after changing stages', () => {
    const old = createSim({ version: '3.0.1' });
    const next = proposed();
    expect(next.G.ground!.lines.SBL).toEqual(bay.lines.SBL);
    for (const sim of [old, next]) {
      sim.S.profile = '2023AM';
      sim.setStage(1);
      sim.S.flags.traffic = 3;
      sim.advance(40);
    }
    expect(next.G).toEqual(old.G);
    expect(next.K).toEqual(old.K);
    expect(next.S.heads).toEqual(old.S.heads);
    expect(next.S.veh).toEqual(old.S.veh);
  });
  it('keeps both peaks unrestricted and the two calls independent', () => {
    for (const sim of [proposed(), proposed('2023PM')]) {
      expect(sim.K).toMatchObject({ noTW: false, noSBL: false, noSL: false, nlProt: true, split: false });
      const v = sim.add('SB', 'car', { turn: 'SL' })!;
      v.x = sim.K.tLine;
      expect(readCalls(sim.context)).toMatchObject({ a: false, sl: true });
      v.turn = 'TW';
      expect(readCalls(sim.context)).toMatchObject({ a: false, sl: true });
      v.turn = 'SR';
      expect(readCalls(sim.context)).toMatchObject({ a: true, sl: false });
    }
  });
  it.each([
    [true, true],
    [true, false],
    [false, true],
  ])('starts compatible rings for SL=%s NL=%s', (sl, nl) => {
    const { context: c, S } = proposed();
    go(c, 'SW');
    const w = ctl4(c, { ...readCalls(c), sl, nl });
    expect(w).toEqual({ [sl ? 'TSL' : 'XN']: 1, [nl ? 'NLA' : 'TS']: 1 });
    S.heads.M.s = 'R';
    S.heads.M.since = -20;
    updateHeads(c, w, false);
    expect(sbArrowFace(S)).toBe(sl ? 'G' : 'R');
    for (const k of ['SL', 'TW']) expect(movementPermission(c, k)).toBe(sl ? 'protected' : 'stop');
  });
  it('interlocks the opposing through movement until yellow and all-red finish', () => {
    const { context: c, S, K } = proposed();
    Object.assign(S.heads.TSL!, { s: 'G', since: -8 });
    Object.assign(S.heads.M, { s: 'R', since: -8 });
    updateHeads(c, { XN: 1 }, false);
    expect(S.heads.XN.s).toBe('R');
    S.t += K.yellow + 0.1;
    updateHeads(c, { XN: 1 }, false);
    expect(S.heads.XN.s).toBe('R');
    S.t += K.allRed + 0.1;
    updateHeads(c, { XN: 1 }, false);
    expect(S.heads.XN.s).toBe('G');
    expect(sbArrowFace(S)).toBe('R');
  });
  it.each(['SL', 'SR', ''])('clears a committed southbound %s before T3 passes', (turn) => {
    const sim = proposed();
    const v = sim.add('SB', 'car', { turn })!;
    v.x = sim.K.tLine + 2;
    v.v = 9;
    expect(callObservedTrain(sim.context, 'T3')).toBeTruthy();
    sim.advance(25);
    expect(v.path !== 'SB' || v.x - v.len > sim.K.trkS).toBe(true);
    for (const k of ['TS', 'TSL', 'TL', 'XN'] as const) expect(sim.S.heads[k]!.s).toBe('R');
    expect(sim.S.counters).toMatchObject({ stood: 0, blockages: 0 });
  });
  it('regenerates the proposed centre and Temple lanes from the registered site', () => {
    expect(JSON.stringify(pathAData())).toEqual(JSON.stringify(bay));
  });
  it('projects a Temple turn from the same centre lane its body subsequently travels', () => {
    const sim = proposed();
    const v = sim.add('SB', 'car', { turn: 'TW' })!;
    const branch = sim.SWITCH.TW!.at;
    v.x = branch - 1;
    const forecast = bodiesAt(sim.context, v, branch + 2)[0];
    v.path = 'TW';
    v.turn = '';
    v.x = 2;
    noteLeg(sim.context, v, 'SB');
    const actual = bodiesAt(sim.context, v, 2)[0];
    expect(forecast.x).toBeCloseTo(actual.x, 5);
    expect(forecast.y).toBeCloseTo(actual.y, 5);
  });
  it('reproduces the late trailer conflict and checks the revised sweep to the end of the queue', () => {
    expect(sweptObjects(4, '3.1.0')).toEqual([]);
    expect(sweptPathAudit(4, '3.1.0').filter((x) => !x.clearance)).toEqual([
      { movement: 'TW', type: 'semi', standing: 'Temple Street', clearance: 0 },
    ]);
    expect(sweptObjects(4, '3.1.1')).toEqual([]);
    expect(sweptPathAudit(4, '3.1.1').filter((x) => !x.clearance)).toEqual([]);
  });
});

describe('KI-86: queue-responsive Path A timing', () => {
  function setup(profile = '2023PM', version: '3.1.0' | '3.1.1' = '3.1.1') {
    const sim = createSim({ version });
    sim.S.profile = profile;
    sim.setStage(4);
    const { S, K } = sim;
    S.t = K.mainMin + 1;
    S.heads.M = { s: 'G', since: 0 };
    S.lastM = S.t;
    return sim;
  }
  it('keeps earlier timing available and returns to normal after the rail window', () => {
    const old = setup('2023PM', '3.1.0');
    expect(old.K.mainMax).toBe(90);
    const sim = setup('2023AM');
    const { S, K } = sim;
    S.t = K.mainMax + 1;
    S.lastM = S.t;
    expect(mainDone(sim.context)).toBe(true);
    S.preEndT = 1;
    expect(mainDone(sim.context)).toBe(false);
    S.t = timing.revised.recoverySeconds + 1;
    S.lastM = S.t;
    expect(mainDone(sim.context)).toBe(true);
    sim.reset();
    expect(S.preEndT).toBeNull();
    expect(S.cyc.interrupt).toBeUndefined();
  });
  it('grants a second protected left only with spillback and upstream demand, without bypassing yellow', () => {
    const sim = setup();
    const { S, context: c, K } = sim;
    const sw = sim.SWITCH.EL!;
    const left = sim.add('EL', 'car')!;
    left.x = sw.full!;
    left.st = timing.revised.spillSeconds;
    const calls = { ...readCalls(c), el: true, nb: true };
    ctl4(c, calls);
    expect(S.st4).toBe('MAIN');
    const following = sim.add('EB0', 'car')!;
    following.x = sw.at - 4;
    S.flags.fault = true;
    ctl4(c, calls);
    expect(S.st4).toBe('MAIN');
    S.flags.fault = false;
    ctl4(c, calls);
    expect(S.st4).toBe('ML');
    expect(S.cyc.interrupt).toBeGreaterThan(K.mainMin);
    updateHeads(c, ctl4(c, calls), false);
    expect(S.heads.M.s).toBe('Y');
    expect(S.heads.ML.s).toBe('R');
    go(c, 'MAIN');
    S.heads.M = { s: 'G', since: 0 };
    ctl4(c, calls);
    expect(S.st4).toBe('MAIN');
    S.t = K.mainMax - S.cyc.interrupt! + 0.1;
    S.lastM = S.t;
    expect(mainDone(c)).toBe(true);
  });
  it('keeps the Temple right behind the bar while a semi starts its adjacent left', () => {
    const sim = setup();
    const { S, K } = sim;
    const semi = sim.add('TL', 'semi')!;
    semi.x = K.tStop - 3;
    semi.v = 4;
    const right = sim.add('TL', 'car', { turn: 'R' })!;
    right.path = 'TR';
    right.x = K.tStop - 21;
    right.v = 11;
    S.heads.M.s = 'R';
    S.heads.TR.s = 'G';
    S.heads.TL.s = 'G';
    expect(limitFor(sim.context, right)).toBe(K.tStop);
    expect(right.yielding).toBe(true);
    S.veh.splice(S.veh.indexOf(semi), 1);
    S.t += 1;
    expect(limitFor(sim.context, right)).toBeGreaterThan(K.tStop);
  });

  it('does not change the existing intersection or introduce any turn restrictions', () => {
    const sim = setup();
    expect(sim.K).toMatchObject({ noSBL: false, noSL: false, noTW: false });
    sim.setStage(1);
    const old = setup('2023PM', '3.1.0');
    old.setStage(1);
    expect(sim.K).toEqual(old.K);
    expect(sim.S.heads).toEqual(old.S.heads);
  });
});

describe('KI-87: US 78 storage and recovery service', () => {
  it('adds storage upstream of the Path A stop bars and restores the site on every stage change', () => {
    const sim = createSim({ version: '3.1.2' });
    const original = sim.G;
    const before = structuredClone(sim.SWITCH);
    const prior = createSim({ version: '3.1.1' });
    prior.setStage(4);
    for (let i = 0; i < 2; i++) {
      sim.setStage(4);
      const lines = sim.G.ground!.lines;
      for (const key of ['WL', 'EL', 'WR'] as const) {
        const sw = sim.SWITCH[key]!,
          stop = sim.TURN[key]!.stop;
        expect(stop - sw.at).toBeCloseTo(key === 'WL' ? 110 : key === 'WR' ? 95 : 150);
        expect(sw.full! - sw.at).toBeCloseTo(before[key]!.full! - before[key]!.at);
        expect(onLine(lines[key], stop).x).toBeCloseTo(onLine(prior.G.ground!.lines[key], stop).x);
        expect(onLine(lines[key], stop).y).toBeCloseTo(onLine(prior.G.ground!.lines[key], stop).y);
      }
      sim.setStage(1);
      expect(sim.G).toBe(original);
      expect(sim.SWITCH).toEqual(before);
    }
  });
  it('keeps the full-width bays apart from both through lanes, including on the bends', () => {
    const sim = createSim({ version: '3.1.2' });
    sim.setStage(4);
    const lines = sim.G.ground!.lines;
    for (const key of ['WL', 'EL', 'WR'] as const) {
      const sw = sim.SWITCH[key]!;
      for (const through of ['WB0', 'EB0']) {
        let nearest = Infinity;
        const lane = lines[through];
        for (let t = through === sw.from ? sw.full! : sw.at; t <= sim.TURN[key]!.stop; t += 0.5) {
          const p = onLine(lines[key], t);
          for (let j = 1; j < lane.d.length; j++) {
            const x = p.x - lane.x[j - 1],
              y = p.y - lane.y[j - 1];
            const dx = lane.x[j] - lane.x[j - 1],
              dy = lane.y[j] - lane.y[j - 1];
            const k = Math.min(1, Math.max(0, (x * dx + y * dy) / (dx * dx + dy * dy)));
            nearest = Math.min(nearest, Math.hypot(x - k * dx, y - k * dy));
          }
        }
        expect(nearest).toBeGreaterThan(3);
      }
    }
  });
  it.each(['3.1.2', '3.1.5'] as const)(
    'allows the extended protected left only during evening recovery and still gaps out in %s',
    (version) => {
      const sim = createSim({ version });
      const { S, context } = sim;
      S.profile = '2023PM';
      sim.setStage(4);
      const phase = (profile: string, release: number | null, demand: boolean, age = 20) => {
        S.profile = profile;
        S.t = 2000;
        S.preEndT = release;
        go(context, 'ML');
        S.heads.ML = { s: 'G', since: S.t - age };
        S.lastL = S.t - 4;
        ctl4(context, { ...readCalls(context), wl: demand });
        return S.st4;
      };
      expect(phase('2023PM', null, true)).toBe('MAIN');
      expect(phase('2023AM', 1900, true)).toBe('MAIN');
      expect(phase('2023PM', 1900, true)).toBe('ML');
      expect(phase('2023PM', 1900, true, 32)).toBe('MAIN');
      expect(phase('2023PM', 1900, false)).toBe('MAIN');
      expect(phase('2023PM', 200, true)).toBe('MAIN');
    },
  );
  it('waits at the northbound left bar for a bus starting its adjacent right', () => {
    const sim = createSim({ version: '3.1.2' });
    sim.setStage(4);
    const { S, K, context } = sim;
    S.heads.NLA.s = 'G';
    S.heads.XN.s = 'G';
    S.heads.M.s = 'R';
    const left = sim.add('NL', 'car')!;
    left.path = 'NL';
    left.turn = '';
    left.x = sim.TURN.NL!.stop - 8;
    const bus = sim.add('NB', 'bus', { turn: 'NR' })!;
    left.v = 6;
    bus.x = K.nbLine - 4;
    bus.v = 4;
    expect(limitFor(context, left)).toBe(sim.TURN.NL!.stop);
    expect(left.yielding).toBe(true);
    bus.turn = '';
    S.t += 1;
    expect(limitFor(context, left)).toBeGreaterThan(sim.TURN.NL!.stop);
  });
  it('holds the Temple left at the bar when a large right starts alongside', () => {
    const sim = createSim({ version: '3.1.2' });
    sim.setStage(4);
    const { S, K, context } = sim;
    S.heads.TL.s = S.heads.TR.s = 'G';
    S.heads.M.s = 'R';
    const left = sim.add('TL', 'car')!;
    left.x = K.tStop;
    left.v = 0;
    const truck = sim.add('TL', 'su', { turn: 'R' })!;
    truck.path = 'TR';
    truck.x = K.tStop;
    truck.v = 0;
    expect(limitFor(context, left)).toBe(K.tStop);
    expect(left.yielding).toBe(true);
    expect(limitFor(context, truck)).toBeGreaterThan(K.tStop);
  });
  it('keeps a northbound truck at red during an opposing protected westbound left', () => {
    const sim = createSim({ version: '3.1.2' });
    sim.setStage(4);
    const { S, K, context } = sim;
    S.heads.ML.s = 'G';
    S.heads.M.s = S.heads.XN.s = 'R';
    const truck = sim.add('NB', 'su', { turn: 'NR' })!;
    truck.x = K.nbLine;
    truck.v = 0;
    truck.rtT = 1;
    expect(nrOK(context, truck)).toBe(true);
    const car = sim.add('WB0', 'car', { turn: 'WL' })!;
    car.path = 'WL';
    car.turn = '';
    car.x = sim.TURN.WL!.stop;
    car.v = 0;
    expect(nrOK(context, truck)).toBe(false);
    S.heads.ML.s = 'R';
    expect(nrOK(context, truck)).toBe(true);
  });
  it('sweeps the widened layout clear of equipment and standing vehicles', () => {
    expect(sweptObjects(4, '3.1.2')).toEqual([]);
    expect(sweptPathAudit(4, '3.1.2').filter((x) => !x.clearance)).toEqual([]);
  });
});

describe('KI-90: combined Temple and highway layout', () => {
  it('keeps the fourth queued eastbound left out of the through lane while the train locks the turn', () => {
    for (const version of ['3.1.4', '3.1.5'] as const) {
      const sim = createSim({ version });
      sim.setStage(4);
      const stop = sim.TURN.EL!.stop;
      const { context } = sim;
      expect(callObservedTrain(context, 'T3')).toBe(true);
      for (let i = 0; i < 4; i++) {
        const v = sim.add('EB0', 'car', { turn: 'EL' })!;
        v.path = 'EL';
        v.x = stop - i * (v.len + v.T.gap);
        v.v = 0;
      }
      const leader = leaderOf(context, { path: 'EB0', x: stop - 35 });
      if (version === '3.1.4') expect(leader?.path).toBe('EL');
      else expect(leader).toBeNull();
    }
  });
  it('uses both designs together only in Stage 4 and restores the original bars and lanes', () => {
    const combined = createSim({ version: '3.1.5' });
    const base = structuredClone(combined.SWITCH),
      original = combined.G;
    const temple = createSim({ version: '3.1.4' }),
      wide = createSim({ version: '3.1.2' });
    for (const sim of [combined, temple, wide]) sim.setStage(4);
    expect(combined.K.tStop).toBe(temple.K.tStop);
    expect(combined.K.trStop).toBe(temple.K.trStop);
    for (const k of ['EL', 'WL', 'WR']) expect(combined.SWITCH[k]).toEqual(wide.SWITCH[k]);
    expect(combined.G.ground!.lines.EB0).toEqual(wide.G.ground!.lines.EB0);
    combined.setStage(1);
    expect(combined.G).toBe(original);
    expect(combined.K.trStop).toBeUndefined();
    expect(combined.SWITCH).toEqual(base);
  });
  it('clears standing vehicles and equipment with the combined truck sweeps', () => {
    expect(sweptObjects(4, '3.1.5')).toEqual([]);
    expect(sweptPathAudit(4, '3.1.5').filter((x) => x.clearance === 0 || x.movement === 'TW')).toEqual([]);
  });
});

describe('KI-91: ordinary service and clearance at the remote bar', () => {
  function setup(version: '3.1.5' | '3.1.6' | '3.1.7' = '3.1.6') {
    const sim = createSim({ version });
    sim.S.profile = '2023PM';
    sim.setStage(4);
    sim.S.t = 100;
    Object.assign(sim.S.heads.M, { s: 'R', since: 80 });
    return sim;
  }
  it.each(['3.1.6', '3.1.7'] as const)(
    'checks the path from Temple through the far edge of the US 78 box before granting NLA in %s',
    (version) => {
      const { S, K, context, add } = setup(version);
      const car = add('SB', 'car')!;
      car.x = (K.tLine + K.boxN) / 2;
      updateHeads(context, { NLA: 1 }, false);
      expect(S.heads.NLA.s).toBe('R');
      car.x = K.boxS + car.len - 0.1;
      updateHeads(context, { NLA: 1 }, false);
      expect(S.heads.NLA.s).toBe('R');
      car.x += 0.2;
      updateHeads(context, { NLA: 1 }, false);
      expect(S.heads.NLA.s).toBe('G');
    },
  );
  it('keeps the old grant reproducible and the new opposing left compatible', () => {
    const old = setup('3.1.5');
    old.add('SB', 'car')!.x = old.K.boxN + 2;
    updateHeads(old.context, { NLA: 1 }, false);
    expect(old.S.heads.NLA.s).toBe('G');
    const sim = setup();
    sim.add('SB', 'car', { turn: 'SL' })!.x = sim.K.tLine + 2;
    updateHeads(sim.context, { NLA: 1, TSL: 1 }, false);
    expect(sim.S.heads.NLA.s).toBe('G');
    expect(sim.S.heads.TSL!.s).toBe('G');
  });
  it.each(['TR', 'TL', 'EL', 'WL'] as const)('reserves time for a waiting %s at its own bar only', (path) => {
    const sim = setup();
    const { S, K, context } = sim;
    S.swStart = S.lastM = S.t;
    S.heads.M = { s: 'G', since: S.t - K.mainMin };
    S.calls.d = true;
    const v = sim.add(path, 'car')!;
    v.path = path;
    const stop = path === 'TR' ? K.trStop! : path === 'TL' ? K.tStop : sim.TURN[path]!.stop;
    v.st = path === 'TR' || path === 'TL' ? timing.ordinary.mainCut.temple : timing.ordinary.mainCut.left;
    v.x = stop - 5;
    expect(mainDone(context)).toBe(false);
    v.x = stop;
    expect(mainDone(context)).toBe(true);
    S.preEndT = 90;
    expect(mainDone(context)).toBe(false);
  });
  it('reserves more of the morning cycle for northbound traffic when a highway left is waiting', () => {
    const sim = setup();
    const { S, K, context } = sim;
    S.swStart = S.lastM = S.t;
    S.heads.M = { s: 'G', since: S.t - K.mainMin };
    S.calls.d = true;
    const car = sim.add('WL', 'car')!;
    car.path = 'WL';
    car.x = sim.TURN.WL!.stop;
    car.st = timing.ordinary.mainCutAM.left;
    expect(mainDone(context)).toBe(false);
    S.profile = '2023AM';
    expect(mainDone(context)).toBe(true);
    S.calls.d = false;
    expect(mainDone(context)).toBe(false);
  });
  it('bounds repeated service without taking green below the minimum or clipping post-train recovery', () => {
    const { S, K, context } = setup();
    S.lastM = S.t;
    S.swStart = 1;
    S.heads.M = { s: 'G', since: S.t - K.mainMin + 1 };
    expect(mainDone(context)).toBe(false);
    S.heads.M.since -= 2;
    expect(mainDone(context)).toBe(true);
    S.preEndT = 10;
    expect(mainDone(context)).toBe(false);
  });
});

describe('KI-91: service order and late starts', () => {
  it('serves Sweetwater before Temple in successive cycles with both calls, then serves Temple', () => {
    const sim = createSim({ version: '3.1.6' });
    sim.setStage(4);
    const { S, K, context: c } = sim;
    S.t = 100;
    S.temSince = 40;
    S.swSince = 60;
    const calls = { ...readCalls(c), a: true, d: true };
    Object.assign(S.heads.M, { s: 'G', since: 30 });
    ctl4(c, calls);
    expect(S.st4).toBe('SW');
    Object.assign(S.heads.M, { s: 'R', since: 90 });
    Object.assign(S.heads.TS, { s: 'G', since: 99 });
    Object.assign(S.heads.XN, { s: 'G', since: 99 });
    ctl4(c, calls);
    S.t += timing.ordinary.entryMax + K.dt;
    ctl4(c, calls);
    expect([S.st4, S.next4]).toEqual(['CLR', 'TEMPLE']);
  });
  it('keeps Temple green for a driver starting after a truck clears, up to the original maximum', () => {
    const sim = createSim({ version: '3.1.6' });
    sim.setStage(4);
    const { S, K, context: c } = sim;
    const car = sim.add('TR', 'car')!;
    car.path = 'TR';
    car.x = K.trStop!;
    car.v = 0.06;
    go(c, 'TEMPLE');
    Object.assign(S.heads.TR, { s: 'G', since: 0 });
    S.t = timing.ordinary.templeMax + K.dt;
    ctl4(c, readCalls(c));
    expect(S.st4).toBe('TEMPLE');
    S.t = K.templeMax + K.dt;
    ctl4(c, readCalls(c));
    expect(S.st4).toBe('CLR');
  });
});

it('KI-91 lets a northbound bus start its protected left before the adjacent queue closes the turning gap', () => {
  function trial(version: '3.1.5' | '3.1.6' | '3.1.7') {
    const sim = createSim({ version });
    sim.setStage(4);
    const { S, K, context: c } = sim;
    S.flags.traffic = 0;
    S.t = 100;
    go(c, 'SW');
    Object.assign(S.heads.M, { s: 'R', since: 80 });
    const bus = sim.add('NL', 'bus')!;
    const line = sim.TURN.NL!.stop;
    Object.assign(bus, { path: 'NL', x: line, v: 0 });
    const cars = Array.from({ length: 8 }, (_, i) => {
      const car = sim.add('NB', 'car')!;
      Object.assign(car, { x: K.nbLine - 7 * i, v: 0 });
      return car;
    });
    let contact = false;
    for (let i = 0; i < 12 / K.dt; i++) {
      sim.step();
      const body = bodiesAt(c, bus, bus.x)[0];
      if (cars.some((car) => touching(body, bodiesAt(c, car, car.x)[0]))) contact = true;
    }
    return { contact, departed: bus.out, through: cars[0].out, overlap: S.counters.protBad };
  }
  expect(trial('3.1.5').departed).toBe(false);
  expect(trial('3.1.7')).toEqual({ contact: false, departed: true, through: true, overlap: 0 });
  expect(trial('3.1.6')).toEqual({ contact: false, departed: true, through: true, overlap: 0 });
});

describe('KI-92: actuated calls and service order', () => {
  function setup() {
    const sim = createSim({ version: '3.1.7' });
    sim.S.profile = '2023PM';
    sim.setStage(4);
    const { S, K } = sim;
    S.t = S.lastM = S.swStart = 100;
    S.heads.M = { s: 'G', since: S.t - K.mainMin };
    return sim;
  }
  it('reserves time for a requested arrow without cutting minimum green or train recovery', () => {
    const sim = setup();
    const { S, K, context } = sim;
    const car = sim.add('NB', 'car')!;
    car.x = K.nbLine;
    car.st = timing.actuated.sweetwaterWithArrow;
    expect(mainDone(context)).toBe(false);
    S.calls.sl = true;
    expect(mainDone(context)).toBe(true);
    car.x -= 5;
    expect(mainDone(context)).toBe(false);
    car.x = K.nbLine;
    S.heads.M.since += 1;
    expect(mainDone(context)).toBe(false);
    S.heads.M.since -= 1;
    S.preEndT = 50;
    expect(mainDone(context)).toBe(false);
  });
  it('reserves extra time only when a semi is close enough to delay a Temple start', () => {
    const sim = setup();
    const { S, K, context } = sim;
    const car = sim.add('TL', 'car')!;
    Object.assign(car, { x: K.tStop, st: timing.actuated.templeMain - timing.actuated.startAllowance, v: 0 });
    const semi = sim.add('TL', 'semi')!;
    Object.assign(semi, { path: 'TR', x: K.tStop - timing.actuated.detector - 1 });
    S.calls.d = true;
    expect(mainDone(context)).toBe(false);
    semi.x += 2;
    expect(mainDone(context)).toBe(true);
  });
  it('reserves the slower start of a semi at a highway left', () => {
    const sim = setup();
    const { S, context } = sim;
    S.calls.d = true;
    const semi = sim.add('WL', 'semi')!;
    Object.assign(semi, {
      path: 'WL',
      x: sim.TURN.WL!.stop,
      st: timing.actuated.leftCall - timing.actuated.startAllowance - 1,
      v: 0,
    });
    expect(mainDone(context)).toBe(false);
    semi.st += 1;
    expect(mainDone(context)).toBe(true);
  });
  it('ends a longer Sweetwater arrow extension before a due highway left and Temple service', () => {
    const sim = createSim({ version: '3.1.7' });
    sim.S.profile = '2023AM';
    sim.setStage(4);
    const { S, K, context } = sim;
    S.t = 100;
    go(context, 'SW');
    S.heads.M = { s: 'R', since: 80 };
    S.heads.NLA = { s: 'G', since: S.t - timing.actuated.arrowExtension };
    expect(K.nlMax).toBeGreaterThan(timing.actuated.arrowExtension);
    const north = sim.add('NL', 'car')!;
    Object.assign(north, { path: 'NL', x: sim.TURN.NL!.stop - 2, v: 3 });
    const left = sim.add('WL', 'car')!;
    const due = timing.actuated.leftDue - K.yellow - K.allRed - K.entryMin;
    Object.assign(left, { path: 'WL', x: sim.TURN.WL!.stop, v: 0, st: due });
    expect(ctl4(context, readCalls(context)).NLA).toBe(1);
    Object.assign(sim.add('TL', 'car')!, { x: K.tStop, v: 0 });
    left.st -= K.dt;
    expect(ctl4(context, readCalls(context)).NLA).toBe(1);
    left.st = due;
    Object.assign(north, { x: sim.TURN.NL!.stop, v: 0 });
    expect(ctl4(context, readCalls(context)).NLA).toBe(1);
    north.v = 3;
    expect(ctl4(context, readCalls(context)).NLA).toBeUndefined();
  });
  it('reserves time for both Sweetwater arrows without a Temple call', () => {
    const sim = setup();
    const { S, context } = sim;
    const left = sim.add('WL', 'car')!;
    Object.assign(left, { path: 'WL', x: sim.TURN.WL!.stop, st: timing.actuated.leftCall, v: 0 });
    S.calls.sl = true;
    expect(mainDone(context)).toBe(false);
    S.calls.nl = true;
    expect(mainDone(context)).toBe(true);
  });
  it('allows two starts when a stopped Temple right semi blocks the adjacent left', () => {
    const sim = setup();
    const { S, K, context } = sim;
    go(context, 'SW');
    S.heads.M = { s: 'R', since: 80 };
    S.heads.XN = { s: 'G', since: 100 };
    S.heads.TS = { s: 'G', since: 100 };
    Object.assign(sim.add('NB', 'car')!, { x: K.nbLine - 5, v: 0 });
    Object.assign(sim.add('TL', 'car')!, {
      x: K.tStop,
      v: 0,
      st: timing.actuated.templeCall - 2 * timing.actuated.startAllowance,
    });
    const semi = sim.add('TR', 'semi')!;
    Object.assign(semi, { path: 'TR', x: K.trStop, v: 0, st: 0 });
    ctl4(context, readCalls(context));
    S.t += K.entryMin + K.dt;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('SW');
    semi.st = 1;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('CLR');
  });
  it('budgets a heavy northbound left even before a late Temple call arrives', () => {
    const sim = setup();
    const { context } = sim;
    const left = sim.add('WL', 'car')!;
    Object.assign(left, { path: 'WL', x: sim.TURN.WL!.stop, st: timing.actuated.leftCall, v: 0 });
    expect(mainDone(context)).toBe(false);
    const semi = sim.add('NL', 'semi')!;
    Object.assign(semi, { path: 'NL', x: sim.TURN.NL!.stop - 2, v: 0 });
    expect(mainDone(context)).toBe(false);
    semi.x += 2;
    expect(mainDone(context)).toBe(true);
  });
  it('remembers a highway left waiting through a short creep at the bar', () => {
    const sim = setup();
    const { S, K, context } = sim;
    go(context, 'SW');
    S.heads.M = { s: 'R', since: 80 };
    S.heads.XN = { s: 'G', since: 100 };
    S.heads.TS = { s: 'G', since: 100 };
    Object.assign(sim.add('NB', 'car')!, { x: K.nbLine - 5, v: 0 });
    const left = sim.add('WL', 'car')!;
    Object.assign(left, {
      path: 'WL',
      x: sim.TURN.WL!.stop,
      v: 0,
      st: 1,
      hw: timing.actuated.leftDue + timing.ordinary.templeAllowance - 1,
    });
    ctl4(context, readCalls(context));
    S.t += K.entryMin + K.dt;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('SW');
    left.hw += 1;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('CLR');
  });
  it('can discharge a northbound queue beyond the previous target', () => {
    const sim = setup();
    const { S, K, context } = sim;
    go(context, 'SW');
    S.heads.M = { s: 'R', since: 80 };
    S.heads.XN = { s: 'G', since: 100 };
    S.heads.TS = { s: 'G', since: 100 };
    Object.assign(sim.add('NB', 'car')!, { x: K.nbLine - 3, v: 0 });
    ctl4(context, readCalls(context));
    S.t += timing.ordinary.northThrough + 1;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('SW');
    S.t = 100 + K.entryMax + K.dt;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('CLR');
  });
  it('reserves time for an approaching Temple call before it reaches its stop loop', () => {
    const sim = setup();
    const { S, K, context } = sim;
    go(context, 'SW');
    S.heads.M = { s: 'R', since: 80 };
    S.heads.XN = { s: 'G', since: 100 };
    S.heads.TS = { s: 'G', since: 100 };
    Object.assign(sim.add('NB', 'car')!, { x: K.nbLine - 5, v: 0 });
    const turn = sim.add('WL', 'car')!;
    turn.path = 'WL';
    turn.x = sim.TURN.WL!.stop;
    turn.st = timing.actuated.leftDue;
    const temple = sim.add('TL', 'car')!;
    temple.x = K.tStop - timing.actuated.templeAdvance - 1;
    ctl4(context, readCalls(context));
    S.t += K.entryMin + K.dt;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('SW');
    temple.x += 2;
    const calls = readCalls(context);
    expect(calls.d).toBe(false);
    ctl4(context, calls);
    expect(S.st4).toBe('CLR');
  });
  it('protects a late Temple start while a highway left is waiting', () => {
    const sim = setup();
    const { S, K, context } = sim;
    go(context, 'TEMPLE');
    S.heads.M = { s: 'R', since: 80 };
    S.heads.TL = { s: 'G', since: 94 };
    S.heads.TR = { s: 'G', since: 94 };
    const car = sim.add('TL', 'car')!;
    Object.assign(car, { x: K.tStop, v: 0, st: 70 });
    Object.assign(sim.add('WL', 'car')!, { path: 'WL', x: sim.TURN.WL!.stop, v: 0, st: 70 });
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('TEMPLE');
    car.x += 1;
    car.v = 2;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('CLR');
  });
  it('budgets the mandatory main and clearance intervals for a waiting Sweetwater left', () => {
    const sim = setup();
    const { S, K, context } = sim;
    go(context, 'ML');
    S.heads.M = { s: 'R', since: 80 };
    S.heads.ML = { s: 'G', since: 96 };
    Object.assign(sim.add('WL', 'car')!, { path: 'WL', x: sim.TURN.WL!.stop, v: 0 });
    const car = sim.add('SB', 'car', { turn: 'TW' })!;
    const limit = K.maxWait - K.mainMin - 2 * (K.yellow + K.allRed) - timing.actuated.startAllowance;
    Object.assign(car, { x: K.tLine, v: 0, st: limit - K.dt });
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('ML');
    car.st = limit;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('MAIN');
  });
  it('ends the extension once a left has cleared the detector even with its rear still over the loop', () => {
    const sim = setup();
    const { S, K, context } = sim;
    go(context, 'ML');
    S.heads.M = { s: 'R', since: 80 };
    S.heads.ML = { s: 'G', since: 96 };
    const v = sim.add('WL', 'car')!;
    v.path = 'WL';
    v.x = sim.TURN.WL!.stop;
    v.v = 0;
    ctl4(context, readCalls(context));
    expect(S.st4).toBe('ML');
    v.x += 1;
    v.out = true;
    S.t += timing.actuated.sidePassage + K.dt;
    const call = readCalls(context);
    expect(call.wl).toBe(true);
    ctl4(context, call);
    expect(S.st4).toBe('MAIN');
  });
});

describe('KI-93: opposing heavy vehicles at the outer Temple bend', () => {
  function pair(version: '3.1.6' | '3.1.7', outbound: number, inbound: number, speed: number) {
    const sim = createSim({ version });
    sim.setStage(4);
    sim.S.flags.traffic = 0;
    const tractor = sim.add('NB', 'semi')!;
    Object.assign(tractor, { path: 'TE', x: outbound, v: speed, out: true, turn: '' });
    const truck = sim.add('TL', 'su')!;
    Object.assign(truck, { x: inbound, v: speed });
    return { sim, tractor, truck };
  }
  it('reproduces the stopped pair from the AM trace on the previous version', () => {
    const { sim, tractor, truck } = pair('3.1.6', 431.78125, 33.8125, 0);
    sim.advance(3);
    expect(tractor.x).toBeCloseTo(431.78125, 1);
    expect(truck.x).toBeCloseTo(33.8125, 1);
  });
  it.each([
    [385, 0],
    [360, 30],
  ])('clears the pair in arrival order from %i and %i metres without contact', (outbound, inbound) => {
    const { sim, tractor, truck } = pair('3.1.7', outbound, inbound, 8);
    const { context: c, S, G, K } = sim;
    if (inbound === 0) expect(limitFor(c, truck)).toBe(timing.templeBend.inbound);
    else expect(limitFor(c, tractor)).toBe(G.pathEnd.TE - timing.templeBend.outbound);
    let contact = false;
    for (let i = 0; i < 30 / K.dt; i++) {
      sim.step();
      if (!S.veh.includes(tractor)) continue;
      const boxes = bodiesAt(c, truck, truck.x);
      if (bodiesAt(c, tractor, tractor.x).some((a) => boxes.some((b) => touching(a, b)))) contact = true;
    }
    expect(contact).toBe(false);
    expect(S.veh).not.toContain(tractor);
    expect(truck.x).toBeGreaterThan(timing.templeBend.inboundClear);
  });
});
