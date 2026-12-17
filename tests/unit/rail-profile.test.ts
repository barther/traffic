import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Ground, ROAD_LIFT, TRACK_GAUGE } from '../../src/site/actors/ground.ts';
import { Track, TrainLayer } from '../../src/site/actors/trains.ts';
import type { ModelLibrary } from '../../src/site/actors/library.ts';
import { emptyView } from '../../src/site/actors/types.ts';
import type { SiteData } from '../../src/site/data.ts';
import { railGeometry } from '../../src/site/scene.ts';
import { core, site, roadway, track } from '../support/site-equipment.ts';

const data = { roadway, terrain: site, terrainFine: core } as SiteData;
const g = new Ground(data, 318);
const line = new Track(track.points, roadway.alignments.sweetwater.points);
const profile = g.railProfile(line);

describe('Sweetwater railhead on the actual coarse and fine lidar grids', () => {
  it('clears both pavement edges without climbing the panel step', () => {
    expect(new Ground(data, 0).railProfile(track)).toBe(profile);
    let grade = 0,
      approachGrade = 0,
      clearance = Infinity,
      paved = 0;
    for (let i = 1; i <= line.length * 10; i++) {
      const s = i / 10;
      const z = profile.at(s);
      const slope = Math.abs(z - profile.at(s - 0.1)) * 10;
      grade = Math.max(grade, slope);
      if (Math.abs(s - line.crossing) > 40) continue;
      approachGrade = Math.max(approachGrade, slope);
      const { x, y, tx, ty } = line.at(s);
      if (!g.inPavement(x, y)) continue;
      paved++;
      for (const w of [-TRACK_GAUGE / 2, 0, TRACK_GAUGE / 2])
        clearance = Math.min(clearance, z - g.terrain(x - ty * w, y + tx * w) - ROAD_LIFT);
    }
    expect(paved).toBeGreaterThan(90);
    expect(clearance).toBeGreaterThan(0.01);
    expect(grade).toBeLessThan(0.015);
    expect(approachGrade).toBeLessThan(0.005);
    const deck = Array.from({ length: 151 }, (_, i) => profile.at(315 + i / 10));
    expect(Math.max(...deck) - Math.min(...deck)).toBeLessThan(0.015);
    expect(profile.at(0) - profile.at(line.length)).toBeGreaterThan(4);
  });
  it('uses the same absolute elevations for the visible steel', () => {
    const pts = Array.from({ length: 81 }, (_, i) => {
      const s = 300 + i * profile.step;
      return { ...line.at(s), z: profile.at(s) };
    });
    for (const side of [-1, 1] as const) {
      const mesh = railGeometry(pts, side, TRACK_GAUGE, g.baseZ);
      pts.forEach((p, i) => expect(mesh.attributes.position.getY(i * 4 + 2) + g.baseZ).toBeCloseTo(p.z, 6));
      mesh.dispose();
    }
  });
  for (const direction of [-1, 1] as const)
    it(
      (direction < 0 ? 'westbound' : 'eastbound') + ' locomotive rolls smoothly with both trucks on the running line',
      () => {
        const matrix = new THREE.Matrix4();
        const template = {
          size: { length: 22.3 },
          bogies: { front: 6.72, rear: -6.72 },
          add: (m: THREE.Matrix4) => matrix.copy(m),
        };
        const layer = new TrainLayer({ get: () => template, peek: () => template } as unknown as ModelLibrary, g, [
          line,
        ]);
        const units = [{ type: 'locomotive', length: 22.3 }];
        const ctx = {
          eye: new THREE.Vector3(),
          lodScale: 1,
          frustum: new THREE.Frustum(),
          now: 0,
          dt: 0.05,
          hide: null,
        };
        let last: number | undefined,
          maxStep = 0,
          maxContactError = 0;
        for (let i = 0; i <= 500; i++) {
          const s = line.crossing + direction * (i / 10 - 25);
          const head = s + (direction * units[0].length) / 2;
          layer.draw({ ...emptyView(i / 100), trains: [{ id: 1, direction, head, units, speed: 10 }] }, ctx);
          const y = layer.drawn()[0].position.y;
          if (last !== undefined) maxStep = Math.max(maxStep, Math.abs(y - last));
          last = y;
          for (const dz of [6.72, -6.72]) {
            const wheel = new THREE.Vector3(0, 0, dz).applyMatrix4(matrix);
            maxContactError = Math.max(maxContactError, Math.abs(wheel.y + g.baseZ - profile.at(s + direction * dz)));
          }
        }
        expect(maxStep).toBeLessThan(0.0005);
        expect(maxContactError).toBeLessThan(0.0001);
      },
    );
});
