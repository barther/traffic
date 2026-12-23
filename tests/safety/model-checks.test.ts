// Engineering criteria for the model's own safety checks and measurements, run on the engine rather than read from a
// published dataset. Each states what the check should do and runs on every behaviour version: `it.fails` with its
// known issue (docs/engineering/known-issues.md) on a version that does not correct it, an ordinary test on one that
// does (tests/support/versions.ts). A criterion is never relaxed to make it pass.
import { describe, expect } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { behaviorOf, type SimulationVersion } from '../../src/simulation/version.ts';
import { expandConfig } from '../../study/runner/config.ts';
import { shortHash } from '../../study/runner/output.ts';
import { SEEDS } from '../../study/runner/plans.ts';
import { aggregateSet, migratedEngine, runOne, runSet, type EngineFactory } from '../../study/runner/run.ts';
import type { RunOptions, RunResult } from '../../study/runner/types.ts';
import rail from '../../study/configs/rail.json' with { type: 'json' };
import type { Loose } from '../support/legacy.ts';
import { criterion } from '../support/versions.ts';

/**
 * The published rail study's run of one scenario at one stage and seed (its options exactly, from the config), on the
 * given behaviour version.
 */
function railRun(scenario: string, stage: number, rep: number, version: SimulationVersion): RunOptions {
  const job = expandConfig(rail as never, shortHash).find(
    (j) => j.kind === 'rail' && j.scenario === scenario && j.stage === stage,
  )!;
  return { ...structuredClone(job.units[rep].options), simulation: version };
}

/** An engine factory that calls `after(sim)` after every step, to watch a study run from outside. */
const watching = (after: (sim: Loose, before: Loose) => void): EngineFactory => ({
  createSim(opts) {
    const sim = migratedEngine.createSim(opts) as Loose;
    const step = sim.step.bind(sim);
    sim.step = () => {
      const before = { st4: sim.S.st4, pre: !!sim.S.pre };
      step();
      after(sim, before);
    };
    return sim as never;
  },
});

describe('the train arrival check', () => {
  criterion('KI-27', 'a vehicle on the tracks while a train is at the crossing stops the run', (version) => {
    const sim = createSim({ version }) as Loose;
    sim.setStage(1);
    sim.addTrain(1);
    const tr = sim.S.trains[0];
    while (sim.S.t < tr.arriveAt) sim.step();
    // The train has reached the crossing; the tracks were empty until now. Now a vehicle stands on them.
    expect(sim.S.halt).toBeNull();
    const K = sim.K;
    const v = sim.add('SB', 'car');
    v.x = (K.trkN + K.trkS) / 2 + v.len / 2;
    v.v = 0;
    v.stall = { x: v.x, until: 1e9 };
    // A run that has stopped does not advance its clock.
    while (sim.S.t < sim.trainClearAt(tr) && !sim.S.halt) sim.step();
    expect(v.x > K.trkN && v.x - v.len < K.trkS).toBe(true);
    expect(sim.S.halt).toBeTruthy();
  });

  criterion(
    'KI-27',
    'a vehicle that has left the tracks when the train arrives is no train strike; it is counted against the advance margin',
    (version) => {
      const sim = createSim({ version }) as Loose;
      sim.setStage(1);
      sim.addTrain(1);
      const tr = sim.S.trains[0];
      const K = sim.K;
      while (sim.S.t < tr.arriveAt - 1) sim.step();
      // A vehicle stands on the tracks from 1 s before the train arrives and is gone 0.2 s before it does.
      const v = sim.add('SB', 'car');
      v.x = (K.trkN + K.trkS) / 2 + v.len / 2;
      v.v = 0;
      v.stall = { x: v.x, until: 1e9 };
      while (sim.S.t < tr.arriveAt - 0.2 && !sim.S.halt) sim.step();
      sim.S.veh.splice(sim.S.veh.indexOf(v), 1);
      while (sim.S.t < sim.trainClearAt(tr) && !sim.S.halt) sim.step();
      expect(sim.S.halt).toBeNull();
      expect(sim.S.counters.trackMargin).toBe(1);
    },
  );
});

describe('detector failure at stage 4', () => {
  criterion(
    'KI-28',
    'every release of Sweetwater with the upstream detection failed is a timed clearance, counted as unverified',
    (version) => {
      const o = { ...railRun('detector failure, whole hour', 4, 1, version), dur: 1200 };
      let direct = 0;
      const r = runOne(
        o,
        watching((sim, before) => {
          if (sim.S.flags.fault && before.st4 === 'MAIN' && (sim.S.st4 === 'SW' || sim.S.st4 === 'SWN')) direct++;
        }),
      );
      expect(r.unverified).toBeGreaterThan(0);
      expect(direct).toBe(0);
    },
    // Twenty minutes on the site versions take over a minute on a loaded machine.
    300_000,
  );
});

