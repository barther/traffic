/**
 * Swept-path audit of the geographic simulation: for every movement through a junction and every vehicle type, lays
 * the vehicle's body along its line (src/simulation/bodies.ts, the same bodies the scene draws and the footprint
 * detector tests) and reports where it would meet a car standing at the stop line of another movement.
 *
 *   node scripts/site/swept-path-audit.ts [--stage 1|4]
 *
 * Reports static conflicts on the selected version's paths. The original 3.0.1
 * audit uses the same line for every vehicle. KI-81 gives articulated left turns
 * a wider line. All paths and body dimensions are model assumptions.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { registrationOf } from '../../src/site/data.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { bodiesAt, touching, type Box } from '../../src/simulation/ground.ts';
import type { Vehicle, VehicleTypeName } from '../../src/simulation/types.ts';

export interface SweptConflict {
  /** The movement, the type of the vehicle making it, and the stop line where the standing car is. */
  movement: string;
  type: VehicleTypeName;
  standing: string;
  /**
   * The smallest side clearance, of those tried, at which the two bodies meet: 0 means they touch. null: they do not
   * meet at any clearance tried.
   */
  clearance: number;
}

/** A body laid on its line passes over a located object of the site (data/site/equipment.json). */
export interface SweptObject {
  movement: string;
  type: VehicleTypeName;
  /** What the object is and where (site metres). */
  object: string;
  xy: [number, number];
  /** How far inside the body's outline the object's position comes, at most, metres. */
  inside: number;
}

interface Item {
  type: string;
  xy: [number, number];
}

/** The located objects of the site that stand on the ground (signal heads hang over the road and are left out). */
import stagger from '../../data/geometry/temple-stagger.json' with { type: 'json' };
import { widenedUS78 } from '../../src/simulation/path-a.ts';
import storage from '../../data/geometry/path-a-storage.json' with { type: 'json' };
import design from '../../data/geometry/path-a.json' with { type: 'json' };
function objects(proposed = false): Item[] {
  const file = fileURLToPath(new URL('../../data/site/equipment.json', import.meta.url));
  const data = JSON.parse(readFileSync(file, 'utf8')) as { digitizedOn: string; items: Item[] };
  const { dx, dy } = registrationOf(data.digitizedOn);
  return data.items
    .map((i, index): Item => {
      const xy = proposed ? (design.proposedXY as Record<string, { value: number[] }>)[index]?.value : undefined;
      return { ...i, xy: xy ? [xy[0], xy[1]] : [i.xy[0] + dx, i.xy[1] + dy] };
    })
    .filter((i) => i.type !== 'traffic-signal-heads');
}

/** How far inside a rectangle a point is (the distance to its nearest side); 0 when it is outside. */
function insideOf(b: Box, x: number, y: number): number {
  const dx = x - b.x;
  const dy = y - b.y;
  const along = Math.abs(dx * b.ux + dy * b.uy);
  const across = Math.abs(-dx * b.uy + dy * b.ux);
  return Math.max(0, Math.min(b.length / 2 - along, b.width / 2 - across));
}

export const CLEARANCES = [0, 0.05, 0.1, 0.2, 0.3, 0.6] as const;
const TYPES: VehicleTypeName[] = ['car', 'moto', 'su', 'bus', 'semi'];

/** A vehicle that exists only to be laid on the ground: it is never added to the simulation. */
function ghost(sim: Simulation, path: string, type: VehicleTypeName, x: number, turn = ''): Vehicle {
  const T = sim.TYPES[type];
  return { id: 0, path, type, T, len: T.len, x, v: 0, turn } as Vehicle;
}

