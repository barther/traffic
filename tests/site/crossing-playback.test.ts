// Gate position at equivalent simulation timestamps is identical across playback speeds.
//
// The same scenario (traffic, a train called at the same simulated time) is played through the page's own fixed-step
// driver (src/simulation/clock.ts) as the page plays it: frames of real time at 1x, 4x and 12x, at 60 frames a second,
// at 4 frames a second, at irregular frame times, and with a pause in the middle of the descent. After every frame the
// view the scene would be handed (src/site/live.ts) is recorded. What the scene draws of the crossing (the arm
// position, the flasher, the phase) and where it draws the train must be the same at the same simulated time in every
// playback, to the last bit, and equal to a run stepped one step at a time with no frames at all.
//
// This is the engine and the view, headless. tests/browser/site-crossing.spec.ts reads the same numbers back from the
// scene on the running page.
import { describe, expect, it } from 'vitest';
import { trainClearAt } from '../../src/signals/crossing.ts';
import { crossingSequence } from '../../src/signals/crossing-sequence.ts';
import { FixedStepDriver } from '../../src/simulation/clock.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { MPH } from '../../src/simulation/train-observations.ts';
import { createLiveView } from '../../src/site/live.ts';
import type { GateView } from '../../src/site/actors/types.ts';
import { callTrain, siteFixture, TRAIN_OBSERVATIONS } from './crossing-support.ts';

const { paths, crossing } = siteFixture();

/** Simulated seconds of traffic before the train is called, and after the arms are up again. */
const WARM = 30;
const AFTER = 12;

interface Frame {
  /** The engine's step count and time when the frame was drawn, and the fraction of a step the driver reports. */
  step: number;
  t: number;
  alpha: number;
  gates: GateView;
  /** Station of the train's head along the track, metres, or null with no train. */
  head: number | null;
}

interface Playback {
  frames: Frame[];
  /** The frames by step: what was drawn at each simulated time a frame fell on. */
  byStep: Map<number, Frame>;
  sim: Simulation;
}

function scenario(stage: number, seed: number): { sim: Simulation; callStep: number } {
  const sim = createSim({ version: '3.0.1' });
  sim.S.seed = seed;
  sim.setStage(stage);
  sim.S.flags.traffic = 3;
  sim.S.profile = '2023PM';
  return { sim, callStep: Math.round(WARM / sim.K.dt) };
}

/**
 * Plays the scenario through the fixed-step driver. `frameMs` gives the real time of each frame in turn; `paused`
 * says whether the page is paused during a frame (by its index).
 */
function play(
  stage: number,
  seed: number,
  train: (typeof TRAIN_OBSERVATIONS)[number],
  speed: number,
  frameMs: (i: number) => number,
  paused: (i: number, sim: Simulation) => boolean = () => false,
): Playback {
  const { sim, callStep } = scenario(stage, seed);
  const live = createLiveView(sim, paths, crossing);
  let steps = 0;
  let end = Infinity;
  const driver = new FixedStepDriver(
    () => {
      // The train is called at the same step in every playback, as a control pressed at that simulated time would.
      if (steps === callStep) callTrain(sim, train);
      sim.step();
      steps++;
      if (end === Infinity && steps > callStep && !sim.S.pre && crossingSequence(sim.S).phase === 'idle')
        end = steps + Math.round(AFTER / sim.K.dt);
    },
    () => sim.K.dt,
  );
  driver.speed = speed;
  const frames: Frame[] = [];
  const byStep = new Map<number, Frame>();
  let now = 0;
  driver.start(now);
  for (let i = 0; steps < end; i++) {
    driver.paused = paused(i, sim);
    now += frameMs(i);
    const tick = driver.tick(now);
    const view = live.view(tick.alpha);
    const frame: Frame = {
      step: steps,
      t: sim.S.t,
      alpha: tick.alpha,
      gates: view.gates!,
      head: view.trains[0]?.head ?? null,
    };
    frames.push(frame);
    if (!byStep.has(steps)) byStep.set(steps, frame);
    if (i > 5e6) throw new Error('the playback did not end');
  }
  return { frames, byStep, sim };
}

