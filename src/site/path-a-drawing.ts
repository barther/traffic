// Plan graphics only. Stationing, setbacks and actual vehicle poses belong to the engine.
import stagger from '../../data/geometry/temple-stagger.json' with { type: 'json' };
import equipment from '../../data/geometry/path-a-equipment.json' with { type: 'json' };
import type { Simulation } from '../simulation/engine.ts';
import swing from '../../data/traffic/semi-left-turns.json' with { type: 'json' };
import { onLine, templeSwing } from '../simulation/ground.ts';
import { bay, widenedUS78 } from '../simulation/path-a.ts';
import type { XY } from './roadway.ts';
import { SECTION, BACKPLATE_MARGIN, type Placement } from './actors/placements.ts';

// Distances along the rail from the registered track / road crossing, in metres.
// The northbound lane moves east by one lane. The west edge stays in place.
export const crossingEdges = equipment.crossingEdges.value;

export type PlanSource = Pick<Simulation, 'G' | 'K' | 'TURN' | 'SWITCH' | 'behavior'>;

export function pathADrawing(sim: PlanSource) {
  const { G, K, TURN, SWITCH, behavior } = sim;
  const lines = G.ground!.lines;
  const point = (id: string, d: number, offset = 0): XY => {
    const p = onLine(lines[id], d);
    return [p.x - offset * p.uy, p.y + offset * p.ux];
  };
  const sample = (id: string, a: number, b: number, offset = 0) => {
    const n = Math.max(1, Math.ceil(b - a));
    return Array.from({ length: n + 1 }, (_, i) => point(id, a + (i * (b - a)) / n, offset));
  };
  const paving: XY[][] = [];
  const stripes: { points: XY[]; yellow: boolean; dash: boolean }[] = [];
  const bars: XY[][] = [];
  const arrows: { id: string; d: number; turn: number }[] = [];
  function lane(id: string, a: number, b: number) {
    paving.push(sample(id, a, b));
  }
  function stripe(id: string, a: number, b: number, off: number, yellow = false, dash = false) {
    stripes.push({ points: sample(id, a, b, off), yellow, dash });
  }
  function centre(id: string, a: number, b: number) {
    for (const off of [1.57, 1.82]) stripe(id, a, b, off, true);
  }
  function stop(id: string, d: number, turn: number) {
    bars.push([point(id, d, -equipment.stopBarHalf.value), point(id, d, equipment.stopBarHalf.value)]);
    arrows.push({ id, d: d - 10, turn });
  }
  lane('SB', 213, 386);
  lane('SBL', bay.open.value, 364);
  lane('NB', 296, 465);
  lane('TL', bay.templeOpen.value, 450);
  lane('TR', bay.templeOpen.value, 450);
  lane('TE', 0, 170);
  lane('TW', 0, 170);
  // The assumed apron follows the tractor's outside excursion. Keep the
  // white edge stripe on the travel lane so the extra width reads as shoulder.
  if (behavior.has('KI-88')) {
    const out = onLine(lines.TW, swing.twHold.value);
    paving.push(
      sample('TW', 0, swing.twHold.value + swing.return.value).map(([x, y], d) => {
        const w = templeSwing(d, true);
        return [x + w * out.uy, y - w * out.ux];
      }),
    );
  }
  for (const id of ['SL', 'SR', 'WR', 'EL', 'NR']) lane(id, TURN[id]!.stop - 3, TURN[id]!.end);
  stripe('SB', 213, K.tLine, -1.58);
  stripe('SB', bay.full.value, K.tLine, 1.67);
  centre('SBL', bay.open.value, K.tLine);
  centre('SBL', 326, 357);
  stripe('SB', 326, 357, 1.67, false, true);
  stripe('NB', 350, 357, -1.58);
  stripe('NB', 383, 465, -1.58);
  stripe('TR', bay.templeOpen.value, K.trStop ?? K.tStop, -1.58);
  stripe('TL', bay.templeFull.value, K.tStop, -1.67);
  centre('TL', bay.templeOpen.value, K.tStop);
  stripe('TE', 21, 170, -1.58);
  stop('SB', K.tLine, 0);
  stop('SBL', K.tLine, 1);
  stop('TL', K.tStop, 1);
  stop('TR', K.trStop ?? K.tStop, -1);
  const nl = SWITCH.NL!;
  lane('NB', nl.at, 320);
  lane('NL', nl.at, TURN.NL!.end);
  stripe('NB', nl.at, K.nbLine, -1.58);
  stripe('NB', nl.full!, K.nbLine, 1.67);
  centre('NL', nl.at, TURN.NL!.stop);
  stop('NL', TURN.NL!.stop, 1);
  stop('NB', K.nbLine, 0);
  const wide = widenedUS78(behavior);
  for (const [main, left, right, end, limit] of [
    ['EB0', 'EL', 'ER', K.xEB, wide ? 549 : 365],
    ['WB0', 'WL', 'WR', K.xWB, wide ? 649 : 430],
  ] as const) {
    const pocket = SWITCH[left]!,
      outside = SWITCH[right]!;
    const start = wide ? (main === 'EB0' ? 80 : 170) : Math.min(pocket.at, outside.at);
    lane(main, start, limit);
    lane(left, pocket.at, TURN[left]!.end);
    lane(right, outside.at, TURN[right]!.end);
    if (start < pocket.at) centre(main, start, pocket.at);
    centre(left, pocket.at, TURN[left]!.stop);
    stripe(main, pocket.full!, end, 1.65);
    stripe(main, outside.full!, end, -1.65);
    stripe(main, start, outside.at, -1.62);
    stripe(right, outside.at, TURN[right]!.stop, -1.62);
    stripe(main, main === 'EB0' ? 345 : 409, limit, -1.62);
    stop(main, end, 0);
    stop(left, TURN[left]!.stop, 1);
    stop(right, TURN[right]!.stop, -1);
  }
  function paint(c: CanvasRenderingContext2D, sheet = false) {
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    const white = sheet ? '#f4f2ed' : '#e6e3d8';
    const line = (points: XY[], color: string, width: number) => {
      c.beginPath();
      for (const [x, y] of points) c.lineTo(x, y);
      c.lineWidth = width;
      c.strokeStyle = color;
      c.stroke();
    };
    c.setLineDash([]);
    for (const path of paving) line(path, sheet ? '#3b3e41' : '#69696a', equipment.pavingWidth.value);
    c.lineCap = 'butt';
    for (const s of stripes) {
      c.setLineDash(s.dash ? [1.3, 1.3] : []);
      line(s.points, s.yellow ? '#deb638' : white, sheet ? 0.19 : 0.13);
    }
    c.setLineDash([]);
    for (const path of bars) line(path, white, equipment.stopBarDepth.value);
    for (const { id, d, turn } of arrows) {
      const p = onLine(lines[id], d);
      c.save();
      c.translate(p.x, p.y);
      c.rotate(Math.atan2(p.uy, p.ux));
      if (turn) {
        line(
          [
            [-2, 0],
            [0.5, 0],
            [0.95, turn * 0.45],
            [0.95, turn * 0.84],
          ],
          white,
          0.27,
        );
        c.translate(0.95, turn * 1.18);
        c.rotate((turn * Math.PI) / 2);
      } else {
        line(
          [
            [-2, 0],
            [1, 0],
          ],
          white,
          0.28,
        );
        c.translate(2, 0);
      }
      c.fillStyle = white;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(-1, 0.53);
      c.lineTo(-0.78, 0);
      c.lineTo(-1, -0.53);
      c.fill();
      c.restore();
    }
    c.restore();
  }
  return { paint, point, paving, bars };
}

