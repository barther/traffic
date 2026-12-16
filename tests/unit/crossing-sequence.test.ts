// The crossing sequence (src/signals/crossing-sequence.ts): one function of the simulation state gives the phase, the
// flashers and the position of the gate arms. These tests run it on the engine for every observed train at every
// stage, and check what the sequence promises: the arms move only as the times of data/timing/railroad.json say, never
// jump, are down before the train and for as long as it is on the crossing, go up after the release, and turn back
// without a jump for a train called while they are going up; the engine's gateOn() agrees with it (KI-44).
//
// Every time is an assumption (the data says so, and a test here checks that it does). Nothing in this file says
// anything about the equipment at the real crossing.
import { describe, expect, it } from 'vitest';
import railroad from '../../data/timing/railroad.json' with { type: 'json' };
import { CROSSING_TIMING, closeAt, trainClearAt } from '../../src/signals/crossing.ts';
import {
  armPosition,
  crossingSequence,
  crossingTimeline,
  type CrossingPhase,
  type CrossingState,
} from '../../src/signals/crossing-sequence.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { RAIL } from '../../src/simulation/parameters.ts';
import { FT, MPH, TRAIN_OBSERVATIONS, type TrainObservation } from '../../src/simulation/train-observations.ts';
import type { SimulationVersion } from '../../src/simulation/version.ts';

const T = CROSSING_TIMING;
const STAGES = [1, 2, 3, 4] as const;
/** Seconds the arms must have been horizontal before a train arrives (49 CFR 234.223: at least five). */
const DOWN_BEFORE_TRAIN = 5;
/** Seconds of flashers before a train arrives (49 CFR 234.225: at least twenty). */
const WARNING_BEFORE_TRAIN = 20;

/** Calls a train and makes it the given observation: its direction, speed and length together (as addTrain does). */
function callTrain(sim: Simulation, o: TrainObservation): void {
  const before = sim.S.trains.length;
  expect(sim.addTrain(o.direction === 'east' ? 1 : -1)).toBe(true);
  const tr = sim.S.trains[before];
  tr.len = o.lengthFt * FT;
  tr.speed = o.speedMph * MPH;
  tr.obs = o.id;
}

function engine(version: SimulationVersion, stage: number): Simulation {
  const sim = createSim({ version });
  sim.setStage(stage);
  sim.advance(10);
  return sim;
}

interface Sample extends CrossingState {
  t: number;
  gateOn: boolean;
}

/** Steps the engine until the crossing has been idle for a few seconds, sampling the sequence at every step. */
function run(sim: Simulation, onStep?: (s: Sample) => void): Sample[] {
  const out: Sample[] = [];
  let idle = 0;
  while (idle < 5 / sim.K.dt) {
    const s: Sample = { ...crossingSequence(sim.S), t: sim.S.t, gateOn: sim.gateOn() };
    out.push(s);
    onStep?.(s);
    idle = s.phase === 'idle' ? idle + 1 : 0;
    sim.step();
    if (out.length > 2e5) throw new Error('the crossing never returned to idle');
  }
  return out;
}

/** The phases in the order they were entered. */
function order(samples: readonly Sample[]): CrossingPhase[] {
  const out: CrossingPhase[] = [];
  for (const s of samples) if (out[out.length - 1] !== s.phase) out.push(s.phase);
  return out;
}

