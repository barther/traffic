import { it, expect } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { lineOf } from '../../src/simulation/routing.ts';
import { limitFor } from '../../src/simulation/behavior.ts';
import { readCalls } from '../../src/simulation/detection.ts';
import { bodiesAt, touching } from '../../src/simulation/ground.ts';
import { loadSite2D } from '../../src/site/data2d.ts';
import { pathAEquipment, staggeredArms } from '../../src/site/path-a-drawing.ts';
import { sweptObjects, sweptPathAudit } from '../../scripts/site/swept-path-audit.ts';

it('KI-88 controls the two Temple lanes at separate bars and restores both on stage change', () => {
  const sim = createSim({ version: '3.1.3' });
  const { K, context } = sim,
    original = K.tStop;
  const reference = createSim({ version: '3.1.1' });
  reference.setStage(4);
  sim.setStage(4);
  expect(K.tStop).toBeCloseTo(original - 11);
  expect(K.trStop).toBeCloseTo(original - 6);
  expect(sim.SWITCH.WL).toEqual(reference.SWITCH.WL);
  expect(sim.G.ground!.lines.EB0).toEqual(reference.G.ground!.lines.EB0);
  const v = sim.add('TL', 'car', { turn: 'R' })!;
  v.path = 'TR';
  v.x = K.trStop! - 0.1;
  v.v = 0;
  sim.S.heads.TR.s = 'R';
  expect(lineOf(context, v)).toBe(K.trStop);
  expect(limitFor(context, v)).toBe(K.trStop);
  expect(readCalls(context).e).toBe(true);
  sim.setStage(1);
  expect(K.trStop).toBeUndefined();
  expect(K.tStop).toBe(original);
});
it('KI-88 clears queued cars, mast bases and a standing articulated Temple left', () => {
  expect(sweptObjects(4, '3.1.3')).toEqual([]);
  expect(sweptPathAudit(4, '3.1.3').filter((x) => x.clearance === 0 || x.movement === 'TW')).toEqual([]);
  const sim = createSim({ version: '3.1.3' });
  sim.setStage(4);
  const truck = sim.add('TL', 'semi')!,
    v = sim.add('SB', 'semi', { turn: 'TW' })!;
  const queue = bodiesAt(sim.context, truck, sim.K.tStop);
  const start = sim.SWITCH.TW!.at;
  for (let d = start - 3; d <= start + 75; d += 0.1) {
    const boxes = bodiesAt(sim.context, v, d);
    if (boxes.some((a) => queue.some((b) => touching(a, b, 0.6)))) throw Error('Trailer clearance at ' + d);
  }
});
it('KI-88 repeats southbound through and leaves northbound control at US 78', () => {
  const moved = pathAEquipment(loadSite2D().placements, undefined, true);
  const heads = moved.filter((p) => p.type === 'signal-head');
  expect(heads.filter((h) => h.face === 'XN')).toHaveLength(1);
  const proposed = heads.filter((h) => h.condition === 'proposed');
  expect(proposed.map((h) => h.face).sort()).toEqual(['SB', 'SB', 'SBL', 'TL', 'TR']);
  for (const h of proposed) {
    const [a, b] = staggeredArms[h.span];
    expect(h.xy).toEqual(a.map((v, i) => v + h.u * (b[i] - v)));
    expect(Math.sin(h.heading)).toBeLessThan(0);
    if (h.span === 'temple') expect(h.xy[0]).toBeLessThan(-10);
  }
});
