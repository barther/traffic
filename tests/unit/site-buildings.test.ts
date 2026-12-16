// The site's building masses (buildingLayer, src/site/scene.ts): every wall is drawn once. A gable building's walls
// come from the two halves of its footprint either side of the ridge, so that the gable ends rise to it; the
// footprint's own walls are not drawn as well (they were, coplanar with the others: twice the triangles, and the two
// fighting for the same pixels).
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import buildings from '../../data/site/buildings.json' with { type: 'json' };
import type { SiteData } from '../../src/site/data.ts';
import { buildingLayer } from '../../src/site/scene.ts';

describe('site buildings', () => {
  const data = { buildings: buildings.buildings } as unknown as SiteData;
  const layer = buildingLayer(data, 0, () => null);
  const walls = layer.group.children[0] as THREE.Mesh;
  const pos = (walls.geometry as THREE.BufferGeometry).getAttribute('position');

  it('has gable roofs to test', () => {
    expect(layer.pitched).toBeGreaterThan(0);
  });

  it('draws no wall twice: no two wall quads share their four corners', () => {
    const seen = new Map<string, number>();
    for (let q = 0; q < pos.count / 6; q++) {
      const corners = [0, 1, 2, 5].map((k) => {
        const i = q * 6 + k;
        return [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(3)).join(',');
      });
      const key = corners.sort().join('|');
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect([...seen.values()].filter((n) => n > 1)).toEqual([]);
  });

  it('the walls run once round every footprint: their bottom edges add up to the perimeters', () => {
    let bottom = 0;
    for (let q = 0; q < pos.count / 6; q++) {
      const a = q * 6;
      bottom += Math.hypot(pos.getX(a + 1) - pos.getX(a), pos.getZ(a + 1) - pos.getZ(a));
    }
    let perimeter = 0;
    for (const b of buildings.buildings as { footprint: number[][] }[]) {
      if (b.footprint.length < 3) continue;
      for (let i = 0; i < b.footprint.length; i++) {
        const p = b.footprint[i];
        const c = b.footprint[(i + 1) % b.footprint.length];
        perimeter += Math.hypot(c[0] - p[0], c[1] - p[1]);
      }
    }
    expect(bottom / perimeter).toBeCloseTo(1, 4);
  });
});