describe('the assumed times of the crossing sequence (data/timing/railroad.json)', () => {
  const P = railroad.parameters;

  it('are the values the sequence uses, and the gate delays are the ones the engine uses', () => {
    expect(T).toEqual({
      closeDelay: P.gateDelay.value,
      unifiedCloseDelay: P.unifiedGateDelay.value,
      lightsLead: P.lightsLead.value,
      gateDescent: P.gateDescent.value,
      gateRise: P.gateRise.value,
    });
    expect(T.closeDelay).toBe(RAIL.gateDelay);
    expect(T.unifiedCloseDelay).toBe(RAIL.unifiedGateDelay);
  });

  it('every one of them is recorded as an assumption, the warning and gate delays included', () => {
    for (const key of ['warn', 'unifiedWarn', 'gateDelay', 'unifiedGateDelay'] as const) {
      expect(P[key].basis, key).toBe('assumed');
      expect(P[key].sources, key).toEqual(['legacy-model']);
    }
    for (const key of ['lightsLead', 'gateDescent', 'gateRise'] as const) {
      expect(P[key].basis, key).toBe('assumed');
      // The model's own assumption; the federal minimum two of them are kept within is cited beside it, as a limit.
      expect(P[key].sources[0], key).toBe('site-model-assumption');
      expect(P[key].unit, key).toBe('s');
      expect(P[key].description, key).toMatch(/[Aa]ssumed/);
    }
    expect(railroad.description).toMatch(/Not verified against railroad or crossing-equipment records/);
  });

  it('leave the arms down, and the flashers on, long enough before the train at every stage', () => {
    for (const [warn, close] of [
      [P.warn.value, T.closeDelay],
      [P.unifiedWarn.value, T.unifiedCloseDelay],
    ]) {
      // The flashers run at least 3 s before the arms move; they start no earlier than the call.
      expect(T.lightsLead).toBeGreaterThanOrEqual(3);
      const lights = Math.max(0, close - T.lightsLead);
      expect(warn - lights).toBeGreaterThanOrEqual(WARNING_BEFORE_TRAIN);
      expect(warn - (close + T.gateDescent)).toBeGreaterThanOrEqual(DOWN_BEFORE_TRAIN);
    }
    expect(T.gateDescent).toBeGreaterThan(0);
    expect(T.gateRise).toBeGreaterThan(0);
  });
});

describe('one train: every observed train at every stage (simulation 3.0.1)', () => {
  for (const stage of STAGES)
    for (const o of TRAIN_OBSERVATIONS)
      it(`stage ${stage}, ${o.id} (${o.direction}bound, ${o.speedMph} mph, ${o.lengthFt} ft)`, () => {
        const sim = engine('3.0.1', stage);
        callTrain(sim, o);
        const tr = sim.S.trains[0];
        const called = sim.S.t;
        const line = crossingTimeline(sim.S)!;
        const dt = sim.K.dt;
        const warn = stage === 4 ? RAIL.unifiedWarn : sim.K.warn;
        const delay = stage === 4 ? T.unifiedCloseDelay : T.closeDelay;
        // The times of the sequence, from the data alone.
        expect(line.preempted).toBe(called);
        expect(line.descent).toBe(called + delay);
        expect(line.lights).toBe(called + delay - T.lightsLead);
        expect(line.down).toBe(called + delay + T.gateDescent);
        expect(line.arrive).toBe(called + warn);
        expect(line.clear).toBe(trainClearAt(tr));
        expect(tr.obs).toBe(o.id);

        let release: number | null = null;
        const samples = run(sim, () => {
          if (release === null && !sim.S.pre) release = sim.S.preEndT;
        });
        expect(sim.S.halt).toBeNull();
        expect(release).not.toBeNull();
        // The engine releases preemption 3 s after the last car has cleared (within a step).
        expect(release! - line.clear).toBeGreaterThanOrEqual(3 - 1e-9);
        expect(release! - line.clear).toBeLessThan(3 + dt + 1e-9);

        // The phases come in the order of the sequence, each once. Stages 1 to 3 have no advance preemption: the
        // flashers start with the call.
        const phases = order(samples);
        const full: CrossingPhase[] = ['warning', 'descending', 'down', 'occupied', 'clearing', 'rising', 'idle'];
        expect(phases).toEqual(stage === 4 ? ['preempted', ...full] : full);

        let previous: Sample | null = null;
        for (const s of samples) {
          expect(s.arm).toBeGreaterThanOrEqual(0);
          expect(s.arm).toBeLessThanOrEqual(1);
          // By the times of the data, and nothing else.
          const expected =
            s.t < line.descent
              ? 0
              : s.t < release!
                ? Math.min(1, (s.t - line.descent) / T.gateDescent)
                : Math.max(0, 1 - (s.t - release!) / T.gateRise);
          expect(s.arm).toBeCloseTo(expected, 9);
          if (previous) {
            // Continuous: in one step the arms move no more than their rate allows.
            const rate = s.t <= release! ? 1 / T.gateDescent : 1 / T.gateRise;
            expect(Math.abs(s.arm - previous.arm)).toBeLessThanOrEqual(rate * dt + 1e-9);
            // Down, then up: never the other way.
            if (s.t <= release!) expect(s.arm).toBeGreaterThanOrEqual(previous.arm);
            else expect(s.arm).toBeLessThanOrEqual(previous.arm);
          }
          // The train never has the crossing with the arms not down, and they are down well before it.
          if (s.t >= tr.arriveAt - DOWN_BEFORE_TRAIN && s.t < trainClearAt(tr)) expect(s.arm).toBe(1);
          if (s.phase === 'occupied') expect(s.arm).toBe(1);
          if (s.phase === 'down' || s.phase === 'clearing') expect(s.arm).toBe(1);
          // The flashers: from lightsLead before the arms move until the arms are up, alternating every half second.
          const lit = s.t >= line.lights && s.t < release! + T.gateRise;
          expect(s.lights).toBe(lit);
          expect(s.flasher).toBe(lit ? Math.floor(s.t * 2) % 2 : -1);
          if (s.arm > 0) expect(s.lights).toBe(true);
          // Closed to road vehicles from the moment the arms start down until they are up: and the engine agrees.
          expect(s.closed).toBe(s.t >= line.descent && s.t < release! + T.gateRise);
          expect(s.gateOn).toBe(s.closed);
          previous = s;
        }
        // The arms are down no later than the data says, and stay down until the release.
        const down = samples.find((s) => s.arm === 1)!;
        expect(down.t).toBeLessThan(line.down + dt + 1e-9);
        expect(tr.arriveAt - down.t).toBeGreaterThanOrEqual(DOWN_BEFORE_TRAIN);
        const last = samples[samples.length - 1];
        expect(last).toMatchObject({ phase: 'idle', arm: 0, lights: false, flasher: -1, closed: false });
      });
});

