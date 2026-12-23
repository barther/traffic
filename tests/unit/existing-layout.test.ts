// Corrections of 3.1.9 to the existing layout (stages 1 to 3), and to rules the two layouts share. Each case is shown on
// 3.1.8 and on 3.1.9: a pair of vehicles placed where the long runs stopped for good, with no other traffic.
import { describe, expect, it } from 'vitest';
import timing from '../../data/timing/path-a.json' with { type: 'json' };
import lefts from '../../data/traffic/sweetwater-lefts.json' with { type: 'json' };
import { limitFor } from '../../src/simulation/behavior.ts';
import { waitingPlace } from '../../src/simulation/conflicts.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { bodiesAt, committed, junctionOf, touching } from '../../src/simulation/ground.ts';
import { unaccounted } from '../../src/simulation/movements.ts';
import { inBox, onTrackZone } from '../../src/simulation/occupancy.ts';
import { leaderOf } from '../../src/simulation/routing.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import { moveVehicles } from '../../src/simulation/vehicles.ts';
import { gateOn } from '../../src/signals/crossing.ts';

const VERSIONS = ['3.1.8', '3.1.9'] as const;
type Version = (typeof VERSIONS)[number];

function empty(version: Version, stage = 1, profile = '2023AM') {
  const sim = createSim({ version });
  sim.S.profile = profile;
  sim.setStage(stage);
  sim.S.flags.traffic = 0;
  return sim;
}

const overlapping = (sim: Simulation, a: Vehicle, b: Vehicle) => {
  const body = bodiesAt(sim.context, b, b.x);
  return bodiesAt(sim.context, a, a.x).some((p) => body.some((q) => touching(p, q, 0)));
};

/** Runs until `done` or for `sec` seconds; the vehicles still in the model must never overlap. */
function run(sim: Simulation, sec: number, vehicles: Vehicle[], done: () => boolean, each?: () => void) {
  for (let i = 0; i < sec / sim.K.dt && !done(); i++) {
    sim.step();
    each?.();
    const here = vehicles.filter((v) => sim.S.veh.includes(v));
    if (here.length === 2) expect(overlapping(sim, here[0], here[1])).toBe(false);
  }
}

describe('KI-99: a truck beside a trailer in the taper of a turn bay', () => {
  // A single-unit truck past the point where the bay is full width, a tractor-trailer beside it with its trailer in the taper.
  const pairs = [
    ['WL', 'WB0', 1, 357.39, 360.89],
    ['EL', 'EB0', 1, 306.17, 309.67],
    ['ER', 'EB0', 1, 255.3, 255.8],
    ['NL', 'NB', 1, 270.5, 274],
    ['WL', 'WB0', 4, 283.9, 284.4],
    ['EL', 'EB0', 4, 188.9, 192.4],
  ] as const;

  it.each(pairs.flatMap((p) => VERSIONS.map((v) => [v, ...p] as const)))(
    '%s, %s beside %s at stage %i',
    (version, bay, lane, stage, truckAt, semiAt) => {
      const sim = empty(version, stage);
      const truck = sim.add(lane, 'su')!;
      Object.assign(truck, { x: truckAt, v: 0 });
      const semi = sim.add(lane, 'semi')!;
      Object.assign(semi, { path: bay, turn: '', x: semiAt, v: 0 });
      const { at, full } = sim.SWITCH[bay]!;
      expect(truck.x).toBeGreaterThan(full!);
      expect(semi.x - semi.len).toBeLessThan(full!);
      // Traffic behind the taper queues behind the trailer in every version.
      const car = sim.add(lane, 'car')!;
      car.x = at - car.T.gap;
      expect(leaderOf(sim.context, car)?.path).toBe(bay);
      sim.S.veh.splice(sim.S.veh.indexOf(car), 1);
      const moved = () => truck.x > truckAt + 3 || !sim.S.veh.includes(truck);
      run(sim, version === '3.1.9' ? 240 : 100, [truck, semi], moved);
      expect(moved()).toBe(version === '3.1.9');
      if (version === '3.1.8')
        expect([truck.x, semi.x].map((x) => Math.round(x))).toEqual([truckAt, semiAt].map(Math.round));
    },
  );
});

