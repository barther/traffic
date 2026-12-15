// KI-38 and KI-39: the movements synthetic traffic makes, and the account of demand by movement
// (src/simulation/movements.ts). The fast checks; the sustained runs are in tests/site/movements.test.ts.
import { describe, expect, it } from 'vitest';
import volumes from '../../data/traffic/gdot-design-hour-volumes.json' with { type: 'json' };
import shares from '../../data/traffic/synthetic-movements.json' with { type: 'json' };
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import {
  MOVEMENTS,
  movementStats,
  restriction,
  routeOfArrival,
  ROUTES,
  unaccounted,
} from '../../src/simulation/movements.ts';
import type { PendingArrival } from '../../src/simulation/types.ts';
import { arrivalLedger } from '../support/arrivals.ts';
import { corrects } from '../support/corrections.ts';

function engine(version: '3.0.0' | '3.0.1', stage: number, traffic: number | string, seed = 71): Simulation {
  const sim = createSim({ version });
  sim.S.seed = seed;
  if (typeof traffic === 'string') {
    sim.S.profile = traffic;
    sim.S.flags.traffic = 3;
  } else sim.S.flags.traffic = traffic;
  sim.setStage(stage);
  return sim;
}

/** Every arrival generated in a run, as the engine queued it. */
function generated(sim: Simulation, seconds: number): PendingArrival[] {
  const ledger = arrivalLedger(sim);
  for (let i = 0; i < 20 * seconds; i++) ledger.step();
  return ledger.generated;
}

describe('the documented demand (GDOT design hours) is kept exactly', () => {
  it('southbound left onto US 78: 20 vehicles an hour in the 2023 AM hour, none in the 2023 PM hour, as the data has it', () => {
    const at = volumes.movements.indexOf('SB left at US 78');
    expect(at).toBe(9);
    expect(volumes.profiles['2023AM'][at]).toBe(20);
    expect(volumes.profiles['2023PM'][at]).toBe(0);
    // Every PM hour of the report has none; every AM hour has 20 to 30.
    for (const [id, p] of Object.entries(volumes.profiles))
      if (id.endsWith('PM')) expect(p[at], id).toBe(0);
      else expect([20, 25, 30], id).toContain(p[at]);
    // The file the engine reads is the one the report was digitized into: version and values unchanged by 3.0.1.
    expect(volumes.version).toBe('1.1.0');
    expect(volumes.profiles['2023AM']).toEqual([
      50, 505, 165, 105, 245, 10, 55, 155, 105, 20, 160, 55, 195, 10, 115, 50, 10,
    ]);
    expect(volumes.profiles['2023PM']).toEqual([
      100, 345, 110, 185, 510, 45, 50, 260, 30, 0, 175, 55, 170, 5, 120, 65, 25,
    ]);
  });

  it('the arrivals of a design hour are the same on 3.0.1 as on 3.0.0, and the southbound left is among them only in the AM', () => {
    for (const profile of ['2023AM', '2023PM']) {
      const before = generated(engine('3.0.0', 1, profile), 1800).map((e) =>
        JSON.stringify({ ...e, route: undefined }),
      );
      const after = generated(engine('3.0.1', 1, profile), 1800);
      expect(after.map((e) => JSON.stringify({ ...e, route: undefined }))).toEqual(before);
      const lefts = after.filter((e) => e.us === 'SL');
      if (profile === '2023PM') expect(lefts.length).toBe(0);
      else {
        // 20 an hour from the southbound stream's share and Temple Street's: half an hour of one seed gives about 10.
        expect(lefts.length).toBeGreaterThanOrEqual(4);
        expect(lefts.length).toBeLessThanOrEqual(18);
        expect(lefts.every((e) => e.route!.includes('SL'))).toBe(true);
      }
    }
  }, 600_000);
});