describe('the sequence is a function of the state: no clock, no memory', () => {
  it('gives the same answer whenever and however often it is asked, and for any time of a frozen state', () => {
    const sim = engine('3.0.1', 1);
    callTrain(sim, TRAIN_OBSERVATIONS[4]);
    sim.advance(9);
    const frozen = structuredClone({
      pre: sim.S.pre,
      preEndT: sim.S.preEndT,
      trains: sim.S.trains,
      stage: sim.S.stage,
      t: sim.S.t,
    });
    const first = crossingSequence(frozen);
    expect(first.phase).toBe('descending');
    // Asked out of order, and many times: nothing it returned before changes what it returns.
    const times = [40, 3, 12.5, 0, 27, 3, 12.5];
    const answers = times.map((t) => crossingSequence(frozen, frozen.pre!.start + t));
    expect(crossingSequence(frozen)).toEqual(first);
    expect(times.map((t) => crossingSequence(frozen, frozen.pre!.start + t))).toEqual(answers);
    expect(answers[1]).toEqual(answers[5]);
    // The state it was given is not written to.
    expect(frozen).toEqual({
      pre: sim.S.pre,
      preEndT: sim.S.preEndT,
      trains: sim.S.trains,
      stage: sim.S.stage,
      t: sim.S.t,
    });
    // Continuous in time, at a resolution a hundred times finer than a step.
    let before = armPosition(frozen, frozen.pre!.start - 1);
    for (let k = 1; k <= 45_000; k++) {
      const arm = armPosition(frozen, frozen.pre!.start - 1 + k * 0.001);
      expect(Math.abs(arm - before)).toBeLessThanOrEqual(0.001 / T.gateDescent + 1e-12);
      before = arm;
    }
  });

  it('a restart puts the arms up and the flashers out, whatever the crossing was doing', () => {
    for (const stage of STAGES)
      for (const after of [1, 8, 20, 40]) {
        const sim = engine('3.0.1', stage);
        callTrain(sim, TRAIN_OBSERVATIONS[0]);
        sim.advance(after);
        // Restarting the stage is what the page's restart button does.
        sim.setStage(stage);
        expect(crossingSequence(sim.S)).toEqual({ phase: 'idle', arm: 0, lights: false, flasher: -1, closed: false });
        expect(sim.gateOn()).toBe(false);
        expect(sim.S.trains).toEqual([]);
        // And the next train starts a whole sequence again.
        sim.advance(5);
        callTrain(sim, TRAIN_OBSERVATIONS[0]);
        expect(armPosition(sim.S)).toBe(0);
        expect(crossingTimeline(sim.S)!.descent).toBe(sim.S.t + (stage === 4 ? T.unifiedCloseDelay : T.closeDelay));
      }
  });

  it('a restart while the arms are going up also puts them up at once', () => {
    const sim = engine('3.0.1', 2);
    callTrain(sim, TRAIN_OBSERVATIONS[4]);
    while (sim.S.pre) sim.step();
    sim.advance(3);
    expect(crossingSequence(sim.S).phase).toBe('rising');
    sim.setStage(2);
    expect(crossingSequence(sim.S)).toMatchObject({ phase: 'idle', arm: 0, flasher: -1 });
  });
});