describe('KI-100: heavy vehicles meeting on the outer Temple bend at the existing signal', () => {
  const { inbound, inboundClear, outbound } = timing.templeBend;

  function meet(version: Version, fromEnd: number, inboundAt: number, speed: number) {
    const sim = empty(version);
    const semi = sim.add('NB', 'semi')!;
    Object.assign(semi, { path: 'TE', x: sim.G.pathEnd.TE - fromEnd, v: speed, out: true, turn: '' });
    const truck = sim.add('TL', 'su')!;
    Object.assign(truck, { x: inboundAt, v: speed });
    return { sim, semi, truck };
  }

  it('the pair that met in the bend stays there for good on 3.1.8', () => {
    const { sim, semi, truck } = meet('3.1.8', 40, 10, 6);
    run(sim, 60, [semi, truck], () => false);
    expect(sim.S.veh).toContain(semi);
    expect([semi.v, truck.v]).toEqual([0, 0]);
    expect(Math.min(semi.st, truck.st)).toBeGreaterThan(30);
  });

  it.each([
    [40, 10],
    [80, 0],
    [100, 30],
  ])('one waits for the other from %i m before the end and %i m in, and both get through', (fromEnd, inboundAt) => {
    const { sim, semi, truck } = meet('3.1.9', fromEnd, inboundAt, 6);
    if (inboundAt <= inbound) expect(limitFor(sim.context, truck)).toBe(inbound);
    else expect(limitFor(sim.context, semi)).toBe(sim.G.pathEnd.TE - outbound);
    const through = () => !sim.S.veh.includes(semi) && truck.x - truck.len > inboundClear;
    run(sim, 90, [semi, truck], through);
    expect(through()).toBe(true);
  });
});

