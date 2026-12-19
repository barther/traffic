import { expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { callObservedTrain, wantPreempt } from '../../src/signals/preemption.ts';
import { updateHeads, updateArrows } from '../../src/signals/indications.ts';
import { trainClearAt } from '../../src/signals/crossing.ts';
import { displayedIndications } from '../../src/signals/display.ts';

function queued(version: '3.1.3' | '3.1.4' = '3.1.4') {
  const sim = createSim({ version });
  const { S, context } = sim;
  S.profile = '2023PM';
  S.flags.traffic = 3;
  sim.setStage(4);
  expect(callObservedTrain(context, 'T3')).toBe(true);
  S.pre!.phase = 'hold';
  for (const h of Object.values(S.heads)) {
    h.s = 'R';
    h.since = 0;
  }
  S.heads.M.s = 'G';
  S.t = S.trains[0].arriveAt + 30;
  for (const offset of [0, 8]) {
    const v = sim.add('WB0', 'car', { turn: 'WL' })!;
    v.path = 'WL';
    v.x = sim.TURN.WL!.stop - offset;
    v.v = 0;
  }
  updateArrows(context);
  return sim;
}
it('KI-89 separates protected service from both through directions and keeps the rail locks', () => {
  const { context, S, K } = queued();
  const start = S.t;
  let first = -1,
    last = -1,
    resumed = -1;
  expect(displayedIndications(S).WBL).toBe('F');
  for (let i = 0; i < 800; i++) {
    S.t = start + i * K.dt;
    updateHeads(context, wantPreempt(context), true);
    updateArrows(context);
    const f = displayedIndications(S);
    if (i === 0) expect(f.M).toBe('Y');
    if (f.WBL === 'G') {
      if (first < 0) first = i;
      last = i;
      expect([f.M, f.EBL, f.WBR, f.XN, f.SB, f.TL, f.TR, f.SBL, f.NLA]).toEqual(Array(9).fill('R'));
    }
    if (first >= 0 && f.M === 'G' && resumed < 0) resumed = i;
  }
  expect(first * K.dt).toBeGreaterThanOrEqual(K.yellow + K.allRed);
  expect((last - first + 1) * K.dt).toBeCloseTo(10, 0);
  expect((resumed - last) * K.dt).toBeGreaterThanOrEqual(K.yellow + K.allRed);
  expect(S.pre!.westDone).toBe(true);
});
it('KI-89 requires PM demand and a train at the crossing, only on the trial version', () => {
  expect(wantPreempt(queued('3.1.3').context)).toEqual({ M: 1 });
  const { S, context } = queued();
  S.profile = '2023AM';
  expect(wantPreempt(context)).toEqual({ M: 1 });
  S.profile = '2023PM';
  const t = S.t;
  S.t = S.trains[0].arriveAt - 0.1;
  expect(wantPreempt(context)).toEqual({ M: 1 });
  S.t = trainClearAt(S.trains[0]);
  expect(wantPreempt(context)).toEqual({ M: 1 });
  S.t = t;
  S.veh[1].v = 1;
  expect(wantPreempt(context)).toEqual({ M: 1 });
  S.veh[1].v = 0;
  expect(wantPreempt(context)).toEqual({ ML: 1 });
  S.t += 21;
  expect(wantPreempt(context)).toEqual({ M: 1 });
  expect(S.pre!.westDone).toBe(true);
});
it('KI-89 does not request service in stages 1–3 or during a zone hold, and cannot restart an interrupted request', () => {
  for (const stage of [1, 2, 3] as const) {
    const { S, context } = queued();
    S.stage = stage;
    expect(wantPreempt(context)).toEqual({ M: 1, TN: 1 });
  }
  const { S, context } = queued();
  S.zoneHold = { where: 'test', since: S.t };
  expect(wantPreempt(context)).toEqual({ M: 1 });
  S.zoneHold = null;
  S.flags.traffic = 2;
  expect(wantPreempt(context)).toEqual({ M: 1 });
  S.flags.traffic = 3;
  expect(wantPreempt(context)).toEqual({ ML: 1 });
  S.zoneHold = { where: 'test', since: S.t };
  expect(wantPreempt(context)).toEqual({ M: 1 });
  S.zoneHold = null;
  expect(wantPreempt(context)).toEqual({ M: 1 });
});
