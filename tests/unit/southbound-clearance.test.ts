import { describe, expect, it } from 'vitest';
import { limitFor } from '../../src/simulation/behavior.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { onTrackZone } from '../../src/simulation/occupancy.ts';

describe('KI-80 southbound rail clearance', () => {
  // Arrange a Sweetwater call as the vehicle approaches. The existing controller
  // handles the green, gap-out, yellow and return to US 78 without further inputs.
  function run(version: '3.0.1' | '3.0.2' | '3.0.3', type: 'bus' | 'su', turn: string, call = 34) {
    const sim = createSim({ version });
    sim.setStage(1);
    const { K, S } = sim;
    S.flags.external = true;
    const v = sim.add('SB', type, { turn, cautious: true })!;
    sim.advance(call);
    S.ph = 'SW';
    let dwell = 0;
    let entered = false;
    let stopped = false;
    let crossed = '';
    let turned = false;
    for (let i = 0; i < 22 / K.dt; i++) {
      const before = v.path === 'SB' && v.x <= K.xLine;
      sim.step();
      if (before && (v.path !== 'SB' || v.x > K.xLine)) crossed = S.heads.XS.s;
      if (v.path === 'SR') turned = true;
      if (v.v === 0 && Math.abs(v.x - K.rrLine) < 0.01) dwell += K.dt;
      if (onTrackZone(sim.context, v)) {
        entered = true;
        if (v.v < 0.05) stopped = true;
      }
    }
    return {
      entered,
      stopped,
      crossed,
      turned,
      dwell,
      x: v.x,
      rear: v.x - v.len,
      onRails: onTrackZone(sim.context, v),
    };
  }

  it('reproduces the bus straddling the tracks under both earlier rules', () => {
    for (const version of ['3.0.1', '3.0.2'] as const) {
      const result = run(version, 'bus', 'SR');
      expect(result.onRails).toBe(true);
      expect(result.x).toBeCloseTo(352.4);
      expect(result.rear).toBeCloseTo(340.4);
    }
  });

  for (const type of ['bus', 'su'] as const)
    for (const turn of ['SR', '']) {
      it(type + ' clears on yellow going ' + (turn || 'straight'), () => {
        const result = run('3.0.3', type, turn);
        expect(result).toMatchObject({ entered: true, stopped: false, crossed: 'Y', turned: !!turn, onRails: false });
        if (type === 'bus') expect(result.dwell).toBeGreaterThanOrEqual(1.5);
      });
    }

  it('still stops on red when the yellow interval expires too early', () => {
    const short = run('3.0.3', 'bus', 'SR', 33.5);
    expect(short).toMatchObject({ entered: false, crossed: '', onRails: false });
    expect(short.x).toBeCloseTo(340.2);
  });

  for (const stage of [1, 2, 3])
    it('keeps the other stop constraints at stage ' + stage, () => {
      const sim = createSim({ version: '3.0.3' });
      sim.setStage(stage);
      const { S, K } = sim;
      const v = sim.add('SB', 'bus')!;
      S.heads.M.s = 'R';
      S.heads.XS.s = 'Y';
      v.v = 1;
      v.x = K.rrLine - 1;
      const limit = () => limitFor(sim.context, v);
      expect(limit()).toBe(K.rrLine);
      v.mustStop = false;
      expect(limit()).toBe(K.rrLine);
      v.x = K.trkN + 1;
      expect(limit()).toBeGreaterThan(K.xLine);
      S.pre = { start: S.t - 60, phase: 'hold', clearAt: S.t + 60 };
      expect(limit()).toBe(K.xLine);
      S.pre = null;
      S.flags.blocked = true;
      K.blockAt = K.boxS + 1;
      expect(limit()).toBe(K.xLine);
      S.flags.blocked = false;
      S.heads.M.s = 'G';
      expect(limit()).toBe(K.xLine);
      S.heads.M.s = 'R';
      S.heads.XS.s = 'R';
      expect(limit()).toBe(K.xLine);
    });
});
