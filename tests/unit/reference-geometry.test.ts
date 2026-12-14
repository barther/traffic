// Reference geometry (src/geometry/reference-geometry.ts): the coordinate transform, the dataset format and its
// reader, the alignment with the model, the topology checks and the review. Everything is tested on synthetic
// fixtures: the model drawn as a reference dataset, and copies of it changed in a known way. Because the synthetic
// dataset IS the model, the review must give the model back on it, and a known change must show up as that change.
// These are software checks of the method; they say nothing about the real intersection.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import bundled from '../../data/reference/synthetic-reference-geometry.json' with { type: 'json' };
import { createReview, FULL_OFFSET, type Row } from '../../scripts/geometry/reference-geometry-review.ts';
import { SYNTHETIC, buildSynthetic, serialize } from '../../scripts/geometry/synthetic-reference-geometry.ts';
import { geom } from '../../src/geometry/paths.ts';
import {
  LIMITS,
  MODEL_CROSSING,
  MODEL_PATHS,
  NETWORK_JOINS,
  REFERENCE_SCHEMA,
  ROLES,
  checkJoin,
  distance,
  geodesicInverse,
  geodeticToLocal,
  insideTerrain,
  joinProblems,
  lineOfRole,
  localBearing,
  localToModel,
  modelAlignment,
  modelToLocal,
  modelToScene,
  networkProblems,
  parseReferenceGeometry,
  pathGroup,
  pathNamed,
  pathOfModel,
  pointAt,
  polylineLength,
  project,
  referenceCrossing,
  stopBarOfRole,
  type GeodeticFrame,
  type ReferenceGeometry,
  type XY,
} from '../../src/geometry/reference-geometry.ts';
import { buildConstants, buildSwitches, buildTurns } from '../../src/simulation/parameters.ts';
import { SYNTHETIC_RIDGE_Y, moveStopBar, synthetic, withTerrain } from '../support/reference.ts';

const G = synthetic();
const K = buildConstants();
const clone = (g: ReferenceGeometry): ReferenceGeometry => JSON.parse(JSON.stringify(g)) as ReferenceGeometry;
const row = (rows: Row[], what: string): Row => {
  const r = rows.find((x) => x.what.startsWith(what));
  if (!r) throw new Error(`no row '${what}'`);
  return r;
};

// WGS84.
const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const RAD = Math.PI / 180;
/** A frame of the kind a georeferenced dataset states: an origin, and a rotation of 22 degrees clockwise. */
const FRAME: GeodeticFrame = {
  projection: '+proj=aeqd +lat_0=33.8 +lon_0=-84.7 +datum=WGS84 +units=m +type=crs',
  originLonLat: [-84.7, 33.8],
  rotationDegrees: -22,
};

