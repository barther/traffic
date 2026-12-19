import { describe, expect, it } from 'vitest';
import timing from '../../data/timing/path-a.json' with { type: 'json' };
import { ctl4, go, mainDone } from '../../src/signals/controller.ts';
import { readCalls } from '../../src/simulation/detection.ts';
import { createSim } from '../../src/simulation/engine.ts';

const { upstreamMetres, stoppedSeconds } = timing.northboundQueue;

function queue(version: '3.1.7' | '3.1.8' = '3.1.8', profile = '2023PM', stage = 4) {
  const sim = createSim({ version });
  const { S, K, context } = sim;
  S.profile = profile;
  sim.setStage(stage);
  S.flags.traffic = 0;
  S.t = 100;
  S.swStart = S.t - 50;
  go(context, 'MAIN');
  S.heads.M = { s: 'G', since: S.t - K.mainMin };
  S.lastM = S.t;
  const lead = sim.add('NB', 'car')!;
  Object.assign(lead, { x: K.nbLine, v: 0, st: 30 });
  const opening = sim.SWITCH.NL!.at;
  const tail = sim.add('NB', 'car')!;
  Object.assign(tail, { x: opening, v: 0, st: stoppedSeconds });
  const done = () => {
    readCalls(context);
    return mainDone(context);
  };
  return { sim, lead, tail, opening, done };
}

describe('KI-98: northbound evening queue', () => {
  it('requests the ordinary change after the highway minimum and leaves head clearance to the controller', () => {
    const { sim, done } = queue();
    const { S, K, context } = sim;
    S.heads.M.since += K.dt;
    expect(done()).toBe(false);
    S.heads.M.since -= K.dt;
    expect(done()).toBe(true);
    const wants = ctl4(context, readCalls(context));
    expect(S.st4).toBe('SW');
    expect(wants.XN).toBeUndefined();
    expect(S.heads.M.s).toBe('G');
  });

  it('needs both the stop bar and a sustained stop in the approach detector', () => {
    const { sim, lead, tail, opening, done } = queue();
    tail.st = stoppedSeconds - sim.K.dt;
    expect(done()).toBe(false);
    tail.st = stoppedSeconds;
    tail.x = opening - upstreamMetres - 1;
    expect(done()).toBe(false);
    tail.x = opening - upstreamMetres;
    expect(done()).toBe(true);
    tail.x = opening + tail.len + 1;
    expect(done()).toBe(false);
    tail.x = opening + tail.len / 2;
    expect(done()).toBe(true);
    lead.x = sim.K.nbLoop - 1;
    expect(done()).toBe(false);
  });

  it('keeps the rail recovery and detector fault plans', () => {
    const { sim, done } = queue();
    sim.S.preEndT = sim.S.t - 1;
    expect(done()).toBe(false);
    sim.S.preEndT = null;
    sim.S.flags.fault = true;
    expect(done()).toBe(false);
    sim.S.swStart = sim.S.t - timing.ordinary.cycle;
    expect(done()).toBe(true);
  });

  it('leaves earlier versions, earlier stages and the morning plan unchanged', () => {
    expect(queue('3.1.7').done()).toBe(false);
    expect(queue('3.1.8', '2023AM').done()).toBe(false);
    for (const stage of [1, 2, 3]) expect(queue('3.1.8', '2023PM', stage).done()).toBe(false);
  });
});