describe('KI-101: a left waits for its gap inside the intersection', () => {
  type Left = 'SL' | 'NL';

  /**
   * The existing signal with both directions of Sweetwater Road green, a left first in line at its bar, and a car every
   * two seconds coming the other way until the green ends: no gap a left could turn in.
   */
  function steady(version: Version, left: Left, type: 'car' | 'su' | 'bus' | 'semi' = 'car', more = 0) {
    const sim = empty(version);
    const { S, K } = sim;
    const heads = S.heads;
    const south = left === 'SL';
    // A car on the other approach calls the phase.
    Object.assign(sim.add(south ? 'NB' : 'SB', 'car')!, { x: south ? K.nbLine : K.xLine, v: 0 });
    while (!(heads.XS.s === 'G' && heads.XN.s === 'G')) sim.step();
    const long = south && K.xLine - sim.TYPES[type].len < K.trkS + 0.3;
    const at = south ? (long ? K.rrLine : K.xLine) : sim.TURN.NL!.stop;
    const place = (kind: typeof type, x: number) => {
      const v = south ? sim.add('SB', kind, { turn: 'SL' })! : sim.add('NB', kind)!;
      Object.assign(v, south ? { x, v: 0, mustStop: false } : { path: 'NL', turn: '', x, v: 0 });
      return v;
    };
    const v = place(type, at);
    const others = Array.from({ length: more }, (_, i) => place('car', at - (i + 1) * 7));
    const bar = south ? K.nbLine : K.xLine;
    let next = S.t;
    const step = () => {
      if (heads.XS.s === 'G' && heads.XN.s === 'G' && S.t >= next) {
        const o = sim.add(south ? 'NB' : 'SB', 'car');
        if (o) Object.assign(o, { x: bar - 38, v: 9, turn: '' });
        next = S.t + 2;
      }
      sim.step();
    };
    return { sim, v, others, step, oncoming: south ? heads.XN : heads.XS, stop: sim.TURN[left]!.stop };
  }

  const wait = (sim: Simulation, left: Left) => waitingPlace(sim.context, left)!;

  it.each(['SL', 'NL'] as const)('%s stays behind the bar for the whole green on 3.1.8', (left) => {
    const { v, step, oncoming, stop } = steady('3.1.8', left);
    while (oncoming.s === 'G') step();
    while (oncoming.s === 'Y') step();
    expect(v.x).toBeCloseTo(stop, 1);
  });

  it.each(['SL', 'NL'] as const)('%s goes in, waits clear of the oncoming lane and leaves as it stops', (left) => {
    const { sim, v, step, oncoming, stop } = steady('3.1.9', left);
    const { S } = sim;
    let through = 0;
    let since = -1;
    const passed = new Set<number>();
    while (oncoming.s === 'G') {
      step();
      expect(v.x).toBeLessThan(wait(sim, left) + 0.2);
      if (v.x > stop + 0.3 && v.v < 0.05) since = Math.max(since, v.st);
      for (const o of S.veh) {
        if (o === v || o.path === v.path) continue;
        expect(overlapping(sim, o, v)).toBe(false);
        if ((o.path === 'NB' && o.x > sim.K.nbBoxEnd) || (o.path === 'SB' && o.x > sim.K.boxS)) passed.add(o.id);
      }
      through = passed.size;
    }
    // It stood inside for most of the green, and the oncoming traffic kept moving past it.
    expect(v.waiting).toBe(true);
    expect(since).toBeGreaterThan(10);
    expect(through).toBeGreaterThan(8);
    // Its wait goes on until it leaves that place, and it is not a vehicle left standing in the intersection.
    expect(v.out).toBe(false);
    expect(S.counters.boxStood).toBe(0);
    let main = false;
    let onRed = 0;
    while (S.veh.includes(v) && v.path !== 'EB0' && v.path !== 'WB0') {
      step();
      main ||= S.heads.M.s === 'G';
      if (oncoming.s === 'R' && v.v < 0.05) onRed += sim.K.dt;
      for (const o of S.veh) if (o !== v && o.path !== v.path) expect(overlapping(sim, o, v)).toBe(false);
    }
    expect(v.out).toBe(true);
    // US 78 is held until the turn is made. The last oncoming car went through at the end of the yellow, so the left
    // still stood there on red, and that counts.
    expect(main).toBe(false);
    expect(onRed).toBeGreaterThan(1);
    expect(onRed).toBeLessThan(2);
    expect(S.counters.boxStood).toBe(1);
    expect(S.counters.boxSec).toBeCloseTo(onRed, 1);
    expect(S.counters.hard).toBe(0);
  });

  it('one driver goes in at a time', () => {
    const { sim, v, others, step, oncoming, stop } = steady('3.1.9', 'SL', 'car', 1);
    while (oncoming.s === 'G') step();
    expect(v.x).toBeGreaterThan(stop + 5);
    expect(others[0].x).toBeLessThan(stop + 0.05);
    for (let i = 0; i < 200; i++) step();
    expect(v.path).toBe('EB0');
    expect(others[0].x).toBeLessThan(stop + 0.05);
    expect(sim.S.heads.XS.s).toBe('R');
  });

  it.each([
    ['su', true],
    ['bus', true],
    ['semi', false],
  ] as const)('southbound %s before the track: goes in is %s', (type, goes) => {
    const { sim, v, step, oncoming } = steady('3.1.9', 'SL', type);
    const { S, K } = sim;
    while (oncoming.s === 'G') step();
    if (goes) expect(v.x - v.len).toBeGreaterThan(K.trkS + 0.3);
    else expect(v.x).toBeLessThan(K.rrLine + 0.05);
    for (let i = 0; i < 300; i++) step();
    expect(S.counters.blockages).toBe(0);
    expect(v.path === 'EB0').toBe(goes);
  });

  // Its way out would pass over the front of the eastbound left bay. A truck that pulled up there meanwhile could not
  // leave before the intersection was clear, and neither could the tractor-trailer: nobody moved again.
  it('a northbound tractor-trailer stays at its bar, and a truck in the eastbound left bay gets away', () => {
    const { sim, v, step, oncoming, stop } = steady('3.1.9', 'NL', 'semi');
    while (oncoming.s === 'G') {
      step();
      expect(v.x).toBeLessThan(stop + 0.2);
    }
    const truck = sim.add('EB0', 'bus')!;
    Object.assign(truck, { path: 'EL', turn: '', x: sim.TURN.EL!.stop - 12, v: 8 });
    const gone = () => v.path !== 'NL' && truck.path !== 'EL';
    run(sim, 240, [v, truck], gone);
    expect(gone()).toBe(true);
  });
});

