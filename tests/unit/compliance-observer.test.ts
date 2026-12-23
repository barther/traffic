// The signal-compliance observer (src/site/compliance.ts): that observing a run does not change it, that it sees a
// vehicle pushed over a red line (a detector that cannot fail proves nothing), and that it tells the lawful ways past
// a red or yellow indication from the unlawful ones by checking each for itself.
import { describe, expect, it } from 'vitest';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import { linesOn, observeCompliance, type CrossingRecord } from '../../src/site/compliance.ts';

/** Everything a run leaves behind that a rule reads, including the notes the engine keeps on each vehicle. */
const fingerprint = (sim: Simulation): string =>
  JSON.stringify([
    sim.S.t,
    sim.S.counters,
    sim.S.heads,
    sim.context.rs,
    sim.S.veh.map((v) => [v.id, v.path, v.x, v.v, v.stopped, v.yk, v.ys, v.rtT, v.stopT, v.headT, v.heldCnt]),
  ]);

function traffic(stage: number): Simulation {
  const sim = createSim({ version: '3.0.0' });
  sim.S.seed = 71;
  sim.setStage(stage);
  sim.S.flags.traffic = 3;
  sim.S.profile = '2023AM';
  return sim;
}

/** An empty site at a stage, with no arrivals but the vehicles a test sends. */
function empty(stage: number): Simulation {
  const sim = createSim({ version: '3.0.0' });
  sim.setStage(stage);
  sim.S.flags.external = true;
  return sim;
}

describe('the compliance observer only reads', () => {
  for (const stage of [1, 4])
    it(`stage ${stage}: ten minutes with a train are to the bit the same observed and unobserved`, () => {
      const plain = traffic(stage);
      const watched = traffic(stage);
      const o = observeCompliance(watched);
      for (const [sim, advance] of [
        [plain, (s: number) => plain.advance(s)],
        [watched, (s: number) => o.advance(s)],
      ] as const) {
        advance(240);
        sim.addTrain(1);
        advance(360);
      }
      expect(o.records.length).toBeGreaterThan(100);
      expect(fingerprint(watched)).toBe(fingerprint(plain));
    }, 60_000);
});

describe('what it records at a line', () => {
  it('names every field the request asks for', () => {
    const sim = traffic(1);
    const o = observeCompliance(sim);
    o.advance(200);
    const r = o.records.find((x) => x.control === 'signal') as CrossingRecord;
    expect(r).toBeDefined();
    for (const k of [
      'id',
      'type',
      'movement',
      't',
      'x',
      'line',
      'lineAt',
      'face',
      'displayed',
      'head',
      'headState',
      'permission',
      'speed',
      'cls',
      'reason',
    ])
      expect(r, k).toHaveProperty(k);
    expect(r.x).toBeGreaterThan(r.lineAt);
    expect(r.x - r.lineAt).toBeLessThan(0.6);
  });

  it('the lines are the engine own: K and the turn table, by path and stage', () => {
    const one = empty(1);
    const four = empty(4);
    const keys = (sim: Simulation, path: string): string[] =>
      linesOn(sim.context, path).map((l) => `${l.key}:${l.control}`);
    expect(keys(one, 'SB')).toEqual(['rrLine:rail', 'xLine:signal']);
    expect(keys(four, 'SB')).toEqual(['tLine:signal', 'rrLine:rail', 'xLine:repeater']);
    expect(keys(four, 'NB')).toEqual(['nbLine:signal', 'nbRR:rail', 'nbTLine:repeater']);
    expect(keys(one, 'TL')).toEqual(['tStop:stop-sign']);
    expect(keys(four, 'TL')).toEqual(['tStop:signal']);
    expect(linesOn(one.context, 'EL')[0].at).toBe(one.TURN.EL!.stop);
    expect(linesOn(one.context, 'SB')[1].at).toBe(one.K.xLine);
  });
});

