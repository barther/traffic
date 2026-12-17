import { expect, it } from 'vitest';
import { Ground, RAIL_TOP_PAVED, RAIL_TOP, insideRing } from '../../src/site/actors/ground.ts';
import type { SiteData } from '../../src/site/data.ts';
import { templeLane } from '../../src/site/temple-lane.ts';
import { roadway, track } from '../support/site-equipment.ts';
import { isGable } from '../../src/site/scene.ts';

it('the ballast transitions over tens of metres while a paved rail remains flush', () => {
  const g = new Ground({ roadway } as SiteData, 0);
  const centre = track.nearest([0, 0]);
  let high = 0,
    low = Infinity,
    last = 0;
  for (let i = -400; i <= 400; i++) {
    const { x, y, tx, ty } = track.at(centre + i / 10);
    const z = g.railTop(x, y, tx, ty);
    high = Math.max(high, z);
    low = Math.min(low, z);
    if (g.inPavement(x, y)) expect(z).toBe(RAIL_TOP_PAVED);
    if (last) expect(Math.abs(z - last)).toBeLessThan(0.002);
    last = z;
  }
  expect(high).toBeCloseTo(RAIL_TOP, 5);
  expect(low).toBe(RAIL_TOP_PAVED);
});
it('the proposed right arrow and translated stop bar occupy the added lane', () => {
  const lane = templeLane(roadway);
  expect(insideRing(lane.ring, lane.arrow.xy[0], lane.arrow.xy[1])).toBe(true);
  const original = roadway.stopBars.find((b) => b.lane === 'temple-wb')!;
  for (const [i, [x, y]] of original.ring.entries())
    expect(Math.hypot(x - lane.bar[i][0], y - lane.bar[i][1])).toBeCloseTo(3.34, 2);
  expect(lane.line.length).toBeGreaterThan(95);
});
it('distinguishes a pitched roof from a flat one for rooftop details', () => {
  const building = {
    footprint: [],
    height: 5,
    groundZ: 300,
    eaveHeight: 4,
    ridgeHeight: 6,
    centre: [0, 0],
    rectangle: { width: 12, length: 20, bearingDegrees: 90, fillRatio: 0.96 },
  };
  expect(isGable(building)).toBe(true);
  expect(isGable({ ...building, ridgeHeight: 4.1 })).toBe(false);
});