describe('KI-101: what a waiting left may and may not do', () => {
  type Left = 'SL' | 'NL';
  const LEFTS = ['SL', 'NL'] as const;

  /** Both directions of Sweetwater Road green, and a car waiting inside the intersection to turn left. No other traffic. */
  function inside(left: Left) {
    const sim = empty('3.1.9');
    const { S, K } = sim;
    const { heads } = S;
    const south = left === 'SL';
    Object.assign(sim.add(south ? 'NB' : 'SB', 'car')!, { x: south ? K.nbLine : K.xLine, v: 0 });
    while (!(heads.XS.s === 'G' && heads.XN.s === 'G')) sim.step();
    S.veh.length = 0;
    const at = waitingPlace(sim.context, left)!;
    const bar = sim.TURN[left]!.stop;
    const first = sim.add(south ? 'SB' : 'NB', 'car')!;
    Object.assign(first, { path: left, turn: '', x: at, v: 0, waiting: true, waitAt: at });
    /** A car coming the other way, `short` metres before its bar. */
    const oncoming = (short: number, speed: number) => {
      const o = sim.add(south ? 'NB' : 'SB', 'car')!;
      return Object.assign(o, { x: (south ? K.nbLine : K.xLine) - short, v: speed, turn: '' });
    };
    /** A standing trailer that fills the lane the left turns into. */
    const fillExit = () => {
      const lane = south ? 'EB0' : 'WB0';
      S.veh.splice(0, S.veh.length, ...S.veh.filter((o) => o.path !== lane));
      const o = sim.add(lane, 'semi', { turn: 'none' })!;
      const x = (south ? sim.G.ebBoxEnd : sim.G.wbBoxEnd) + 0.5 + o.len;
      Object.assign(o, { x, v: 0, turn: '', stall: { x, until: 1e9 } });
    };
    return {
      sim,
      first,
      at,
      bar,
      own: south ? heads.XS : heads.XN,
      other: south ? heads.XN : heads.XS,
      oncoming,
      fillExit,
    };
  }

  // In a 3.1.9 morning (seed 5150) a second car rolled over the bar in a gap that closed before the first was under
  // way, and stood 6.5 m past the bar behind it. Here the oncoming car is a little nearer or farther each time.
  it.each(LEFTS)('%s: a gap that closes again does not bring a second one in behind the first', (left) => {
    let held = 0;
    for (let short = 30; short <= 90; short += 2) {
      const { sim, first, at, bar, oncoming } = inside(left);
      const { S } = sim;
      oncoming(short, 11);
      const second = sim.add(left === 'SL' ? 'SB' : 'NB', 'car')!;
      Object.assign(
        second,
        left === 'SL' ? { x: bar - 6, v: 5, turn: 'SL' } : { path: 'NL', turn: '', x: bar - 6, v: 5 },
      );
      for (let i = 0; i < 10 / sim.K.dt; i++) {
        sim.step();
        if (first.waiting && first.x < at + 0.2) expect(second.x, `oncoming ${short} m short`).toBeLessThan(bar + 0.3);
        if (first.waiting && second.v < 0.05) held++;
      }
      expect(S.counters.hard).toBe(0);
    }
    expect(held).toBeGreaterThan(0);
  });

  it.each(LEFTS)(
    '%s: it counts as a stop in the intersection once its gap is there and its exit is blocked',
    (left) => {
      const { sim, first, oncoming, fillExit } = inside(left);
      const { S, K } = sim;
      oncoming(20, 9);
      fillExit();
      let stood = 0;
      let gone = 0;
      for (let i = 0; i < 12 / K.dt; i++) {
        sim.step();
        expect(inBox(sim.context, first)).toBe(true);
        expect(first.v).toBeLessThan(0.05);
        if (first.forGap) {
          stood += K.dt;
          expect(S.counters.boxSec).toBe(0);
        } else gone += K.dt;
      }
      expect(stood).toBeGreaterThan(1);
      expect(gone).toBeGreaterThan(5);
      expect(S.counters.boxSec).toBeCloseTo(gone, 5);
      expect(S.counters.boxStood).toBe(1);
    },
  );

  it.each(LEFTS)('%s: it counts as a stop in the intersection when its light is red, gap or no gap', (left) => {
    const { sim, first, own, oncoming } = inside(left);
    const { K } = sim;
    // A car broken down in its way: it cannot go before, during or after its green.
    const o = oncoming(-10, 0);
    o.stall = { x: o.x, until: 1e9 };
    while (own.s !== 'R') {
      expect(first.bs).toBeUndefined();
      sim.step();
      expect(first.v).toBeLessThan(0.05);
    }
    for (let i = 0; i < 2 / K.dt; i++) sim.step();
    expect(first.v).toBeLessThan(0.05);
    expect(first.bs).toBeGreaterThan(1.9);
    expect(first.bflag).toBe(true);
  });
});