describe('it tells an unauthorized entry from a lawful one', () => {
  /** A northbound vehicle sent alone at stage 1, where the northbound head rests in red. */
  function northbound(turn: string, tamper?: (v: Vehicle, sim: Simulation) => void) {
    const sim = empty(1);
    const v = sim.add('NB', 'car', turn ? { turn } : null)!;
    // The engine's step, followed by whatever the test does to the vehicle behind the engine's back.
    const wrapped: Simulation = tamper
      ? {
          ...sim,
          step: () => {
            sim.step();
            tamper(v, sim);
          },
        }
      : sim;
    const o = observeCompliance(wrapped);
    return { sim, v, o };
  }

  it('a vehicle pushed over a red line is unauthorized, with the red it faced', () => {
    // US 78 rests in green with no call; the detector is switched off by pushing the vehicle before it reaches it.
    const { sim, v, o } = northbound('', (veh, s) => {
      if (veh.path === 'NB' && veh.x > s.K.nbLoop - 30 && veh.x < s.K.nbLine + 1) veh.x += 2;
    });
    for (let i = 0; i < 20 * 120 && v.x < sim.K.nbLine + 5; i++) o.step();
    const r = o.records.find((x) => x.line === 'nbLine')!;
    expect(r).toBeDefined();
    expect(r.headState).toBe('R');
    expect(r.displayed).toBe('R');
    expect(r.cls).toBe('unauthorized');
    expect(r.reason).toMatch(/red/);
    expect(r.movement).toBe('NB:through');
    expect(o.counts().unauthorized).toBe(1);
  });

  it('a right on red after a complete stop is a right on red, and the stop is measured', () => {
    const { sim, v, o } = northbound('NR');
    // US 78 keeps its green for the whole test, so the northbound head stays red.
    sim.K.mainMin = 1e6;
    for (let i = 0; i < 20 * 200 && v.path === 'NB'; i++) o.step();
    const r = o.records.find((x) => x.line === 'nbLine')!;
    expect(r.headState).toBe('R');
    expect(r.displayed).toBe('R');
    expect(r.cls).toBe('right-on-red');
    expect(r.stoodFor).toBeGreaterThanOrEqual(1 - 1e-6);
    expect(r.speed).toBeLessThan(1.5);
    expect(r.movement).toBe('NB:NR');
  });

  it('a right turn pushed over the line on red without a stop is unauthorized', () => {
    const { sim, v, o } = northbound('NR', (veh, s) => {
      if (veh.path === 'NB' && veh.x > s.K.nbLoop - 30 && veh.x < s.K.nbLine + 1) veh.x += 2;
    });
    for (let i = 0; i < 20 * 120 && v.path === 'NB' && v.x < sim.K.nbLine + 5; i++) o.step();
    const r = o.records.find((x) => x.line === 'nbLine')!;
    expect(r.cls).toBe('unauthorized');
    expect(r.reason).toMatch(/right on red after only/);
  });

  it('a vehicle that could not stop when the yellow began is committed; one that could is not excused', () => {
    // Two engines, the same vehicle: on one the head turns yellow when the car is 3 m from the line at speed, on the
    // other when it is 60 m away and it is then pushed through.
    for (const [gap, expected] of [
      [3, 'committed'],
      [60, 'unauthorized'],
    ] as const) {
      const sim = empty(1);
      const v = sim.add('EB0', 'car')!;
      let yellow = false;
      const wrapped: Simulation = {
        ...sim,
        step: () => {
          // Before the engine's step, so that the engine and the observer both meet the yellow in this step.
          if (!yellow && v.x >= sim.K.xEB - gap) {
            yellow = true;
            sim.S.heads.M.s = 'Y';
            sim.S.heads.M.since = sim.S.t;
          }
          if (yellow) sim.S.heads.M.since = Math.max(sim.S.heads.M.since, sim.S.t - 3.4);
          sim.step();
          if (yellow && expected === 'unauthorized' && sim.S.heads.M.s === 'Y' && v.x < sim.K.xEB + 1) v.x += 1.5;
        },
      };
      const o = observeCompliance(wrapped);
      for (let i = 0; i < 20 * 120 && !o.records.some((x) => x.line === 'xEB'); i++) o.step();
      const r = o.records.find((x) => x.line === 'xEB')!;
      expect(r, String(gap)).toBeDefined();
      expect(r.cls, `${gap} m: ${r.reason}`).toBe(expected);
    }
  });

  it('stage 4: the southbound stop bar at US 78 is a paired repeater location, passed without a class of its own', () => {
    const sim = empty(4);
    const v = sim.add('SB', 'car')!;
    const o = observeCompliance(sim);
    for (let i = 0; i < 20 * 400 && v.x < sim.K.boxS; i++) o.step();
    const lines = o.records.filter((x) => x.id === v.id).map((x) => `${x.line}:${x.cls}`);
    expect(lines).toEqual(['tLine:green', 'rrLine:rail-clear', 'xLine:repeater-traverse']);
    expect(o.counts().unauthorized).toBe(0);
  });
});