describe('successive trains', () => {
  it('a train cannot be called while another is being served: the engine refuses it and the arms stay down', () => {
    for (const stage of STAGES) {
      const sim = engine('3.0.1', stage);
      callTrain(sim, TRAIN_OBSERVATIONS[4]);
      const tr = sim.S.trains[0];
      for (const at of [tr.arriveAt - 3, tr.arriveAt + 10, trainClearAt(tr) + 1]) {
        sim.advance(at - sim.S.t);
        const before = crossingSequence(sim.S);
        expect(before.arm).toBe(1);
        expect(sim.addTrain(-1)).toBe(false);
        expect(sim.S.trains).toHaveLength(1);
        expect(crossingSequence(sim.S)).toEqual(before);
      }
    }
  });

  for (const stage of STAGES)
    for (const gap of [0, 0.05, 1, 2.5, 4, 6, 7.9])
      it(`stage ${stage}: a train called ${gap} s after the release, with the arms still going up, turns them back without a jump`, () => {
        const sim = engine('3.0.1', stage);
        const dt = sim.K.dt;
        callTrain(sim, TRAIN_OBSERVATIONS[4]);
        while (sim.S.pre) sim.step();
        const release = sim.S.preEndT!;
        sim.advance(gap);
        const atCall = crossingSequence(sim.S);
        expect(atCall.phase).toBe('rising');
        expect(atCall.arm).toBeCloseTo(1 - (sim.S.t - release) / T.gateRise, 9);
        callTrain(sim, TRAIN_OBSERVATIONS[1]);
        const second = sim.S.trains[sim.S.trains.length - 1];
        const called = sim.S.t;
        // The flashers never stopped, so the arms start back down with the call, not a gate delay after it.
        expect(closeAt(sim.S)).toBe(called);
        const line = crossingTimeline(sim.S)!;
        expect(line.descent).toBe(called);
        expect(line.down).toBeCloseTo(called + (1 - atCall.arm) * T.gateDescent, 9);
        // The first train, cleared before this preemption began, may still be in S.trains (for the shorter gaps
        // here): the timeline is the second's, not the first's arrival minutes before the call.
        expect(line.arrive).toBe(second.arriveAt);
        expect(line.clear).toBe(trainClearAt(second));
        let previous: Sample = { ...crossingSequence(sim.S), t: sim.S.t, gateOn: sim.gateOn() };
        // The call itself moves nothing.
        expect(previous.arm).toBe(atCall.arm);
        let lowest = previous.arm;
        const samples = run(sim, (s) => {
          if (s.t > called && s.t <= trainClearAt(second)) {
            expect(Math.abs(s.arm - previous.arm)).toBeLessThanOrEqual(dt / T.gateDescent + 1e-9);
            // Back down from where they were: never further up than at the call.
            expect(s.arm).toBeGreaterThanOrEqual(previous.arm);
            expect(s.lights).toBe(true);
            expect(s.flasher).not.toBe(-1);
            // The crossing never reopened between the two trains.
            expect(s.closed).toBe(true);
            expect(s.gateOn).toBe(true);
            lowest = Math.min(lowest, s.arm);
          }
          if (s.t >= second.arriveAt - DOWN_BEFORE_TRAIN && s.t < trainClearAt(second)) expect(s.arm).toBe(1);
          previous = s;
        });
        expect(lowest).toBe(atCall.arm);
        expect(sim.S.halt).toBeNull();
        expect(order(samples).filter((p) => p !== 'descending')).toEqual([
          'down',
          'occupied',
          'clearing',
          'rising',
          'idle',
        ]);
      });

  it('a train called once the arms are up again starts a whole new sequence', () => {
    for (const stage of STAGES) {
      const sim = engine('3.0.1', stage);
      callTrain(sim, TRAIN_OBSERVATIONS[4]);
      while (sim.S.pre) sim.step();
      // One step more than the rise: the engine's time is a sum of steps, a hair off the round figure.
      sim.advance(T.gateRise + sim.K.dt);
      expect(crossingSequence(sim.S)).toMatchObject({ phase: 'idle', arm: 0, flasher: -1, closed: false });
      callTrain(sim, TRAIN_OBSERVATIONS[7]);
      const delay = stage === 4 ? T.unifiedCloseDelay : T.closeDelay;
      expect(closeAt(sim.S)).toBe(sim.S.t + delay);
      const phases = order(run(sim));
      expect(phases.slice(-7)).toEqual(['warning', 'descending', 'down', 'occupied', 'clearing', 'rising', 'idle']);
    }
  });
});