describe('reference geometry: the geodesic and the local frame', () => {
  it('along the equator the distance is the arc of the semi-major axis and the azimuth is due east', () => {
    const g = geodesicInverse(10, 0, 10.5, 0);
    expect(g.distance).toBeCloseTo(A * 0.5 * RAD, 6);
    expect(g.azimuth).toBeCloseTo(Math.PI / 2, 12);
  });

  it('along a meridian the distance is the meridian arc of the ellipsoid', () => {
    // Meridian arc from the equator, by the standard series in the eccentricity (terms to e^6).
    const arc = (lat: number): number => {
      const p = lat * RAD;
      return (
        A *
        ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * p -
          ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * p) +
          ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * p) -
          ((35 * E2 ** 3) / 3072) * Math.sin(6 * p))
      );
    };
    const g = geodesicInverse(-84.7, 33.7, -84.7, 33.9);
    expect(Math.abs(g.distance - (arc(33.9) - arc(33.7)))).toBeLessThan(0.001);
    expect(g.azimuth).toBeCloseTo(0, 12);
    // And southward: the same distance, azimuth due south.
    const s = geodesicInverse(-84.7, 33.9, -84.7, 33.7);
    expect(s.distance).toBeCloseTo(g.distance, 9);
    expect(Math.abs(s.azimuth)).toBeCloseTo(Math.PI, 12);
  });

  it('near the origin, east and north are the radii of curvature times the angles', () => {
    const lat = FRAME.originLonLat[1] * RAD;
    const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
    const M = (A * (1 - E2)) / (1 - E2 * Math.sin(lat) ** 2) ** 1.5;
    const unrotated = { ...FRAME, rotationDegrees: 0 };
    // 150 m east and 150 m north of the origin.
    const dLon = 150 / (N * Math.cos(lat)) / RAD;
    const dLat = 150 / M / RAD;
    const e = geodeticToLocal(FRAME.originLonLat[0] + dLon, FRAME.originLonLat[1], unrotated);
    const n = geodeticToLocal(FRAME.originLonLat[0], FRAME.originLonLat[1] + dLat, unrotated);
    expect(Math.abs(e[0] - 150)).toBeLessThan(0.001);
    expect(Math.abs(e[1])).toBeLessThan(0.002);
    expect(Math.abs(n[1] - 150)).toBeLessThan(0.001);
    expect(Math.abs(n[0])).toBeLessThan(1e-6);
  });

  it('puts the origin at the origin', () => {
    const p = geodeticToLocal(FRAME.originLonLat[0], FRAME.originLonLat[1], FRAME);
    expect(Math.hypot(p[0], p[1])).toBe(0);
  });

  it('a rotation of -22 degrees puts +X at bearing 068 and +Y at bearing 338', () => {
    expect(localBearing(1, 0, FRAME)).toBeCloseTo(68, 9);
    expect(localBearing(0, 1, FRAME)).toBeCloseTo(338, 9);
  });

  it('the bearings hold on the ground: due north of the origin lands at bearing 0, due east at 90', () => {
    const n = geodeticToLocal(FRAME.originLonLat[0], FRAME.originLonLat[1] + 0.0009, FRAME);
    expect(Math.hypot(n[0], n[1])).toBeGreaterThan(99);
    expect(Math.hypot(n[0], n[1])).toBeLessThan(101);
    const b = localBearing(n[0], n[1], FRAME);
    expect(Math.min(b, 360 - b)).toBeLessThan(1e-6);
    const e = geodeticToLocal(FRAME.originLonLat[0] + 0.001, FRAME.originLonLat[1], FRAME);
    expect(localBearing(e[0], e[1], FRAME)).toBeCloseTo(90, 2);
  });

  it('the rotation keeps distances: the same point is as far from the origin in any rotation', () => {
    const lon = FRAME.originLonLat[0] + 0.0012;
    const lat = FRAME.originLonLat[1] - 0.0007;
    const a = geodeticToLocal(lon, lat, FRAME);
    const b = geodeticToLocal(lon, lat, { ...FRAME, rotationDegrees: 0 });
    expect(Math.hypot(a[0], a[1])).toBeCloseTo(Math.hypot(b[0], b[1]), 9);
    expect(Math.hypot(a[0], a[1])).toBeCloseTo(
      geodesicInverse(FRAME.originLonLat[0], FRAME.originLonLat[1], lon, lat).distance,
      9,
    );
  });

  it('a frame whose +Y is 90 degrees counter-clockwise from +X is right-handed, and (x, height, -y) keeps it so', () => {
    expect((localBearing(1, 0, FRAME) - localBearing(0, 1, FRAME) + 360) % 360).toBeCloseTo(90, 9);
    // Columns: where local x, local y and height go in Three.js (X, Y, Z). Determinant +1: a rotation, not a mirror.
    const mtx = [
      [1, 0, 0],
      [0, 0, 1],
      [0, -1, 0],
    ];
    const det =
      mtx[0][0] * (mtx[1][1] * mtx[2][2] - mtx[1][2] * mtx[2][1]) -
      mtx[0][1] * (mtx[1][0] * mtx[2][2] - mtx[1][2] * mtx[2][0]) +
      mtx[0][2] * (mtx[1][0] * mtx[2][1] - mtx[1][1] * mtx[2][0]);
    expect(det).toBe(1);
  });
});

