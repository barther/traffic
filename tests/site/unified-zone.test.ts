// Acceptance and engineering outcome: the unified intersection's operating principle at stage 4 (the request's
// section 7). From the bar north of Temple Street to the far side of US 78 is one intersection with no intended
// storage, and the southbound head at US 78 and the northbound head at Temple Street are paired repeaters of the
// entry signals, not controls of their own.
//
// Two kinds of statement are made here and kept apart:
//
//   ACCEPTANCE of the simulation. It has no independent interior stopping control: no vehicle stops at a paired
//   repeater location for the repeater. No entry is unauthorized, no vehicle is driven into, and no vehicle enters
//   from US 78 toward the crossing while a train is called.
//
//   ENGINEERING OUTCOME of the proposal. Whether the zone stays clear, by arrangement and by condition, with the
//   time and the count of vehicles standing in it by cause. Where the proposed control arrangement does not keep its
//   own principle, the criterion is written out and marked `it.fails`, tied to its known issue (KI-21, KI-43): the
//   failure is demonstrated, not engineered away. Nothing is prohibited, discarded or redesigned to make one pass.
//
// Every figure is simulated. `console.info` prints the outcome of each case so that a run of the suite reports it.
import { describe, expect, it } from 'vitest';
import type { AuditSummary } from '../../scripts/site/compliance-audit.ts';
import type { Simulation } from '../../src/simulation/engine.ts';
import type { SimConstants } from '../../src/simulation/types.ts';
import { total } from '../../scripts/site/compliance-audit.ts';
import { AFTER, overlapsOf, runs, unauthorizedOf, type Case } from './support/compliance.ts';

const LONG = 900_000;
const TWO = [71, 72] as const;

/** The arrangements of the unified signal: as proposed, lefts prohibited, Sweetwater split. */
const ARRANGEMENTS: Record<string, { what: string; set: Partial<SimConstants> }> = {
  C: { what: 'as proposed (southbound lefts allowed)', set: {} },
  P: {
    what: 'southbound lefts prohibited, whose arrivals leave the demand (KI-05); northbound left on its green arrow only',
    set: { noSBL: true, nlProt: true },
  },
  S: { what: 'Sweetwater split (southbound and northbound in turn)', set: { split: true } },
};

type Sum = ReturnType<typeof runs>['sum'];

/** One line a cause, for the report. */
function report(label: string, list: AuditSummary[], sum: Sum): void {
  const byType: Record<string, number> = {};
  for (const s of list) for (const [k, n] of Object.entries(s.zoneByType)) byType[k] = (byType[k] ?? 0) + n;
  const lines = [
    `STAGE 4 CLEAR ZONE, ${label}: ${list.length} runs of ${Math.round(list[0].seconds / 60)} min`,
    `  stood in the zone 1 s or more: ${sum.zone.vehicles} vehicles, ${sum.zone.seconds.toFixed(0)} s` +
      ` (${Object.entries(byType)
        .map(([k, n]) => `${k} ${n}`)
        .join(', ')})`,
    ...Object.entries(sum.zone.byCause)
      .sort((a, b) => b[1].seconds - a[1].seconds)
      .map(([k, e]) => `    ${e.vehicles} vehicles, ${e.seconds.toFixed(0)} s: ${k}`),
    `  stops at a repeater location: ${sum.repeaterStops.vehicles} vehicles, ${sum.repeaterStops.seconds.toFixed(0)} s`,
    `  repeater locations passed: ${sum.repeaterTraverses}, of which ${Object.values(sum.repeaterUnderRed).reduce((a, b) => a + b, 0)} while the repeater was not green`,
    `  stopped on the track 2 s or more: ${list.reduce((n, s) => n + s.counters.blockages, 0)}; trains that met a vehicle: ${sum.halts}`,
  ];
  console.info(lines.join('\n'));
}

/** Stops at a repeater location that a repeater's own indication, or nothing the observer can name, explains. */
const forTheRepeater = (sum: Sum): string[] =>
  Object.keys(sum.repeaterStops.byCause).filter((k) => /US 78 is not red|unexplained|starting up/.test(k));

/** A southbound vehicle breaks down in the zone for `seconds`, then drives on. */
const stall =
  (seconds: number, where: 'north of the track' | 'south of the track') =>
  (sim: Simulation): void => {
    const v = sim.S.veh.find((x) => x.path === 'SB' && x.x < sim.K.tLine - 5 && !x.turn);
    if (v)
      v.stall = { x: where === 'north of the track' ? sim.G.zoneStallPoint : sim.K.trkS + 3, until: sim.S.t + seconds };
  };

/**
 * A case at stage 4 over the 2023 AM hour (seeds 71 and 72, or 71 alone) and the 2023 PM hour (seed 71), run once
 * however many tests read it.
 */