describe('KI-102: a long southbound vehicle enters US 78 from the railroad stop line', () => {
  it.each(VERSIONS)('%s: a bus turning right and a tractor-trailer waiting to turn left', (version) => {
    const sim = empty(version, 1, '2023PM');
    const { S, K } = sim;
    const bus = sim.add('SB', 'bus', { turn: 'SR' })!;
    Object.assign(bus, { x: K.rrLine, v: 0, mustStop: false });
    const semi = sim.add('EL', 'semi')!;
    Object.assign(semi, { path: 'EL', turn: '', x: sim.TURN.EL!.stop, v: 0 });
    // The bus is not on a detector: northbound traffic calls the phase.
    const caller = sim.add('NB', 'car')!;
    Object.assign(caller, { x: K.nbLine, v: 0 });
    let onTrack = 0;
    const gone = () => !S.veh.includes(bus) && !S.veh.includes(semi);
    run(sim, 300, [bus, semi], gone, () => {
      if (S.veh.includes(bus) && bus.v < 0.05 && onTrackZone(sim.context, bus)) onTrack += K.dt;
      if (Math.round(S.t / K.dt) % 1200 === 0) sim.add('NB', 'car');
    });
    if (version === '3.1.8') {
      expect(gone()).toBe(false);
      expect(bus.x).toBeCloseTo(K.xLine, 1);
      expect(onTrack).toBeGreaterThan(200);
    } else {
      expect(gone()).toBe(true);
      expect(onTrack).toBe(0);
    }
  });

  // The way south of US 78 is taken by a standing trailer. On 3.1.8, and at first on 3.1.9, the driver looked only for
  // room beyond the track, went over it and was kept at the bar.
  const LONG = ['su', 'bus', 'semi'] as const;
  const AHEAD = [null, [350, 0], [352, 2], [356, 4]] as const;
  it.each(VERSIONS.flatMap((version) => LONG.map((type) => [version, type] as const)))(
    '%s: a %s does not cross the track while there is no room beyond US 78',
    (version, type) => {
      let over = 0;
      for (const cautious of [true, false])
        for (const back of [0, 40])
          for (const ahead of AHEAD) {
            const sim = empty(version);
            const { S, K, context } = sim;
            Object.assign(sim.add('SB', 'car')!, { x: K.xLine, v: 0 });
            while (S.heads.XS.s !== 'G') sim.step();
            S.veh.length = 0;
            const full = sim.add('SB', 'semi')!;
            const x = K.boxS + 0.6 + full.len;
            Object.assign(full, { x, v: 0, stall: { x, until: 1e9 }, out: true, done: true });
            // Nothing ahead, or a car standing at or moving off from the bar.
            if (ahead) {
              const car = sim.add('SB', 'car')!;
              Object.assign(car, { x: ahead[0] + car.len, v: ahead[1] });
            }
            const v = sim.add('SB', type, { cautious })!;
            Object.assign(v, { x: K.rrLine - back, v: back ? 9 : 0, mustStop: false });
            for (let i = 0; i < 15 / K.dt; i++) sim.step();
            if (v.v < 0.05 && onTrackZone(context, v)) over++;
            if (version === '3.1.9') expect(v.x).toBeLessThan(K.rrLine + 0.05);
          }
      if (version === '3.1.8') expect(over).toBeGreaterThan(5);
      else expect(over).toBe(0);
    },
  );

  it('its junction begins before the track, only for a vehicle that cannot stand beyond it', () => {
    const line = (version: Version, type: 'car' | 'bus', turn: string, stage = 1) => {
      const sim = empty(version, stage);
      const v = sim.add('SB', type, turn ? { turn } : undefined)!;
      return { sim, v, line: junctionOf(sim.context, v)!.line };
    };
    const { rrLine, xLine, tLine } = empty('3.1.9').K;
    expect(line('3.1.9', 'bus', 'SR').line).toBe(rrLine);
    expect(line('3.1.9', 'bus', '').line).toBe(rrLine);
    expect(line('3.1.9', 'car', 'SR').line).toBe(xLine);
    expect(line('3.1.9', 'bus', 'TW').line).toBe(line('3.1.8', 'bus', 'TW').line);
    expect(line('3.1.8', 'bus', 'SR').line).toBe(xLine);
    expect(line('3.1.9', 'bus', 'SR', 4).line).toBe(tLine);
  });

  it('holds its way from the railroad stop line, but not while a red signal keeps it at the bar', () => {
    const sim = empty('3.1.9');
    const { S, K, context } = sim;
    const bus = sim.add('SB', 'bus')!;
    Object.assign(bus, { x: K.rrLine + 2, v: 4, mustStop: false });
    S.heads.XS.s = 'G';
    limitFor(context, bus);
    expect(bus.kept).toBeFalsy();
    expect(committed(context, bus)).toBeCloseTo(junctionOf(context, bus)!.clear - bus.x, 6);
    Object.assign(bus, { x: K.xLine, v: 0 });
    S.heads.XS.s = 'R';
    limitFor(context, bus);
    expect(bus.kept).toBe(true);
    expect(committed(context, bus)).toBe(0);
  });
});

