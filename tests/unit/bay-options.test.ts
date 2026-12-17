// KI-62: the study options that set the length of a US 78 left-turn bay (wlBay, elBay), on the site geometry set,
// which states where each turn lane opens (SWITCH.at) and where it is full width (SWITCH.full, KI-34).
import { describe, expect, it } from 'vitest';
import { bayLine } from '../../src/simulation/ground.ts';
import type { Simulation } from '../../src/simulation/engine.ts';
import { behaviorOf, type SimulationVersion } from '../../src/simulation/version.ts';
import { migratedEngine, runOne, type EngineFactory } from '../../study/runner/run.ts';
import type { RunOptions } from '../../study/runner/types.ts';

/** The turn-lane switch points of a run with these options, as the run set them; `without` drops KI-62. */
function switches(version: SimulationVersion, options: Partial<RunOptions>, without = false) {
  let made: Simulation | undefined;
  const factory: EngineFactory = {
    createSim(opts) {
      const sim = migratedEngine.createSim(opts) as Simulation;
      made = sim;
      if (!without) return sim as never;
      // The runner reads the switch from the engine's behaviour set.
      const behavior = { ...sim.behavior, has: (id: string) => id !== 'KI-62' && sim.behavior.has(id as never) };
      return new Proxy(sim, { get: (t, k) => (k === 'behavior' ? behavior : Reflect.get(t, k)) }) as never;
    },
  };
  runOne({ stage: 1, profile: '2023PM', seed: 1, dur: 1, warm: 0, simulation: version, ...options }, factory);
  const s = made!;
  return { WL: { ...s.SWITCH.WL! }, EL: { ...s.SWITCH.EL! }, stopWL: s.TURN.WL!.stop, stopEL: s.TURN.EL!.stop };
}

describe('KI-62 is a switch of 3.0.1', () => {
  it('3.0.1 applies it and no earlier version does', () => {
    expect(behaviorOf('3.0.1').has('KI-62')).toBe(true);
    for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) expect(behaviorOf(v).has('KI-62')).toBe(false);
  });
});

describe('KI-62: a bay option keeps the taper of the lane', () => {
  const site = switches('3.0.1', {});
  const taper = { WL: site.WL.full! - site.WL.at, EL: site.EL.full! - site.EL.at };

  it('without an option the bays are those of the site', () => {
    expect(site.stopWL - site.WL.at).toBeCloseTo(44.45, 2);
    expect(taper.WL).toBeGreaterThan(5);
    expect(taper.EL).toBeGreaterThan(5);
  });

  it('without KI-62: a longer bay stretches the taper over the added length', () => {
    const r = switches('3.0.1', { wlBay: 91.4 }, true);
    expect(r.stopWL - r.WL.at).toBeCloseTo(91.4, 6);
    expect(r.WL.full).toBe(site.WL.full);
    expect(r.WL.full! - r.WL.at).toBeGreaterThan(taper.WL + 40);
  });

  it('without KI-62: a bay shorter than the full-width part opens beyond the point where it is full width', () => {
    const r = switches('3.0.1', { wlBay: 20 }, true);
    expect(r.WL.at).toBeGreaterThan(r.WL.full!);
  });

  it('with KI-62: the full-width point moves with the opening, and the taper keeps its length', () => {
    const r = switches('3.0.1', { wlBay: 91.4, elBay: 40 });
    expect(r.stopWL - r.WL.at).toBeCloseTo(91.4, 6);
    expect(r.WL.full! - r.WL.at).toBeCloseTo(taper.WL, 6);
    expect(r.stopEL - r.EL.at).toBeCloseTo(40, 6);
    expect(r.EL.full! - r.EL.at).toBeCloseTo(taper.EL, 6);
  });

  it('with KI-62: a bay shorter than its taper is refused', () => {
    expect(() => switches('3.0.1', { elBay: taper.EL - 1 })).toThrow(/shorter than its taper/);
  });

  it('the model geometry set states no full-width point, and its bays are set as before', () => {
    const r = switches('2.0.0', { wlBay: 61 });
    expect(r.WL.full).toBeUndefined();
    expect(r.stopWL - r.WL.at).toBeCloseTo(61, 6);
  });
});

it('KI-70: a long westbound bay separates before the old opening, without changing other runs', () => {
  const { WL } = switches('3.0.1', { wlBay: 91.4 });
  const line = WL.bayLine!;
  const i = line.d.indexOf(WL.at);
  const through = switches('3.0.1', { wlBay: 70 }).WL.bayLine!;
  const j = through.d.indexOf(through.d.find((t) => t > WL.full!)!);
  const k = line.d.findIndex((t) => t >= through.d[j]);
  expect(Math.hypot(line.x[k] - through.x[j], line.y[k] - through.y[j])).toBeGreaterThan(3);
  expect(i).toBeGreaterThan(0);
  expect(switches('3.0.1', {}).WL.bayLine).toBeUndefined();
});

it('KI-70: rotate a relocated bay offset with the through lane', () => {
  const through = { d: [0, 10, 30], x: [0, 10, 10], y: [0, 0, 20] };
  const turn = { d: [0, 10, 12, 30], x: [0, 10, 7, 7], y: [0, 0, 2, 20] };
  const moved = bayLine(through, turn, 10, 12, 30, 2);
  const i = moved.d.indexOf(4);
  expect([moved.x[i], moved.y[i]]).toEqual([4, 3]);
  expect([moved.x.at(-1), moved.y.at(-1)]).toEqual([7, 20]);
});
