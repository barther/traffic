// KI-40: what a face displays and what the engine lets its movement do. On 3.0.0 (and 1.0.0, 2.0.0, where
// tests/regression/known-defects.test.ts keeps them) three known discrepancies stand: KI-01 (the eastbound left's
// flashing yellow arrow while the turn lock holds it), KI-02 (the westbound right held under a green ball) and KI-24
// (left faces flashing for lefts a plan of the unified signal prohibits or protects). 3.0.1 corrects them from the
// display's side, as a switch that changes no vehicle: the faces over those lanes show what the engine enforces. The
// scenario K.preemptPermissive (stages 1 to 3) is the other reading and is kept: the turns follow their faces.
import { describe, expect, it } from 'vitest';
import { CROSSING_TIMING, gateOn } from '../../src/signals/crossing.ts';
import { displayedIndications } from '../../src/signals/display.ts';
import { movementPermission } from '../../src/signals/permissions.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import type { SimConstants } from '../../src/simulation/types.ts';
import { behaviorOf, type SimulationVersion } from '../../src/simulation/version.ts';
import { observeCompliance } from '../../src/site/compliance.ts';
import { engineWith } from '../site/support/behavior.ts';

function traffic(sim: Simulation, stage: number, set: Partial<SimConstants> = {}): Simulation {
  sim.S.seed = 71;
  sim.setStage(stage);
  sim.S.flags.traffic = 3;
  sim.S.profile = '2023PM';
  Object.assign(sim.K, set);
  return sim;
}

/** A run with a train, and what the faces of the two turns toward the railroad showed while it was called. */
function train(version: SimulationVersion, stage: number, set: Partial<SimConstants> = {}) {
  const sim = traffic(createSim({ version }), stage, set);
  const o = observeCompliance(sim);
  o.advance(200);
  sim.addTrain(1);
  const seen = { EBL: new Set<string>(), WBR: new Set<string>(), WBL: new Set<string>(), EL: new Set<string>() };
  for (let i = 0; i < 20 * 600 && (sim.S.pre || i < 20); i++) {
    o.step();
    if (!sim.S.pre) continue;
    const d = displayedIndications(sim.S);
    seen.EBL.add(d.EBL);
    seen.WBR.add(d.WBR);
    seen.WBL.add(d.WBL);
    seen.EL.add(movementPermission(sim.context, 'EL'));
  }
  return { sim, seen, bad: o.inconsistencies().map((i) => i.what) };
}

describe('KI-40 is a switch of 3.0.1', () => {
  it('3.0.1 applies it and no earlier version does', () => {
    expect(behaviorOf('3.0.1').has('KI-40')).toBe(true);
    for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) expect(behaviorOf(v).has('KI-40')).toBe(false);
  });

  for (const stage of [1, 4])
    it(`stage ${stage}: it changes no vehicle, only what is displayed (3.0.0 with and without it, to the bit)`, () => {
      const run = (on: boolean): string => {
        const sim = traffic(on ? engineWith('3.0.0', { add: ['KI-40'] }) : createSim({ version: '3.0.0' }), stage);
        sim.advance(200);
        sim.addTrain(1);
        sim.advance(300);
        const { held, ...rest } = sim.S;
        expect(held !== undefined).toBe(on);
        return JSON.stringify(rest);
      };
      expect(run(true)).toBe(run(false));
    }, 60_000);
});