describe('KI-104: a tractor-trailer that finds no gap gives up the left', () => {
  const WAIT = lefts.giveUp.value;
  /** A vehicle first in line before the track, turning left, on 3.1.9 unless told otherwise. */
  const before = (type: 'car' | 'su' | 'bus' | 'semi' = 'semi', version: Version = '3.1.9', stage = 1) => {
    const sim = empty(version, stage);
    const v = sim.add('SB', type, { turn: 'SL' })!;
    Object.assign(v, { x: sim.K.rrLine, v: 0, mustStop: false });
    return { sim, v };
  };

  it.each(VERSIONS)('%s: six northbound cars every 80 s, a tractor-trailer before the track', (version) => {
    const { sim, v: semi } = before('semi', version);
    const { S, K } = sim;
    let onTrack = 0;
    let left = 0;
    for (let i = 0; S.t < 400 && S.veh.includes(semi); i++) {
      if (i % 40 === 0 && (i / 40) % 40 < 6) sim.add('NB', 'car');
      sim.step();
      if (!left && semi.x > K.rrLine + 0.3) left = S.t;
      if (semi.v < 0.05 && onTrackZone(sim.context, semi)) onTrack += K.dt;
    }
    expect(unaccounted(sim.context)).toEqual([]);
    expect(onTrack).toBe(0);
    if (version === '3.1.8') {
      // Its way is free only once the green, which nothing it stands on extends, has ended.
      expect([left, semi.x, semi.turn]).toEqual([0, K.rrLine, 'SL']);
      return;
    }
    // It waits its time, goes straight ahead on the next green, and is counted.
    expect(left).toBeGreaterThan(WAIT);
    expect(left).toBeLessThan(WAIT + 100);
    expect(S.veh).not.toContain(semi);
    const { requested, diverted, gaveUp, completed } = S.mv!;
    expect([requested.SL, diverted.SL, gaveUp.SL, completed.SL, completed.SB]).toEqual([1, 1, 1, 0, 1]);
    expect(S.counters.hard).toBe(0);
  });

  it('keeps the left while a stalled car occupies the US 78 bar, even through green', () => {
    const { sim, v } = before();
    const { K, S } = sim;
    const car = sim.add('SB', 'car')!;
    Object.assign(car, { x: K.xLine, v: 0, stall: { x: K.xLine, until: WAIT + 10 } });
    let sawGreen = false;
    for (let i = 0; i < (WAIT + 1) / K.dt; i++) {
      sim.step();
      sawGreen ||= S.heads.XS.s === 'G';
    }
    expect(sawGreen).toBe(true);
    expect(leaderOf(sim.context, v)).toBe(car);
    expect([v.x, v.turn, v.leftT ?? 0]).toEqual([K.rrLine, 'SL', 0]);
    expect([S.mv!.gaveUp.SL, S.mv!.diverted.SL]).toEqual([0, 0]);
    expect(unaccounted(sim.context)).toEqual([]);
  });

  it('pauses a partial wait while the eastbound exit is full, then resumes it', () => {
    const { sim, v } = before();
    const { K, S, context } = sim;
    const car = sim.add('EB0', 'car')!;
    Object.assign(car, { x: sim.G.ebBoxEnd + 6, v: 0 });
    v.leftT = WAIT - 1.5 * K.dt;
    const elapsed = v.leftT;
    for (let i = 0; i < 10; i++) limitFor(context, v);
    expect(v.leftT).toBe(elapsed);
    car.x += 50;
    limitFor(context, v);
    expect(v.turn).toBe('SL');
    limitFor(context, v);
    expect([v.turn, S.mv!.gaveUp.SL, S.mv!.diverted.SL]).toEqual(['', 1, 1]);
    expect(unaccounted(context)).toEqual([]);
  });

  it('excludes time spent stalled or queued behind a left waiting inside US 78', () => {
    const { sim, v } = before();
    v.stall = { x: v.x, until: 10 };
    limitFor(sim.context, v);
    expect(v.leftT ?? 0).toBe(0);
    sim.S.t = 10;
    const car = sim.add('SB', 'car', { turn: 'SL' })!;
    Object.assign(car, { path: 'SL', x: waitingPlace(sim.context, 'SL'), v: 0, waiting: true });
    limitFor(sim.context, v);
    expect(v.leftT ?? 0).toBe(0);
  });

  it('it turns left when its light is green and its way is free', () => {
    const { sim, v: semi } = before();
    const { S, K, context } = sim;
    // Its green is held here: alone at the crossing it calls none, and nothing it stands on extends one.
    S.heads.XS.s = 'G';
    for (let i = 0; i < 30 / K.dt && semi.path !== 'EB0'; i++) {
      S.t += K.dt;
      moveVehicles(context);
    }
    expect(semi.path).toBe('EB0');
    expect([S.mv!.gaveUp.SL, S.mv!.completed.SL]).toEqual([0, 1]);
  });

  /** Holds a vehicle where it is, asked at every step for longer than the wait: does it still mean to turn left? */
  const stillTurning = (sim: Simulation, v: Vehicle, each?: () => void) => {
    const x = v.x;
    for (let i = 0; i <= (WAIT + 1) / sim.K.dt; i++) {
      each?.();
      Object.assign(v, { x, v: 0 });
      limitFor(sim.context, v);
    }
    return v.turn === 'SL';
  };

  it('only a vehicle whose trailer would stand on the track where a left waits does', () => {
    for (const type of ['car', 'su', 'bus'] as const) {
      const { sim, v } = before(type);
      expect([type, stillTurning(sim, v)]).toEqual([type, true]);
    }
    const { sim, v } = before();
    expect(stillTurning(sim, v)).toBe(false);
    // Also from just short of the rails, where one that had started is kept.
    const other = before();
    other.v.x = other.sim.K.trkN - 0.3;
    expect(stillTurning(other.sim, other.v)).toBe(false);
  });

  it('not behind another vehicle, for a train, on the unified signal, or on 3.1.8', () => {
    const behind = before();
    behind.v.x = behind.sim.K.rrLine - 5;
    expect(stillTurning(behind.sim, behind.v)).toBe(true);
    const train = before();
    train.sim.addTrain();
    while (!gateOn(train.sim.context)) train.sim.step();
    expect(stillTurning(train.sim, train.v)).toBe(true);
    const unified = before('semi', '3.1.9', 4);
    expect(stillTurning(unified.sim, unified.v)).toBe(true);
    const frozen = before('semi', '3.1.8');
    expect(stillTurning(frozen.sim, frozen.v)).toBe(true);
  });

  it('one that came out of Temple Street gives up the left at US 78, not the one it has made', () => {
    const sim = empty('3.1.9');
    const semi = sim.add('TL', 'semi', { turn: 'L', us: 'SL' })!;
    expect(semi.route).toEqual(['TL', 'SL']);
    Object.assign(semi, { path: 'SB', turn: 'SL', x: sim.K.rrLine, v: 0, mustStop: false, route: ['SL'] });
    sim.S.mv!.completed.TL++;
    // The time it stood at the stop sign is not part of the wait.
    semi.headT = 50;
    let sec = 0;
    expect(stillTurning(sim, semi, () => (sec += semi.turn ? sim.K.dt : 0))).toBe(false);
    expect(sec).toBeCloseTo(WAIT, 0);
    expect(semi.route).toEqual(['SB']);
    expect([sim.S.mv!.gaveUp.TL, sim.S.mv!.gaveUp.SL, sim.S.mv!.diverted.TL]).toEqual([0, 1, 0]);
    expect(unaccounted(sim.context)).toEqual([]);
  });
});

