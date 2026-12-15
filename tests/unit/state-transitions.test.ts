// Vehicles and events across state transitions (the review of the combined 3.0.1): a turning tractor-trailer whose
// trailer is still on the tracks (KI-48), a timing plan chosen with vehicles already on the road (KI-49), trains the
// engine refuses or that follow one another closely in a study (KI-50), and what a study counts during its warm-up
// (KI-51). Each is reproduced on 3.0.0, which keeps the legacy rule, and shown corrected on 3.0.1.
import { describe, expect, it } from 'vitest';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { onTrackZone } from '../../src/simulation/occupancy.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import { observeCompliance } from '../../src/site/compliance.ts';
import { applyPlan } from '../../src/ui/controls.ts';
import { runOne } from '../../study/runner/run.ts';

/**
 * A tractor-trailer sent southbound to turn right onto US 78, alone on the road. Stage 2 (minimum recall) serves the
 * southbound approach every cycle: at stage 1 a lone truck waits before the tracks, unseen by the loops past them.
 */
function turningSemi(version: '3.0.0' | '3.0.1'): { sim: Simulation; semi: Vehicle } {
  const sim = createSim({ version });
  sim.setStage(2);
  sim.S.flags.external = true;
  for (const v of [...sim.S.veh]) v.x = 1e6; // the start-up car leaves at once
  sim.advance(1);
  const semi = sim.add('SB', 'semi', { turn: 'SR' })!;
  return { sim, semi };
}

describe('KI-48: a turning tractor-trailer with its trailer on the tracks', () => {
  it('is on the tracks for the train-arrival check on 3.0.1, and is not seen on 3.0.0', () => {
    for (const version of ['3.0.0', '3.0.1'] as const) {
      const { sim, semi } = turningSemi(version);
      const K = sim.K;
      // Seconds during which the semi has left the southbound path for its turn while its rear is still between the
      // edges of the track zone, and what the engine's check says then.
      let unseen = 0;
      let seen = 0;
      for (let i = 0; i < 20 * 400 && semi.path !== 'WB0'; i++) {
        sim.step();
        if (semi.path === 'SR' && semi.x > K.trkN && semi.x - semi.len < K.trkS) {
          if (onTrackZone(sim.context, semi)) seen += K.dt;
          else unseen += K.dt;
        }
      }
      if (version === '3.0.0') {
        expect(unseen, '3.0.0: the trailer on the tracks is not seen').toBeGreaterThan(1);
        expect(seen).toBe(0);
      } else {
        expect(seen, '3.0.1: the trailer on the tracks is seen').toBeGreaterThan(1);
        expect(unseen).toBe(0);
      }
    }
  });

  it('a train meeting a turning semi stalled with its trailer across the tracks stops the run on 3.0.1 only', () => {
    for (const version of ['3.0.0', '3.0.1'] as const) {
      const { sim, semi } = turningSemi(version);
      // The semi stops 3 m past where it leaves the southbound path: its front on the turn, its trailer on the tracks.
      semi.stall = { x: sim.SWITCH.SR!.at + 3, until: 1e9 };
      for (let i = 0; i < 20 * 300 && (semi.path !== 'SR' || semi.v > 0.01); i++) sim.step();
      expect(semi.path).toBe('SR');
      expect(semi.x - semi.len).toBeLessThan(sim.K.trkS);
      sim.addTrain(1);
      const clear = sim.trainClearAt(sim.S.trains[0]);
      while (!sim.S.halt && sim.S.t < clear) sim.step();
      if (version === '3.0.0') expect(sim.S.halt, '3.0.0: the train passes through the trailer unseen').toBeFalsy();
      else expect(sim.S.halt, '3.0.1: the train meets the trailer').toMatch(/on the tracks/);
    }
  });
});