describe('during railroad preemption', () => {
  for (const stage of [1, 2, 3, 4]) {
    it(`stage ${stage}, 3.0.0: the eastbound left's face flashes while the turn is held (KI-01, KI-02 stand)`, () => {
      const r = train('3.0.0', stage);
      expect(r.seen.EBL.has('F')).toBe(true);
      expect(r.seen.WBR.has('G')).toBe(true);
      expect([...r.seen.EL]).toEqual(['prohibited']);
      expect(r.bad).toContain(`stage ${stage}: EL face EBL=F while prohibited (preemption)`);
      expect(r.bad).toContain(`stage ${stage}: WR face WBR=G while prohibited (preemption)`);
    }, 60_000);

    it(`stage ${stage}, 3.0.1: both faces show red for as long as the turns are held; the westbound left still flashes`, () => {
      const r = train('3.0.1', stage);
      expect([...r.seen.EL]).toEqual(['prohibited']);
      expect(r.seen.EBL.has('R')).toBe(true);
      expect(r.seen.WBR.has('R')).toBe(true);
      for (const s of ['F', 'G']) {
        expect(r.seen.EBL.has(s), `EBL ${s}`).toBe(false);
        expect(r.seen.WBR.has(s), `WBR ${s}`).toBe(false);
      }
      // The westbound left turns away from the railroad and is not held: its face is the legacy face.
      expect(r.seen.WBL.has('F')).toBe(true);
      expect(r.bad).toEqual([]);
    }, 60_000);
  }

  for (const stage of [1, 2, 3])
    it(`stage ${stage}, 3.0.1 with K.preemptPermissive: the engine follows the faces, which flash and show green`, () => {
      const r = train('3.0.1', stage, { preemptPermissive: true });
      expect(r.seen.EL.has('prohibited')).toBe(false);
      expect(r.seen.EL.has('permissive')).toBe(true);
      expect(r.seen.EBL.has('F')).toBe(true);
      expect(r.seen.WBR.has('G')).toBe(true);
      expect(r.bad).toEqual([]);
      expect(r.sim.S.halt).toBeFalsy();
    }, 60_000);

  it('stage 4, 3.0.1 with K.preemptPermissive: the unified signal keeps its own lock, and the faces show it', () => {
    const r = train('3.0.1', 4, { preemptPermissive: true });
    expect([...r.seen.EL]).toEqual(['prohibited']);
    expect(r.seen.EBL.has('F')).toBe(false);
    expect(r.bad).toEqual([]);
  }, 60_000);
});

describe('after a train, under the unified signal, while the gate arms go up (KI-44)', () => {
  /**
   * Stage 4 with no traffic: a train passes, and at the release of preemption an eastbound left stands at its stop
   * line. Returns when it crossed the line, counted from the release, and what its face showed while the crossing was
   * still closed.
   */
  function release(remove: 'KI-44'[] = []) {
    const sim = engineWith('3.0.1', { remove });
    sim.setStage(4);
    sim.S.flags.external = true;
    sim.advance(30);
    sim.addTrain(1);
    while (sim.S.pre) sim.step();
    const released = sim.S.t;
    const v = sim.add('EB0', 'car', { turn: 'EL' })!;
    v.path = 'EL';
    v.turn = '';
    v.x = sim.TURN.EL!.stop;
    v.v = 0;
    const faces = new Set<string>();
    let crossed = -1;
    let closedFor = 0;
    for (let i = 0; i < 20 * 120 && crossed < 0; i++) {
      sim.step();
      if (gateOn(sim.context)) {
        closedFor = sim.S.t - released;
        faces.add(displayedIndications(sim.S).EBL);
        expect(movementPermission(sim.context, 'EL')).toBe('prohibited');
      }
      if (v.x > sim.TURN.EL!.stop + 0.3) crossed = sim.S.t - released;
    }
    return { crossed, closedFor, faces };
  }

  it('without KI-44 the crossing reopens with the release, and the left turns within the time the arms take to rise', () => {
    const r = release(['KI-44']);
    expect(r.closedFor).toBe(0);
    expect(r.crossed).toBeGreaterThan(0);
    expect(r.crossed).toBeLessThan(CROSSING_TIMING.gateRise);
  });

  it('3.0.1: the left is held, and its face shows red, until the arms are up; then it turns', () => {
    const r = release();
    expect(r.closedFor).toBeGreaterThan(CROSSING_TIMING.gateRise - 0.2);
    // Red, or the yellow of US 78 clearing; never the flashing arrow or the green one.
    for (const f of r.faces) expect(['R', 'Y']).toContain(f);
    expect(r.faces.has('R')).toBe(true);
    expect(r.crossed).toBeGreaterThan(r.closedFor);
  });
});