describe('KI-38: synthetic traffic makes every movement', () => {
  it('is a switch of 3.0.1, and its shares are assumptions that say so', () => {
    expect(corrects('3.0.1', 'KI-38')).toBe(true);
    expect(corrects('3.0.0', 'KI-38')).toBe(false);
    for (const group of [shares.SB, shares.NB, shares.US78, shares.TP])
      for (const v of Object.values(group)) {
        expect(v.basis).toBe('assumed');
        expect(v.sources).toEqual(['site-model-assumption']);
        expect(v.value).toBeGreaterThan(0);
        expect(v.value).toBeLessThan(1);
      }
    expect(shares.description).toMatch(/assumption/);
    expect(shares.description).toMatch(/None is a count/);
  });

  // Half an hour of Light, ten minutes of Heavy (which is slow to run): the sustained runs are in tests/site.
  for (const [setting, name, seconds] of [
    [1, 'Light', 1800],
    [2, 'Heavy', 600],
  ] as const)
    it(`${name}: the same vehicles arrive at the same times as on 3.0.0; five movements that never occurred now do`, () => {
      const before = generated(engine('3.0.0', 1, setting), seconds);
      const after = generated(engine('3.0.1', 1, setting), seconds);
      const bare = (e: PendingArrival): string =>
        JSON.stringify([e.path, e.t, e.type, e.cautious ?? false, e.lr ?? '']);
      expect(after.map(bare)).toEqual(before.map(bare));
      // The legacy turns (eastbound left, westbound left and right) are the same vehicles.
      const legacy = (e: PendingArrival): string => (['EL', 'WL', 'WR'].includes(e.turn ?? '') ? e.turn! : '');
      expect(after.map(legacy)).toEqual(before.map(legacy));
      const made = (list: PendingArrival[]): Set<string> => new Set(list.flatMap((e) => routeOfArrival(e)));
      const absent = MOVEMENTS.filter((m) => !made(before).has(m));
      expect(absent).toEqual(['NR', 'SR', 'SL', 'TE', 'TW']);
      expect(MOVEMENTS.filter((m) => !made(after).has(m))).toEqual([]);
      // The southbound shares, to the tolerance of one seed (about 90 southbound arrivals in ten minutes of Heavy).
      const sb = after.filter((e) => e.path === 'SB');
      const share = (n: number): number => n / sb.length;
      if (setting === 2) {
        expect(Math.abs(share(sb.filter((e) => e.us === 'SR').length) - 0.15)).toBeLessThan(0.1);
        expect(Math.abs(share(sb.filter((e) => e.us === 'SL').length) - 0.1)).toBeLessThan(0.08);
        expect(Math.abs(share(sb.filter((e) => e.turn === 'TW').length) - 0.05)).toBeLessThan(0.06);
      }
    }, 600_000);

  it('a plan that prohibits southbound lefts applies to synthetic traffic too, and what it refuses is counted', () => {
    const sim = engine('3.0.1', 4, 2);
    sim.K.noSBL = true;
    const queued = generated(sim, 600);
    expect(queued.some((e) => e.turn === 'TW' || e.us === 'SL')).toBe(false);
    const stats = Object.fromEntries(movementStats(sim.context)!.map((s) => [s.movement, s]));
    expect(stats.SL.restricted).toBeGreaterThan(3);
    expect(stats.SL.restricted).toBe(stats.SL.requested);
    expect(stats.TW.restricted).toBe(stats.TW.requested);
    expect(stats.TW.requested).toBeGreaterThan(0);
    expect(stats.SL.admitted + stats.TW.admitted).toBe(0);
    expect(unaccounted(sim.context)).toEqual([]);
  }, 600_000);
});