describe('the zone alarm at stage 4', () => {
  criterion(
    'KI-29',
    'a northbound vehicle standing on the tracks raises the zone alarm',
    (version) => {
      const o = { ...railRun('eastbound train', 4, 0, version), events: [], dur: 800 };
      let stalled: Loose | null = null;
      let stood = 0;
      let alarm = false;
      runOne(
        o,
        watching((sim) => {
          const S = sim.S;
          const K = sim.K;
          if (!stalled && S.t >= (o.warm ?? 300) + 600) {
            stalled =
              S.veh
                .filter((v: Loose) => v.path === 'NB' && v.x < K.nbTrkA - 5 && v.v > 1)
                .sort((a: Loose, b: Loose) => b.x - a.x)[0] ?? null;
            if (stalled) stalled.stall = { x: (K.nbTrkA + K.nbTrkB) / 2 + stalled.len / 2, until: S.t + 90 };
          }
          // The stall lasts 90 s from when it is set, which in the model set is long enough to stand 30 s on the tracks:
          // the vehicle is at most 91 m from them. On the site set the approach is 340 m long and passes the US 78
          // signal, so there the 90 s run from when the vehicle reaches the tracks. The model versions are left as
          // they were.
          if (sim.behavior.geometry !== 'model' && stalled?.stall && stalled.x <= K.nbTrkA)
            stalled.stall.until = S.t + 90;
          if (stalled && stalled.v < 0.1 && stalled.x > K.nbTrkA && stalled.x - stalled.len < K.nbTrkB) stood += K.dt;
          if (S.zoneAlarm) alarm = true;
        }),
      );
      expect(stood).toBeGreaterThan(30);
      expect(alarm).toBe(true);
    },
    300_000,
  );
});

describe('the zone alarm ends the movements it locks out', () => {
  /**
   * A northbound car stops on the tracks while Sweetwater (or Temple Street) has the green, with southbound traffic
   * coming. Returns how long a Sweetwater or Temple Street green ball was shown more than the alarm's own delay
   * (K.zoneStill) and the heads' minimum green (3 s) after it stopped, and whether the alarm was raised.
   */
  function stopDuringGreen(version: SimulationVersion, during: 'SW' | 'TEMPLE'): { late: number; alarm: boolean } {
    const sim = createSim({ version }) as Loose;
    sim.setStage(4);
    const { S, K } = sim;
    let stoppedAt: number | null = null;
    let late = 0;
    let alarm = false;
    for (let i = 0; i < 20 * 200; i++) {
      if (i % 40 === 0) sim.add('SB', 'car');
      if (during === 'TEMPLE' && i % 60 === 0) sim.add('TL', 'car');
      sim.step();
      const green = (k: string): boolean => S.heads[k].s === 'G';
      if (stoppedAt === null && S.st4 === during && green(during === 'SW' ? 'TS' : 'TL')) {
        const v = sim.add('NB', 'car');
        v.x = K.nbRR;
        v.v = 0;
        v.stall = { x: K.nbRR, until: 1e9 };
        stoppedAt = S.t;
      }
      if (stoppedAt === null) continue;
      if (S.zoneAlarm) alarm = true;
      if (S.t > stoppedAt + K.zoneStill + 3 + K.dt && ['TS', 'XN', 'TL', 'TR'].some(green)) late += K.dt;
    }
    expect(stoppedAt).not.toBeNull();
    return { late, alarm };
  }

  criterion('KI-55', 'a vehicle stopped in the zone during the Sweetwater green ends that green', (version) => {
    const r = stopDuringGreen(version, 'SW');
    expect(r.alarm).toBe(true);
    expect(r.late).toBe(0);
  });

  criterion('KI-55', 'a vehicle stopped in the zone during the Temple Street green ends that green', (version) => {
    const r = stopDuringGreen(version, 'TEMPLE');
    expect(r.alarm).toBe(true);
    expect(r.late).toBe(0);
  });
});

describe('the stalled-vehicle scorecard test', () => {
  criterion('KI-30', 'passes only once both vehicles that waited behind the stall have been served', (version) => {
    const sim = createSim({ version }) as Loose;
    sim.setStage(4);
    sim.startTest('zone-stall');
    const S = sim.S;
    while (!S.test.done && S.t < 600) sim.step();
    expect(S.test.status).toBe('pass');
    expect(S.test.vA.done).toBe(true);
    expect(S.test.vT.done).toBe(true);
  });
});

