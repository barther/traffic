import { describe, it, expect } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { readCalls } from '../../src/simulation/detection.ts';
import { limitFor } from '../../src/simulation/behavior.ts';
import { arrowFoul } from '../../src/simulation/conflicts.ts';
import { ctl4, go } from '../../src/signals/controller.ts';
import { displayedIndications } from '../../src/signals/display.ts';
import { updateHeads } from '../../src/signals/indications.ts';
import { movementPermission } from '../../src/signals/permissions.ts';
import { callObservedTrain } from '../../src/signals/preemption.ts';

function setup(profile = '2023PM') {
  const sim = createSim({ version: '3.1.7' });
  const { S, context: c } = sim;
  S.profile = profile;
  sim.setStage(4);
  S.flags.traffic = 0;
  S.t = 100;
  go(c, 'ML');
  S.heads.M = { s: 'R', since: 80 };
  S.heads.ML = { s: 'G', since: 100 };
  const continuing = profile === '2023PM' ? 'WL' : 'EL';
  const first = sim.add(continuing, 'car')!;
  Object.assign(first, { path: continuing, x: sim.TURN[continuing]!.stop, v: 0 });
  const step = (dt: number) => {
    S.t += dt;
    updateHeads(c, ctl4(c, readCalls(c)), false);
    return displayedIndications(S);
  };
  step(0);
  return { sim, step };
}

describe('KI-94: independent end of US 78 protected arrows', () => {
  it.each(['2023AM', '2023PM'])(
    'keeps the opposite through lane red through both clearance intervals in %s',
    (profile) => {
      const { sim, step } = setup(profile);
      const { K, context: c, S } = sim;
      const west = profile === '2023PM';
      const opposing = west ? 'EL' : 'WL';
      const through = west ? 'WB0' : 'EB0';
      const face = west ? 'WBT' : 'EBT';
      const left = west ? 'EBL' : 'WBL';
      const bar = west ? K.xWB : K.xEB;
      const car = sim.add(through, 'car')!;
      Object.assign(car, { x: bar, v: 0 });
      expect(step(3.95)[left]).toBe('G');
      expect(step(0.05)[left]).toBe('Y');
      expect(step(K.yellow)[left]).toBe('R');
      expect(step(K.allRed - K.dt)[face]).toBe('R');
      expect(limitFor(c, car)).toBe(bar);
      const shown = step(K.dt);
      expect(shown[face]).toBe('G');
      expect(shown[west ? 'EBT' : 'WBT']).toBe('R');
      expect(shown[west ? 'WBL' : 'EBL']).toBe('G');
      expect(shown.WBR).toBe('R');
      expect(movementPermission(c, opposing)).toBe('stop');
      expect(movementPermission(c, west ? 'WL' : 'EL')).toBe('protected');
      expect(limitFor(c, car)).toBeGreaterThan(bar);
      car.x = bar + 3;
      expect(arrowFoul(c, 'ML')).toBe(false);
      const wrong = sim.add(west ? 'EB0' : 'WB0', 'car')!;
      wrong.x = (west ? K.xEB : K.xWB) + 3;
      expect(arrowFoul(c, 'ML')).toBe(true);
      sim.setStage(1);
      expect(S.highway).toBeUndefined();
    },
  );
  it('does not extend the other arrow for a late call at the terminated face', () => {
    const { sim, step } = setup();
    const { S, K } = sim;
    step(4);
    step(K.yellow);
    expect(step(K.allRed)).toMatchObject({ WBT: 'G', EBT: 'R', EBL: 'R', WBL: 'G' });
    const west = S.veh.find((v) => v.path === 'WL')!;
    west.out = true;
    west.x += 30;
    const late = sim.add('EL', 'car')!;
    Object.assign(late, { path: 'EL', x: sim.TURN.EL!.stop, v: 0 });
    step(2);
    expect(S.st4).toBe('MAIN');
    expect(step(K.dt)).toMatchObject({ WBT: 'G', EBT: 'R', EBL: 'R', WBL: 'Y' });
    S.veh.splice(S.veh.indexOf(west), 1);
    step(K.yellow);
    expect(step(K.allRed)).toMatchObject({ WBT: 'G', EBT: 'G', EBL: 'F', WBL: 'F' });
    expect(S.highway).toBeUndefined();
  });
  it('waits for the opposing vehicle even after its timer expired', () => {
    const { sim, step } = setup();
    const { K, TURN } = sim;
    step(4);
    const truck = sim.add('EL', 'semi')!;
    Object.assign(truck, { path: 'EL', x: TURN.EL!.stop + 4 });
    step(K.yellow);
    expect(step(K.allRed + 1).WBT).toBe('R');
    sim.S.veh.splice(sim.S.veh.indexOf(truck), 1);
    expect(step(K.dt).WBT).toBe('G');
  });
  it('retains a called arrow, and cannot reopen a terminated arrow on detector failure', () => {
    const { sim, step } = setup();
    const left = sim.add('EL', 'car')!;
    Object.assign(left, { path: 'EL', v: 0, x: sim.TURN.EL!.stop });
    expect(step(4).EBL).toBe('G');
    left.out = true;
    left.x += 10;
    expect(step(2).EBL).toBe('Y');
    sim.S.flags.fault = true;
    step(sim.K.yellow);
    expect(step(sim.K.allRed)).toMatchObject({ WBT: 'R', EBL: 'R', WBL: 'Y' });
  });
  it('clears the early through ball on preemption and does not restart it during transfer', () => {
    const { sim, step } = setup();
    const { S, K, context: c } = sim;
    step(4);
    step(K.yellow);
    expect(step(K.allRed).WBT).toBe('G');
    expect(callObservedTrain(c, 'T3')).toBe(true);
    sim.step();
    expect(displayedIndications(S)).toMatchObject({ WBT: 'Y', EBL: 'R', WBL: 'Y', WBR: 'R' });
    for (let i = 0; i < Math.floor((K.yellow + K.allRed) / K.dt); i++) {
      sim.step();
      const d = displayedIndications(S);
      expect(d.WBT).not.toBe('G');
      expect(d.EBL).not.toBe('G');
    }
    expect(S.counters.protBad).toBe(0);
  });
});
