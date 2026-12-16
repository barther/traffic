// Acceptance of the geographic simulation: movements and demand (the owner's request, section 3).
//
// Criteria, on simulation 3.0.1 on the reconstructed site:
//   - coverage: every route the geometry permits (twenty routes over the sixteen movements) is completed by a
//     vehicle of every type at every stage, and under synthetic Light traffic every movement is completed;
//   - no unaccounted demand: for every movement, requested = restricted + waiting + admitted and admitted =
//     completed + diverted + in progress, at every minute of a sustained run, and no vehicle leaves with a movement
//     of its route unfinished; and, counted independently of the engine's own account, every arrival generated
//     entered the model or is still waiting at its edge;
//   - restricted demand is counted apart from completed and unserved demand.
// Simulation 3.0.0, before the corrections, is kept as a measurement: under synthetic traffic five movements never
// occur on it.
//
// All of this is model output. The synthetic turn shares are assumptions (data/traffic/synthetic-movements.json).
import { describe, expect, it } from 'vitest';
import { setUp } from '../../scripts/site/footprint-audit.ts';
import type { Simulation } from '../../src/simulation/engine.ts';
import { MOVEMENTS, movementStats, ROUTES, unaccounted, type MovementStats } from '../../src/simulation/movements.ts';
import type { PendingArrival, Vehicle, VehicleTypeName } from '../../src/simulation/types.ts';

const TYPES: VehicleTypeName[] = ['car', 'moto', 'bus', 'su', 'semi'];
const byMovement = (sim: Simulation): Record<string, MovementStats> =>
  Object.fromEntries(movementStats(sim.context)!.map((s) => [s.movement, s]));

describe('coverage: every permitted route, every vehicle type, every stage', () => {
  // The existing signal (stage 1) sees a southbound vehicle only at the stop bar past the track, and a vehicle too
  // long to wait between the track and that bar does not cross on red: alone on the network it is never served.
  // That is the existing condition the staged plan starts from (the recall of stage 2 is its first answer), and
  // the legacy engine and 3.0.0 behave the same. It is stated here, not worked around: at stage 1 those vehicles
  // are expected to be still waiting at the bar before the track, and their routes are shown to be completed at
  // stages 2 to 4, on the same geometry. KI-41 also keeps a semi on Temple Street when it cannot fit
  // beyond the northbound lane. With no other traffic calling green at stages 1 and 3 it diverts after 60 s.
  const diverts = (stage: number, id: string, type: VehicleTypeName) =>
    (stage === 1 || stage === 3) && id.startsWith('TL-') && type === 'semi';
  const LONG: VehicleTypeName[] = ['bus', 'su', 'semi'];
  const OVER_THE_TRACK = ['SB', 'SR', 'SL', 'TL-SB', 'TL-SR', 'TL-SL'];

  for (const stage of [1, 2, 3, 4])
    it(`stage ${stage}: account for every lone route and type, including blocked and diverted movements`, () => {
      const slowest = { seconds: 0, what: '' };
      const notServed: string[] = [];
      for (const route of ROUTES)
        for (const type of TYPES) {
          const { sim } = setUp({ simulation: '3.0.1', stage, profile: 'none', seed: 1, duration: 0 });
          const v = sim.add(route.path, type, { ...route.options })!;
          expect(v, `${route.id} ${type}: entered`).not.toBeNull();
          const used = new Set<string>();
          let diversionWait: number | undefined;
          let t = 0;
          while (sim.S.veh.length && t < 900) {
            sim.step();
            t += sim.K.dt;
            if (sim.S.veh.length) used.add(v.path);
            if (v.path === 'TR' && diversionWait === undefined) diversionWait = v.headT;
          }
          const what = `stage ${stage}, ${route.id}, ${type}`;
          expect(unaccounted(sim.context), what).toEqual([]);
          expect(sim.S.halt, what).toBeFalsy();
          if (sim.S.veh.length) {
            // Still there after 15 minutes: standing at the bar before the track, on a red it cannot call.
            notServed.push(`${route.id} ${type}`);
            expect([v.path, v.v], what).toEqual(['SB', 0]);
            expect(v.x, what).toBeCloseTo(sim.K.rrLine, 1);
            expect(sim.S.heads.XS.s, what).toBe('R');
            continue;
          }
          const stats = byMovement(sim);
          if (diverts(stage, route.id, type)) {
            expect(diversionWait, what).toBeGreaterThanOrEqual(60);
            expect([...used], what).toEqual(['TL', 'TR', 'NB']);
            for (const m of MOVEMENTS) {
              expect(stats[m].diverted, what).toBe(route.movements.includes(m) ? 1 : 0);
              expect(stats[m].completed, what).toBe(m === 'TR' ? 1 : 0);
            }
            expect(t, what).toBeLessThan(400);
            continue;
          }
          for (const m of MOVEMENTS)
            expect(stats[m].completed, `${what}: ${m}`).toBe(route.movements.includes(m) ? 1 : 0);
          // It was on the path of every turn it made.
          for (const m of route.movements) if (sim.TURN[m] || m === 'TE' || m === 'TW') expect(used, what).toContain(m);
          if (t > slowest.seconds) Object.assign(slowest, { seconds: t, what });
        }
      // Alone on the network nothing else waits long: the slowest is a stopped bus, a stop sign or a signal cycle.
      expect(slowest.seconds, slowest.what).toBeLessThan(400);
      expect(notServed.sort()).toEqual(
        stage === 1
          ? OVER_THE_TRACK.flatMap((r) => LONG.filter((ty) => !diverts(stage, r, ty)).map((ty) => `${r} ${ty}`)).sort()
          : [],
      );
    }, 600_000);

  // Keep the original completion criterion separate from the positive checks of the diversion above.
  for (const stage of [1, 3])
    for (const route of ROUTES.filter((r) => diverts(stage, r.id, 'semi')))
      it.fails(`KI-41: a lone semi completes ${route.id} at stage ${stage}`, () => {
        const { sim } = setUp({ simulation: '3.0.1', stage, profile: 'none', seed: 1, duration: 0 });
        sim.add(route.path, 'semi', { ...route.options });
        while (sim.S.veh.length && sim.S.t < 900) sim.step();
        const stats = byMovement(sim);
        expect(route.movements.map((m) => stats[m].completed)).toEqual(route.movements.map(() => 1));
      });

  it('with a train called as each vehicle sets off, every route is still completed (stages 2 and 4; car, bus and tractor-trailer)', () => {
    for (const stage of [2, 4])
      for (const route of ROUTES)
        for (const type of ['car', 'bus', 'semi'] as const) {
          const { sim } = setUp({ simulation: '3.0.1', stage, profile: 'none', seed: 1, duration: 0 });
          sim.add(route.path, type, { ...route.options });
          sim.advance(8);
          sim.addTrain();
          let t = 0;
          while (sim.S.veh.length && t < 1500 && !sim.S.halt) {
            sim.step();
            t += sim.K.dt;
          }
          const what = `stage ${stage}, ${route.id}, ${type}`;
          expect(sim.S.halt, what).toBeFalsy();
          expect(sim.S.veh.length, what).toBe(0);
          expect(unaccounted(sim.context), what).toEqual([]);
        }
  }, 600_000);
});

