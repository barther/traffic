// Model diagnostic only. Positive clearance is a gap to the pole point, negative is penetration.
// node scripts/site/temple-clearance.ts
import { PAGE_SIMULATION_VERSION } from '../../src/simulation/version.ts';
import equipment from '../../data/site/equipment.json' with { type: 'json' };
import { createSim } from '../../src/simulation/engine.ts';
import { bodiesAt, type Box } from '../../src/simulation/ground.ts';
import { registrationOf } from '../../src/site/data.ts';

const pole = equipment.items.find((i) => i.type === 'utility-pole' && i.xy[0] === -5.7 && i.xy[1] === 30.7);
if (!pole) throw new Error('Review Temple corner pole selection against the equipment inventory');
const { dx, dy } = registrationOf(equipment.digitizedOn);
import design from '../../data/geometry/path-a.json' with { type: 'json' };
const version = process.argv.includes('--combined')
  ? PAGE_SIMULATION_VERSION
  : process.argv.includes('--path-a')
    ? '3.1.0'
    : '3.0.1';

function clearance(b: Box, px: number, py: number): number {
  const x = px - b.x;
  const y = py - b.y;
  const along = Math.abs(x * b.ux + y * b.uy) - b.length / 2;
  const across = Math.abs(-x * b.uy + y * b.ux) - b.width / 2;
  return Math.max(along, across) > 0 ? Math.hypot(Math.max(along, 0), Math.max(across, 0)) : Math.max(along, across);
}

const trace = process.argv.includes('--trace');
for (const stage of [1, 4])
  for (const type of ['car', 'moto', 'su', 'bus', 'semi'] as const) {
    const sim = createSim({ version });
    const [px, py] =
      sim.behavior.has('KI-84') && stage === 4 ? design.proposedXY['10'].value : [pole.xy[0] + dx, pole.xy[1] + dy];
    sim.setStage(stage);
    sim.S.flags.external = true;
    const v = sim.add('TR', type)!;
    if (trace && type !== 'semi') continue;
    const footprints: number[][][] = [];
    const gaps: number[] = [];
    let samplesInside = 0;
    while (sim.S.t < 240 && sim.S.veh.includes(v)) {
      sim.step();
      const bodies = bodiesAt(sim.context, v, v.x);
      if (trace && bodies.some((b) => Math.hypot(b.x - px, b.y - py) < 23)) {
        footprints.push(bodies.map((b) => [b.x, b.y, Math.atan2(b.uy, b.ux), b.length, b.width]));
      }
      const gapsNow = bodies.map((b) => clearance(b, px, py));
      if (gapsNow.some((g) => g < 0)) samplesInside++;
      gapsNow.forEach((g, i) => {
        gaps[i] = Math.min(gaps[i] ?? Infinity, g);
      });
    }
    if (v.path !== 'NB' || sim.S.veh.includes(v)) throw new Error('Temple right did not finish');
    if (trace) console.log(JSON.stringify({ stage, px, py, footprints, gaps }));
    else console.log({ stage, type, pole: [px, py], bodyClearanceM: gaps, samplesInside });
  }