describe('independent Sweetwater arrows at Stage 4', () => {
  // Force a crossing even on red. A real controller run alone cannot test that the observer rejects it.
  function cross(turn: 'SL' | 'TW' | 'NL' | 'through', arrow: 'G' | 'R' | 'Y', through: 'G' | 'R', speed = 5) {
    const sim = createSim({ version: '3.1.8' });
    sim.setStage(4);
    const north = turn === 'NL';
    const v = sim.add(north ? 'NL' : 'SB', 'car', { turn: turn === 'through' ? '' : turn })!;
    if (north) v.path = 'NL'; // Past the switch from the shared northbound approach.
    const line = north ? sim.TURN.NL!.stop : sim.K.tLine;
    v.x = line - 1;
    v.v = speed;
    sim.S.heads[north ? 'NLA' : 'TSL']!.s = arrow;
    sim.S.heads[north ? 'XN' : 'TS'].s = through;
    const o = observeCompliance({
      ...sim,
      step: () => {
        v.x = line + 0.1;
      },
    });
    o.step();
    expect(o.records).toHaveLength(1);
    return o.records[0];
  }

  for (const [turn, head, face] of [
    ['SL', 'TSL', 'SBL'],
    ['TW', 'TSL', 'SBL'],
    ['NL', 'NLA', 'NLA'],
  ] as const) {
    it(`${turn} follows its green arrow with the through signal red`, () => {
      expect(cross(turn, 'G', 'R')).toMatchObject({
        head,
        face,
        headState: 'G',
        displayed: 'G',
        permission: 'protected',
        cls: 'protected',
      });
    });

    it(`${turn} cannot borrow the through green when its arrow is red`, () => {
      expect(cross(turn, 'R', 'G')).toMatchObject({ head, face, headState: 'R', displayed: 'R', cls: 'unauthorized' });
    });

    it(`${turn} checks stopping distance when the arrow turns yellow`, () => {
      expect(cross(turn, 'Y', 'R', 5)).toMatchObject({ head, displayed: 'Y', cls: 'committed' });
      expect(cross(turn, 'Y', 'G', 1)).toMatchObject({ head, displayed: 'Y', cls: 'unauthorized' });
    });
  }

  it('a green arrow does not release southbound through traffic', () => {
    expect(cross('through', 'G', 'R')).toMatchObject({ head: 'TS', face: 'SB', displayed: 'R', cls: 'unauthorized' });
  });

  it('keeps the original stop-line heads outside dual-left control', () => {
    for (const [version, stage, south] of [
      ['3.0.1', 4, 'TS'],
      ['3.1.8', 1, 'XS'],
    ] as const) {
      const sim = createSim({ version });
      sim.setStage(stage);
      expect(linesOn(sim.context, 'SB', 'SL').find((line) => line.control === 'signal')?.head).toBe(south);
      expect(linesOn(sim.context, 'NL')[0].head).toBe('XN');
    }
  });
});