/** Every movement through a junction: its name, the path and turn it starts on, and where its front enters and leaves. */
function movements(sim: Simulation): [string, string, string, number, number][] {
  const K = sim.K;
  const T = sim.TURN;
  const st4 = sim.S.stage === 4;
  const wide = st4 && sim.behavior.has('KI-84') && widenedUS78(sim.behavior);
  return [
    ['SB', 'SB', '', st4 ? K.tLine : K.xLine, K.boxS],
    ['NB', 'NB', '', K.nbLine, st4 ? K.nbClear : K.nbTrkB],
    ['EB0', 'EB0', '', K.xEB, wide ? storage.EB0.end.value : sim.G.ebBoxEnd],
    ['WB0', 'WB0', '', K.xWB, wide ? storage.WB0.end.value : sim.G.wbBoxEnd],
    ...['EL', 'WL', 'ER', 'WR', 'NL'].map((k): [string, string, string, number, number] => [
      k,
      k,
      '',
      wide && ['WL', 'EL', 'WR'].includes(k) ? sim.SWITCH[k]!.at : T[k]!.stop,
      T[k]!.end,
    ]),
    ['NR', 'NB', 'NR', K.nbLine, T.NR!.end],
    ['SR', 'SB', 'SR', K.xLine, T.SR!.end],
    ['SL', 'SB', 'SL', K.xLine, T.SL!.end],
    ['TL', 'TL', st4 ? '' : 'L', K.tStop, K.tlEnd],
    ['TR', st4 ? 'TR' : 'TL', st4 ? '' : 'R', K.trStop ?? K.tStop, K.trEnd],
    ['TE', 'NB', 'TE', sim.SWITCH.TE!.at - 2, sim.SWITCH.TE!.at + (sim.G.teJunctionEnd ?? 14)],
    // With the Path A setback a trailer can still cut across the
    // opposing queue beyond the original junction limit.
    [
      'TW',
      'SB',
      'TW',
      sim.SWITCH.TW!.at - 2,
      sim.SWITCH.TW!.at +
        (sim.S.heads.TSL ? K.tlEnd - K.tStop + (sim.G.twJunctionEnd ?? 18) : (sim.G.twJunctionEnd ?? 18)),
    ],
  ];
}

/** A car standing at every stop line, named by its path and line. */
function standing(sim: Simulation): [string, Vehicle][] {
  const K = sim.K;
  const T = sim.TURN;
  const car = (path: string, x: number, turn = ''): Vehicle => ghost(sim, path, 'car', x, turn);
  return [
    ['SB at US 78', car('SB', K.xLine)],
    ['SB before the track', car('SB', K.rrLine)],
    ['SB north of Temple', car('SB', K.tLine)],
    ['SB waiting to turn into Temple', car('SB', sim.G.twWaitPoint, 'TW')],
    ['NB at US 78', car('NB', K.nbLine)],
    ['NB before the track', car('NB', K.nbRR)],
    ['EB0', car('EB0', K.xEB)],
    ['WB0', car('WB0', K.xWB)],
    ...['EL', 'WL', 'ER', 'WR', 'NL'].map((k): [string, Vehicle] => [k, car(k, T[k]!.stop)]),
    ['Temple Street', car('TL', K.tStop)],
    ...(sim.S.heads.TSL
      ? ([
          ['Centre lane', car('SB', K.tLine, 'SL')],
          ['Right lane', car('TR', K.trStop ?? K.tStop)],
        ] as [string, Vehicle][])
      : []),
  ];
}

/** Movements that share a lane with a standing place, before or after the junction: following, not a conflict. */
const SAME_LANE: [string, string][] = [
  ['SL', 'Centre lane'],
  ['TW', 'Centre lane'],
  ['TR', 'Right lane'],
  ['SB', 'SB'],
  ['SR', 'SB'],
  ['SL', 'SB'],
  ['TW', 'SB'],
  ['TL', 'SB at US 78'],
  ['TL', 'SB before the track'],
  ['ER', 'SB before'],
  ['WL', 'SB before'],
  ['NB', 'NB'],
  ['NR', 'NB'],
  ['TE', 'NB'],
  ['EL', 'NB before'],
  ['WR', 'NB before'],
  ['TL', 'Temple'],
  ['TR', 'Temple'],
];

