// The two behavioural scenarios of simulation 3.0.0 (docs/engineering/site-reconstruction.md), each an option of the
// engine that is off unless set: drivers standing two abreast in the flare of the southbound approach (K.abreast) and
// turns toward the crossing following their signal faces during railroad preemption (K.preemptPermissive). Off, the
// engine is exactly as it was; on a geometry without a flare the first does nothing.
import { describe, expect, it } from 'vitest';
import siteData from '../../data/geometry/site-geometry.json' with { type: 'json' };
import { movementPermission } from '../../src/signals/permissions.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import type { Vehicle, VehicleTypeName } from '../../src/simulation/types.ts';
import type { SimulationVersion } from '../../src/simulation/version.ts';

/** What a run looked like, for comparing two runs to the bit. */
const fingerprint = (sim: Simulation): string =>
  JSON.stringify([sim.S.t, sim.S.counters, sim.S.veh.map((v) => [v.id, v.path, v.x, v.v, v.stopped])]);

function traffic(version: SimulationVersion, stage: number, set: (sim: Simulation) => void, seconds = 600): Simulation {
  const sim = createSim({ version });
  sim.setStage(stage);
  sim.S.flags.traffic = 3;
  sim.S.profile = '2023PM';
  set(sim);
  sim.advance(300);
  sim.addTrain(1);
  sim.advance(seconds - 300);
  return sim;
}

describe('the flare of the southbound approach in the site geometry set', () => {
  it('is the pavement beside the single file from the track zone to the stop bar, with what it rests on', () => {
    const G = createSim({ version: '3.0.0' }).G;
    const K = createSim({ version: '3.0.0' }).K;
    expect(G.flare).toEqual({
      from: siteData.perPath.flareFrom.value,
      width: siteData.perPath.flareWidth.value,
      margin: siteData.perPath.flareMargin.value,
    });
    // It starts where the track clearance zone ends and is one car long.
    expect(G.flare!.from).toBe(K.trkS);
    expect(K.xLine - G.flare!.from).toBeGreaterThan(4.6);
    expect(K.xLine - G.flare!.from).toBeLessThan(7);
    // Wide enough for a car with the assumed clearance, not for a bus or a truck.
    expect(2.0 + G.flare!.margin).toBeLessThanOrEqual(G.flare!.width);
    expect(2.5 + G.flare!.margin).toBeGreaterThan(G.flare!.width);
    expect(siteData.perPath.flareWidth.basis).toBe('estimated');
    expect(siteData.perPath.flareMargin.basis).toBe('assumed');
    // The model geometry has no flare.
    expect(createSim({ version: '2.0.0' }).G.flare).toBeUndefined();
  });
});

describe('scenario: two abreast in the southbound flare (K.abreast)', () => {
  /**
   * A left-turning car held at the US 78 stop bar, and a right-turning vehicle sent `after` seconds later. Returns
   * what the second vehicle did over the next five minutes.
   */
  function pair(abreast: boolean, after: number, second: VehicleTypeName = 'car') {
    const sim = createSim({ version: '3.0.0' });
    sim.setStage(1);
    sim.S.flags.external = true; // no arrivals but the two sent here
    sim.K.abreast = abreast;
    const K = sim.K;
    const first = sim.add('SB', 'car', { turn: 'SL' })!;
    first.stall = { x: K.xLine, until: 1e9 };
    sim.advance(after);
    const v = sim.add('SB', second, { turn: 'SR' }) as Vehicle;
    let beside = 0;
    let onTrack = 0;
    let turned = false;
    let furthest = 0;
    for (let i = 0; i < 20 * 300; i++) {
      sim.step();
      if (v.path !== 'SB') turned = true;
      if (v.path !== 'SB') continue;
      furthest = Math.max(furthest, v.x);
      if (v.v < 0.05 && Math.abs(v.x - K.xLine) < 0.5) beside += K.dt;
      if (v.v < 0.05 && v.x > K.trkN && v.x - v.len < K.trkS) onTrack += K.dt;
    }
    return { sim, first, beside, onTrack, turned, furthest, K };
  }

  it('off (the default): the right turn waits in the one file, north of the track, behind the vehicle at the bar', () => {
    for (const after of [60, 80]) {
      const r = pair(false, after);
      expect(r.turned).toBe(false);
      expect(r.furthest).toBeLessThanOrEqual(r.K.rrLine + 0.3);
      expect(r.onTrack).toBe(0);
    }
  });

  it('on: a right-turning car passes beside the vehicle at the bar, stands beside it on red, never stops on the track', () => {
    // Sent at 60 s it arrives on the green and turns; sent at 80 s it arrives on red and stands at the bar beside
    // the first vehicle until the green.
    const green = pair(true, 60);
    expect(green.turned).toBe(true);
    expect(green.onTrack).toBe(0);
    const red = pair(true, 80);
    expect(red.turned).toBe(true);
    expect(red.beside).toBeGreaterThan(10);
    expect(red.onTrack).toBe(0);
    // The first vehicle is still at the bar: nobody pushed it, and nothing was counted as stopped on the track.
    expect(red.first.x).toBeCloseTo(red.K.xLine, 1);
    expect(red.sim.S.counters.blockages).toBe(0);
    expect(red.sim.S.halt).toBeFalsy();
  });

  it('on: a vehicle too wide for the flare keeps to the file', () => {
    const r = pair(true, 80, 'bus');
    expect(r.turned).toBe(false);
    expect(r.furthest).toBeLessThanOrEqual(r.K.rrLine + 0.3);
  });

  it('does nothing on the model geometry, which has no flare: 2.0.0 runs to the bit the same with it set', () => {
    const off = traffic('2.0.0', 1, () => undefined);
    const on = traffic('2.0.0', 1, (sim) => (sim.K.abreast = true));
    expect(fingerprint(on)).toBe(fingerprint(off));
  }, 60_000);

  it('on 3.0.0 it is a switch that changes a run with demand, and no vehicle is struck or left on the track', () => {
    const off = traffic('3.0.0', 1, () => undefined);
    const on = traffic('3.0.0', 1, (sim) => (sim.K.abreast = true));
    expect(fingerprint(traffic('3.0.0', 1, (sim) => (sim.K.abreast = false)))).toBe(fingerprint(off));
    expect(fingerprint(on)).not.toBe(fingerprint(off));
    expect(on.S.halt).toBeFalsy();
    expect(on.S.conflict).toBeFalsy();
  }, 60_000);
});

