import { describe, expect, it } from 'vitest';
import { siteContext } from '../../scripts/site/footprint-audit.ts';
import { sweptObjects, sweptPathAudit } from '../../scripts/site/swept-path-audit.ts';
import { callObservedTrain } from '../../src/signals/preemption.ts';
import { limitFor } from '../../src/simulation/behavior.ts';
import { templeInTheWay } from '../../src/simulation/conflicts.ts';
import { bodiesAt, groundLeader, touching } from '../../src/simulation/ground.ts';
import { findOverlaps } from '../../src/site/footprints.ts';
import { createLiveView } from '../../src/site/live.ts';
import { engineWith } from '../site/support/behavior.ts';

const { paths, crossing, site } = siteContext();

describe('KI-82: Temple Street semi/bus deadlock and SB-to-TW stop-bar clearance', () => {
  it('repro: Stage 1 2023AM seed 20261212 with T3 at 360 s clears #144 and #104 without deadlock or overlap', () => {
    const run = (withFix: boolean) => {
      const sim = engineWith('3.0.1', { remove: withFix ? [] : ['KI-82'] });
      sim.S.seed = 20261212;
      sim.setStage(1);
      sim.add('SB', 'car', { cautious: true, tracked: true });
      sim.S.flags.traffic = 3;
      sim.S.profile = '2023AM';
      const live = withFix ? createLiveView(sim, paths, crossing, site.roadway) : null;

      sim.advance(360);
      callObservedTrain(sim.context, 'T3');

      let overlaps = 0;
      const steps = Math.round((withFix ? 260 : 120) / sim.K.dt);
      for (let i = 0; i < steps; i++) {
        sim.step();
        if (live && sim.S.t <= 420) {
          live.view();
          overlaps += findOverlaps(live.footprints()).length;
        }
      }
      return {
        sim,
        overlaps,
        v144: sim.S.veh.find((v) => v.id === 144),
        v104: sim.S.veh.find((v) => v.id === 104),
      };
    };

    const broken = run(false);
    expect(broken.v144?.path).toBe('TE');
    expect(broken.v104?.path).toBe('TR');
    expect(broken.v144?.st).toBeGreaterThan(100);
    expect(broken.v104?.st).toBeGreaterThan(100);

    const fixed = run(true);
    expect(fixed.overlaps).toBe(0);
    expect(fixed.sim.S.halt).toBeNull();
    expect(fixed.v144).toBeUndefined();
    expect(!fixed.v104 || fixed.v104.done).toBe(true);
  }, 120000);

  it('holds Temple stop departures while a TE semi clears teJunctionEnd and preserves committed claims inside sideClearance', () => {
    for (const withFix of [false, true]) {
      const sim = engineWith('3.0.1', { remove: withFix ? [] : ['KI-82'] });
      sim.setStage(1);
      sim.S.flags.external = true;
      sim.S.t = 10;

      const bus = sim.add('TL', 'bus', { turn: 'R' })!;
      bus.x = sim.K.tStop;
      bus.v = 0;
      bus.stopDone = true;

      const semi = sim.add('NB', 'semi', { turn: 'TE' })!;
      semi.path = 'TE';
      semi.turn = '';
      semi.x = 10.24;
      semi.v = 5.96;
      semi.cT = 2;
      semi.legs = [{ from: 'NB', to: 'TE', end: sim.SWITCH.TE!.at, at: 0, dx: 0, dy: 0 }];

      // Stop-control gap check sees TE vehicle until its rear clears teJunctionEnd.
      expect(templeInTheWay(sim.context, bus)).toBe(withFix);

      // Ground lookAhead degrades c.clear to 0 instead of dropping semi's committed claim.
      const lead = groundLeader(sim.context, bus, 40);
      if (withFix) {
        expect(lead?.block).toBeDefined();
        expect(lead!.block!).toBeLessThan(sim.K.trEnd);
      } else {
        expect(lead).toBeNull();
      }

      if (withFix) {
        const live = createLiveView(sim, paths, crossing, site.roadway);
        let overlaps = 0;
        for (let i = 0; i < 60 / sim.K.dt; i++) {
          sim.step();
          live.view();
          overlaps += findOverlaps(live.footprints()).length;
        }
        expect(overlaps).toBe(0);
        expect(sim.S.veh.find((v) => v.id === semi.id)).toBeUndefined();
        expect(sim.S.veh.find((v) => v.id === bus.id)).toBeUndefined();
      }
    }
  });

  it('SB -> TW semi clears a bus standing at TL@K.tStop in Stage 1 without deadlock or overlap', () => {
    for (const withFix of [false, true]) {
      const sim = engineWith('3.0.1', { remove: withFix ? [] : ['KI-82'] });
      sim.setStage(1);
      sim.S.flags.external = true;
      sim.S.ph = 'SW';
      sim.S.heads.M.s = 'R';
      sim.S.heads.XS.s = 'G';
      sim.S.heads.XN.s = 'G';

      const bus = sim.add('TL', 'bus', { turn: 'R' })!;
      bus.x = sim.K.tStop;
      bus.v = 0;

      const semi = sim.add('SB', 'semi', { turn: 'TW' })!;
      semi.x = sim.G.twWaitPoint - 2;
      semi.v = 7;

      const live = withFix ? createLiveView(sim, paths, crossing, site.roadway) : null;
      let overlaps = 0;
      for (let i = 0; i < 90 / sim.K.dt; i++) {
        sim.step();
        if (live) {
          live.view();
          overlaps += findOverlaps(live.footprints()).length;
        }
      }
      if (withFix) {
        expect(overlaps).toBe(0);
        expect(sim.S.veh.find((v) => v.id === semi.id)).toBeUndefined();
        expect(sim.S.veh.find((v) => v.id === bus.id)).toBeUndefined();
      } else {
        expect(sim.S.veh.find((v) => v.id === semi.id)?.st).toBeGreaterThan(80);
        expect(sim.S.veh.find((v) => v.id === bus.id)?.st).toBeGreaterThan(80);
      }
    }
  });

  it('SB -> TW semi enters on Stage 4 green past a bus waiting on red at TL@K.tStop and matches live view', () => {
    const setup = (withFix: boolean) => {
      const sim = engineWith('3.0.1', { remove: withFix ? [] : ['KI-82'] });
      sim.setStage(4);
      sim.K.split = true;
      sim.S.flags.external = true;
      sim.S.t = 10;
      sim.S.ph = 'SW_S';
      sim.S.heads.M.s = 'R';
      sim.S.heads.XS.s = 'G';
      sim.S.heads.TS.s = 'G';
      sim.S.heads.TL.s = 'R';
      sim.S.heads.TS.since = sim.S.lastExt = sim.S.t;

      const bus = sim.add('TL', 'bus')!;
      bus.x = sim.K.tStop;
      bus.v = 0;
      bus.stall = { x: bus.x, until: 100 };

      const semi = sim.add('SB', 'semi', { turn: 'TW' })!;
      semi.x = sim.K.tLine;
      semi.v = 0;
      return { sim, bus, semi };
    };

    const old = setup(false);
    expect(limitFor(old.sim.context, old.semi)).toBe(old.sim.K.tLine);

    const { sim, bus, semi } = setup(true);
    const live = createLiveView(sim, paths, crossing, site.roadway);
    expect(limitFor(sim.context, semi)).toBeGreaterThan(sim.K.tLine);

    const obstacle = bodiesAt(sim.context, bus, bus.x)[0];
    for (let step = 0; step < 30 / sim.K.dt; step++) {
      sim.step();
      if (!sim.S.veh.includes(semi)) break;
      const boxes = bodiesAt(sim.context, semi, semi.x);
      expect(boxes.some((b) => touching(b, obstacle, sim.G.standingClearance))).toBe(false);
      if (step % 10 === 0) {
        const drawn = live.view().vehicles.find((v) => v.id === semi.id)!.bodies!;
        expect(drawn.map((b) => b.position)).toEqual(boxes.map(({ x, y }) => ({ x, y })));
      }
    }
    expect(semi.path).toBe('TW');
    expect(semi.x).toBeGreaterThan((sim.G.twJunctionEnd ?? 0) + semi.len);
  });

  it('TW swept path clears Temple stop bar and mapped equipment in Stages 1 and 4', () => {
    for (const stage of [1, 4]) {
      const tw = (r: { movement: string; type: string }) => r.type === 'semi' && r.movement === 'TW';
      expect(sweptPathAudit(stage, '3.0.1').filter((r) => tw(r) && r.clearance === 0)).toEqual([]);
      expect(sweptObjects(stage, '3.0.1').filter(tw)).toEqual([]);
    }
  }, 20000);
});
