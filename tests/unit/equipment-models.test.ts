// The equipment models of the site scene: the files are the ones the build script records, the heads fit
// the lenses the scene draws, and a gate arm is as long as its placement says and clear of the flashers.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { gateArmGeometry } from '../../src/site/actors/gate-arm.ts';
import { placed } from '../support/site-equipment.ts';

const ROOT = resolve(import.meta.dirname, '../..');
interface Entry {
  file: string;
  model: string;
  lod: string;
  source: { archive?: string; parts?: string[]; sha256: string };
  output: { bytes: number; sha256: string };
  bbox: { min: number[]; max: number[] };
}
const models = (
  JSON.parse(readFileSync(resolve(ROOT, 'public/models/manifest.json'), 'utf8')) as { models: Entry[] }
).models.filter((m) => m.source.archive === 'scripts/assets/equipment');
const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
const of = (model: string): Entry[] => models.filter((m) => m.model === model);

describe('equipment models', () => {
  it('has two levels of each, as recorded, built from the parts in the repository', () => {
    expect(models).toHaveLength(8);
    for (const m of models) {
      const bytes = readFileSync(resolve(ROOT, 'public/models', m.file));
      expect([bytes.length, sha256(bytes)], m.file).toEqual([m.output.bytes, m.output.sha256]);
      const parts = m.source.parts!.map(
        (p) => `${p.replace('.stl', '')} ${sha256(readFileSync(resolve(ROOT, 'scripts/assets/equipment/stl', p)))}\n`,
      );
      expect(sha256(parts.join('')), m.file).toBe(m.source.sha256);
    }
  });

  it('puts the face of a head behind the lenses the scene draws, 0.092 m in front of its centre', () => {
    for (const [model, sections] of [
      ['signal-head-3', 3],
      ['signal-head-4', 4],
    ] as const)
      for (const m of of(model)) {
        // Housing and backplate, centred on the placement; the visors reach beyond the lens.
        expect(Math.abs(m.bbox.max[1] + m.bbox.min[1]), m.file).toBeLessThan(0.02);
        expect(m.bbox.max[1] - m.bbox.min[1], m.file).toBeCloseTo(sections * 0.356 + 0.26, 1);
        expect(m.bbox.max[2], m.file).toBeGreaterThan(0.3);
      }
  });

  it('makes a gate arm as long as its placement says, from the mast, clear of the flashers', () => {
    const gates = placed.placements.flatMap((p) => (p.type === 'gate' ? [p] : []));
    expect(gates).toHaveLength(2);
    for (const { armLength } of gates) {
      const g = gateArmGeometry(armLength);
      g.computeBoundingBox();
      expect(g.boundingBox!.max.x).toBeCloseTo(armLength, 5);
      // The flasher hoods of the model reach 0.356 m behind the mast.
      expect(g.boundingBox!.min.z).toBeGreaterThan(0.36);
      const normal = g.getAttribute('normal');
      const position = g.getAttribute('position');
      // The faces point outward: the top of the first band looks up, its near side toward the mast.
      const top = new THREE.Vector3();
      let up = 0;
      for (let i = 0; i < position.count; i++) if (top.fromBufferAttribute(normal as never, i).y > 0.9) up++;
      expect(up).toBeGreaterThan(0);
      for (let i = 0; i < position.count; i += 3) {
        const face = new THREE.Vector3().fromBufferAttribute(normal as never, i);
        const at = new THREE.Vector3();
        for (let k = 0; k < 3; k++)
          at.add(new THREE.Vector3().fromBufferAttribute(position as never, i + k).multiplyScalar(1 / 3));
        if (Math.abs(face.z) > 0.9) expect(Math.sign(face.z)).toBe(Math.sign(at.z - 0.482));
      }
      g.dispose();
    }
  });
});
