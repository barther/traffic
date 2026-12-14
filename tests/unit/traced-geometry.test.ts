// The traced geometry dataset (data/reference/traced-geometry.json): its coordinate frame, its units, its topology,
// its alignment with the model and the generated review. These are software checks of a digitized reference layer;
// they say the dataset is internally consistent and that the repository reads it as the package wrote it. They say
// nothing about whether the tracing matches the ground: nothing in it has been surveyed.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import traced from '../../data/reference/traced-geometry.json' with { type: 'json' };
import {
  REVIEW,
  bays,
  buildReview,
  eastApproachCurb,
  southbound,
  trackBed,
  trackToHighway,
} from '../../scripts/geometry/traced-geometry-review.ts';
import {
  EXPECTED_JOINS,
  MODEL_CROSSING,
  TRACED_MODEL_PATHS,
  checkJoin,
  crossings,
  distance,
  geodeticToLocal,
  insideTerrain,
  localBearing,
  localToModel,
  modelAlignment,
  modelToScene,
  pathGroup,
  pathNamed,
  pointAt,
  polylineLength,
  project,
  topologyProblems,
  tracedCrossing,
  type TracedGeometry,
  type XY,
} from '../../src/geometry/traced.ts';
import { geom } from '../../src/geometry/paths.ts';

const G = traced as unknown as TracedGeometry;
const US_SURVEY_FOOT = 1200 / 3937;

describe('traced geometry: the dataset', () => {
  it('holds the sixteen paths, twenty-two joins and the other layers of the package', () => {
    expect(G.layers.paths.map((p) => p.name).sort()).toEqual(Object.keys(TRACED_MODEL_PATHS).sort());
    expect(G.joins).toHaveLength(22);
    expect(G.layers.curbs).toHaveLength(7);
    expect(G.layers.rails).toHaveLength(2);
    expect(G.layers.markings).toHaveLength(14);
    expect(G.layers.stopBars).toHaveLength(8);
  });

  it('maps each traced path to a different simulation path that the drawing geometry knows', () => {
    const model = Object.values(TRACED_MODEL_PATHS);
    expect(new Set(model).size).toBe(16);
    // geom() returns the origin for a path it does not know.
    for (const m of model) expect(geom(m, 50, 1), m).not.toEqual({ x: 0, y: 0, a: 0 });
  });

  it('holds one travel layer only: no audit copy of the paths to draw twice', () => {
    expect(Object.keys(G.layers).sort()).toEqual(['curbs', 'markings', 'paths', 'rails', 'stopBars']);
  });

  it('records the package files it was built from', () => {
    const files = (traced as { package: { files: Record<string, string> } }).package.files;
    expect(Object.keys(files)).toContain('derived/local-geometry.json');
    for (const sha of Object.values(files)) expect(sha).toMatch(/^[0-9a-f]{64}$/);
  });

  it('states that it is a tracing, existing condition, estimated, low confidence', () => {
    const t = traced as { basis: string; condition: string; confidence: string; description: string };
    expect([t.basis, t.condition, t.confidence]).toEqual(['estimated', 'existing', 'low']);
    expect(t.description).toMatch(/not a survey/);
    expect(t.description).toMatch(/simulation engine does not read this file/);
  });

  it('every stop bar is a closed ring and every line has at least two points', () => {
    for (const b of G.layers.stopBars) expect(b.ring[0], b.name).toEqual(b.ring[b.ring.length - 1]);
    for (const l of [...G.layers.curbs, ...G.layers.rails, ...G.layers.markings, ...G.layers.paths])
      expect(l.xy.length, l.name).toBeGreaterThanOrEqual(2);
  });
});