describe('KI-107: a vehicle that has rolled a little over its line does not enter while its way through is taken', () => {
  // In a 3.1.9 morning (seed 5150) a bus turning right on red onto US 78 had started and stopped again 14 cm over its
  // line. On the green it went on, up to the first car in the westbound left bay, which stands in its way (KI-106) and
  // could not leave either before the intersection was clear.
  const OVER = 0.14;

  it.each(
    (
      [
        ['bus', 'car', 0],
        ['bus', 'semi', 12],
        ['su', 'su', 12],
        ['su', 'bus', 0],
      ] as const
    ).flatMap((pair) => VERSIONS.map((version) => [version, ...pair] as const)),
  )('%s: a %s turning right and a %s %i m short of the westbound left bar', (version, type, other, short) => {
    const sim = empty(version);
    const { S, K } = sim;
    const right = sim.add('NB', type, { turn: 'NR' })!;
    Object.assign(right, { x: K.nbLine + OVER, v: 0, rtT: 2 });
    const left = sim.add('WB0', other)!;
    Object.assign(left, { path: 'WL', turn: '', x: sim.TURN.WL!.stop - short, v: short ? 8 : 0 });
    // Eastbound traffic keeps the right turn waiting at first.
    let next = 0;
    const traffic = () => {
      if (S.t > 20 || S.t < next) return;
      sim.add('EB0', 'car', { turn: 'none' });
      next = S.t + 2.5;
    };
    const gone = () => right.path !== 'NB' && right.path !== 'NR' && left.path !== 'WL';
    run(sim, version === '3.1.9' ? 240 : 120, [right, left], gone, traffic);
    expect(gone()).toBe(version === '3.1.9');
    // Both were still there on 3.1.8: one stopped in its turn, the other at its bar.
    if (version === '3.1.8') {
      expect([right.path, left.path]).toEqual(['NR', 'WL']);
      expect(Math.min(right.st, left.st)).toBeGreaterThan(40);
    }
  });

  // The rule itself, at both layouts: a standing vehicle in the way of a southbound right turn, the light green.
  it.each(VERSIONS.flatMap((version) => [1, 4].map((stage) => [version, stage] as const)))(
    '%s, stage %i: it stays where it stands as long as it counts as standing at its line',
    (version, stage) => {
      const stays = [0, 0.04, 0.1, OVER, 0.19].map((over) => {
        const sim = empty(version, stage);
        const { S, K } = sim;
        for (let i = 0; i < 20; i++) sim.step();
        const other = sim.add('EL', 'su')!;
        const x = sim.TURN.EL!.stop;
        Object.assign(other, { path: 'EL', turn: '', x, v: 0, stall: { x, until: 1e9 } });
        const v = sim.add('SB', 'bus', { turn: 'SR' })!;
        const line = junctionOf(sim.context, v)!.line;
        Object.assign(v, { x: line + over, v: 0, mustStop: false });
        for (let i = 0; i < 10 / K.dt; i++) {
          for (const h of ['XS', 'TS'] as const) S.heads[h].s = 'G';
          S.t += K.dt;
          moveVehicles(sim.context);
        }
        return v.x < line + 0.2 + 0.05;
      });
      expect(stays).toEqual(version === '3.1.9' ? [true, true, true, true, true] : [true, true, false, false, false]);
    },
  );
});

