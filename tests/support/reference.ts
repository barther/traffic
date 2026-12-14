// Fixtures for the reference-geometry tests. Every dataset here is synthetic: the model drawn as a reference dataset
// (scripts/geometry/synthetic-reference-geometry.ts) and copies of it changed in a known way. No geometry of the real
// intersection is in the repository's tests.
import {
  insideTerrain,
  pointAt,
  polylineLength,
  type ReferenceGeometry,
  type ReferenceTerrain,
  type XY,
} from '../../src/geometry/reference-geometry.ts';
import { buildSynthetic } from '../../scripts/geometry/synthetic-reference-geometry.ts';

/** A fresh, independent copy of the synthetic dataset. */
export function synthetic(): ReferenceGeometry {
  return JSON.parse(JSON.stringify(buildSynthetic())) as ReferenceGeometry;
}

/** A copy of the dataset with the stop bar of a role moved by (dx, dy) local metres. */
export function moveStopBar(g: ReferenceGeometry, role: string, dx: number, dy: number): ReferenceGeometry {
  const out = JSON.parse(JSON.stringify(g)) as ReferenceGeometry;
  const bar = out.layers.stopBars.features.find((b) => b.role === role);
  if (!bar) throw new Error(`fixture has no stop bar ${role}`);
  bar.ring = bar.ring.map((p) => [p[0] + dx, p[1] + dy]);
  return out;
}

/** Height of the synthetic ground, metres: a ridge 4 m wide along the X axis (the track), 1.5 m high, on a plane. */
export function syntheticHeight(p: XY): number {
  return 0.25 + 0.002 * p[0] + 1.5 * Math.exp(-((p[1] - SYNTHETIC_RIDGE_Y) ** 2) / 8);
}

/** Where the synthetic ridge lies in local Y: 2 m south of the rails, a known disagreement for the tests to find. */
export const SYNTHETIC_RIDGE_Y = -2;

/**
 * A copy of the dataset with synthetic terrain: a square of the given half-width about the origin, heights from
 * syntheticHeight() at every metre along every path, null outside the square.
 */
export function withTerrain(g: ReferenceGeometry, half = 40): ReferenceGeometry {
  const out = JSON.parse(JSON.stringify(g)) as ReferenceGeometry;
  const coverage = { xMin: -half, xMax: half, yMin: -half, yMax: half };
  const pathHeights: Record<string, (number | null)[]> = {};
  for (const p of out.layers.paths.features) {
    const n = Math.floor(polylineLength(p.xy));
    pathHeights[p.name] = Array.from({ length: n + 1 }, (_, k) => {
      const q = pointAt(p.xy, k).xy;
      return insideTerrain(q, { coverage }) ? Math.round(syntheticHeight(q) * 1e4) / 1e4 : null;
    });
  }
  const terrain: ReferenceTerrain = {
    provenance: {
      sources: ['legacy-model'],
      basis: 'assumed',
      condition: 'model',
      confidence: 'n/a',
      unit: 'm',
      method: 'A made-up surface for the tests: a ridge on a plane.',
      reuse: 'Synthetic; no outside source.',
    },
    coverage,
    pathHeightStep: 1,
    pathHeights,
    trackBed: {
      rule: 'Synthetic sections across the synthetic ridge. Each sample is [dataset X, centre minus the centreline of the rails in dataset Y, width], metres.',
      samples: [-30, -20, 20, 30].map((x) => [x, SYNTHETIC_RIDGE_Y, 4]),
    },
  };
  out.terrain = terrain;
  return out;
}