describe('KI-61: after a train, the unified signal releases the movements over the track once the arms are up', () => {
  /** Stage 4 in the 2023 PM hour, a train in each direction: the greens over the track that came up during the rise. */
  function greens(remove: 'KI-61'[]) {
    const out: string[] = [];
    let after = 0;
    for (const dir of [1, -1]) {
      const sim = traffic(engineWith('3.0.1', { remove }), 4);
      sim.advance(300);
      sim.addTrain(dir);
      const was: Record<string, string> = {};
      for (let i = 0; i < 20 * 300; i++) {
        sim.step();
        const S = sim.S;
        for (const k of ['TS', 'XN', 'TL'] as const) {
          const up = S.heads[k].s === 'G' && was[k] !== 'G' && S.preEndT != null && S.t >= S.preEndT;
          if (up && gateOn(sim.context))
            out.push(`${k} ${(S.preEndT! + CROSSING_TIMING.gateRise - S.t).toFixed(2)} s early`);
          else if (up) after++;
          was[k] = S.heads[k].s;
        }
      }
    }
    return { out, after };
  }

  it('without KI-61: Sweetwater or Temple Street gets its green while the arms are still rising', () => {
    expect(greens(['KI-61']).out.length).toBeGreaterThan(0);
  }, 120_000);

  it('with KI-61: none does; they get it after', () => {
    const r = greens([]);
    expect(r.out).toEqual([]);
    expect(r.after).toBeGreaterThan(0);
  }, 120_000);
});

describe('during a zone hold of the unified signal (a vehicle standing in the clear zone)', () => {
  function hold(version: SimulationVersion) {
    const sim = traffic(createSim({ version }), 4);
    const o = observeCompliance(sim);
    o.advance(150);
    // A southbound vehicle breaks down between Temple Street and the track.
    const v = sim.S.veh.find((x) => x.path === 'SB' && x.x < sim.K.tLine - 20)!;
    v.stall = { x: sim.G.zoneStallPoint, until: 1e9 };
    const seen = { EBL: new Set<string>(), WBR: new Set<string>() };
    let held = 0;
    for (let i = 0; i < 20 * 400; i++) {
      o.step();
      if (!sim.S.zoneHold || sim.S.pre) continue;
      held++;
      const d = displayedIndications(sim.S);
      seen.EBL.add(d.EBL);
      seen.WBR.add(d.WBR);
      expect(movementPermission(sim.context, 'EL')).toBe('prohibited');
    }
    return { held, seen, bad: o.inconsistencies().map((i) => i.what) };
  }

  it('3.0.0: the eastbound left flashes and the westbound right has a green ball while both are held', () => {
    const r = hold('3.0.0');
    expect(r.held).toBeGreaterThan(100);
    expect(r.seen.EBL.has('F')).toBe(true);
    expect(r.seen.WBR.has('G')).toBe(true);
    expect(r.bad).toContain('stage 4: EL face EBL=F while prohibited (zone hold)');
  }, 60_000);

  it('3.0.1: both faces show red', () => {
    const r = hold('3.0.1');
    expect(r.held).toBeGreaterThan(100);
    for (const s of ['F', 'G']) {
      expect(r.seen.EBL.has(s)).toBe(false);
      expect(r.seen.WBR.has(s)).toBe(false);
    }
    expect(r.bad).toEqual([]);
  }, 120_000);
});