/** Runs a scenario, checking the account every simulated minute, and counts arrivals independently of it. */
function accounted(o: {
  stage: number;
  profile: string;
  seconds: number;
  seed?: number;
  noSBL?: boolean;
  train?: number;
}) {
  const { sim } = setUp({
    simulation: '3.0.1',
    stage: o.stage,
    profile: o.profile,
    seed: o.seed ?? 20261212,
    duration: o.seconds,
    setup: (s) => {
      if (o.noSBL) s.K.noSBL = true;
    },
  });
  // Independent of the engine's account: every arrival the engine queues, by identity, and every vehicle ever seen.
  const queued: PendingArrival[] = [];
  const pend = sim.S.pend;
  const push = pend.push;
  pend.push = function (...items: PendingArrival[]): number {
    queued.push(...items);
    return push.apply(this, items);
  };
  const seen = new Map<number, Vehicle>();
  const problems: string[] = [];
  for (let i = 1; i <= 20 * o.seconds && !sim.S.halt; i++) {
    if (o.train !== undefined && i === 20 * o.train) sim.addTrain();
    sim.step();
    for (const v of sim.S.veh) if (!seen.has(v.id)) seen.set(v.id, v);
    if (i % 1200 === 0) for (const p of unaccounted(sim.context)) problems.push(`${sim.S.t.toFixed(0)} s: ${p}`);
  }
  problems.push(...unaccounted(sim.context));
  return { sim, queued, seen, problems, stats: byMovement(sim) };
}