describe('reference geometry: the synthetic dataset', () => {
  it('data/reference/synthetic-reference-geometry.json is current (node scripts/geometry/synthetic-reference-geometry.ts)', () => {
    expect(readFileSync(SYNTHETIC, 'utf8')).toBe(serialize(buildSynthetic()));
  });

  it('says it is synthetic and describes the model, not the intersection', () => {
    expect(bundled.id).toBe('synthetic-model-geometry');
    expect(bundled.description).toMatch(/describes the model, not the real intersection/);
    expect(bundled.frame).not.toHaveProperty('geodetic');
    expect([bundled.basis, bundled.condition]).toEqual(['derived', 'model']);
  });

  it('every layer states its own provenance', () => {
    for (const k of ['curbs', 'rails', 'markings', 'stopBars', 'paths'] as const) {
      const v = G.layers[k].provenance;
      expect(v.sources, k).toEqual(['legacy-model']);
      for (const f of ['basis', 'condition', 'confidence', 'unit', 'method', 'reuse'] as const)
        expect(v[f].length, `${k}.${f}`).toBeGreaterThan(0);
    }
  });

  it('holds a path for each of the sixteen simulation paths, on the pose the 3D view gives a vehicle there', () => {
    expect(G.layers.paths.features.map((p) => p.model).sort()).toEqual([...MODEL_PATHS].sort());
    expect(MODEL_PATHS).toHaveLength(16);
    for (const m of MODEL_PATHS) expect(geom(m, 50, 1), m).not.toEqual({ x: 0, y: 0, a: 0 });
  });

  it('declares every role the review looks for', () => {
    for (const role of [...ROLES.rails, ...ROLES.centreline, ...ROLES.laneLines, ...ROLES.curbs, ...ROLES.other])
      expect(lineOfRole(G, role), role).toBeDefined();
    for (const role of ROLES.stopBars) expect(stopBarOfRole(G, role), role).toBeDefined();
  });

  it('groups its paths: four through, four turns from US 78, eight others', () => {
    const count = (g: string): number => G.layers.paths.features.filter((p) => pathGroup(p) === g).length;
    expect([count('through'), count('us78-turn'), count('local-turn'), count('other')]).toEqual([4, 4, 8, 0]);
    expect(pathGroup({ name: 'x', xy: [] })).toBe('other');
  });
});

// The parser's tests corrupt a dataset in ways its type forbids, so they handle it untyped.
/* eslint-disable @typescript-eslint/no-explicit-any */
describe('reference geometry: reading a dataset from a file', () => {
  const parse = (change: (g: Record<string, any>) => void): string[] => {
    const g = JSON.parse(JSON.stringify(G)) as Record<string, any>;
    change(g);
    const r = parseReferenceGeometry(g);
    return r.ok ? [] : r.problems;
  };

  it('accepts the synthetic dataset, as generated and as shipped', () => {
    expect(parseReferenceGeometry(JSON.parse(JSON.stringify(G))).ok).toBe(true);
    expect(parseReferenceGeometry(JSON.parse(JSON.stringify(bundled))).ok).toBe(true);
    expect(parseReferenceGeometry(withTerrain(G)).ok).toBe(true);
  });

  it('refuses what is not a dataset of this schema', () => {
    for (const v of [null, 3, 'text', [], {}]) expect(parseReferenceGeometry(v).ok).toBe(false);
    expect(parse((g) => (g.schema = 'sweetwater-reference-geometry/1'))[0]).toMatch(/schema/);
    expect(REFERENCE_SCHEMA).toBe('sweetwater-reference-geometry/2');
  });

  it('refuses coordinates that are not finite numbers or lie absurdly far away', () => {
    expect(parse((g) => (g.layers.curbs.features[0].xy[1] = [1, null]))[0]).toMatch(/expected \[x, y\]/);
    expect(parse((g) => (g.layers.rails.features[0].xy[0] = ['1', 2]))[0]).toMatch(/expected \[x, y\]/);
    expect(parse((g) => (g.layers.paths.features[0].xy[0] = [1, 2, 3]))[0]).toMatch(/expected \[x, y\]/);
    expect(parse((g) => (g.layers.paths.features[3].xy[2] = [LIMITS.extent + 1, 0]))[0]).toMatch(/from the origin/);
    expect(parse((g) => (g.layers.markings.features[0].xy = [[0, 0]]))[0]).toMatch(/at least 2 points/);
  });

  it('refuses a layer that does not state its provenance', () => {
    expect(parse((g) => delete g.layers.stopBars.provenance)[0]).toMatch(/provenance/);
    expect(parse((g) => (g.layers.paths.provenance.sources = []))[0]).toMatch(/sources/);
    expect(parse((g) => delete g.layers.rails.provenance.reuse)[0]).toMatch(/reuse/);
  });

  it('refuses a frame that is not metres or not right-handed', () => {
    expect(parse((g) => (g.frame.units = 'ft'))[0]).toMatch(/metres/);
    expect(parse((g) => (g.frame.yBearing = g.frame.xBearing + 90))[0]).toMatch(/right-handed/);
  });

  it('refuses a stop bar that is not a closed ring and a join that is not a shared vertex', () => {
    expect(parse((g) => g.layers.stopBars.features[0].ring.pop())[0]).toMatch(/not closed|at least 4/);
    expect(parse((g) => (g.joins[0].sharedPath = 'no such path'))[0]).toMatch(/not a path/);
    expect(parse((g) => (g.joins[0].vertex = 100000))[0]).toMatch(/not a vertex/);
    expect(parse((g) => (g.joins[0].xy = [g.joins[0].xy[0] + 0.01, g.joins[0].xy[1]]))[0]).toMatch(/endpoint is/);
  });

  it('refuses a crossing alignment it cannot compute, and accepts a stated one in its place', () => {
    const noAnchor = (g: Record<string, any>): void => {
      for (const f of g.layers.markings.features) delete f.role;
    };
    expect(parse(noAnchor)[0]).toMatch(/needs a feature with the role/);
    expect(
      parse((g) => {
        noAnchor(g);
        g.alignment = { type: 'fixed', dx: 60, dy: 88.1 };
      }),
    ).toEqual([]);
  });

  it('accepts a dataset with only some layers filled, and one without joins', () => {
    expect(
      parse((g) => {
        g.layers.curbs.features = [];
        g.layers.stopBars.features = [];
        g.joins = [];
      }),
    ).toEqual([]);
  });

  it('refuses more features or points than a browser should be handed', () => {
    expect(
      parse((g) => {
        const f = g.layers.curbs.features[0];
        g.layers.curbs.features = Array.from({ length: LIMITS.features + 1 }, () => f);
      }).join(' '),
    ).toMatch(/more than 2000 features/);
  });

  it('text it would show is bounded', () => {
    expect(parse((g) => (g.title = 'x'.repeat(LIMITS.text + 1)))[0]).toMatch(/at most 400 characters/);
  });
});