describe('under a plan of the unified signal that prohibits or protects lefts (KI-24)', () => {
  function plan(version: SimulationVersion, set: Partial<SimConstants>) {
    const sim = traffic(createSim({ version }), 4, set);
    sim.S.profile = '2023AM';
    const o = observeCompliance(sim);
    const seen = { SBL: new Set<string>(), NLA: new Set<string>() };
    let greenArrow = 0;
    for (let i = 0; i < 20 * 900; i++) {
      o.step();
      const d = displayedIndications(sim.S);
      seen.SBL.add(d.SBL);
      seen.NLA.add(d.NLA);
      if (d.NLA === 'G') {
        greenArrow++;
        expect(movementPermission(sim.context, 'NL')).toBe('protected');
      }
    }
    return { seen, greenArrow, bad: o.inconsistencies().map((i) => i.what), o };
  }

  it('3.0.0: both left faces flash for lefts the plan removes or holds', () => {
    const r = plan('3.0.0', { noSBL: true, nlProt: true });
    expect(r.seen.SBL.has('F')).toBe(true);
    expect(r.seen.NLA.has('F')).toBe(true);
    expect(r.bad).toContain('stage 4: NL face NLA=F while prohibited (normal)');
    expect(r.bad).toContain('stage 4: SL face SBL=F while prohibited (normal)');
  }, 60_000);

  it('3.0.1: the southbound left face stays red, the northbound left has its green arrow and no flashing one', () => {
    const r = plan('3.0.1', { noSBL: true, nlProt: true });
    expect([...r.seen.SBL]).toEqual(['R']);
    expect(r.seen.NLA.has('F')).toBe(false);
    expect(r.greenArrow).toBeGreaterThan(0);
    expect(r.bad).toEqual([]);
    // And the left that turns only on its arrow turned only on its arrow, or under the arrow's yellow, unable to stop
    // when it began (KI-58, KI-59).
    const lefts = r.o.records.filter((x) => x.path === 'NL');
    expect(lefts.length).toBeGreaterThan(0);
    for (const x of lefts) {
      if (x.cls === 'committed') expect(x.displayed, x.reason).toBe('Y');
      else expect(x.cls, x.reason).toBe('protected');
    }
    expect(lefts.some((x) => x.cls === 'protected')).toBe(true);
  }, 120_000);

  it('3.0.1 without such a plan: the faces flash and the lefts are permissive, as displayed', () => {
    const r = plan('3.0.1', {});
    expect(r.seen.SBL.has('F')).toBe(true);
    expect(r.seen.NLA.has('F')).toBe(true);
    expect(r.bad).toEqual([]);
  }, 120_000);
});

describe('the summary of permissions at the unified signal', () => {
  it('3.0.0 calls the southbound turns stopped while their head is green; 3.0.1 reads the head that serves them', () => {
    const at = (version: SimulationVersion): string[] => {
      const sim = traffic(createSim({ version }), 4);
      const seen = new Set<string>();
      for (let i = 0; i < 20 * 400; i++) {
        sim.step();
        if (sim.S.heads.TS.s === 'G')
          seen.add(`${movementPermission(sim.context, 'SR')}/${movementPermission(sim.context, 'SL')}`);
      }
      return [...seen];
    };
    expect(at('3.0.0')).toEqual(['stop/stop']);
    expect(at('3.0.1')).toEqual(['permitted/permissive']);
  }, 60_000);
});