describe('KI-39: the account of demand by movement', () => {
  it('is a switch of 3.0.1; earlier versions keep no account and their state has no such field', () => {
    expect(corrects('3.0.1', 'KI-39')).toBe(true);
    for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) {
      const sim = createSim({ version: v });
      expect(sim.S).not.toHaveProperty('mv');
      expect(movementStats(sim.context)).toBeNull();
    }
  });

  it('twenty routes cover the sixteen movements, and a vehicle sent on each is counted for exactly its movements', () => {
    expect(new Set(ROUTES.flatMap((r) => r.movements))).toEqual(new Set(MOVEMENTS));
    expect(ROUTES.length).toBe(20);
    for (const stage of [1, 4])
      for (const route of ROUTES) {
        const sim = createSim({ version: '3.0.1' });
        sim.setStage(stage);
        sim.S.flags.external = true;
        const v = sim.add(route.path, 'car', { ...route.options })!;
        expect(v.route, route.id).toEqual([...route.movements]);
        const stats = movementStats(sim.context)!;
        expect(
          stats
            .filter((s) => s.requested)
            .map((s) => s.movement)
            .sort(),
          route.id,
        ).toEqual([...route.movements].sort());
        expect(stats.every((s) => s.requested === s.admitted && s.admitted === s.inProgress)).toBe(true);
        expect(unaccounted(sim.context)).toEqual([]);
      }
  });

  it('a restricted route is refused with its reason; without the restriction it is not', () => {
    const sim = createSim({ version: '3.0.1' });
    sim.setStage(4);
    const tw = ROUTES.find((r) => r.id === 'TW')!;
    const sl = ROUTES.find((r) => r.id === 'TL-SL')!;
    expect(restriction(sim.context, tw.movements)).toBeNull();
    sim.K.noTW = true;
    expect(restriction(sim.context, tw.movements)).toMatch(/prohibits the southbound left into Temple Street/);
    expect(restriction(sim.context, sl.movements)).toBeNull();
    sim.K.noTW = false;
    sim.K.noSBL = true;
    expect(restriction(sim.context, tw.movements)).not.toBeNull();
    expect(restriction(sim.context, sl.movements)).toMatch(/prohibits the southbound left onto eastbound US 78/);
    // The prohibitions are options of the unified signal: at the existing signal nothing is restricted.
    sim.setStage(1);
    for (const r of ROUTES) expect(restriction(sim.context, r.movements), r.id).toBeNull();
  });

  it('with southbound lefts prohibited, exactly the refused arrivals are counted as restricted, and none is admitted', () => {
    const sim = engine('3.0.1', 4, '2023AM');
    sim.K.noSBL = true;
    const queued = generated(sim, 1200);
    // The same run without the prohibition generates the same arrivals plus the lefts (KI-05: not rerouted).
    const all = generated(engine('3.0.1', 4, '2023AM'), 1200);
    const left = (e: PendingArrival): boolean => e.turn === 'TW' || e.us === 'SL';
    expect(all.filter((e) => !left(e)).map((e) => `${e.path}@${e.t}`)).toEqual(queued.map((e) => `${e.path}@${e.t}`));
    const refused = all.filter(left);
    expect(refused.length).toBeGreaterThan(3);
    const stats = Object.fromEntries(movementStats(sim.context)!.map((s) => [s.movement, s]));
    expect(stats.SL.restricted).toBe(refused.filter((e) => e.us === 'SL').length);
    expect(stats.TW.restricted).toBe(refused.filter((e) => e.turn === 'TW').length);
    // A Temple Street left refused for its left at US 78 is counted as restricted for both of its movements.
    expect(stats.TL.restricted).toBe(refused.filter((e) => e.path === 'TP').length);
    expect(stats.SL.admitted).toBe(0);
    expect(unaccounted(sim.context)).toEqual([]);
  }, 600_000);

  it('the account changes nothing a vehicle does: 3.0.1 with and without it are the same run', () => {
    const run = (account: boolean): string => {
      const sim = engine('3.0.1', 3, '2053PM', 9);
      if (!account) {
        const B = sim.context.B;
        sim.context.B = { ...B, has: (id) => id !== 'KI-39' && B.has(id) };
        sim.reset();
        sim.S.flags.traffic = 3;
      }
      for (let i = 0; i < 20 * 300; i++) {
        if (i === 20 * 120) sim.addTrain(1);
        sim.step();
      }
      return JSON.stringify([
        sim.S.t,
        sim.S.counters,
        sim.S.perf.delay,
        sim.S.veh.map((v) => [v.id, v.path, v.x, v.v]),
      ]);
    };
    expect(run(true)).toBe(run(false));
  }, 600_000);
});