describe('the engine and the sequence, by version', () => {
  it('3.0.0 keeps the legacy rule: the engine reopens the crossing at the release, while the arms are still down', () => {
    // The reproduction of KI-44: the same train, the same sequence, and for gateRise seconds after the release the
    // engine of 3.0.0 lets vehicles through a crossing the sequence shows closed.
    for (const stage of STAGES) {
      const sim = engine('3.0.0', stage);
      callTrain(sim, TRAIN_OBSERVATIONS[4]);
      const start = sim.S.pre!.start;
      const delay = stage === 4 ? T.unifiedCloseDelay : T.closeDelay;
      let open = 0;
      const samples = run(sim, (s) => {
        // Until the release the two agree, as on every version.
        if (sim.S.pre) expect(s.gateOn).toBe(s.t >= start + delay);
        if (sim.S.pre) expect(s.gateOn).toBe(s.closed);
        if (s.closed && !s.gateOn) open++;
      });
      // gateRise seconds of steps (one more or less: the engine's time is a sum of steps).
      expect(Math.abs(open - T.gateRise / sim.K.dt)).toBeLessThanOrEqual(1);
      expect(samples.some((s) => s.phase === 'rising' && s.arm > 0.9 && !s.gateOn)).toBe(true);
    }
  });

  it('1.0.0 and 2.0.0 keep the legacy gate rule exactly', () => {
    for (const version of ['1.0.0', '2.0.0'] as const)
      for (const stage of STAGES) {
        const sim = engine(version, stage);
        expect(sim.addTrain(1)).toBe(true);
        const start = sim.S.pre!.start;
        const delay = stage === 4 ? RAIL.unifiedGateDelay : RAIL.gateDelay;
        let steps = 0;
        while (sim.S.trains.length && steps++ < 1e5) {
          expect(sim.gateOn()).toBe(!!sim.S.pre && sim.S.t >= start + delay);
          sim.step();
        }
        expect(sim.gateOn()).toBe(false);
      }
  });
});