/** Where a vehicle's body, laid on the line of its movement, passes over a located object of the site. */
export function sweptObjects(stage: number, version: Simulation['version'] = '3.0.1'): SweptObject[] {
  const sim = createSim({ version });
  sim.setStage(stage);
  const out: SweptObject[] = [];
  const items = objects(stage === 4 && sim.behavior.has('KI-84'));
  if (sim.K.trStop !== undefined)
    for (const foot of [stagger.sweetwaterFoot, stagger.templeFoot])
      items.push({ type: 'mast', xy: [foot.value[0], foot.value[1]] });
  for (const type of TYPES)
    for (const [name, path, turn, from, to] of movements(sim)) {
      const v = ghost(sim, path, type, from, turn);
      const worst = new Map<Item, number>();
      for (let s = from - 10; s <= to + v.len; s += 0.25)
        for (const b of bodiesAt(sim.context, v, s))
          for (const item of items) {
            const d = insideOf(b, item.xy[0], item.xy[1]);
            if (d > (worst.get(item) ?? 0)) worst.set(item, d);
          }
      for (const [item, inside] of worst)
        out.push({ movement: name, type, object: item.type, xy: item.xy, inside: Math.round(inside * 100) / 100 });
    }
  return out;
}

export function sweptPathAudit(stage: number, version: Simulation['version'] = '3.0.1'): SweptConflict[] {
  const sim = createSim({ version });
  sim.setStage(stage);
  const c = sim.context;
  const out: SweptConflict[] = [];
  const stands = standing(sim).map(([name, v]) => ({ name, boxes: bodiesAt(c, v, v.x) }));
  for (const type of TYPES)
    for (const [name, path, turn, from, to] of movements(sim)) {
      const v = ghost(sim, path, type, from, turn);
      // The body at every quarter metre from the stop line until the rear has left the junction.
      const laid: Box[][] = [];
      for (let s = from; s <= to + v.len; s += 0.25) laid.push(bodiesAt(c, v, s));
      for (const st of stands) {
        if (st.name === name || SAME_LANE.some(([m, lane]) => m === name && st.name.startsWith(lane))) continue;
        const at = CLEARANCES.find((extra) =>
          laid.some((boxes) => boxes.some((p) => st.boxes.some((q) => touching(p, q, extra)))),
        );
        if (at !== undefined) out.push({ movement: name, type, standing: st.name, clearance: at });
      }
    }
  return out;
}

export function report(stage: number, version: Simulation['version'] = '3.0.1'): string {
  const found = sweptPathAudit(stage, version);
  const lines = [
    `Swept-path audit (geometry of the model, not of the real intersection): stage ${stage}.`,
    `Each line: a movement by a vehicle type, a car standing at another stop line, and the smallest side clearance`,
    `tried (${CLEARANCES.join(', ')} m) at which the two bodies meet. "touches" is clearance 0.`,
    '',
  ];
  for (const type of TYPES) {
    const mine = found.filter((f) => f.type === type);
    lines.push(`${type}: ${mine.length ? '' : 'no movement meets a standing car within 0.6 m'}`);
    for (const f of mine)
      lines.push(
        `  ${f.movement.padEnd(4)} against ${f.standing.padEnd(32)} ${f.clearance === 0 ? 'touches' : `within ${f.clearance} m`}`,
      );
  }
  const over = sweptObjects(stage, version);
  lines.push('', 'Bodies that pass over the position of a located object of the site (data/site/equipment.json):');
  if (!over.length) lines.push('  none');
  for (const o of over)
    lines.push(
      `  ${o.type.padEnd(5)} ${o.movement.padEnd(4)} over ${o.object} at (${o.xy.join(', ')}), ${o.inside.toFixed(2)} m inside its outline`,
    );
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf('--stage');
  const version = process.argv.includes('--combined')
    ? '3.1.5'
    : process.argv.includes('--stagger')
      ? '3.1.3'
      : process.argv.includes('--storage')
        ? '3.1.2'
        : process.argv.includes('--revised')
          ? '3.1.1'
          : process.argv.includes('--path-a')
            ? '3.1.0'
            : '3.0.1';
  console.log(report(i >= 0 ? Number(process.argv[i + 1]) : 1, version));
}