describe('recovery after a train (study measurement)', () => {
  /** A train's recovery as a run reports it: a record per train (corrected reporting) or the legacy list. */
  interface Observed {
    recovery: number | null;
    censored: string | null;
    atLeast?: number;
    queueAtCall?: number;
  }
  const trainsOf = (r: RunResult): Observed[] =>
    r.trains ??
    (r.recovery ?? []).map((x) => (x < 0 ? { recovery: null, censored: 'end' } : { recovery: x, censored: null }));

  // Existing signal, first seed: the first (eastbound) train is identical in both runs until the second is called.
  // The study runs an hour; 1500 s of it is enough for the model versions, whose one train holds the crossing for
  // under a minute. A version that draws observed trains (KI-35) gets 3000 s: its train holds the crossing for 200 s
  // on 3.0.0. From 3.0.1 use 80% demand for 3000 s so the isolated train recovers and the second interrupts
  // recovery. Full 2023PM demand can remain censored, which cannot exercise the comparison below. This is a
  // measurement fixture only. The study still runs at full demand. With KI-101 the first seed cannot exercise it
  // either: lefts no longer hold the queue up, so fewer vehicles are waiting when the train is called (9, not 14) than
  // in the ordinary traffic of the rest of the hour, and the isolated train never counts as recovered. Those versions
  // use the second seed.
  // The two runs are made once for each version and read by both criteria (they are deterministic and are only
  // read); on the site set they are the slow part, so the criteria are given time for them.
  const pairs = new Map<SimulationVersion, { one: RunResult; two: RunResult }>();
  const pair = (version: SimulationVersion): { one: RunResult; two: RunResult } => {
    let p = pairs.get(version);
    if (!p) {
      const fixture = behaviorOf(version).has('KI-37')
        ? { dur: 3000, load: 0.8 }
        : { dur: behaviorOf(version).has('KI-35') ? 3000 : 1500 };
      const seed = behaviorOf(version).has('KI-101') ? 1 : 0;
      p = {
        one: runOne({ ...railRun('eastbound train', 1, seed, version), ...fixture }),
        two: runOne({ ...railRun('two trains, 5 min apart', 1, seed, version), ...fixture }),
      };
      pairs.set(version, p);
    }
    return p;
  };
  const SLOW = 300_000;

  criterion(
    'KI-31',
    "a train's recovery is the same whether or not another train follows, or is reported as interrupted by it",
    (version) => {
      const { one, two } = pair(version);
      const alone = trainsOf(one)[0];
      const first = trainsOf(two)[0];
      expect(alone.censored).toBeNull();
      expect(alone.recovery).toBeGreaterThan(400);
      if (first.censored === null) expect(first.recovery).toBeCloseTo(alone.recovery!, 0);
      else {
        // An interrupted recovery is a censored observation: it took at least this long, and no more is known.
        expect(first.censored).toBe('next-train');
        expect(first.recovery).toBeNull();
        expect(first.atLeast).toBeGreaterThan(0);
        expect(first.atLeast).toBeLessThanOrEqual(alone.recovery!);
      }
    },
    SLOW,
  );

  criterion(
    'KI-31',
    'trains whose recoveries overlap form one congestion episode, measured back to the queue before the first train',
    (version) => {
      const { two } = pair(version);
      const trains = trainsOf(two);
      expect(trains).toHaveLength(2);
      expect(two.episodes).toHaveLength(1);
      const e = two.episodes![0];
      expect(e.trains).toBe(2);
      expect(e.queueAtCall).toBe(trains[0].queueAtCall);
      // The episode lasts at least until the second train's gates have risen.
      expect(e.cleared).toBeGreaterThan(e.called);
      if (e.censored === null) expect(e.duration).toBeGreaterThanOrEqual(e.cleared! - e.called);
      else expect(e.censored).toBe('end');
    },
    SLOW,
  );
});

describe('the taper of a turn lane', () => {
  criterion(
    'KI-34',
    'a vehicle standing in the taper of a turn lane holds the through vehicle behind it',
    (version) => {
      const sim = createSim({ version }) as Loose;
      sim.setStage(1);
      // No arrivals but the two sent here.
      sim.S.flags.external = true;
      // The westbound left-turn lane with a taper of 10 m, whatever the version's geometry gives it: the rule is judged
      // here, not the geometry. The turning vehicle stops with its rear 2 m past the point where the lane opens.
      const sw = sim.SWITCH.WL;
      sw.full = sw.at + 10;
      const turning = sim.add('WB0', 'car', { turn: 'WL' });
      turning.stall = { x: sw.at + 2 + turning.len, until: 1e9 };
      for (let i = 0; i < 20 * 6; i++) sim.step();
      const through = sim.add('WB0', 'car');
      for (let i = 0; i < 20 * 80; i++) sim.step();
      expect(turning.path).toBe('WL');
      expect(turning.v).toBe(0);
      expect(turning.x - turning.len).toBeLessThan(sw.full);
      // The through vehicle is behind it, not past it: half of the turning vehicle is still in its lane.
      expect(through.x).toBeLessThan(turning.x - turning.len);
    },
  );
});

describe('replicated sets with scripted events', () => {
  criterion(
    'KI-19',
    'every seed of a set gets the scripted events',
    (version) => {
      const o: RunOptions = {
        stage: 1,
        profile: '2023PM',
        seeds: 3,
        warm: 120,
        dur: 600,
        events: [{ type: 'train', at: 60, dir: 1 }],
        simulation: version,
      };
      const set = runSet(structuredClone(o));
      // Each seed run on its own, with its own copy of the events.
      const each = aggregateSet(
        structuredClone(o),
        SEEDS.slice(0, 3).map((seed) => runOne({ ...structuredClone(o), seed })),
      );
      expect(set).toEqual(each);
      // Six runs of 720 s: on the site set, on a loaded machine, that has taken 57 to 63 s against the suite's 60 s.
    },
    300_000,
  );
});