export type PathADrawing = ReturnType<typeof pathADrawing>;

// Indices match the equipment inventory used by the swept-path audit.
export function pathAEquipment(
  placements: Placement[],
  height: (x: number, y: number) => number = () => 0,
  refined = false,
): Placement[] {
  const arms = refined ? staggeredArms : mastArms;
  const moves: Record<string, number[]> = {
    'crossing-gate-mast-2': bay.proposedXY[1].value,
    'railroad-signal-cabinet-3': bay.proposedXY[2].value,
    'utility-pole-11': bay.proposedXY[10].value,
  };
  return placements
    .map((p): Placement => {
      const move = moves[p.id];
      if (p.type === 'gate' && p.id === 'crossing-gate-mast-1')
        return { ...p, armLength: equipment.southboundGate.value };
      if (move && (p.type === 'gate' || p.type === 'cabinet' || p.type === 'pole')) {
        const xy: XY = [move[0], move[1]];
        return {
          ...p,
          xy,
          basis: 'assumed',
          rule: 'Path A proposed relocation',
          ...(p.type === 'gate' ? { armLength: equipment.northboundGate.value } : {}),
        };
      }
      if (p.condition !== 'proposed') return p;
      // Conceptual cantilevers across the two approaches. The second
      // southbound head shows the engine's protected SBL (TSL) face.
      if (p.type === 'signal-head') {
        const left = p.id === 'head-sww-n-sb-2-SB';
        const arm = p.face === 'TL' || p.face === 'TR' ? 'temple' : 'sweetwater';
        const second = refined && p.face === 'XN';
        const face = second ? 'SB2' : left ? 'SBL' : p.face;
        const offsets: Record<string, { value: number }> = refined ? stagger.headAt : equipment.headAt;
        if (!(face in offsets)) throw new Error('Missing Path A mounting position for ' + face);
        const u = offsets[face].value;
        const [from, to] = arms[arm];
        const xy: XY = [from[0] + u * (to[0] - from[0]), from[1] + u * (to[1] - from[1])];
        const zWire = height(from[0], from[1]) + equipment.armHeight.value;
        return {
          ...p,
          xy,
          span: arm,
          u,
          zWire,
          z: zWire - equipment.drop.value,
          zTether: zWire - equipment.drop.value - 1.5 * SECTION,
          clearance: zWire - equipment.drop.value - 1.5 * SECTION - BACKPLATE_MARGIN - height(xy[0], xy[1]),
          basis: 'assumed',
          rule: 'Path A conceptual mast arm',
          ...(refined
            ? { heading: Math.atan2(to[1] - from[1], to[0] - from[0]) + ((arm === 'temple' ? -1 : 1) * Math.PI) / 2 }
            : {}),
          ...(second ? { face: 'SB', id: 'head-sww-n-sb-repeat-SB', lane: 'SB', group: 'sweetwater-sb' } : {}),
          ...(left ? { kind: 'protected-left', face: 'SBL', lane: 'SBL', id: 'head-sww-n-sbl-TSL' } : {}),
        };
      }
      return p;
    })
    .filter((p) => p.condition !== 'proposed' || p.type === 'signal-head');
}
export const mastArms: Record<string, [XY, XY]> = {
  sweetwater: [equipment.sweetwaterFoot.value, equipment.sweetwaterTip.value],
  temple: [equipment.templeFoot.value, equipment.templeTip.value],
};
export const staggeredArms: typeof mastArms = {
  sweetwater: [stagger.sweetwaterFoot.value, stagger.sweetwaterTip.value],
  temple: [stagger.templeFoot.value, stagger.templeTip.value],
};