describe('KI-64: the faces of held movements clear through yellow and then stay red', () => {
  type Face = 'EBL' | 'WBR' | 'NLA';
  /** The changes of the faces named, as pairs (from, to), over `steps` steps; `at(i)` runs before step i. */
  function changes(sim: Simulation, faces: Face[], steps: number, at?: (i: number) => void): Record<string, number> {
    const out: Record<string, number> = {};
    let prev = displayedIndications(sim.S);
    for (let i = 0; i < steps; i++) {
      at?.(i);
      sim.step();
      const d = displayedIndications(sim.S);
      for (const k of faces)
        if (d[k] !== prev[k]) out[`${k} ${prev[k]}${d[k]}`] = (out[`${k} ${prev[k]}${d[k]}`] ?? 0) + 1;
      prev = d;
    }
    return out;
  }

  /** Stage 4, no traffic, US 78 green: a northbound car stops in the zone and the alarm holds both turns. */
  function holdUnderGo(remove: 'KI-64'[]) {
    const sim = engineWith('3.0.1', { remove });
    sim.setStage(4);
    sim.S.flags.external = true;
    sim.advance(30);
    const d = displayedIndications(sim.S);
    expect([d.EBL, d.WBR]).toEqual(['F', 'G']);
    const v = sim.add('NB', 'car')!;
    v.x = 322;
    v.v = 0;
    v.stall = { x: v.x, until: 1e9 };
    return changes(sim, ['EBL', 'WBR'], 20 * 30);
  }

  it('without KI-64: a hold that begins under a flashing arrow or a green ball shows red, then yellow, then red', () => {
    expect(holdUnderGo(['KI-64'])).toEqual({
      'EBL FR': 1,
      'EBL RY': 1,
      'EBL YR': 1,
      'WBR GR': 1,
      'WBR RY': 1,
      'WBR YR': 1,
    });
  });

  it('with KI-64: it shows yellow, then red', () => {
    expect(holdUnderGo([])).toEqual({ 'EBL FY': 1, 'EBL YR': 1, 'WBR GY': 1, 'WBR YR': 1 });
  });

  /** Stage 4 in the 2023 PM hour, a southbound car stalled in the zone for two minutes: the hold begins in all-red. */
  function stalled(remove: 'KI-64'[]) {
    const sim = traffic(engineWith('3.0.1', { remove }), 4);
    sim.advance(150);
    const v = sim.S.veh.find((x) => x.path === 'SB' && x.x < sim.K.tLine - 20)!;
    v.stall = { x: sim.G.zoneStallPoint, until: sim.S.t + 120 };
    return changes(sim, ['EBL', 'WBR'], 20 * 400);
  }

  it('without KI-64: a held face shows yellow while US 78 clears during the hold (red, yellow, red)', () => {
    const r = stalled(['KI-64']);
    expect(r['EBL RY']).toBeGreaterThan(0);
    expect(r['WBR RY']).toBeGreaterThan(0);
  }, 60_000);

  it('with KI-64: no held face goes from red to yellow', () => {
    const r = stalled([]);
    expect(r['EBL RY']).toBeUndefined();
    expect(r['WBR RY']).toBeUndefined();
    expect(r['EBL RF']).toBeGreaterThan(0);
  }, 60_000);

  /** Stage 4 under a plan that protects the northbound left, the 2023 PM hour, a train each way. */
  function protectedLeft(remove: 'KI-64'[]) {
    const sim = traffic(engineWith('3.0.1', { remove }), 4, { noSBL: true, nlProt: true });
    return changes(sim, ['NLA'], 20 * 1500, (i) => {
      if (i === 20 * 200) sim.addTrain(1);
      if (i === 20 * 900) sim.addTrain(-1);
    });
  }

  it('without KI-64: the protected-only northbound arrow shows yellow after its red (the flashing arrow it hides)', () => {
    expect(protectedLeft(['KI-64'])['NLA RY']).toBeGreaterThan(0);
  }, 240_000);

  it('with KI-64: only after its green', () => {
    const r = protectedLeft([]);
    expect(r['NLA RY']).toBeUndefined();
    expect(r['NLA GY']).toBeGreaterThan(0);
  }, 240_000);

  /** Stage 1, no traffic: a car stalled on the track when a train arrives halts the run. The faces of that frame. */
  function halted(remove: 'KI-64'[]) {
    const sim = engineWith('3.0.1', { remove });
    sim.setStage(1);
    sim.S.flags.external = true;
    sim.advance(20);
    const v = sim.add('SB', 'car')!;
    v.x = (sim.K.trkN + sim.K.trkS) / 2;
    v.v = 0;
    v.stall = { x: v.x, until: 1e9 };
    sim.addTrain(1);
    let before = displayedIndications(sim.S);
    for (let i = 0; i < 20 * 120 && !sim.S.halt; i++) {
      before = displayedIndications(sim.S);
      sim.step();
    }
    expect(sim.S.halt).toBeTruthy();
    return { before, after: displayedIndications(sim.S) };
  }

  it('without KI-64: the frame a run halts on falls back to the legacy faces, which show "go" for the held turns', () => {
    const r = halted(['KI-64']);
    expect([r.before.EBL, r.before.WBR]).toEqual(['R', 'R']);
    expect([r.after.EBL, r.after.WBR]).toEqual(['F', 'G']);
  });

  it('with KI-64: it shows the faces of the step before', () => {
    const r = halted([]);
    expect(r.after).toEqual(r.before);
  });
});
