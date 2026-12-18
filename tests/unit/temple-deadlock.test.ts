import { describe, expect, it } from 'vitest';
import { siteContext } from '../../scripts/site/footprint-audit.ts';
import { sweptPathAudit } from '../../scripts/site/swept-path-audit.ts';
import { callObservedTrain } from '../../src/signals/preemption.ts';

import { templeInTheWay } from '../../src/simulation/conflicts.ts';
import { groundLeader } from '../../src/simulation/ground.ts';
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

  for (const stage of [1, 4]) {
    it(
      'SB -> TW semi leaves room for a Temple bus, then finishes in stage ' + stage,
      () => {
        const sim = engineWith('3.0.1', {});
        sim.setStage(stage);
        sim.K.split = stage === 4;
        sim.S.flags.external = true;
        const bus = sim.add('TL', 'bus', { turn: stage === 1 ? 'R' : 'L' })!;
        bus.x = sim.K.tStop;
        bus.v = 0;
        const semi = sim.add('SB', 'semi', { turn: 'TW' })!;
        // Start upstream, with enough braking distance to yield before the turn.
        semi.x = sim.K.tLine - 15;
        semi.v = 7;
        const live = createLiveView(sim, paths, crossing, site.roadway);
        let overlaps = 0;
        let waited = false;
        for (let i = 0; i < 125 / sim.K.dt; i++) {
          sim.step();
          if (bus.x === sim.K.tStop && bus.path === 'TL' && semi.v === 0 && semi.path === 'SB') {
            expect(semi.x).toBeLessThan(sim.K.tLine);
            waited = true;
          }
          live.view();
          overlaps += findOverlaps(live.footprints()).length;
          if (!sim.S.veh.length) break;
        }
        expect(waited).toBe(true);
        expect(overlaps).toBe(0);
        expect(semi.path).toBe('TW');
        expect(sim.S.veh).toHaveLength(0);
      },
      20000,
    );
  }

  it('retains the physical stop-bar conflict in the geometric audit', () => {
    expect(sweptPathAudit(1, '3.0.1').some((r) => r.type === 'semi' && r.movement === 'TW' && r.clearance === 0)).toBe(
      true,
    );
  }, 20000);
});
