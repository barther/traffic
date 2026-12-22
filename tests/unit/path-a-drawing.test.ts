import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { bay } from '../../src/simulation/path-a.ts';
import { loadSite2D } from '../../src/site/data2d.ts';
import { mastArms, pathADrawing, pathAEquipment, crossingEdges } from '../../src/site/path-a-drawing.ts';

describe('Path A render geometry', () => {
  const site = loadSite2D();
  it.each(['3.1.0', '3.1.1', '3.1.2', '3.1.3', '3.1.4', '3.1.5', '3.1.6', '3.1.7', '3.1.8', '3.1.9'] as const)(
    'follows the active stations in %s',
    (version) => {
      const sim = createSim({ version });
      sim.setStage(4);
      const drawing = pathADrawing(sim);
      expect(drawing.paving.flat(2).every(Number.isFinite)).toBe(true);
      expect(drawing.bars).toHaveLength(12);
      for (const [lane, station] of [
        ['SB', sim.K.tLine],
        ['SBL', sim.K.tLine],
        ['TR', sim.K.trStop ?? sim.K.tStop],
        ['WL', sim.TURN.WL!.stop],
        ['WB0', sim.K.xWB],
      ] as const) {
        expect(drawing.bars).toContainEqual([drawing.point(lane, station, -1.67), drawing.point(lane, station, 1.67)]);
      }
      for (const lane of ['EL', 'WL', 'WR'])
        expect(
          drawing.paving.some((path) => path[0].every((v, i) => v === drawing.point(lane, sim.SWITCH[lane]!.at)[i])),
        ).toBe(true);
      const t = site.tracks[0],
        m = t.at(t.crossing);
      for (const lane of ['SB', 'SBL', 'NB'] as const) {
        const [a, b] = bay.rails[lane].value;
        const [x, y] = drawing.point(lane, (a + b) / 2);
        const along = (x - m.x) * m.tx + (y - m.y) * m.ty;
        expect(along - 1.65).toBeGreaterThan(crossingEdges[0]);
        expect(along + 1.65).toBeLessThan(crossingEdges[1]);
      }
      sim.setStage(1);
      sim.setStage(4);
      expect(pathADrawing(sim).bars).toEqual(drawing.bars);
    },
  );
  it('uses the design relocations and supports all five heads without moving existing hardware', () => {
    const before = structuredClone(site.placements);
    const moved = pathAEquipment(site.placements, () => 319);
    for (const [id, index] of [
      ['crossing-gate-mast-2', 1],
      ['utility-pole-11', 10],
      ['railroad-signal-cabinet-3', 2],
    ] as const)
      expect(moved.find((p) => p.id === id)).toMatchObject({ xy: bay.proposedXY[index].value, basis: 'assumed' });
    const heads = moved.filter((p) => p.condition === 'proposed');
    expect(heads).toHaveLength(5);
    expect(heads).toContainEqual(expect.objectContaining({ face: 'SBL', kind: 'protected-left' }));
    for (const head of heads) {
      if (head.type !== 'signal-head') throw Error('Unexpected span hardware');
      const [a, b] = mastArms[head.span];
      expect(head.xy).toEqual(a.map((x, i) => x + head.u * (b[i] - x)));
      expect(head.zWire).toBeCloseTo(326.6);
    }
    expect(site.placements).toEqual(before);
  });
});
