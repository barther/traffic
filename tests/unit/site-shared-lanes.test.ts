// KI-36: a path that is one lane on the ground with another is that lane in the engine. The eastbound right and the
// northbound left enter on their through path and leave it where their turn lane opens; under the unified signal a
// Temple Street right turn shares the one Temple Street lane until the proposed right-turn lane opens. 3.0.0 is the
// engine before the correction and keeps the legacy arrangement, which these tests also show.
import { describe, expect, it } from 'vitest';
import site from '../../data/geometry/site-geometry.json' with { type: 'json' };
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import { arrivalLedger } from '../support/arrivals.ts';
import { corrects } from '../support/corrections.ts';

const quiet = (version: '3.0.0' | '3.0.1', stage = 1): Simulation => {
  const sim = createSim({ version });
  sim.setStage(stage);
  sim.S.flags.external = true;
  return sim;
};

describe('KI-36 is a switch of 3.0.1', () => {
  it('3.0.1 applies it; 3.0.0 and the model versions do not', () => {
    expect(corrects('3.0.1', 'KI-36')).toBe(true);
    for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) {
      expect(corrects(v, 'KI-36')).toBe(false);
      const SWITCH = createSim({ version: v }).SWITCH;
      for (const k of ['ER', 'NL', 'TR']) expect(SWITCH[k], `${v} ${k}`).toBeUndefined();
    }
  });

  it('the turn lanes open where the lane model says, and the proposed lane where the data assumes', () => {
    const sim = createSim({ version: '3.0.1' });
    expect(sim.SWITCH.ER).toEqual({ from: 'EB0', at: site.switches.ER.at.value, full: site.switches.ER.full.value });
    expect(sim.SWITCH.NL).toEqual({ from: 'NB', at: site.switches.NL.at.value, full: site.switches.NL.full.value });
    expect(sim.SWITCH.TR).toEqual({
      from: 'TL',
      at: site.proposed.templeRightOpen.value,
      full: site.proposed.templeRightFull.value,
    });
    // Both existing lanes open 237 m from the edge of the lane model: that was one lane driven as two.
    expect(sim.SWITCH.ER!.at).toBeGreaterThan(230);
    expect(sim.SWITCH.NL!.at).toBeGreaterThan(230);
    // The proposed lane is an assumption and says so.
    for (const k of ['templeRightOpen', 'templeRightFull', 'templeRightShift'] as const) {
      expect(site.proposed[k].basis).toBe('assumed');
      expect(site.proposed[k].condition).toBe('proposed');
    }
    expect(sim.K.tStop - sim.SWITCH.TR!.at).toBeCloseTo(97.5, 6);
  });
});

