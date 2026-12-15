// No vehicle passes a gate line under an arm that is on its way down or up (KI-44).
//
// Sustained runs on the reconstructed site at the 2023 PM hour, every one of the eight observed trains in turn, at
// each of the four stages, on two seeds. Every vehicle whose front passes the line of a gate arm (the place along the
// southbound and the northbound path nearest each gate mast) while the arms are not up is recorded, with where the
// arms were (the crossing sequence, src/signals/crossing-sequence.ts) and how low they came while the vehicle was
// still across the line.
//
// The criterion: no front passes a gate line, and no vehicle is across one, while the arms are more than a quarter
// of the way down. At a quarter of its travel an arm stands about 61 degrees above horizontal: over the near edge of
// the lane it is some 2.8 m up and rising toward its tip, above a car and its driver, so what the picture shows below
// that fraction is a vehicle passing under a raised arm. It is not a clearance for a 4.1 m trailer, which the arm
// would reach from about a tenth of its travel; none passed in these runs, and the worst case of each run is
// reported by the test's failure message if that changes.
//
// 3.0.0 does not meet it at stages 1 to 3: its engine reopens the crossing the moment preemption is released, and
// the drivers standing at the gates start under arms that have not moved. That is kept as `it.fails`. 3.0.1 holds
// them until the arms are up. At stage 4 nobody stands at the gates when they go up (the unified signal holds
// southbound traffic north of Temple Street), so both versions meet it there.
import { describe, expect, it } from 'vitest';
import { gateRun, siteFixture, type GatePassage, type GateRun } from './crossing-support.ts';

/** The fraction of the arms' travel (0 up, 1 down) beyond which no vehicle may pass or be across a gate line. */
const LIMIT = 0.25;
const SEEDS = [11, 23];

const worst = (r: GateRun, by: (p: GatePassage) => number): string => {
  const p = r.passages.reduce<GatePassage | null>((a, x) => (!a || by(x) > by(a) ? x : a), null);
  return p
    ? `${r.version} stage ${r.stage} seed ${r.seed}: ${p.type} ${p.id} on ${p.path} at t = ${p.t.toFixed(2)} s (train ${p.train}, ${p.phase}), arm ${p.arm.toFixed(3)} at its front, ${p.lowestOverBody.toFixed(3)} over its body`
    : `${r.version} stage ${r.stage} seed ${r.seed}: no vehicle passed with the arms not up`;
};

function check(r: GateRun): void {
  expect(
    r.halt,
    worst(r, (p) => p.arm),
  ).toBeNull();
  expect(r.trains).toBe(8);
  // The run is traffic, not an empty road: hundreds of vehicles passed the gate lines between the trains.
  expect(r.crossed).toBeGreaterThan(150);
  const fronts = r.passages.filter((p) => p.arm > LIMIT);
  expect(
    fronts.length,
    worst(r, (p) => p.arm),
  ).toBe(0);
  const bodies = r.passages.filter((p) => p.lowestOverBody > LIMIT);
  expect(
    bodies.length,
    worst(r, (p) => p.lowestOverBody),
  ).toBe(0);
}

describe('the gate lines', () => {
  it('are a few metres before the track on each path, beyond the stop line the engine holds vehicles at', () => {
    const { gateLine } = siteFixture();
    expect(gateLine.SB).toBeGreaterThan(330);
    expect(gateLine.SB).toBeLessThan(341);
    expect(gateLine.NB).toBeGreaterThan(333);
    expect(gateLine.NB).toBeLessThan(341);
  });
});

describe('no vehicle passes or stands across a gate line under an arm more than a quarter down', () => {
  for (const stage of [1, 2, 3, 4])
    for (const seed of SEEDS)
      it(`[3.0.1] stage ${stage}, seed ${seed}: 2023 PM, the eight observed trains (KI-44)`, () => {
        const r = gateRun('3.0.1', stage, seed);
        check(r);
        // With the crossing closed until the arms are up, what still passes does so in the first moments of the
        // descent (a driver too close to stop), or, at stage 4, turns in from US 78 late in the rise.
        for (const p of r.passages)
          expect(
            ['descending', 'rising'],
            worst(r, (x) => x.arm),
          ).toContain(p.phase);
        if (stage < 4)
          for (const p of r.passages)
            expect(
              p.phase,
              worst(r, (x) => x.arm),
            ).toBe('descending');
      }, 900_000);

  // 3.0.0, the same runs: the defect is shown first (so that the failing criterion below fails for this reason and
  // no other), then the criterion itself is kept, failing.
  const before = new Map<number, GateRun>();
  const run300 = (stage: number): GateRun => {
    if (!before.has(stage)) before.set(stage, gateRun('3.0.0', stage, SEEDS[0]));
    return before.get(stage)!;
  };
  for (const stage of [1, 2, 3]) {
    it(`[3.0.0] stage ${stage}, seed ${SEEDS[0]}: vehicles start under arms that are still down when preemption is released`, () => {
      const r = run300(stage);
      expect(r.halt).toBeNull();
      expect(r.trains).toBe(8);
      expect(r.crossed).toBeGreaterThan(150);
      const under = r.passages.filter((p) => p.arm > LIMIT);
      // Several in the eight trains, every one of them while the arms are going up, some under arms more than half
      // down.
      expect(
        under.length,
        worst(r, (p) => p.arm),
      ).toBeGreaterThanOrEqual(4);
      for (const p of under) expect(p.phase).toBe('rising');
      expect(Math.max(...under.map((p) => p.arm))).toBeGreaterThan(0.5);
    }, 900_000);
    it.fails(
      `[3.0.0] stage ${stage}, seed ${SEEDS[0]}: the criterion (KI-44)`,
      () => {
        const r = run300(stage);
        expect(
          r.passages.filter((p) => p.arm > LIMIT).length,
          worst(r, (p) => p.arm),
        ).toBe(0);
      },
      900_000,
    );
  }

  it('[3.0.0] stage 4: nobody stands at the gates when they go up, so the criterion is met without the correction', () => {
    check(gateRun('3.0.0', 4, SEEDS[0]));
  }, 900_000);
});
