import { drawnPoints, templateOf } from '../support/model-templates.ts';
import { REST } from '../../src/site/actors/template.ts';
import { expect, it } from 'vitest';
import { TRAIN_OBSERVATIONS, FT, buildConsist, EQUIPMENT } from '../../src/simulation/train-observations.ts';
import { visualConsist } from '../../src/site/consist.ts';
import { bodiesWithin, trainOffsets } from '../../src/site/actors/fleet.ts';

for (const o of TRAIN_OBSERVATIONS) {
  it(o.id + ' keeps observed footage and car count through blocking and remote placement', () => {
    const base = buildConsist(o);
    for (let i = 0; i < 12; i++) {
      const id = o.id + '@' + i;
      const units = visualConsist(o, id);
      const cars = units.filter((u) => u.type !== 'locomotive');
      expect(units).toEqual(visualConsist(o, id));
      expect(cars.length).toBe(o.cars);
      expect(units.length - cars.length).toBe(base.locomotives);
      expect(units.slice(0, 2).every((u) => u.type === 'locomotive')).toBe(true);
      const offsets = trainOffsets(units);
      expect(offsets[units.length]).toBeCloseTo(o.lengthFt * FT, 7);
      const bodies = bodiesWithin(units, offsets, 0, base.length);
      expect(bodies.reduce((n, b) => n + b.length, 0)).toBeCloseTo(base.length, 7);
      expect(bodies.every((b) => b.length < 29 && b.length > 13)).toBe(true);
      expect(cars.some((c, j) => cars[j - 1]?.type === c.type)).toBe(true);
      expect(cars.every((c) => c.type.startsWith('well-'))).toBe(base.meanCarLength > EQUIPMENT.autorack);
      if (base.locomotives === 3) {
        const at = offsets[units.findIndex((u, j) => j > 1 && u.type === 'locomotive')] / base.length;
        expect(at).toBeGreaterThanOrEqual(0.5);
        expect(at).toBeLessThan(0.75);
      }
    }
  });
}

for (const n of [3, 5]) {
  it('draws ' + (n + 1) + ' trucks under ' + n + ' articulated wells, one at each internal joint', async () => {
    const built = await templateOf('rail-well-car', 'lod2');
    const pitch = EQUIPMENT['well-' + n] / n;
    const axles: number[] = [];
    for (let j = 0; j < n; j++) {
      const points = drawnPoints(built, {
        ...REST,
        stretch: pitch / built.template.size.length,
        sharedFront: j > 0,
        sharedRear: j < n - 1,
      });
      for (const node of new Set(points.filter((p) => p.kind === 'spin').map((p) => p.node))) {
        const zs = points.filter((p) => p.node === node).map((p) => p.z);
        axles.push((Math.min(...zs) + Math.max(...zs)) / 2 - j * pitch);
      }
    }
    expect(axles.length).toBe(2 * (n + 1));
    for (let i = 1; i < n; i++) {
      const joint = -(i - 0.5) * pitch;
      const pair = axles.filter((z) => Math.abs(z - joint) < 1.3);
      expect(pair).toHaveLength(2);
      expect((pair[0] + pair[1]) / 2).toBeCloseTo(joint, 4);
    }
  });
}