describe('no unaccounted demand', () => {
  for (const stage of [1, 2, 3, 4])
    for (const [profile, seconds] of [
      ['2023AM', 1200],
      ['2023PM', 1200],
      ['light', 1200],
      ['heavy', 600],
    ] as const)
      it(`stage ${stage}, ${profile}, ${seconds / 60} minutes with a train: every vehicle is accounted for, by movement and by an independent count`, () => {
        const r = accounted({ stage, profile, seconds, train: 300 });
        expect(r.problems).toEqual([]);
        const S = r.sim.S;
        // Independently: every arrival queued became exactly one vehicle or is still waiting, and nothing else entered.
        expect(S.pend === r.sim.S.pend && r.queued.length).toBe(r.seen.size + S.pend.length);
        expect(r.seen.size).toBe(S.nid);
        const waiting = new Set(S.pend);
        const entered = new Map<string, number>();
        for (const v of r.seen.values()) {
          const k = `${v.stream}@${v.t0}`;
          entered.set(k, (entered.get(k) ?? 0) + 1);
        }
        for (const e of r.queued) {
          if (waiting.has(e)) continue;
          const k = `${e.path}@${e.t}`;
          expect(entered.get(k), k).toBe(1);
          entered.delete(k);
        }
        expect([...entered.keys()]).toEqual([]);
        // Each vehicle finished its trip or is still in the model.
        const finished = Object.values(S.perf.trip).reduce((a, x) => a + x.n, 0);
        expect(S.nid).toBe(finished + S.veh.length);
        // And the account says the same of the vehicles that entered: one first movement each.
        const first = new Map<string, number>();
        for (const e of r.queued) first.set(e.route![0], (first.get(e.route![0]) ?? 0) + 1);
        for (const [m, n] of first) expect(r.stats[m].requested, m).toBeGreaterThanOrEqual(n);
      }, 900_000);

  it('restricted demand is counted apart: the unified signal with southbound lefts prohibited, 2023 AM, 20 minutes', () => {
    const r = accounted({ stage: 4, profile: '2023AM', seconds: 1200, noSBL: true });
    expect(r.problems).toEqual([]);
    expect(r.stats.SL.requested).toBeGreaterThan(3);
    expect(r.stats.SL.restricted).toBe(r.stats.SL.requested);
    expect(r.stats.TW.restricted).toBe(r.stats.TW.requested);
    // Restricted is neither completed nor unserved, and no restricted vehicle was ever in the model.
    for (const m of ['SL', 'TW'])
      expect([r.stats[m].completed, r.stats[m].unserved, r.stats[m].admitted]).toEqual([0, 0, 0]);
    expect([...r.seen.values()].some((v) => v.turn === 'TW' || v.us === 'SL')).toBe(false);
    // Every other movement is untouched by the restriction: nothing of it is restricted.
    for (const m of MOVEMENTS) if (!['SL', 'TW', 'TL'].includes(m)) expect(r.stats[m].restricted, m).toBe(0);
  }, 900_000);
});

describe('coverage under synthetic traffic', () => {
  it('before, on 3.0.0: in an hour of synthetic Light at the existing signal five movements never occur', () => {
    const { sim } = setUp({ simulation: '3.0.0', stage: 1, profile: 'light', seed: 20261212, duration: 3600 });
    const used = new Set<string>();
    for (let i = 0; i < 20 * 3600; i++) {
      sim.step();
      for (const v of sim.S.veh) used.add(v.path);
    }
    expect(MOVEMENTS.filter((m) => !used.has(m))).toEqual(['NR', 'SR', 'SL', 'TE', 'TW']);
  }, 900_000);

  for (const stage of [1, 2, 3, 4])
    it(`stage ${stage}, synthetic Light, one hour: every one of the sixteen movements is completed`, () => {
      const r = accounted({ stage, profile: 'light', seconds: 3600 });
      expect(r.problems).toEqual([]);
      expect(MOVEMENTS.filter((m) => r.stats[m].completed === 0)).toEqual([]);
    }, 900_000);

  for (const stage of [1, 4])
    it(`stage ${stage}, synthetic Heavy, 20 minutes: every movement is asked for and admitted`, () => {
      const r = accounted({ stage, profile: 'heavy', seconds: 1200 });
      expect(r.problems).toEqual([]);
      expect(MOVEMENTS.filter((m) => r.stats[m].requested === 0 || r.stats[m].admitted === 0)).toEqual([]);
    }, 900_000);

  // An engineering outcome of the existing signal under a stress test, not a fault of the account: the southbound
  // approach is one lane, its left turn is permissive only, and under synthetic Heavy the northbound flow it has to
  // cross does not let up, so a left-turning vehicle at the head of the queue is not served and holds the lane.
  // Synthetic Heavy is about twice the 2023 PM peak and its turn shares are assumptions (KI-38).
  it.fails(
    'stage 1, synthetic Heavy, 30 minutes: every movement is completed at least once (the southbound left is not: KI-38)',
    () => {
      const r = accounted({ stage: 1, profile: 'heavy', seconds: 1800 });
      expect(MOVEMENTS.filter((m) => r.stats[m].completed === 0)).toEqual([]);
    },
    900_000,
  );
});