/* eslint-enable @typescript-eslint/no-explicit-any */

describe('reference geometry: topology', () => {
  it('the synthetic dataset is a complete network of the sixteen simulation paths', () => {
    expect(networkProblems(G)).toEqual([]);
    expect(G.joins).toHaveLength(22);
    expect(NETWORK_JOINS).toHaveLength(22);
  });

  it('every join is an exact shared vertex, leaving or merging with the flow', () => {
    for (const j of G.joins) {
      const turn = pathNamed(G, j.turn).xy;
      const end = j.endpoint === 'start' ? turn[0] : turn[turn.length - 1];
      expect(pathNamed(G, j.sharedPath).xy[j.vertex], `${j.turn} ${j.endpoint}`).toEqual(end);
      expect(checkJoin(G, j).alignment, `${j.turn} ${j.endpoint}`).toBeGreaterThan(0.5);
    }
  });

  it('the Temple Street movements connect without a Temple through path', () => {
    const j = (model: string, endpoint: string): string | undefined => {
      const name = pathOfModel(G, model)!.name;
      const shared = G.joins.find((x) => x.turn === name && x.endpoint === endpoint)?.sharedPath;
      return shared && pathNamed(G, shared).model;
    };
    expect(j('TR', 'start')).toBe('TL');
    expect(j('TW', 'end')).toBe('TE');
    expect(j('TL', 'start')).toBeUndefined();
    expect(j('TE', 'end')).toBeUndefined();
  });

  it('finds a join that is a millimetre off its vertex', () => {
    const g = clone(G);
    const turn = pathNamed(g, g.joins[0].turn).xy;
    turn[0] = [turn[0][0] + 0.001, turn[0][1]];
    expect(joinProblems(g).join(' ')).toMatch(/endpoint is 0\.00\d+ m from vertex/);
  });

  it('finds a turn drawn against the direction of travel', () => {
    const g = clone(G);
    const el = pathOfModel(g, 'EL')!;
    el.xy.reverse();
    // Its ends now sit on the wrong joins: the start is at the far vertex and it runs against both shared paths.
    const problems = networkProblems(g).join(' | ');
    expect(problems).toMatch(/Eastbound left start > Eastbound US 78: endpoint is/);
  });

  it('finds a through path reversed under its turns', () => {
    const g = clone(G);
    const eb = pathOfModel(g, 'EB0')!;
    const n = eb.xy.length;
    eb.xy.reverse();
    for (const j of g.joins) if (j.sharedPath === eb.name) j.vertex = n - 1 - j.vertex;
    expect(joinProblems(g).filter((p) => /runs against the shared path/.test(p)).length).toBeGreaterThan(0);
  });

  it('finds a missing path, a missing join, an extra join and a repeated vertex', () => {
    const g = clone(G);
    g.layers.paths.features = g.layers.paths.features.filter((p) => p.model !== 'TW');
    g.joins = g.joins.filter((j) => j.turn !== 'Southbound left into Temple');
    expect(networkProblems(g)).toContain('no path for simulation path TW');
    expect(networkProblems(g)).toContain('missing join: TW start > SB');
    const h = clone(G);
    h.joins.push({ ...h.joins[0], endpoint: 'end' });
    expect(networkProblems(h).join(' | ')).toMatch(/unexpected join: /);
    const r = clone(G);
    const sb = pathOfModel(r, 'SB')!.xy;
    sb.splice(5, 0, [...sb[5]]);
    expect(joinProblems(r).join(' ')).toMatch(/repeated vertex/);
  });

  it('a path without a simulation path, or with one twice, is not a complete network', () => {
    const g = clone(G);
    delete pathOfModel(g, 'NR')!.model;
    expect(networkProblems(g).join(' | ')).toMatch(/Northbound right: no simulation path/);
    const h = clone(G);
    pathOfModel(h, 'NR')!.model = 'NL';
    expect(networkProblems(h).join(' | ')).toMatch(/simulation path NL is already/);
  });
});