const done = new Map<string, { list: AuditSummary[]; sum: Sum }>();
function zone(label: string, c: Partial<Case> = {}, amSeeds: readonly number[] = [71]) {
  let r = done.get(label);
  if (!r) {
    const list = [
      ...runs(AFTER, { ...c, stage: 4, profile: '2023AM' }, amSeeds).list,
      ...runs(AFTER, { ...c, stage: 4, profile: '2023PM' }, [71]).list,
    ];
    r = { list, sum: total(list) };
    done.set(label, r);
    report(label, list, r.sum);
  }
  return r;
}

/** What the simulation itself must do under every arrangement and condition. */
function accepted(label: string, r: { list: AuditSummary[]; sum: Sum }): void {
  expect(unauthorizedOf(r.list), label).toEqual([]);
  expect(overlapsOf(r.list), label).toEqual([]);
  expect(r.sum.inconsistencies, label).toEqual({});
}

const underRed = (sum: Sum): number => Object.values(sum.repeaterUnderRed).reduce((a, b) => a + b, 0);
const onTrack = (list: AuditSummary[]): number => list.reduce((n, s) => n + s.counters.blockages, 0);

describe(`simulation ${AFTER}, stage 4: no independent interior stopping control`, () => {
  for (const [id, a] of Object.entries(ARRANGEMENTS))
    it(
      `arrangement ${id}, ${a.what}: vehicles pass both repeater locations and none stops there for the repeater`,
      () => {
        const r = zone(`arrangement ${id}`, { set: a.set }, TWO);
        accepted(id, r);
        // Both repeater locations are passed, as what they are, by every kind of vehicle that comes.
        expect(r.sum.repeaterTraverses).toBeGreaterThan(150);
        const lines = new Set(r.list.flatMap((s) => Object.keys(s.repeaterPassages).map((k) => k.split(' ')[0])));
        expect([...lines].sort()).toEqual(['nbTLine', 'xLine']);
        // No stop there is for the repeater, and the northbound one sees no stop at all.
        expect(forTheRepeater(r.sum)).toEqual([]);
        expect(Object.keys(r.sum.repeaterStops.byCause).filter((k) => k.startsWith('nbTLine'))).toEqual([]);
        // No train met a vehicle.
        expect(r.list.map((s) => s.halt)).toEqual(r.list.map(() => null));
      },
      LONG,
    );
});

describe(`simulation ${AFTER}, stage 4: does the proposal keep its zone clear? (engineering outcome)`, () => {
  it.fails(
    'KI-21: as proposed (C), no vehicle stands in the clear zone',
    () => expect(zone('arrangement C', {}, TWO).sum.zone.vehicles).toBe(0),
    LONG,
  );

  it(
    'KI-21: as proposed (C), no vehicle stands on the track',
    () => expect(onTrack(zone('arrangement C', {}, TWO).list)).toBe(0),
    LONG,
  );

  it(
    'KI-21: as proposed (C), southbound repeater stops are lefts waiting for a gap',
    () => {
      const { sum } = zone('arrangement C', {}, TWO);
      expect(sum.zone.vehicles).toBeGreaterThan(10);
      // The stops at the southbound repeater location are those lefts, at the head of their queue.
      expect(sum.repeaterStops.vehicles).toBeGreaterThan(0);
      for (const k of Object.keys(sum.repeaterStops.byCause)) expect(k).toMatch(/^xLine: permissive left/);
    },
    LONG,
  );

  // KI-21: the previous attribution does not hold on the current geometry and behavior.
  // Keep the threshold separate so a change in track stops or repeater causes cannot satisfy this test.
  it.fails(
    'KI-21: as proposed (C), permissive lefts and their queues explain over 60% of time stopped in the zone',
    () => {
      const { sum } = zone('arrangement C', {}, TWO);
      const lefts = Object.entries(sum.zone.byCause)
        .filter(([k]) => /permissive left/.test(k))
        .reduce((n, [, e]) => n + e.seconds, 0);
      expect(lefts / sum.zone.seconds).toBeGreaterThan(0.6);
    },
    LONG,
  );

  for (const id of ['P', 'S'])
    it(
      `arrangement ${id}: no vehicle stands in the clear zone, and none on the track`,
      () => {
        const r = zone(`arrangement ${id}`, { set: ARRANGEMENTS[id].set }, TWO);
        expect(r.sum.zone.vehicles).toBe(0);
        expect(onTrack(r.list)).toBe(0);
      },
      LONG,
    );

  it.fails(
    'KI-43: no vehicle passes a paired repeater while it shows red or yellow (C)',
    () => expect(underRed(zone('arrangement C', {}, TWO).sum)).toBe(0),
    LONG,
  );

  it.fails(
    'KI-43: no vehicle passes a paired repeater while it shows red or yellow (P)',
    () => expect(underRed(zone('arrangement P', { set: ARRANGEMENTS.P.set }, TWO).sum)).toBe(0),
    LONG,
  );

  it(
    'KI-43: nearly every vehicle that entered the zone by Temple Street or by a turn from US 78 passes its repeater red',
    () => {
      const { list } = zone('arrangement C', {}, TWO);
      const count = (of: 'repeaterPassages' | 'repeaterUnderRed', who: RegExp): number =>
        list.reduce((n, s) => n + Object.entries(s[of]).reduce((m, [k, v]) => m + (who.test(k) ? v : 0), 0), 0);
      for (const who of [/^xLine Temple:/, /^nbTLine EB:EL/, /^nbTLine WB:WR/]) {
        const passed = count('repeaterPassages', who);
        const red = count('repeaterUnderRed', who);
        console.info(`passed a repeater, ${String(who)}: ${passed}, of which ${red} while it was not green`);
        expect(passed, String(who)).toBeGreaterThan(0);
        // All but the odd one still in the zone when its direction's own signal comes round.
        expect(red / passed, String(who)).toBeGreaterThan(0.9);
      }
    },
    LONG,
  );
});