describe('KI-36: entering the lane that is there', () => {
  it('an eastbound right and a northbound left enter on their through path and leave it where their lane opens', () => {
    for (const [name, through] of [
      ['ER', 'EB0'],
      ['NL', 'NB'],
    ] as const) {
      const sim = quiet('3.0.1');
      const v = sim.add(name, 'car')!;
      expect([v.path, v.turn, v.origin]).toEqual([through, name, through]);
      const at = sim.SWITCH[name]!.at;
      let switchedAt = NaN;
      for (let i = 0; i < 20 * 60 && Number.isNaN(switchedAt); i++) {
        sim.step();
        if (v.path === name) switchedAt = v.x;
      }
      expect(switchedAt).toBeGreaterThanOrEqual(at);
      expect(switchedAt).toBeLessThan(at + 1);
      // It was not slowed to turning speed for the opening of its lane.
      expect(v.v).toBeGreaterThan(9);
      // 3.0.0: a path of its own from the edge of the model.
      expect(quiet('3.0.0').add(name, 'car')!.path).toBe(name);
    }
  });

  it('under the unified signal a Temple Street right turn shares the one lane until the proposed lane opens', () => {
    const sim = quiet('3.0.1', 4);
    const v = sim.add('TR', 'car')!;
    expect([v.path, v.turn]).toEqual(['TL', 'R']);
    while (v.path === 'TL' && sim.S.t < 120) sim.step();
    expect(v.path).toBe('TR');
    expect(v.x).toBeGreaterThanOrEqual(sim.SWITCH.TR!.at);
    expect(v.x).toBeLessThan(sim.SWITCH.TR!.at + 1);
    // At the existing stop sign the engine's own arrivals were always in the one lane as far as the stop line; a
    // vehicle sent to the right turn by name now is too.
    const s1 = quiet('3.0.1', 1).add('TR', 'car')!;
    expect([s1.path, s1.turn]).toEqual(['TL', 'R']);
    expect(quiet('3.0.0', 4).add('TR', 'car')!.path).toBe('TR');
  });

  it('a right turn waits behind a through vehicle standing in the shared lane, and a through vehicle behind a right turn', () => {
    for (const [first, second] of [
      ['EB0', 'ER'],
      ['ER', 'EB0'],
      ['NB', 'NL'],
      ['NL', 'NB'],
    ] as const) {
      const run = (version: '3.0.0' | '3.0.1'): { a: Vehicle; b: Vehicle } => {
        const sim = quiet(version);
        const a = sim.add(first, 'car')!;
        a.stall = { x: 120, until: 1e9 };
        sim.advance(25);
        const b = sim.add(second, 'car')!;
        sim.advance(40);
        return { a, b };
      };
      const after = run('3.0.1');
      expect(after.a.x).toBeCloseTo(120, 6);
      // One behind the other, with the standing gap.
      expect(after.b.x, `${second} behind ${first}`).toBeCloseTo(120 - after.a.len - after.b.T.gap, 1);
      // Before the correction the second drove through the first: same lane, different paths.
      expect(run('3.0.0').b.x, `3.0.0: ${second} through ${first}`).toBeGreaterThan(200);
    }
  });

  it('two streams that enter one lane enter it one behind the other; 3.0.0 enters one inside the other', () => {
    const closest = (version: '3.0.0' | '3.0.1'): number => {
      const sim = createSim({ version });
      sim.S.seed = 20261212;
      sim.S.profile = '2023AM';
      sim.S.flags.traffic = 3;
      sim.setStage(1);
      let least = Infinity;
      const known = new Set<number>();
      for (let i = 0; i < 20 * 600; i++) {
        sim.step();
        for (const v of sim.S.veh) {
          if (known.has(v.id)) continue;
          known.add(v.id);
          // The gap to the nearest vehicle already in the same lane, bumper to bumper, as it enters.
          const lane = (o: Vehicle): string => (o.path === 'ER' ? 'EB0' : o.path === 'NL' ? 'NB' : o.path);
          for (const o of sim.S.veh)
            if (o !== v && lane(o) === lane(v) && o.x >= v.x) least = Math.min(least, o.x - o.len - v.x);
        }
      }
      return least;
    };
    expect(closest('3.0.1')).toBeGreaterThan(2.5);
    expect(closest('3.0.0')).toBeLessThan(-3);
  }, 120_000);
});

describe('KI-36 does not change the demand', () => {
  it('the same vehicles arrive at the same times from the same streams, and each keeps its stream', () => {
    const arrivals = (version: '3.0.0' | '3.0.1'): { all: string[]; sim: Simulation } => {
      const sim = createSim({ version });
      sim.S.seed = 71;
      sim.S.profile = '2023AM';
      sim.S.flags.traffic = 3;
      sim.setStage(4);
      const ledger = arrivalLedger(sim);
      for (let i = 0; i < 20 * 600; i++) ledger.step();
      // 3.0.1 also records each arrival's route (KI-39, the accounting by movement): that is added, not changed.
      return { all: ledger.generated.map(({ route: _route, ...e }) => JSON.stringify(e)), sim };
    };
    const before = arrivals('3.0.0');
    const after = arrivals('3.0.1');
    expect(after.all).toEqual(before.all);
    expect(after.all.filter((e) => e.includes('"path":"ER"')).length).toBeGreaterThan(15);
    // In 3.0.1 the stream a vehicle came from is kept on it; its entry path is the lane it entered.
    const streams = new Set(after.sim.S.veh.map((v) => `${v.stream}>${v.origin}`));
    expect(
      [...streams].every((s) => /^(EB0>EB0|ER>EB0|WB0>WB0|SB>SB|NB>NB|NL>NB|TP>TL)$/.test(s)),
      [...streams].join(' '),
    ).toBe(true);
    expect(streams.has('ER>EB0')).toBe(true);
  }, 120_000);
});
