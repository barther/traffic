import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { readCalls } from '../../src/simulation/detection.ts';
import { ctl4, go } from '../../src/signals/controller.ts';
import { updateHeads } from '../../src/signals/indications.ts';
import { movementPermission } from '../../src/signals/permissions.ts';
import { sbArrowFace } from '../../src/signals/display.ts';
import { callObservedTrain } from '../../src/signals/preemption.ts';
import { sweptObjects, sweptPathAudit } from '../../scripts/site/swept-path-audit.ts';
import { bodiesAt, noteLeg } from '../../src/simulation/ground.ts';
import { pathAData } from '../../scripts/geometry/site-geometry.ts';
import { bay } from '../../src/simulation/path-a.ts';

function proposed(profile = '2023AM') {
  const sim = createSim({ version: '3.1.0' });
  sim.S.profile = profile;
  sim.setStage(4);
  return sim;
}
describe('Path A', () => {
  it('restores the original site and stage 1 traces after changing stages', () => {
    const old = createSim({ version: '3.0.1' });
    const next = proposed();
    expect(next.G.ground!.lines.SBL).toEqual(bay.lines.SBL);
    for (const sim of [old, next]) {
      sim.S.profile = '2023AM';
      sim.setStage(1);
      sim.S.flags.traffic = 3;
      sim.advance(40);
    }
    expect(next.G).toEqual(old.G);
    expect(next.K).toEqual(old.K);
    expect(next.S.heads).toEqual(old.S.heads);
    expect(next.S.veh).toEqual(old.S.veh);
  });
  it('keeps both peaks unrestricted and the two calls independent', () => {
    for (const sim of [proposed(), proposed('2023PM')]) {
      expect(sim.K).toMatchObject({ noTW: false, noSBL: false, noSL: false, nlProt: true, split: false });
      const v = sim.add('SB', 'car', { turn: 'SL' })!;
      v.x = sim.K.tLine;
      expect(readCalls(sim.context)).toMatchObject({ a: false, sl: true });
      v.turn = 'TW';
      expect(readCalls(sim.context)).toMatchObject({ a: false, sl: true });
      v.turn = 'SR';
      expect(readCalls(sim.context)).toMatchObject({ a: true, sl: false });
    }
  });
  it.each([
    [true, true],
    [true, false],
    [false, true],
  ])('starts compatible rings for SL=%s NL=%s', (sl, nl) => {
    const { context: c, S } = proposed();
    go(c, 'SW');
    const w = ctl4(c, { ...readCalls(c), sl, nl });
    expect(w).toEqual({ [sl ? 'TSL' : 'XN']: 1, [nl ? 'NLA' : 'TS']: 1 });
    S.heads.M.s = 'R';
    S.heads.M.since = -20;
    updateHeads(c, w, false);
    expect(sbArrowFace(S)).toBe(sl ? 'G' : 'R');
    for (const k of ['SL', 'TW']) expect(movementPermission(c, k)).toBe(sl ? 'protected' : 'stop');
  });
  it('interlocks the opposing through movement until yellow and all-red finish', () => {
    const { context: c, S, K } = proposed();
    Object.assign(S.heads.TSL!, { s: 'G', since: -8 });
    Object.assign(S.heads.M, { s: 'R', since: -8 });
    updateHeads(c, { XN: 1 }, false);
    expect(S.heads.XN.s).toBe('R');
    S.t += K.yellow + 0.1;
    updateHeads(c, { XN: 1 }, false);
    expect(S.heads.XN.s).toBe('R');
    S.t += K.allRed + 0.1;
    updateHeads(c, { XN: 1 }, false);
    expect(S.heads.XN.s).toBe('G');
    expect(sbArrowFace(S)).toBe('R');
  });
  it.each(['SL', 'SR', ''])('clears a committed southbound %s before T3 passes', (turn) => {
    const sim = proposed();
    const v = sim.add('SB', 'car', { turn })!;
    v.x = sim.K.tLine + 2;
    v.v = 9;
    expect(callObservedTrain(sim.context, 'T3')).toBeTruthy();
    sim.advance(25);
    expect(v.path !== 'SB' || v.x - v.len > sim.K.trkS).toBe(true);
    for (const k of ['TS', 'TSL', 'TL', 'XN'] as const) expect(sim.S.heads[k]!.s).toBe('R');
    expect(sim.S.counters).toMatchObject({ stood: 0, blockages: 0 });
  });
  it('regenerates the proposed centre and Temple lanes from the registered site', () => {
    expect(JSON.stringify(pathAData())).toEqual(JSON.stringify(bay));
  });
  it('projects a Temple turn from the same centre lane its body subsequently travels', () => {
    const sim = proposed();
    const v = sim.add('SB', 'car', { turn: 'TW' })!;
    const branch = sim.SWITCH.TW!.at;
    v.x = branch - 1;
    const forecast = bodiesAt(sim.context, v, branch + 2)[0];
    v.path = 'TW';
    v.turn = '';
    v.x = 2;
    noteLeg(sim.context, v, 'SB');
    const actual = bodiesAt(sim.context, v, 2)[0];
    expect(forecast.x).toBeCloseTo(actual.x, 5);
    expect(forecast.y).toBeCloseTo(actual.y, 5);
  });
  it('sweeps all vehicles clear of proposed equipment and stopped cars', () => {
    expect(sweptObjects(4, '3.1.0')).toEqual([]);
    expect(sweptPathAudit(4, '3.1.0').filter((x) => !x.clearance)).toEqual([]);
  });
});
