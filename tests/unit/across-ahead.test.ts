// KI-60: which vehicle across the path a driver holds for (acrossAhead, src/simulation/conflicts.ts), on 3.0.1 with
// and without the correction. Staged situations with no other traffic, on the site geometry set, whose crossings are
// listed by where the paths meet while a vehicle holds short of each by that crossing's own clearance.
//
//   - the nearest hold point is the one held at, whatever the order of the list;
//   - a nearer point the driver can no longer stop for does not hide a farther one it can;
//   - a combination truck sees a vehicle across its path beyond the track in time to stop at the bar before it.
//
// KI-37 (a vehicle does not enter a junction while the way through it is not free) catches most of what the legacy
// rule misses on 3.0.1; the truck is shown without it, as the rule alone.
import { describe, expect, it } from 'vitest';
import { acrossAhead } from '../../src/simulation/conflicts.ts';
import type { Simulation } from '../../src/simulation/engine.ts';
import type { Vehicle, VehicleTypeName } from '../../src/simulation/types.ts';
import { behaviorOf, type CorrectionId } from '../../src/simulation/version.ts';
import { engineWith } from '../site/support/behavior.ts';

/** 3.0.1 at stage 1 with no arrivals and US 78 green throughout, without the corrections named. */
function engine(remove: CorrectionId[]): Simulation {
  const sim = engineWith('3.0.1', { remove });
  sim.setStage(1);
  sim.S.flags.external = true;
  sim.K.mainMin = 1e6;
  return sim;
}

/** Puts a vehicle on a path at a position, at rest. */
function place(sim: Simulation, path: string, x: number, type: VehicleTypeName = 'car'): Vehicle {
  const entry = sim.TURN[path] ? (path === 'NL' || path === 'ER' ? path : sim.SWITCH[path]!.from) : path;
  const v = sim.add(entry, type)!;
  v.path = path;
  v.x = x;
  v.v = 0;
  if (sim.TURN[path]) v.turn = '';
  return v;
}

/** A car broken down across `mover`'s path where it crosses `other`; returns the point where `mover` holds for it. */
function brokenDown(sim: Simulation, mover: string, other: string): number {
  const c = sim.G.crossings![mover].find((q) => q.path === other)!;
  const o = place(sim, other, c.otherAt + 1);
  o.stall = { x: o.x, until: 1e9 };
  return c.at - c.clear - 0.3;
}

describe('KI-60 is a switch of 3.0.1', () => {
  it('3.0.1 applies it and no earlier version does', () => {
    expect(behaviorOf('3.0.1').has('KI-60')).toBe(true);
    for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) expect(behaviorOf(v).has('KI-60')).toBe(false);
  });
});

describe('KI-60: the point a driver holds at for a vehicle across its path', () => {
  /** An eastbound left at 5 m/s past its stop line, with cars broken down across the southbound and westbound lanes. */
  function eastboundLeft(remove: CorrectionId[]) {
    const sim = engine(remove);
    const sb = brokenDown(sim, 'EL', 'SB');
    const wb = brokenDown(sim, 'EL', 'WB0');
    const v = place(sim, 'EL', 318);
    v.v = 5;
    const first = acrossAhead(sim.context, v);
    for (let i = 0; i < 20 * 10; i++) sim.step();
    return { sb, wb, first, x: v.x };
  }

  it('the site lists the southbound crossing of the eastbound left first, though its hold point is the farther', () => {
    const r = eastboundLeft([]);
    expect(r.wb).toBeLessThan(r.sb - 1);
  });

  it('without KI-60: the driver is sent to the farther point and ends past the nearer one', () => {
    const r = eastboundLeft(['KI-60']);
    expect(r.first).toBeCloseTo(r.sb, 6);
    expect(r.x).toBeGreaterThan(r.wb + 0.2);
  });

  it('without KI-60 or KI-37: it stops at the farther point, 1.6 m into the crossing of the westbound lanes', () => {
    const r = eastboundLeft(['KI-60', 'KI-37']);
    expect(r.x).toBeCloseTo(r.sb, 2);
  });

  it('with KI-60: it stops at the nearer point', () => {
    const r = eastboundLeft([]);
    expect(r.first).toBeCloseTo(r.wb, 6);
    expect(Math.abs(r.x - r.wb)).toBeLessThan(0.05);
  });

  it('a nearer point the driver can no longer stop for does not hide a farther one it can', () => {
    const at = (remove: CorrectionId[]) => {
      const sim = engine(remove);
      const nl = brokenDown(sim, 'EL', 'NL');
      const sb = brokenDown(sim, 'EL', 'SB');
      const v = place(sim, 'EL', 320);
      v.v = 6;
      const stop = (v.v * v.v) / (2 * sim.K.brake) - 0.05;
      return { nl, sb, stop, x: v.x, held: acrossAhead(sim.context, v) };
    };
    const old = at(['KI-60']);
    expect(old.nl - old.x).toBeLessThan(old.stop);
    expect(old.sb - old.x).toBeGreaterThan(old.stop);
    // The legacy rule gives the nearer point, which the caller then drops: the driver holds for neither.
    expect(old.held).toBeCloseTo(old.nl, 6);
    expect(at([]).held).toBeCloseTo(old.sb, 6);
  });

  /**
   * A combination truck southbound on the Sweetwater green at 9 m/s, 22 m before the bar at the track, and a car broken
   * down across its path beyond the track (where it crosses the eastbound lanes). KI-37 is left out, and US 78 has its
   * ordinary minimum, so that a car waiting at the line calls the Sweetwater green.
   */
  function truck(remove: CorrectionId[]) {
    const sim = engineWith('3.0.1', { remove: ['KI-37', ...remove] });
    sim.setStage(1);
    sim.S.flags.external = true;
    const { K } = sim;
    const caller = place(sim, 'SB', K.xLine - 1);
    for (let i = 0; i < 20 * 60 && sim.S.heads.XS.s !== 'G'; i++) sim.step();
    expect(sim.S.heads.XS.s).toBe('G');
    sim.S.veh.splice(sim.S.veh.indexOf(caller), 1);
    const semi = place(sim, 'SB', K.rrLine - 22, 'semi');
    semi.v = 9;
    brokenDown(sim, 'SB', 'EB0');
    for (let i = 0; i < 20 * 60; i++) sim.step();
    return { x: semi.x, onTrack: semi.x > K.trkN && semi.x - semi.len < K.trkS, rrLine: K.rrLine };
  }

  it('without KI-60: a combination truck sees the car too late to stop at the bar, and stops on the track', () => {
    expect(truck(['KI-60']).onTrack).toBe(true);
  });

  it('with KI-60: it stops at the bar before the track', () => {
    const r = truck([]);
    expect(r.onTrack).toBe(false);
    expect(r.x).toBeCloseTo(r.rrLine, 2);
  });
});
