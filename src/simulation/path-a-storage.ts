import { bay } from './path-a.ts';
import design from '../../data/geometry/path-a-storage.json' with { type: 'json' };
import { onLine, bayLine, type GroundLine } from './ground.ts';
import type { Sim, SimGeometry } from './types.ts';

function departure(line: GroundLine, key: 'EB0' | 'WB0'): GroundLine {
  const {
    start: { value: start },
    rise: { value: rise },
    end: { value: end },
  } = design[key];
  const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
  const d = line.d.filter((t) => t < start);
  for (let t = start; t < end; t += 0.5) d.push(t);
  d.push(end, ...line.d.filter((t) => t > end));
  const x: number[] = [],
    y: number[] = [];
  for (const t of d) {
    const p = onLine(line, t);
    // Average the local heading over a chord to avoid jumps at polyline vertices.
    const a = onLine(line, t - 5),
      b = onLine(line, t + 5);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const w =
      (design.offset.value * ease((t - start) / rise) * ease((end - t) / design.return.value)) / Math.hypot(dx, dy);
    x.push(p.x + w * dy);
    y.push(p.y - w * dx);
  }
  return { d, x, y };
}

export function storageLayout(sim: Sim, proposed: SimGeometry) {
  const ground = proposed.ground!;
  const lines = { ...ground.lines };
  const original = { WL: sim.SWITCH.WL!, EL: sim.SWITCH.EL!, WR: sim.SWITCH.WR! };
  const extended = { ...original };
  for (const key of ['WL', 'EL', 'WR'] as const) {
    const sw = original[key];
    const stop = sim.TURN[key]!.stop - (key === 'WL' ? bay.westLeftSetback.value : 0);
    const at = stop - design[key].value;
    lines[key] = bayLine(ground.lines[sw.from], ground.lines[key], sw.at, sw.full!, stop, at);
    extended[key] = { ...sw, at, full: at + (sw.full! - sw.at) };
  }
  for (const k of ['EB0', 'WB0'] as const) lines[k] = departure(ground.lines[k], k);
  const widened = {
    ...proposed,
    ground: { ...ground, lines, data: ground.data + '+' + design.id + '@' + design.version },
  };
  return () => {
    const active = sim.S.stage === 4;
    if (active) sim.G = widened;
    for (const k of ['WL', 'EL', 'WR'] as const) sim.SWITCH[k] = { ...(active ? extended : original)[k] };
  };
}
