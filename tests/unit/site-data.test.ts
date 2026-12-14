// The data of the reconstructed site (data/site/, public/site/): that the files are what their metadata says, that
// they share one frame, that every source they cite is registered, and that the roadway description builds into
// lanes with plausible widths, stop lines inside their lanes and no stand-in data. These check the data against
// itself; they do not check it against the ground.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import buildings from '../../data/site/buildings.json' with { type: 'json' };
import frame from '../../data/site/frame.json' with { type: 'json' };
import ortho from '../../data/site/ortho.json' with { type: 'json' };
import railroad from '../../data/site/railroad.json' with { type: 'json' };
import roadwaySpec from '../../data/site/roadway.json' with { type: 'json' };
import siteSources from '../../data/site/sources.json' with { type: 'json' };
import terrain from '../../data/site/terrain.json' with { type: 'json' };
import vegetation from '../../data/site/vegetation.json' with { type: 'json' };
import registry from '../../data/reference/sources.json' with { type: 'json' };
import { geodeticToLocal } from '../../src/geometry/reference-geometry.ts';
import { buildRoadway, laneLengths, width, type RoadwaySpec } from '../../src/site/roadway.ts';
import { decodeTerrain, heightAt } from '../../src/site/terrain.ts';
import { ROOT } from '../support/legacy.ts';

const FRAME = 'sweetwater-site/1';
const pub = (file: string): string => resolve(ROOT, 'public/site', file);
const grids = terrain.grids as Record<
  string,
  { file: string; x0: number; y0: number; cell: number; nx: number; ny: number; z0: number; rowOrder: string }
>;
const load = (g: (typeof grids)[string]) => {
  const b = readFileSync(pub(g.file));
  return decodeTerrain(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, {
    ...g,
    rowOrder: g.rowOrder as 'south-first',
  });
};

describe('site data: one frame, registered sources, no stand-ins', () => {
  const files = { buildings, ortho, railroad, roadwaySpec, siteSources, terrain, vegetation } as Record<string, object>;

  it('no file is a stand-in', () => {
    for (const [name, f] of Object.entries(files)) expect(f, name).not.toHaveProperty('stub');
  });

  it('every file is in the site frame, whose origin and projection are the stated ones', () => {
    for (const name of ['terrain', 'ortho', 'railroad', 'roadwaySpec'])
      expect((files[name] as { frame: string }).frame, name).toBe(FRAME);
    expect(terrain.origin).toEqual({ lon: -84.6609, lat: 33.7942 });
    // The frame is the azimuthal equidistant projection the reference-geometry module implements, unrotated: its
    // origin maps to (0, 0), and a point 0.001 degrees north of it lies about 110.9 m due north.
    const frame = { projection: '', originLonLat: [terrain.origin.lon, terrain.origin.lat], rotationDegrees: 0 };
    expect(geodeticToLocal(terrain.origin.lon, terrain.origin.lat, frame)).toEqual([0, 0]);
    const north = geodeticToLocal(terrain.origin.lon, terrain.origin.lat + 0.001, frame);
    expect(Math.abs(north[0])).toBeLessThan(1e-6);
    expect(north[1]).toBeGreaterThan(110.8);
    expect(north[1]).toBeLessThan(111.0);
  });

  it('every source cited is in the registry', () => {
    const ids = Object.keys(registry.sources);
    for (const [name, f] of Object.entries(files)) {
      const s = (f as { sources?: string[] }).sources;
      expect(Array.isArray(s) && s.length > 0, name).toBe(true);
      for (const id of s!) expect(ids, `${name}: ${id}`).toContain(id);
    }
    expect(siteSources.credits.length).toBeGreaterThan(10);
  });
});