describe('KI-48: what is on Sweetwater Road of a vehicle that has turned', () => {
  /** A vehicle sent alone at stage 2 to make a turn into Temple Street, stalled `at` metres along that street. */
  function intoTemple(type: 'car' | 'semi', from: 'SB' | 'NB', at: number): { sim: Simulation; v: Vehicle } {
    const sim = createSim({ version: '3.0.1' });
    sim.setStage(2);
    sim.S.flags.external = true;
    for (const o of [...sim.S.veh]) o.x = 1e6;
    sim.advance(1);
    const v = sim.add(from, type, from === 'SB' ? { turn: 'TW' } : { turn: 'TE' })!;
    const path = from === 'SB' ? 'TW' : 'TE';
    for (let i = 0; i < 20 * 300 && v.path !== path; i++) sim.step();
    expect(v.path).toBe(path);
    // Stalled once on the Temple Street path (its distances start at the turn), so that it stops there.
    v.stall = { x: at, until: 1e9 };
    for (let i = 0; i < 20 * 60 && (v.v > 0.01 || v.x < at - 0.5); i++) sim.step();
    expect(v.path).toBe(path);
    expect(v.x).toBeCloseTo(at, 0);
    return { sim, v };
  }

  it('a car stalled 30 m into Temple Street is not on the tracks, and a train passes without a strike', () => {
    // The southbound left into Temple Street leaves Sweetwater Road before the tracks: nothing of it is on them.
    const { sim, v } = intoTemple('car', 'SB', 30);
    expect(onTrackZone(sim.context, v)).toBe(false);
    const blockages = sim.S.counters.blockages;
    sim.addTrain(1);
    const clear = sim.trainClearAt(sim.S.trains[0]);
    while (!sim.S.halt && sim.S.t < clear) sim.step();
    expect(sim.S.halt).toBeFalsy();
    expect(sim.S.counters.blockages).toBe(blockages);
  });

  it('a northbound tractor-trailer just into Temple Street, past the tracks, still has its trailer on them', () => {
    // The northbound right into Temple Street leaves Sweetwater Road past the tracks: a 22.4 m combination stopped
    // 3 m into the street has most of its trailer behind the turn, across the tracks; 30 m in, none of it.
    const near = intoTemple('semi', 'NB', 3);
    expect(onTrackZone(near.sim.context, near.v)).toBe(true);
    const far = intoTemple('semi', 'NB', 30);
    expect(onTrackZone(far.sim.context, far.v)).toBe(false);
  });
});

describe('KI-49: a timing plan chosen with vehicles on the road', () => {
  it('a southbound left made before a lefts-prohibited plan was chosen is recorded as unauthorized, not permissive', () => {
    // The plan changed under the running engine, as the legacy page did (3.0.1's page restarts the stage instead).
    const sim = createSim({ version: '3.0.1' });
    sim.setStage(4);
    sim.S.flags.external = true;
    const left = sim.add('SB', 'car', { turn: 'SL' })!;
    const watch = observeCompliance(sim);
    applyPlan(sim.K, 'P2023AM');
    expect(sim.K.noSBL).toBe(true);
    watch.advance(240);
    const at = watch.records.filter((r) => r.id === left.id && r.movement.includes('SL'));
    // Its entry into the unified intersection (the stop line north of Temple Street); the repeater location further on
    // is not a stop line and is recorded as a traverse.
    const turned = at.filter((r) => r.permission === 'prohibited' && r.control !== 'repeater');
    expect(turned.length, JSON.stringify(at.map((r) => [r.line, r.permission, r.cls]))).toBeGreaterThan(0);
    for (const r of turned) expect(r.cls, r.reason).toBe('unauthorized');
  });
});

describe('KI-50: trains in a study', () => {
  const events = [
    { type: 'train' as const, at: 60, dir: 1 },
    // Called while the first is still being served: the engine refuses it.
    { type: 'train' as const, at: 90, dir: -1 },
  ];
  const run = (version: '3.0.0' | '3.0.1') =>
    // Each run gets its own copy: the runner marks an event done on the object it is given.
    runOne({
      stage: 1,
      profile: '2023PM',
      seed: 71,
      warm: 120,
      dur: 900,
      events: structuredClone(events),
      simulation: version,
    });

  it('3.0.0 loses the train the engine refuses; 3.0.1 calls it once the crossing is free and says so', () => {
    const before = run('3.0.0');
    expect(before.trains, '3.0.0: one train recorded of the two asked for').toHaveLength(1);
    expect(before.trainCalls).toBeUndefined();
    const after = run('3.0.1');
    expect(after.trains).toHaveLength(2);
    expect(after.trainCalls).toMatchObject({ asked: 2, called: 2, deferred: 1, waitingAtEnd: 0 });
    expect(after.trainCalls!.deferredSec).toBeGreaterThan(30);
    // The second train is called right after the first has cleared, within one five-second sample: it is still a
    // train of its own, called after the first one's gates rose.
    const [a, b] = after.trains!;
    expect(a.cleared).not.toBeNull();
    expect(b.called).toBeGreaterThanOrEqual(a.cleared!);
    expect(b.called - a.cleared!).toBeLessThan(5);
  }, 300_000);
});

describe('KI-51: the warm-up is not counted', () => {
  it('a one-second measured period after a five-minute warm-up reports no cycles on 3.0.1 (3.0.0 reports them)', () => {
    const o = { stage: 1, profile: '2023PM', seed: 71, warm: 300, dur: 1 };
    const before = runOne({ ...o, simulation: '3.0.0' });
    const after = runOne({ ...o, simulation: '3.0.1' });
    expect(before.cycles, '3.0.0 counts the cycles of the warm-up').toBeGreaterThan(0);
    expect(after.cycles).toBe(0);
  }, 60_000);

  it('the zone-hold time of a stage-4 run with a stall during the warm-up starts at the end of the warm-up', () => {
    const o = { stage: 4, profile: '2023PM', seed: 71, warm: 300, dur: 1 };
    const after = runOne({ ...o, simulation: '3.0.1' });
    expect(after.holdSec).toBeLessThanOrEqual(1.05);
  }, 60_000);
});
