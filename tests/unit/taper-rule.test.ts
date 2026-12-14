// KI-34, the taper of a turn lane (src/simulation/routing.ts, leaderOf): a vehicle that has moved into a turn lane
// keeps holding the through lane until its rear has passed the point where the lane is full width, not the point
// where it opens. The rule is a switch of its own: these tests run the same engine with it on and with it off, on the
// same geometry, by giving one of two engines a behaviour without the correction.
//   - Where full width equals opening the rule changes nothing, to the bit, with demand and trains at every stage.
//   - Where they differ it does what it says, and nothing else: a vehicle standing in the taper holds the through
//     vehicle behind it; one standing beyond the full-width point does not.
import { describe, expect, it } from 'vitest';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { behaviorOf, type Behavior, type CorrectionId } from '../../src/simulation/version.ts';

/** The behaviour of a version without one of its corrections. */
function without(version: '3.0.0', id: CorrectionId): Behavior {
  const B = behaviorOf(version);
  const corrections = B.corrections.filter((c) => c !== id);
  return { ...B, corrections, has: (c) => c !== id && B.has(c) };
}

/** A 3.0.0 engine with the taper rule on or off. Off is the same engine and geometry, less the one correction. */
function engine(rule: boolean): Simulation {
  const sim = createSim({ version: '3.0.0' });
  if (!rule) sim.context.B = without('3.0.0', 'KI-34');
  return sim;
}

const LANES = ['EL', 'WL', 'WR'] as const;

describe('KI-34: the taper rule is a switch of 3.0.0', () => {
  it('3.0.0 applies it; 1.0.0 and 2.0.0 do not, and their geometry has no full-width points for it to read', () => {
    expect(behaviorOf('3.0.0').has('KI-34')).toBe(true);
    expect(behaviorOf('2.0.0').has('KI-34')).toBe(false);
    expect(behaviorOf('1.0.0').has('KI-34')).toBe(false);
    for (const v of ['1.0.0', '2.0.0'] as const)
      for (const sw of Object.values(createSim({ version: v }).SWITCH)) expect(sw).not.toHaveProperty('full');
    const site = createSim({ version: '3.0.0' }).SWITCH;
    for (const k of LANES) expect(site[k]!.full!, k).toBeGreaterThan(site[k]!.at + 5);
    // A turn with no lane of its own, and a turn into Temple Street, has no taper.
    for (const k of ['NR', 'SR', 'SL', 'TE', 'TW']) expect(site[k], k).not.toHaveProperty('full');
  });

  for (const stage of [1, 4])
    it(`stage ${stage}: with every lane full width where it opens, the rule changes nothing, to the bit`, () => {
      const run = (rule: boolean, how: 'equal' | 'absent'): string => {
        const sim = engine(rule);
        for (const k of LANES)
          if (how === 'equal') sim.SWITCH[k]!.full = sim.SWITCH[k]!.at;
          else delete sim.SWITCH[k]!.full;
        sim.S.seed = 11;
        sim.S.profile = '2053PM';
        sim.setStage(stage);
        sim.S.flags.traffic = 3;
        for (let i = 0; i < 20 * 360 && !sim.S.halt; i++) {
          if (i === 20 * 200) sim.addTrain(1);
          sim.step();
        }
        return JSON.stringify(sim.S);
      };
      const off = run(false, 'equal');
      expect(run(true, 'equal')).toBe(off);
      // A geometry that does not state the full-width point at all reads the same way.
      expect(run(true, 'absent')).toBe(off);
      expect(run(false, 'absent')).toBe(off);
    }, 120_000);

  it("with the site's tapers the rule does change a run with demand (it is not a dead switch)", () => {
    const run = (rule: boolean): string => {
      const sim = engine(rule);
      sim.S.seed = 11;
      sim.S.profile = '2053PM';
      sim.setStage(1);
      sim.S.flags.traffic = 3;
      for (let i = 0; i < 20 * 360; i++) sim.step();
      return JSON.stringify(sim.S.counters) + JSON.stringify(sim.S.perf.delay);
    };
    expect(run(true)).not.toBe(run(false));
  }, 120_000);

  /**
   * A westbound left stands at `stallAt` on its turn path; a westbound through car follows 6 s behind on a green.
   * Returns where the two are a minute later.
   */
  function follow(
    rule: boolean,
    where: 'taper' | 'bay',
  ): { turning: number; through: number; clear: number; rear: number } {
    const sim = engine(rule);
    sim.setStage(1);
    // No arrivals but the two sent here (with no traffic chosen the engine still sends light US 78 traffic).
    sim.S.flags.external = true;
    const sw = sim.SWITCH.WL!;
    const full = sw.full!;
    // In the taper: its rear 2 m past the opening. In the bay: its rear 1 m past the full-width point.
    const stallAt = where === 'taper' ? sw.at + 2 + 4.6 : full + 1 + 4.6;
    const turning = sim.add('WB0', 'car', { turn: 'WL' })!;
    turning.stall = { x: stallAt, until: 1e9 };
    for (let i = 0; i < 20 * 6; i++) sim.step();
    const through = sim.add('WB0', 'car')!;
    for (let i = 0; i < 20 * 80; i++) sim.step();
    expect(turning.path).toBe('WL');
    expect(turning.v).toBe(0);
    expect(turning.x).toBeCloseTo(stallAt, 6);
    return { turning: turning.x, through: through.x, clear: full, rear: turning.x - turning.len };
  }

  it('a vehicle standing in the taper holds the through vehicle behind it; without the rule the through vehicle drives through it', () => {
    const on = follow(true, 'taper');
    expect(on.rear).toBeLessThan(on.clear);
    // Held: stopped a standstill gap behind the turning vehicle's rear bumper.
    expect(on.through).toBeLessThan(on.rear);
    expect(on.through).toBeGreaterThan(on.rear - 4);
    const off = follow(false, 'taper');
    expect(off.turning).toBe(on.turning);
    // Not held: it has gone on through the intersection, although the turning vehicle stands half in its lane.
    expect(off.through).toBeGreaterThan(off.turning + 100);
  });

  it('a vehicle standing wholly beyond the full-width point holds nothing, with or without the rule', () => {
    const on = follow(true, 'bay');
    const off = follow(false, 'bay');
    expect(on.rear).toBeGreaterThan(on.clear);
    expect(on.through).toBeGreaterThan(on.turning + 100);
    expect(on.through).toBe(off.through);
  });
});