describe('KI-105 (not corrected): long vehicles in the mouth of Temple Street at the existing signal', () => {
  // One waits at the Temple Street bar to come out, the other is turning in. Known failures: see the issue.
  it.fails.each([
    ['a bus turning right in, a single-unit truck coming out', 'NB', 'bus', 'TE', 'su', 'R'],
    ['a tractor-trailer turning left in, one coming out', 'SB', 'semi', 'TW', 'semi', 'L'],
  ] as const)('%s: both get away', (_, path, type, turn, waiting, out) => {
    const sim = empty('3.1.9');
    const { S, K, G } = sim;
    const into = sim.add(path, type, { turn })!;
    if (path === 'NB') Object.assign(into, { x: K.nbRR, v: 0, out: true, nbDone: true });
    else Object.assign(into, { x: G.twWaitPoint, v: 0 });
    const from = sim.add('TL', waiting, { turn: out })!;
    Object.assign(from, { x: K.tStop, v: 0 });
    run(sim, 240, [into, from], () => from.path !== 'TL' && into.path !== path);
    expect([from.v > 0.05 || !S.veh.includes(from), into.v > 0.05 || !S.veh.includes(into)]).toEqual([true, true]);
  });
});

describe('KI-106 (not corrected): a bus turning right onto US 78 past the westbound left bay at the existing signal', () => {
  /** A vehicle at the northbound bar turning right, while a car stands first in the westbound left bay throughout. */
  const turnsRight = (version: Version, type: 'su' | 'bus' | 'semi') => {
    const sim = empty(version, 1, '2023PM');
    const { S, K } = sim;
    const v = sim.add('NB', type, { turn: 'NR' })!;
    Object.assign(v, { x: K.nbLine, v: 0 });
    const car = sim.add('WB0', 'car')!;
    const stand = () => Object.assign(car, { path: 'WL', turn: '', x: sim.TURN.WL!.stop, v: 0 });
    stand();
    run(sim, 240, [v, car], () => !S.veh.includes(v) || v.path === 'EB0', stand);
    return v.path === 'EB0' || !S.veh.includes(v);
  };

  it.each(['su', 'semi'] as const)('a %s turns past the first car in the bay', (type) => {
    expect(turnsRight('3.1.9', type)).toBe(true);
  });

  it.fails.each(VERSIONS)('%s: a bus does too', (version) => {
    expect(turnsRight(version, 'bus')).toBe(true);
  });
});