describe('reference geometry: alignment with the model', () => {
  it("the dataset's crossing point lands on the model's", () => {
    const a = modelAlignment(G);
    const p = localToModel(referenceCrossing(G), a);
    expect(p[0]).toBeCloseTo(MODEL_CROSSING.x, 9);
    expect(p[1]).toBeCloseTo(MODEL_CROSSING.y, 9);
  });

  it('the anchor is found wherever the dataset puts its origin', () => {
    // Shift every coordinate of a copy: the alignment must absorb the shift exactly.
    const g = clone(G);
    const shift = (p: XY): XY => [p[0] + 37.5, p[1] - 12.25];
    for (const k of ['curbs', 'rails', 'markings', 'paths'] as const)
      for (const f of g.layers[k].features) f.xy = f.xy.map(shift);
    for (const f of g.layers.stopBars.features) f.ring = f.ring.map(shift);
    const a = modelAlignment(G);
    const b = modelAlignment(g);
    expect(b.dx).toBeCloseTo(a.dx - 37.5, 9);
    expect(b.dy).toBeCloseTo(a.dy - 12.25, 9);
    const p = pathOfModel(G, 'WL')!.xy[7];
    expect(localToModel(shift(p), b)[0]).toBeCloseTo(localToModel(p, a)[0], 9);
    expect(localToModel(shift(p), b)[1]).toBeCloseTo(localToModel(p, a)[1], 9);
  });

  it('a stated alignment is used as stated', () => {
    const g = clone(G);
    g.alignment = { type: 'fixed', dx: 12, dy: -7 };
    expect(modelAlignment(g)).toEqual({ dx: 12, dy: -7 });
  });

  it('is a translation and a mirror of Y: lengths are kept, no rotation, no scale, and it inverts exactly', () => {
    const a = modelAlignment(G);
    const p: XY = [12.5, -7.25];
    const q: XY = [-30, 41];
    const P = localToModel(p, a);
    const Q = localToModel(q, a);
    expect(distance(P, Q)).toBeCloseTo(distance(p, q), 9);
    expect(Q[0] - P[0]).toBeCloseTo(q[0] - p[0], 9);
    expect(Q[1] - P[1]).toBeCloseTo(-(q[1] - p[1]), 9);
    expect(modelToLocal(P, a)[0]).toBeCloseTo(p[0], 9);
    expect(modelToLocal(P, a)[1]).toBeCloseTo(p[1], 9);
  });

  it('the mirror is the model frame, which draws y south: north in the dataset is up the model', () => {
    const a = modelAlignment(G);
    const nb = pathOfModel(G, 'NB')!.xy;
    expect(nb[nb.length - 1][1]).toBeGreaterThan(nb[0][1]);
    expect(localToModel(nb[nb.length - 1], a)[1]).toBeLessThan(localToModel(nb[0], a)[1]);
    expect(geom('NB', 150, 1).y).toBeLessThan(geom('NB', 50, 1).y);
  });

  it('the synthetic dataset lands inside the ground sheet of the 3D scene', () => {
    const a = modelAlignment(G);
    const all = [
      ...(['curbs', 'rails', 'markings', 'paths'] as const).flatMap((k) => G.layers[k].features.flatMap((l) => l.xy)),
      ...G.layers.stopBars.features.flatMap((l) => l.ring),
    ].map((p) => modelToScene(localToModel(p, a)));
    // The sheet is 282.5 by 240 m, centred on scene (21.25, 0).
    for (const p of all) {
      expect(Math.abs(p[0] - 21.25)).toBeLessThan(141.25);
      expect(Math.abs(p[1])).toBeLessThan(120);
    }
  });
});

