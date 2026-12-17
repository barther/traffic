import site from '../../data/geometry/site-geometry.json' with { type: 'json' };
import { sitePaths } from './path-data.ts';
import { pose, shiftedPath } from './paths.ts';
import type { PavementSymbol, Roadway, XY } from './roadway.ts';

export type TempleLane = ReturnType<typeof templeLane>;

// The stage-four taper follows the same stationing and lateral shift as live traffic.
export function templeLane(r: Roadway) {
  const base = sitePaths(r).TR;
  const { templeRightOpen, templeRightFull, templeRightShift } = site.proposed;
  const from = templeRightOpen.value,
    full = templeRightFull.value;
  const [dx, dy] = templeRightShift.value;
  const tr = shiftedPath(base, 'TR', from, full, [dx, dy]);
  const stop = tr.stops.find((s) => s.lane === 'temple-wb')!.at;
  const line: XY[] = [],
    inside: XY[] = [],
    outside: XY[] = [];
  for (let d = from; ; d = Math.min(d + 1, stop)) {
    const a = pose(base, d),
      b = pose(tr, d);
    inside.push([a.x + dx * 0.4, a.y + dy * 0.4]);
    outside.push([b.x + dx * 0.55, b.y + dy * 0.55]);
    line.push([a.x + dx * 0.5, a.y + dy * 0.5]);
    if (d === stop) break;
  }
  const bar = r.stopBars.find((b) => b.lane === 'temple-wb')!.ring.map(([x, y]): XY => [x + dx, y + dy]);
  const at = pose(tr, stop - 9);
  const arrow: PavementSymbol = { type: 'arrow-right', xy: [at.x, at.y], headingDegrees: at.heading };
  // Carry the new surface past the bar into the paved mouth of the junction.
  for (let d = 1; d <= 5; d++) {
    const a = pose(base, stop + d),
      b = pose(tr, stop + d);
    inside.push([a.x, a.y]);
    outside.push([b.x + dx * 0.55, b.y + dy * 0.55]);
  }
  return { ring: [...inside, ...outside.reverse()], bar, arrow, line, shift: [dx, dy] as XY };
}