/** The same scenario with no driver and no frames: one step at a time, the view read after each. */
function reference(stage: number, seed: number, train: (typeof TRAIN_OBSERVATIONS)[number]): Map<number, Frame> {
  const { sim, callStep } = scenario(stage, seed);
  const live = createLiveView(sim, paths, crossing);
  const out = new Map<number, Frame>();
  let end = Infinity;
  for (let steps = 0; steps <= end;) {
    if (steps === callStep) callTrain(sim, train);
    sim.step();
    steps++;
    // A few seconds longer than any playback: a frame runs up to sixty steps past the end.
    if (end === Infinity && steps > callStep && !sim.S.pre && crossingSequence(sim.S).phase === 'idle')
      end = steps + Math.round((AFTER + 5) / sim.K.dt);
    const view = live.view(1);
    out.set(steps, { step: steps, t: sim.S.t, alpha: 1, gates: view.gates!, head: view.trains[0]?.head ?? null });
  }
  return out;
}

/** A deterministic sequence of irregular frame times, 3 to 260 ms (the driver counts at most 100 ms of a frame). */
function irregular(seed: number): (i: number) => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const u = x / 4294967296;
    return u < 0.1 ? 180 + u * 800 : 3 + u * 60;
  };
}

describe('the crossing as drawn is the same at the same simulated time, however it is played', () => {
  // The shortest and one of the longest observed trains, one in each direction; the existing and the unified signal.
  const cases = [
    { stage: 1, seed: 11, train: TRAIN_OBSERVATIONS[4] },
    { stage: 4, seed: 23, train: TRAIN_OBSERVATIONS[4] },
    { stage: 2, seed: 23, train: TRAIN_OBSERVATIONS[1] },
    { stage: 4, seed: 11, train: TRAIN_OBSERVATIONS[6] },
  ];
  for (const c of cases)
    it(`stage ${c.stage}, seed ${c.seed}, train ${c.train.id}: 1x, 4x, 12x, slow and irregular frames, a pause`, () => {
      const ref = reference(c.stage, c.seed, c.train);
      /** Metres of track a second, signed by direction. */
      const velocity = c.train.speedMph * MPH * (c.train.direction === 'east' ? 1 : -1);
      const sixty = (): number => 1000 / 60;
      const playbacks: [string, Playback][] = [
        ['1x at 60 frames a second', play(c.stage, c.seed, c.train, 1, sixty)],
        ['4x at 60 frames a second', play(c.stage, c.seed, c.train, 4, sixty)],
        ['12x at 60 frames a second', play(c.stage, c.seed, c.train, 12, sixty)],
        ['12x at 4 frames a second', play(c.stage, c.seed, c.train, 12, () => 250)],
        ['4x at irregular frame times', play(c.stage, c.seed, c.train, 4, irregular(c.seed))],
        ['12x at irregular frame times', play(c.stage, c.seed, c.train, 12, irregular(c.seed + 1))],
        [
          // Paused for 200 frames from the moment the arms are a third of the way down.
          '4x with a pause during the descent',
          (() => {
            let from = -1;
            return play(c.stage, c.seed, c.train, 4, sixty, (i, sim) => {
              if (from < 0 && crossingSequence(sim.S).arm > 0.33) from = i;
              return from >= 0 && i >= from && i < from + 200;
            });
          })(),
        ],
      ];
      for (const [name, p] of playbacks) {
        expect(p.sim.S.halt, name).toBeNull();
        let seen = { descending: 0, occupied: 0, rising: 0 };
        for (const f of p.frames) {
          const want = ref.get(f.step);
          // Step 0 (before anything has run) is not in the stepped run.
          if (!want) {
            expect(f.step, name).toBe(0);
            continue;
          }
          // The engine is at the same time at the same step, and the crossing is drawn the same, to the last bit.
          expect(f.t, name).toBe(want.t);
          expect(f.gates, `${name}, t = ${f.t}`).toEqual(want.gates);
          // The train is drawn at the frame's own time, a fraction of a step before the engine's: a function of
          // simulated time and nothing else, so the same as the stepped run moved back by that fraction.
          expect(f.head === null, `${name}, t = ${f.t}`).toBe(want.head === null);
          if (f.head !== null && want.head !== null)
            expect(f.head, `${name}, t = ${f.t}`).toBeCloseTo(want.head - (1 - f.alpha) * p.sim.K.dt * velocity, 9);
          if (f.gates.phase === 'descending' || f.gates.phase === 'occupied' || f.gates.phase === 'rising')
            seen = { ...seen, [f.gates.phase]: seen[f.gates.phase] + 1 };
        }
        // Each playback did draw the arms moving and the train on the crossing (a frame a second would not).
        expect(seen.descending, name).toBeGreaterThan(3);
        expect(seen.occupied, name).toBeGreaterThan(3);
        expect(seen.rising, name).toBeGreaterThan(3);
      }
      // Directly, playback against playback: wherever two of them drew a frame at the same simulated time.
      for (let a = 0; a < playbacks.length; a++)
        for (let b = a + 1; b < playbacks.length; b++) {
          let common = 0;
          for (const [step, fa] of playbacks[a][1].byStep) {
            const fb = playbacks[b][1].byStep.get(step);
            if (!fb) continue;
            common++;
            expect(fa.gates, `${playbacks[a][0]} against ${playbacks[b][0]}, step ${step}`).toEqual(fb.gates);
          }
          // Two fast playbacks with irregular frames share few steps; any pair shares some.
          expect(common, `${playbacks[a][0]} against ${playbacks[b][0]}`).toBeGreaterThan(10);
        }
      // While paused nothing moves: every frame of the pause draws the arms where the frame before it did.
      const paused = playbacks[6][1].frames;
      let longest = 0;
      for (let i = 1, run = 0; i < paused.length; i++) {
        run = paused[i].step === paused[i - 1].step ? run + 1 : 0;
        if (run) {
          expect(paused[i].gates).toEqual(paused[i - 1].gates);
          expect(paused[i].head).toBe(paused[i - 1].head);
        }
        longest = Math.max(longest, run);
      }
      expect(longest).toBeGreaterThanOrEqual(199);
      const held = paused.find((f, i) => i > 0 && f.step === paused[i - 1].step && f.gates.phase === 'descending')!;
      expect(held.gates.arm).toBeGreaterThan(0.33);
      expect(held.gates.arm).toBeLessThan(0.4);
    }, 600_000);

  it('the train is never drawn on the crossing with the arms not down, at any speed or frame time', () => {
    for (const [speed, frameMs] of [
      [1, (): number => 1000 / 60],
      [12, (): number => 1000 / 60],
      [12, (): number => 250],
      [12, irregular(5)],
    ] as const) {
      const p = play(1, 11, TRAIN_OBSERVATIONS[4], speed, frameMs);
      const train = TRAIN_OBSERVATIONS[4];
      const direction = train.direction === 'east' ? 1 : -1;
      let onCrossing = 0;
      for (const f of p.frames) {
        if (f.head === null) continue;
        // Metres the head is past the near edge of the crossing (4 m before its centre), in the direction of travel.
        const past = (f.head - crossing) * direction + 4;
        const length = train.lengthFt * 0.3048;
        if (past >= 0 && past <= length + 8) {
          onCrossing++;
          expect(f.gates.arm, `speed ${speed}, t = ${f.t}`).toBe(1);
        }
        // And for the 60 m before it (at this train's speed, more than 3 s): the arms are already down.
        if (past >= -60 && past < 0) expect(f.gates.arm, `speed ${speed}, t = ${f.t}`).toBe(1);
      }
      expect(onCrossing).toBeGreaterThan(10);
      expect(p.sim.S.trains.every((t) => p.sim.S.t >= trainClearAt(t))).toBe(true);
    }
  }, 300_000);

  it('a restart in the middle of the descent, the passage or the rise puts the arms up in the next frame', () => {
    for (const phase of ['descending', 'occupied', 'rising'] as const) {
      const { sim } = scenario(2, 11);
      const live = createLiveView(sim, paths, crossing);
      sim.advance(WARM);
      callTrain(sim, TRAIN_OBSERVATIONS[4]);
      while (crossingSequence(sim.S).phase !== phase) sim.step();
      sim.advance(1);
      expect(live.view().gates!.phase).toBe(phase);
      expect(live.view().gates!.arm).toBeGreaterThan(0);
      // The page's restart button restarts the stage.
      sim.setStage(2);
      const view = live.view();
      expect(view.gates).toEqual({ arm: 0, flasher: -1, phase: 'idle' });
      expect(view.trains).toEqual([]);
    }
  });
});