describe('traced geometry: coordinate frame', () => {
  it('projects every control point from longitude and latitude onto its local coordinates within a millimetre', () => {
    expect(G.controlPoints.length).toBeGreaterThanOrEqual(12);
    for (const c of G.controlPoints) {
      const p = geodeticToLocal(c.lonLat[0], c.lonLat[1], G.frame);
      expect(distance(p, c.xy), `${c.name} vertex ${c.vertex}`).toBeLessThan(0.001);
      // And the control point is the dataset's own vertex.
      const line = c.layer === 'rails' ? G.layers.rails.find((r) => r.name === c.name)! : pathNamed(G, c.name);
      expect(line.xy[c.vertex]).toEqual(c.xy);
    }
  });

  it('the control points reach far enough from the origin to test the rotation and the scale', () => {
    expect(Math.max(...G.controlPoints.map((c) => Math.hypot(c.xy[0], c.xy[1])))).toBeGreaterThan(100);
  });

  it('puts the origin at the origin', () => {
    const p = geodeticToLocal(G.frame.originLonLat[0], G.frame.originLonLat[1], G.frame);
    expect(Math.hypot(p[0], p[1])).toBe(0);
  });

  it('+X bears 068 degrees and +Y bears 338 degrees, as the frame says', () => {
    expect(localBearing(1, 0, G.frame)).toBeCloseTo(G.frame.xBearing, 9);
    expect(localBearing(0, 1, G.frame)).toBeCloseTo(G.frame.yBearing, 9);
    expect([G.frame.xBearing, G.frame.yBearing]).toEqual([68, 338]);
  });

  it('the bearings hold on the ground: a point 100 m north of the origin lands at bearing 0', () => {
    // One degree of latitude is about 110.9 km here; 0.0009 degrees is about 100 m due north.
    const p = geodeticToLocal(G.frame.originLonLat[0], G.frame.originLonLat[1] + 0.0009, G.frame);
    expect(Math.hypot(p[0], p[1])).toBeGreaterThan(99);
    expect(Math.hypot(p[0], p[1])).toBeLessThan(101);
    const b = localBearing(p[0], p[1], G.frame);
    expect(Math.min(b, 360 - b)).toBeLessThan(1e-6);
    // East of the origin lands at bearing 90.
    const e = geodeticToLocal(G.frame.originLonLat[0] + 0.001, G.frame.originLonLat[1], G.frame);
    expect(localBearing(e[0], e[1], G.frame)).toBeCloseTo(90, 2);
  });

  it('is right-handed seen from above: +Y is 90 degrees counter-clockwise from +X', () => {
    // Bearings grow clockwise, so counter-clockwise by 90 is minus 90 in bearing.
    expect((G.frame.xBearing - G.frame.yBearing + 360) % 360).toBe(90);
  });

  it('the Three.js axis order (x, height, -y) keeps the frame right-handed', () => {
    expect(G.frame.threejsXyz).toEqual(['x', 'height', '-y']);
    // Columns: where local x, local y and height go in (X, Y, Z). Determinant +1: a rotation, not a mirror.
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

describe('traced geometry: units', () => {
  it('is in metres', () => expect(G.frame.units).toBe('m'));

  it('local metres and grid US survey feet describe the same lengths, within the grid scale factor', () => {
    for (const p of G.layers.paths) {
      const ratio = polylineLength(p.xy) / (p.gridLengthUSft * US_SURVEY_FOOT);
      expect(Math.abs(ratio - 1), p.name).toBeLessThan(5e-4);
      // Not international feet read as survey feet or metres read as feet: those would be off by far more.
      expect(Math.abs(polylineLength(p.xy) / p.gridLengthUSft - 0.3048), p.name).toBeLessThan(2e-4);
    }
  });

  it('the two rails are a standard gauge apart, within the precision of a tracing', () => {
    const [n, s] = G.layers.rails;
    for (const x of [-80, -40, 0, 40, 80]) {
      const p = n.xy.reduce((best, q) => (Math.abs(q[0] - x) < Math.abs(best[0] - x) ? q : best));
      expect(Math.abs(project(s.xy, p).offset), `near x ${x}`).toBeGreaterThan(1.2);
      expect(Math.abs(project(s.xy, p).offset), `near x ${x}`).toBeLessThan(1.8);
    }
  });
});

describe('traced geometry: topology', () => {
  it('has no structural problems', () => expect(topologyProblems(G)).toEqual([]));

  it('has exactly the twenty-two directed joins', () => {
    expect(G.joins.map((j) => `${j.turn} ${j.endpoint} > ${j.sharedPath}`).sort()).toEqual([...EXPECTED_JOINS].sort());
  });

  it('every join is an exact shared vertex', () => {
    for (const j of G.joins) {
      const turn = pathNamed(G, j.turn).xy;
      const end = j.endpoint === 'start' ? turn[0] : turn[turn.length - 1];
      expect(pathNamed(G, j.sharedPath).xy[j.vertex], `${j.turn} ${j.endpoint}`).toEqual(end);
      expect(j.xy).toEqual(end);
    }
  });

  it('every turn leaves and merges with the flow of the path it joins', () => {
    for (const j of G.joins) expect(checkJoin(G, j).alignment, `${j.turn} ${j.endpoint}`).toBeGreaterThan(0.85);
  });

  it('every turn runs from its origin approach to its destination', () => {
    // A turn named "A to B" starts on (or beside) the A approach and ends on the B departure: its start is nearer
    // the A through path than its end is, and the reverse for B.
    const through: Record<string, string> = {
      North: 'North Travel',
      South: 'South Travel',
      East: 'East Travel',
      West: 'West Travel',
    };
    for (const p of G.layers.paths) {
      if (pathGroup(p.name) === 'through') continue;
      const [from, to] = p.name.replace(' Travel', '').split(' to ');
      const first = p.xy[0];
      const last = p.xy[p.xy.length - 1];
      if (through[from]) {
        const line = pathNamed(G, through[from]).xy;
        expect(Math.abs(project(line, first).offset), `${p.name} start`).toBeLessThan(0.001);
      }
      if (through[to]) {
        const line = pathNamed(G, through[to]).xy;
        expect(Math.abs(project(line, last).offset), `${p.name} end`).toBeLessThan(0.001);
      }
    }
  });

  it('the through paths run the way their names say', () => {
    const heading = (name: string): number => {
      const xy = pathNamed(G, name).xy;
      return localBearing(xy[xy.length - 1][0] - xy[0][0], xy[xy.length - 1][1] - xy[0][1], G.frame);
    };
    const near = (b: number, target: number): boolean => Math.abs(((b - target + 540) % 360) - 180) < 25;
    // "North" on Sweetwater is the frame's +Y (338 degrees), "East" on US 78 its +X (068 degrees).
    expect(near(heading('North Travel'), 338)).toBe(true);
    expect(near(heading('South Travel'), 158)).toBe(true);
    expect(near(heading('East Travel'), 68)).toBe(true);
    expect(near(heading('West Travel'), 248)).toBe(true);
  });

  it('the Temple Street movements connect as the package describes', () => {
    const j = (turn: string, endpoint: string): string =>
      G.joins.find((x) => x.turn === turn && x.endpoint === endpoint)?.sharedPath ?? 'none';
    // One Temple approach: the right turn splits from the left-turn path; one Temple departure: the southbound
    // left merges into the northbound right's path. Temple Street itself has no through path.
    expect(j('Temple to North Travel', 'start')).toBe('Temple to South Travel');
    expect(j('South to Temple Travel', 'end')).toBe('North to Temple Travel');
    expect(j('Temple to South Travel', 'start')).toBe('none');
    expect(j('North to Temple Travel', 'end')).toBe('none');
    // Both Temple approach paths pass the Temple stop bar; the paths into Temple pass no stop bar.
    const bar = G.layers.stopBars.find((b) => b.name === 'stop bar temple')!.ring;
    expect(crossings(pathNamed(G, 'Temple to South Travel').xy, bar).length).toBeGreaterThan(0);
    expect(crossings(pathNamed(G, 'Temple to North Travel').xy, bar).length).toBeGreaterThan(0);
    for (const b of G.layers.stopBars) {
      expect(crossings(pathNamed(G, 'North to Temple Travel').xy, b.ring), b.name).toHaveLength(0);
      expect(crossings(pathNamed(G, 'South to Temple Travel').xy, b.ring), b.name).toHaveLength(0);
    }
  });

  it('both US 78 left-turn bays and both right-turn lanes leave their through path before the stop bar', () => {
    for (const b of bays().filter((x) => x.modelPath !== 'NL')) {
      expect(b.traced.open, b.name).toBeGreaterThan(30);
      expect(b.traced.full, b.name).toBeDefined();
      expect(b.traced.full!, b.name).toBeLessThan(b.traced.open);
    }
  });
});

describe('traced geometry: alignment with the model', () => {
  const a = modelAlignment(G);

  it('puts the traced crossing point on the model crossing point', () => {
    const p = localToModel(tracedCrossing(G), a);
    expect(p[0]).toBeCloseTo(MODEL_CROSSING.x, 9);
    expect(p[1]).toBeCloseTo(MODEL_CROSSING.y, 9);
  });

  it('is a translation and a mirror of Y: lengths are kept, no rotation, no scale', () => {
    const p: XY = [12.5, -7.25];
    const q: XY = [-30, 41];
    const P = localToModel(p, a);
    const Q = localToModel(q, a);
    expect(distance(P, Q)).toBeCloseTo(distance(p, q), 9);
    expect(Q[0] - P[0]).toBeCloseTo(q[0] - p[0], 9);
    expect(Q[1] - P[1]).toBeCloseTo(-(q[1] - p[1]), 9);
  });

  it('the mirror is the model frame, which draws y south: traced north is up the model', () => {
    // Northbound Sweetwater runs toward smaller model y, as the model's own NB path does.
    const nb = pathNamed(G, 'North Travel').xy;
    expect(localToModel(nb[nb.length - 1], a)[1]).toBeLessThan(localToModel(nb[0], a)[1]);
    expect(geom('NB', 150, 1).y).toBeLessThan(geom('NB', 50, 1).y);
    // Eastbound US 78 runs toward larger model x, as EB0 does.
    const eb = pathNamed(G, 'East Travel').xy;
    expect(localToModel(eb[eb.length - 1], a)[0]).toBeGreaterThan(localToModel(eb[0], a)[0]);
  });

  it("the frame axes agree with the model's north arrow within a degree, so no rotation is applied", () => {
    // The model's north arrow is drawn rotated 0.367 rad clockwise (rendering/overhead.ts, camera NUP): model "up"
    // bears 360 - 21.03 degrees. The traced +Y bears 338.
    const modelUp = 360 - (0.367 * 180) / Math.PI;
    expect(Math.abs(modelUp - G.frame.yBearing)).toBeLessThan(1);
  });

  it('the whole tracing lands inside the ground sheet of the 3D scene', () => {
    const all = [
      ...G.layers.curbs.flatMap((l) => l.xy),
      ...G.layers.rails.flatMap((l) => l.xy),
      ...G.layers.markings.flatMap((l) => l.xy),
      ...G.layers.paths.flatMap((l) => l.xy),
      ...G.layers.stopBars.flatMap((l) => l.ring),
    ].map((p) => modelToScene(localToModel(p, a)));
    // The sheet is 282.5 by 240 m, centred on scene (21.25, 0).
    for (const p of all) {
      expect(Math.abs(p[0] - 21.25)).toBeLessThan(141.25);
      expect(Math.abs(p[1])).toBeLessThan(120);
    }
  });
});

describe('traced geometry: terrain', () => {
  it('heights are sampled every metre along every path, null exactly where the path is outside the mesh', () => {
    const T = G.terrain;
    for (const p of G.layers.paths) {
      const hs = T.pathHeights[p.name];
      expect(hs.length, p.name).toBe(Math.floor(polylineLength(p.xy)) + 1);
      hs.forEach((h, k) => {
        expect(h === null, `${p.name} at ${k} m`).toBe(!insideTerrain(pointAt(p.xy, k).xy, T));
      });
    }
  });

  it('six paths run beyond the mesh, as the package says', () => {
    const outside = G.layers.paths.filter((p) => G.terrain.pathHeights[p.name].includes(null)).map((p) => p.name);
    expect(outside.sort()).toEqual(
      [
        'East Travel',
        'East to South Travel',
        'North Travel',
        'North to West Travel',
        'South Travel',
        'West Travel',
      ].sort(),
    );
  });

  it('an unknown height is never zero', () => {
    for (const hs of Object.values(G.terrain.pathHeights)) expect(hs.filter((h) => h === 0)).toEqual([]);
  });

  it('the terrain and the tracing disagree across the track by a recorded amount, well under a lane width', () => {
    const tb = trackBed();
    expect(tb.n).toBeGreaterThan(20);
    expect(Math.abs(tb.median)).toBeGreaterThan(1);
    expect(Math.abs(tb.median)).toBeLessThan(2);
  });
});

describe('traced geometry: the generated review', () => {
  it('docs/engineering/traced-geometry-review.md is current (node scripts/geometry/traced-geometry-review.ts)', () => {
    expect(readFileSync(REVIEW, 'utf8')).toBe(buildReview());
  });

  it('says what it is', () => {
    const text = buildReview();
    expect(text).toMatch(/Nothing was surveyed or checked in the field/);
    expect(text).toMatch(/no simulation was run/);
    expect(text).toMatch(/No model value was changed/);
  });

  // The differences below are the findings the review reports. They are pinned so that a change to the dataset, the
  // model geometry or the way a figure is taken shows up here and is looked at, not so that they stay true.
  it('the rails are where the model has them, by construction of the alignment', () => {
    const rows = southbound();
    for (const what of ['North rail', 'South rail']) {
      const r = rows.find((x) => x.what === what)!;
      expect(Math.abs(r.traced! - r.model!), what).toBeLessThan(0.05);
    }
  });

  it('reports the traced southbound stop bar at US 78 about 4 m nearer the track than the model stop line', () => {
    const r = southbound().find((x) => x.what === 'Stop line at US 78')!;
    expect(r.traced! - r.model!).toBeGreaterThan(-4.7);
    expect(r.traced! - r.model!).toBeLessThan(-3.7);
  });

  it("reports the model's 33 ft between its clearance zone and the US 78 curb line, on the tracing too", () => {
    const r = trackToHighway().find((x) => x.what.startsWith('Edge of the track clearance zone (as above)'))!;
    expect(Math.abs(r.traced / 0.3048 - 33)).toBeLessThan(2);
    expect(Math.abs(r.model! / 0.3048 - 33)).toBeLessThan(0.2);
  });

  it('reports the westbound right-turn lane as mostly taper on the traced curb', () => {
    const c = eastApproachCurb();
    expect(c.opens).toBeGreaterThan(40);
    expect(c.gained(3.0)!).toBeLessThan(25);
    expect(c.gained(3.3)!).toBeLessThan(c.gained(3.0)!);
  });
});