describe('site data: registration of the sources to the frame', () => {
  it('the lidar is the reference, and the orthoimage and the roadway read from it carry its measured displacement', () => {
    const reg = frame.registrations as Record<string, { dx: number; dy: number; note: string }>;
    expect([reg['usgs-lidar-ga-central-2018'].dx, reg['usgs-lidar-ga-central-2018'].dy]).toEqual([0, 0]);
    const naip = reg[`usda-naip-${ortho.acquired.slice(0, 4)}`];
    expect(naip, 'a registration for the year of the orthoimage').toBeDefined();
    expect((roadwaySpec as { digitizedOn?: string }).digitizedOn).toBe(`usda-naip-${ortho.acquired.slice(0, 4)}`);
    // Under a metre, as the registration study found; a larger figure would be a mistake in units or sign.
    expect(Math.hypot(naip.dx, naip.dy)).toBeGreaterThan(0.2);
    expect(Math.hypot(naip.dx, naip.dy)).toBeLessThan(1.2);
    expect(frame.frame).toBe(FRAME);
    expect(frame.origin).toEqual(terrain.origin);
  });
});

describe('site data: terrain and orthoimage', () => {
  it('each height grid is the size its metadata gives and decodes to plausible ground', () => {
    for (const [name, g] of Object.entries(grids)) {
      expect(statSync(pub(g.file)).size, name).toBe(g.nx * g.ny * 2);
      const t = load(g);
      let lo = Infinity;
      let hi = -Infinity;
      for (const h of t.heights) {
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      // The site lies between roughly 300 and 325 m NAVD88.
      expect(lo, name).toBeGreaterThan(290);
      expect(hi, name).toBeLessThan(335);
    }
  });

  it('the site grid covers the extent at 1 m, and the core grid agrees with it where they overlap', () => {
    const site = load(grids.site);
    expect([site.x0, site.y0, site.cell, site.nx, site.ny]).toEqual([-320, -320, 1, 641, 641]);
    if (!grids.core) return;
    const core = load(grids.core);
    let worst = 0;
    for (let x = -150; x <= 150; x += 10)
      for (let y = -150; y <= 150; y += 10)
        worst = Math.max(worst, Math.abs(heightAt(site, x, y) - heightAt(core, x, y)));
    expect(worst).toBeLessThan(0.05);
  });

  it('the orthoimage metadata is self-consistent: extent, pixel size and image size', () => {
    const e = ortho.extent;
    expect((e.x1 - e.x0) / ortho.pixelSize).toBeCloseTo(ortho.width, 0);
    expect((e.y1 - e.y0) / ortho.pixelSize).toBeCloseTo(ortho.height, 0);
    expect(statSync(pub(ortho.file)).size).toBeGreaterThan(100_000);
    expect(ortho.credits).toMatch(/NAIP/);
  });
});

describe('site data: track, buildings, trees', () => {
  it('the track runs west to east across the extent and passes within a few metres of the origin', () => {
    expect(railroad.tracks.length).toBeGreaterThan(0);
    const line = railroad.tracks[0].centreline;
    expect(line[0][0]).toBeLessThan(-300);
    expect(line[line.length - 1][0]).toBeGreaterThan(line[0][0] + 500);
    for (let i = 1; i < line.length; i++) expect(line[i][0]).toBeGreaterThan(line[i - 1][0]);
    const near = line.reduce((best, p) => (Math.hypot(p[0], p[1]) < Math.hypot(best[0], best[1]) ? p : best));
    expect(Math.hypot(near[0], near[1])).toBeLessThan(15);
    expect(railroad.crossingAngleDegrees).toBeGreaterThan(60);
    expect(railroad.crossingAngleDegrees).toBeLessThanOrEqual(90);
  });

  it('buildings have a footprint, a ground height and a height; trees a place, a crown and a height', () => {
    expect(buildings.buildings.length).toBeGreaterThan(20);
    for (const b of buildings.buildings) {
      expect(b.footprint.length, b.id).toBeGreaterThanOrEqual(3);
      expect(b.height, b.id).toBeGreaterThan(1.5);
      expect(b.height, b.id).toBeLessThan(40);
      expect(b.groundZ, b.id).toBeGreaterThan(290);
    }
    expect(vegetation.trees.length).toBeGreaterThan(100);
    for (const t of vegetation.trees) {
      expect(Math.abs(t.x) <= 321 && Math.abs(t.y) <= 321).toBe(true);
      expect(t.radius).toBeGreaterThan(0);
      expect(t.height).toBeGreaterThan(1);
      expect(t.height).toBeLessThan(60);
    }
  });
});

describe('site data: the roadway', () => {
  const spec = roadwaySpec as unknown as RoadwaySpec;
  const r = buildRoadway(spec, { dx: 0.59, dy: -0.27 });

  it('builds, and has the four legs of the US 78 intersection, Sweetwater through the crossing, and Temple Street', () => {
    expect(r.lanes.length).toBeGreaterThan(10);
    expect(Object.keys(r.alignments).length).toBeGreaterThanOrEqual(3);
    expect(r.stopBars.length).toBeGreaterThanOrEqual(8);
    expect(spec.junctions.length).toBeGreaterThanOrEqual(2);
  });

  it('every lane and alignment records what it rests on, in the vocabulary the validation reports', () => {
    const ok = ['measured', 'derived', 'estimated', 'unresolved'];
    const ids = Object.keys(registry.sources);
    const all = [
      ...Object.values(spec.alignments).map((a) => a.provenance),
      ...spec.legs.flatMap((l) => l.lanes.map((x) => x.provenance)),
      ...spec.junctions.map((j) => j.provenance),
    ];
    for (const p of all) {
      expect(ok).toContain(p.basis);
      expect(p.note.length).toBeGreaterThan(5);
      for (const s of p.sources) expect(ids).toContain(s);
    }
  });

  it('every stop line is inside its lane, where the lane has a plausible width', () => {
    for (const lane of r.lanes) {
      const stop = lane.spec.stop;
      if (stop === undefined) continue;
      expect(stop, lane.spec.id).toBeGreaterThanOrEqual(lane.from);
      expect(stop, lane.spec.id).toBeLessThanOrEqual(lane.to);
      const w = width(lane.spec, stop);
      expect(w, `${lane.spec.id} width at its stop line`).toBeGreaterThan(2.4);
      // A lane is entered with its actual pavement: the one southbound lane flares to 6.9 m at its US 78 stop bar.
      expect(w, `${lane.spec.id} width at its stop line`).toBeLessThan(7.5);
    }
  });

  it('every turn lane that opens within the model has a taper and some full-width length', () => {
    const turns = r.lanes.filter(
      (l) => (l.spec.kind === 'left' || l.spec.kind === 'right') && l.spec.stop !== undefined,
    );
    expect(turns.length).toBeGreaterThanOrEqual(4);
    for (const lane of turns) {
      const L = laneLengths(lane);
      if (L.opening === null) continue;
      expect(L.fullWidth, lane.spec.id).not.toBeNull();
      expect(L.taper!, lane.spec.id).toBeGreaterThan(0);
      expect(L.opening, lane.spec.id).toBeGreaterThan(L.fullWidth!);
    }
  });

  it('southbound Sweetwater reaches US 78 as one lane, with its flare as pavement and not as a second lane', () => {
    const sb = r.lanes.filter((l) => l.leg === 'sweetwater-crossing' && l.spec.travel === -1 && l.spec.stop === 334.6);
    expect(sb.map((l) => l.spec.id)).toEqual(['sww-x-sb-us78']);
    expect(width(sb[0].spec, 334.6)).toBeGreaterThan(6.5);
    expect(sb[0].spec.provenance.note).toMatch(/not a lane/);
  });

  it('everything lies inside the site extent', () => {
    for (const lane of r.lanes)
      for (const p of lane.ring) expect(Math.abs(p[0]) <= 330 && Math.abs(p[1]) <= 330, lane.spec.id).toBe(true);
  });
});