describe('scenario: turns toward the crossing follow their faces during preemption (K.preemptPermissive)', () => {
  /** The permissions of the two turns toward the crossing seen while a train is called, and what the run counted. */
  function train(stage: number, permissive: boolean | undefined) {
    const sim = createSim({ version: '3.0.0' });
    sim.setStage(stage);
    sim.S.flags.traffic = 3;
    sim.S.profile = '2023PM';
    if (permissive !== undefined) sim.K.preemptPermissive = permissive;
    sim.advance(300);
    const held = sim.S.counters.held;
    sim.addTrain(1);
    const seen = { EL: new Set<string>(), WR: new Set<string>() };
    for (;;) {
      sim.step();
      if (!sim.S.pre) break;
      seen.EL.add(movementPermission(sim.context, 'EL'));
      seen.WR.add(movementPermission(sim.context, 'WR'));
    }
    return { sim, seen, held: sim.S.counters.held - held };
  }

  it('off (the default): both turns are prohibited for as long as the train is called (KI-01, KI-02 stand)', () => {
    const r = train(1, undefined);
    expect([...r.seen.EL]).toEqual(['prohibited']);
    expect([...r.seen.WR]).toEqual(['prohibited']);
    expect(fingerprint(train(1, false).sim)).toBe(fingerprint(r.sim));
  }, 60_000);

  it('on, stages 1 to 3: neither turn is prohibited; what the faces display governs, with a gap and room beyond', () => {
    for (const stage of [1, 3]) {
      const r = train(stage, true);
      expect(r.seen.EL.has('prohibited'), `stage ${stage}`).toBe(false);
      expect(r.seen.WR.has('prohibited'), `stage ${stage}`).toBe(false);
      // The eastbound left is permissive on the US 78 green, as its flashing yellow arrow says.
      expect(r.seen.EL.has('permissive'), `stage ${stage}`).toBe(true);
      // With the gates down there is no room between US 78 and the bar before the track (1.5 m), so turns are held
      // for want of room, and counted, in place of being locked. Nothing is struck and no vehicle is left on the track.
      expect(r.held, `stage ${stage}`).toBeGreaterThan(0);
      expect(r.sim.S.halt, `stage ${stage}`).toBeFalsy();
      expect(r.sim.S.counters.blockages, `stage ${stage}`).toBe(0);
    }
  }, 120_000);

  it("on, stage 4: the unified signal's own lock is part of the proposal and is not changed", () => {
    const on = train(4, true);
    const off = train(4, undefined);
    expect(fingerprint(on.sim)).toBe(fingerprint(off.sim));
    expect(on.seen.EL.has('prohibited')).toBe(true);
  }, 120_000);
});
