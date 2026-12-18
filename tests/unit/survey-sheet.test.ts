import { expect, it } from 'vitest';
import { loadSite } from '../../scripts/geometry/site-geometry.ts';
import { callObservedTrain } from '../../src/signals/preemption.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { loadSite2D } from '../../src/site/data2d.ts';
import { Track } from '../../src/site/line.ts';
import { createLiveView, sitePaths } from '../../src/site/live.ts';

it.each([1, 2, 3, 4])('stage %i shares live readings and poses without writing to the simulation', (stage) => {
  const sim = createSim({ version: '3.0.1' });
  sim.setStage(stage);
  sim.add('SB', 'bus', { turn: 'SR' });
  const sheet = loadSite2D(),
    site = loadSite();
  const track = new Track(site.track.centreline, site.roadway.alignments.sweetwater.points);
  const flat = createLiveView(sim, sitePaths(sheet.roadway), sheet.tracks[0].crossing, sheet.roadway);
  const scene = createLiveView(sim, sitePaths(site.roadway), track.crossing, site.roadway);
  expect(callObservedTrain(sim.context, 'T9')).toBe(false);
  expect(callObservedTrain(sim.context, 'T4')).toBe(true);
  expect(sim.S.trains[0].obs).toBe('T4');
  sim.advance(10);
  const v = sim.S.veh[0];
  v.st = 1.25;
  v.w = 7.5;
  const before = structuredClone(sim.S);
  const view = flat.view(0.5);
  expect(view.vehicles[0]).toMatchObject({ id: v.id, st: 1.25, w: 7.5, path: v.path, turn: v.turn });
  expect(view).toEqual(scene.view(0.5));
  expect(sim.S).toEqual(before);
});

it('explicit observed trains leave the seeded stream alone and respect active preemption', () => {
  for (let i = 1; i <= 8; i++) {
    const sim = createSim({ version: '3.0.1' });
    const id = 'T' + i;
    const before = sim.context.rs.T;
    expect(callObservedTrain(sim.context, id)).toBe(true);
    expect(callObservedTrain(sim.context, 'T1')).toBe(false);
    expect(sim.S.trains.map((t) => t.obs)).toEqual([id]);
    expect(sim.context.rs.T).toBe(before);
  }
});