describe(`simulation ${AFTER}, stage 4: the conditions the request names (engineering outcome)`, () => {
  const P = ARRANGEMENTS.P.set;

  it(
    'two abreast in the southbound flare (K.abreast, arrangement C): the same criteria hold',
    () => {
      const r = zone('arrangement C, two abreast in the flare', { set: { abreast: true } });
      accepted('abreast', r);
      expect(forTheRepeater(r.sum)).toEqual([]);
    },
    LONG,
  );

  it(
    'a blocked receiving lane (S.flags.blocked, arrangement P): the southbound green is withheld and no vehicle stands in the zone',
    () => {
      const r = zone('arrangement P, receiving lane blocked', { set: P, flags: { blocked: true } });
      accepted('blocked', r);
      expect(r.sum.zone.vehicles).toBe(0);
      expect(onTrack(r.list)).toBe(0);
      // The demand that cannot enter is still there: it waits off the edge of the model and is counted.
      expect(r.list.reduce((n, s) => n + s.counters.unserved, 0)).toBeGreaterThan(100);
    },
    LONG,
  );

  it(
    'successive trains, one every four minutes (arrangement P): no train meets a vehicle, and no vehicle enters from US 78 toward the crossing while one is called',
    () => {
      const r = zone('arrangement P, a train every 240 s', { set: P, trains: 240 });
      accepted('trains', r);
      expect(r.list.map((s) => s.halt)).toEqual(r.list.map(() => null));
      for (const s of r.list)
        for (const k of Object.keys(s.duringPreemption)) expect(k, k).not.toMatch(/^(EB:EL|WB:WR) /);
    },
    LONG,
  );

  it(
    'detector failure (S.flags.fault, arrangement P): no entry is unauthorized and no train meets a vehicle',
    () => {
      const r = zone('arrangement P, upstream detection failed', { set: P, flags: { fault: true } });
      accepted('fault', r);
      expect(r.list.map((s) => s.halt)).toEqual(r.list.map(() => null));
    },
    LONG,
  );

  for (const where of ['north of the track', 'south of the track'] as const) {
    const label = `arrangement P, a vehicle stalled ${where} for 90 s`;
    const c = { set: P, incident: stall(90, where) };

    it(
      `a vehicle stalled ${where} for 90 s, then recovering (arrangement P): reported, the criteria of the simulation hold, and the run goes on`,
      () => {
        const r = zone(label, c);
        accepted(where, r);
        expect(r.list.map((s) => s.halt)).toEqual(r.list.map(() => null));
        expect(Object.keys(r.sum.zone.byCause).some((k) => /^stalled vehicle/.test(k))).toBe(true);
      },
      LONG,
    );

    it.fails(
      `KI-43: with a vehicle stalled ${where}, no other vehicle stands in the zone`,
      () => {
        const others = Object.entries(zone(label, c).sum.zone.byCause).filter(([k]) => !/^stalled vehicle/.test(k));
        expect(others).toEqual([]);
      },
      LONG,
    );
  }

  it.fails(
    'KI-43: after a stall north of the track, no vehicle stops at a paired repeater location for a signal',
    () => {
      const r = zone('arrangement P, a vehicle stalled north of the track for 90 s', {
        set: P,
        incident: stall(90, 'north of the track'),
      });
      expect(forTheRepeater(r.sum)).toEqual([]);
    },
    LONG,
  );

  it.fails(
    'KI-43: with a vehicle stalled south of the track, no vehicle stands on the track behind it',
    () => {
      const r = zone('arrangement P, a vehicle stalled south of the track for 90 s', {
        set: P,
        incident: stall(90, 'south of the track'),
      });
      expect(onTrack(r.list)).toBe(0);
    },
    LONG,
  );
});