describe('reference geometry: the review, on the model drawn as a dataset', () => {
  const R = createReview(G);

  it('gives the model back along southbound Sweetwater', () => {
    const rows = R.southbound();
    for (const what of [
      'Southbound left into Temple',
      'Temple Street left turn joins',
      'Stop line before the railroad',
      'North rail',
      'South rail',
      'Southbound right turn leaves',
      'Southbound left turn leaves',
      'Stop line at US 78',
      'Westbound US 78 through path',
      'Eastbound US 78 through path',
    ]) {
      const r = row(rows, what);
      expect(Math.abs(r.dataset! - r.model!), what).toBeLessThan(0.02);
    }
  });

  it('gives the model back along northbound Sweetwater', () => {
    const rows = R.northbound();
    for (const what of [
      'Stop point before the railroad',
      'South rail',
      'North rail',
      'Northbound right into Temple',
      'Temple Street right turn joins',
    ]) {
      const r = row(rows, what);
      expect(Math.abs(r.dataset! - r.model!), what).toBeLessThan(0.02);
    }
    // The northbound path runs diagonally through the intersection in the model's drawing, so positions south of it
    // are a little further along the drawn path than along the engine's path coordinate.
    for (const what of ['Stop line at US 78, through and right lane']) {
      const r = row(rows, what);
      expect(Math.abs(r.dataset! - r.model!), what).toBeLessThan(0.5);
    }
    expect(row(rows, 'Left-turn lane opens').model).toBeUndefined();
  });

  it('gives the model back between the track and the stop bar', () => {
    const rows = R.trackToHighway();
    for (const what of [
      'South rail to the near edge',
      'Centreline of the track to the near edge',
      'North rail to the near edge',
      'Edge of the track clearance zone as the model defines it',
      'South rail to the centre of the westbound',
    ]) {
      const r = rows.find((x) => x.what.startsWith(what))!;
      expect(Math.abs(r.dataset - r.model!), what).toBeLessThan(0.02);
    }
    // 12.18 m (40 ft) from the south rail to the stop line, in the model's constants.
    expect(rows[0].model).toBeCloseTo(K.xLine - 88.82, 9);
  });

  it("gives the model's turn bays back: where each opens, and how much of it is at full offset", () => {
    const T = buildTurns() as Record<string, { stop: number }>;
    const S = buildSwitches() as Record<string, { at: number }>;
    for (const b of R.bays()) {
      if (b.model.open === undefined) continue;
      expect(b.model.open, b.name).toBeCloseTo(T[b.modelPath].stop - S[b.modelPath].at, 9);
      // The model's tapers are 8 m long and reach about 3.4 m: 3.0 m is reached a little before the end of the taper.
      expect(b.model.open - b.model.full!, b.name).toBeGreaterThan(6.5);
      expect(b.model.open - b.model.full!, b.name).toBeLessThan(8);
      // The dataset is the same lane measured along its drawn length: the taper is a diagonal, under a metre longer.
      expect(b.dataset.open - b.model.open, b.name).toBeGreaterThan(0);
      expect(b.dataset.open - b.model.open, b.name).toBeLessThan(1.1);
      expect(Math.abs(b.dataset.full! - b.model.full!), b.name).toBeLessThan(0.8);
      expect(b.dataset.stopIs, b.name).not.toMatch(/abreast/);
    }
    expect(FULL_OFFSET).toBe(3);
  });

  it("reads the east approach's curb: the model's right-turn lane opens 35.5 m back and widens over 8 m", () => {
    const c = R.eastApproachCurb();
    // The curb leaves its line 104 - 68.5 = 35.5 m before the stop bar and gains 3.1 m by 27.5 m before it.
    expect(c.opens).toBeGreaterThan(34);
    expect(c.opens).toBeLessThan(35.6);
    expect(c.gained(3.0)!).toBeGreaterThan(27.4);
    expect(c.gained(3.0)!).toBeLessThan(28.2);
    expect(c.gained(3.3)).toBeUndefined();
    expect(c.base).toBeCloseTo(1.8, 1);
  });

  it('gives the model back for the turns that start at a stop line', () => {
    for (const what of [
      'Eastbound left',
      'Eastbound right',
      'Westbound left',
      'Westbound right',
      'Northbound left',
      'Temple Street left',
    ]) {
      const r = row(R.turnLengths(), what);
      expect(Math.abs(r.dataset! - r.model!), what).toBeLessThan(0.6);
    }
  });

  it('gives back the leg angles the 3D view draws', () => {
    for (const l of R.legs()) expect(Math.abs(l.dataset - l.model), l.leg).toBeLessThan(0.6);
  });

  it('writes a document that says what it is, with the provenance of every layer', () => {
    const text = R.buildReview();
    expect(text).toMatch(/Nothing in this file is a field measurement/);
    expect(text).toMatch(/no simulation was run/);
    expect(text).toMatch(/No model value was changed/);
    expect(text).toMatch(/## Provenance of each layer/);
    expect(text).toMatch(/It is a complete network of the sixteen simulation paths/);
    expect(text).toMatch(/the dataset is not georeferenced/);
    expect(text).toMatch(/Not taken: the dataset has no terrain\./);
  });
});

describe('reference geometry: the review finds a known change', () => {
  it('a southbound stop bar moved 4 m toward the track is reported 4 m nearer it, and nothing else moves', () => {
    // Local +Y is north, toward the track from US 78.
    const before = createReview(G);
    const after = createReview(moveStopBar(G, 'stop.SB.us78', 0, 4));
    const r = row(after.southbound(), 'Stop line at US 78');
    expect(r.dataset! - r.model!).toBeCloseTo(-4, 2);
    const t = after.trackToHighway();
    expect(t[0].dataset - before.trackToHighway()[0].dataset).toBeCloseTo(-4, 2);
    expect(t.find((x) => x.what.startsWith('Near edge of the stop bar to the US 78 curb line'))!.dataset).toBeCloseTo(
      before.trackToHighway().find((x) => x.what.startsWith('Near edge of the stop bar'))!.dataset + 4,
      2,
    );
    for (const what of ['Stop line before the railroad', 'Westbound US 78 through path', 'South rail'])
      expect(row(after.southbound(), what).dataset, what).toBeCloseTo(row(before.southbound(), what).dataset!, 9);
    expect(row(after.intersectionSize(), 'Southbound stop line to the northbound stop line').dataset).toBeCloseTo(
      row(before.intersectionSize(), 'Southbound stop line to the northbound stop line').dataset! + 4,
      2,
    );
  });

  it('a westbound stop bar moved 5 m east shortens both westbound bays by 5 m', () => {
    const before = createReview(G).bays();
    // Local +X is east; the westbound paths run west, so a bar further east is reached sooner.
    const after = createReview(moveStopBar(G, 'stop.WB', 5, 0)).bays();
    for (const id of ['WL', 'WR']) {
      const b = before.find((x) => x.modelPath === id)!;
      const a = after.find((x) => x.modelPath === id)!;
      // The east leg is drawn at an angle, so 5 m of X is a little more than 5 m along the lane.
      expect(b.dataset.open - a.dataset.open, id).toBeGreaterThan(4.95);
      expect(b.dataset.open - a.dataset.open, id).toBeLessThan(5.1);
      expect(b.dataset.full! - a.dataset.full!, id).toBeGreaterThan(4.9);
      expect(a.model, id).toEqual(b.model);
    }
    expect(after.find((x) => x.modelPath === 'EL')).toEqual(before.find((x) => x.modelPath === 'EL'));
  });

  it('a stop bar that does not reach a lane is reported as such, and the lane measured from abreast of it', () => {
    const g = clone(G);
    // Shrink the westbound bar to 1.2 m either side of the through lane, so it reaches neither turn lane.
    const bar = stopBarOfRole(g, 'stop.WB')!;
    const xs = bar.ring.map((p) => p[0]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y = project(bar.ring, pathOfModel(g, 'WB0')!.xy[90]).xy[1];
    bar.ring = [
      [x0, y - 1.2],
      [x1, y - 1.2],
      [x1, y + 1.2],
      [x0, y + 1.2],
      [x0, y - 1.2],
    ];
    const wr = createReview(g)
      .bays()
      .find((x) => x.modelPath === 'WR')!;
    expect(wr.dataset.stopIs).toMatch(/abreast of stop\.WB/);
    expect(
      Math.abs(
        wr.dataset.open -
          createReview(G)
            .bays()
            .find((x) => x.modelPath === 'WR')!.dataset.open,
      ),
    ).toBeLessThan(0.6);
  });

  it('a dataset without the features a section needs gets that section marked, not a failed review', () => {
    const g = clone(G);
    g.layers.stopBars.features = [];
    g.layers.curbs.features = [];
    const text = createReview(g).buildReview();
    expect(text).toMatch(/## Along southbound Sweetwater\n\nNot taken: no stop bar with the role stop\.SB\.rr\./);
    expect(text).toMatch(/## The westbound right-turn lane on the curb of the east approach\n\nNot taken: /);
    expect(text).toMatch(/## Leg directions\n\nNot taken: no stop bar with the role stop\.EB\./);
    expect(text).toMatch(/## Topology and units\n\n16 directed paths/);
  });
});

describe('reference geometry: terrain', () => {
  const T = withTerrain(G, 40);
  const R = createReview(T);

  it('heights are null exactly where a path is outside the terrain, and never zero in place of unknown', () => {
    for (const p of T.layers.paths.features) {
      const hs = T.terrain!.pathHeights[p.name];
      expect(hs.length, p.name).toBe(Math.floor(polylineLength(p.xy)) + 1);
      hs.forEach((h, k) =>
        expect(h === null, `${p.name} at ${k} m`).toBe(!insideTerrain(pointAt(p.xy, k).xy, T.terrain!)),
      );
      expect(
        hs.filter((h) => h === 0),
        p.name,
      ).toEqual([]);
    }
  });

  it('reports how much of each path lies outside it', () => {
    const rows = R.terrain();
    const sb = rows.find((x) => x.path === 'Southbound Sweetwater')!;
    // The synthetic southbound path runs from 88.1 m north of the crossing to 111.9 m south of it; 40 m either side
    // is covered.
    expect(sb.outside).toBeGreaterThan(sb.length - 80 - 1);
    expect(sb.outside).toBeLessThan(sb.length - 80 + 1);
    expect(rows.find((x) => x.path === 'Temple right')!.outside).toBe(0);
  });

  it('finds the crest where the synthetic ridge is: 2 m south of the rails', () => {
    for (const name of ['Southbound Sweetwater', 'Northbound Sweetwater']) {
      const c = R.terrain().find((x) => x.path === name)!.crest!;
      expect(Math.abs(c.fromTrackCentre - -SYNTHETIC_RIDGE_Y), name).toBeLessThan(0.75);
      expect(c.height, name).toBeGreaterThan(1.6);
    }
  });

  it('reports the recorded disagreement between the terrain and the rails', () => {
    expect(R.trackBed()).toMatchObject({ n: 4, median: SYNTHETIC_RIDGE_Y, width: 4 });
    expect(R.buildReview()).toMatch(
      /the centre of the bed lies 2\.00 m toward -Y of the centreline of the dataset's rails/,
    );
  });
});
