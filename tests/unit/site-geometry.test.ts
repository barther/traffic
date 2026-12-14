// The site's ground and lane model (src/site/terrain.ts, src/site/roadway.ts), on made-up inputs with known answers:
// heights and grades of a plane, a grid decoded in either row order, lanes whose opening, taper and full-width
// length are set by construction, and stop bars and lines that follow from them. The real site data has its own
// checks (tests/unit/site-data.test.ts).
import { describe, expect, it } from 'vitest';
import {
  FULL_WIDTH,
  alignment,
  buildRoadway,
  laneLengths,
  laneOf,
  locate,
  stationOf,
  valueAt,
  width,
  type LaneSpec,
  type Provenance,
  type RoadwaySpec,
} from '../../src/site/roadway.ts';
import {
  decodeTerrain,
  gradeAlong,
  gradientAt,
  heightAt,
  inside,
  profile,
  type TerrainGrid,
} from '../../src/site/terrain.ts';

/** A plane z = 300 + 0.02 x - 0.05 y on a 2 m grid over [-20, 20] squared. */
function plane(): TerrainGrid {
  const nx = 21;
  const ny = 21;
  const heights = new Float32Array(nx * ny);
  for (let iy = 0; iy < ny; iy++)
    for (let ix = 0; ix < nx; ix++) heights[iy * nx + ix] = 300 + 0.02 * (-20 + ix * 2) - 0.05 * (-20 + iy * 2);
  return { x0: -20, y0: -20, cell: 2, nx, ny, heights };
}

describe('site terrain', () => {
  const t = plane();

  it('interpolates a plane exactly, between and on its nodes', () => {
    for (const [x, y] of [
      [0, 0],
      [3.3, -7.9],
      [-20, 20],
      [19.99, -19.99],
    ])
      expect(heightAt(t, x, y)).toBeCloseTo(300 + 0.02 * x - 0.05 * y, 4);
  });

  it('holds the edge value outside the grid, and says what is inside', () => {
    expect(heightAt(t, 500, 0)).toBeCloseTo(heightAt(t, 20, 0), 6);
    expect(inside(t, 20, -20)).toBe(true);
    expect(inside(t, 20.01, 0)).toBe(false);
  });

  it('gives the slope east and north, and the grade along a direction of travel', () => {
    const [gx, gy] = gradientAt(t, 1, 1);
    expect(gx).toBeCloseTo(0.02, 5);
    expect(gy).toBeCloseTo(-0.05, 5);
    // Heading north on this plane is 5% downhill; heading south, 5% uphill; heading east, 2% uphill.
    expect(gradeAlong(t, 0, 0, 0, 1)).toBeCloseTo(-0.05, 5);
    expect(gradeAlong(t, 0, 0, 0, -3)).toBeCloseTo(0.05, 5);
    expect(gradeAlong(t, 0, 0, 5, 0)).toBeCloseTo(0.02, 5);
  });

  it('samples a profile along a line at a fixed spacing, ending on its last point', () => {
    const p = profile(
      t,
      [
        [0, -10],
        [0, 10],
        [6, 10],
      ],
      1,
    );
    expect(p[0]).toMatchObject({ s: 0, x: 0, y: -10 });
    expect(p[p.length - 1].s).toBeCloseTo(26, 9);
    expect(p[p.length - 1].z).toBeCloseTo(300 + 0.02 * 6 - 0.05 * 10, 4);
    for (let i = 1; i < p.length - 1; i++) expect(p[i].s - p[i - 1].s).toBeCloseTo(1, 9);
  });

  it('decodes centimetre integers above z0 in either stored row order, always south first in memory', () => {
    const nx = 3;
    const ny = 2;
    // South row 1.00, 2.00, 3.00 m above z0; north row 10.00, 20.00, 30.00.
    const south = [100, 200, 300];
    const north = [1000, 2000, 3000];
    const bytes = (rows: number[][]): ArrayBuffer => {
      const b = new ArrayBuffer(nx * ny * 2);
      const v = new DataView(b);
      rows.flat().forEach((n, i) => v.setInt16(i * 2, n, true));
      return b;
    };
    const meta = { x0: 0, y0: 0, cell: 1, nx, ny, z0: 300 };
    const a = decodeTerrain(bytes([south, north]), { ...meta, rowOrder: 'south-first' });
    const b = decodeTerrain(bytes([north, south]), { ...meta, rowOrder: 'north-first' });
    expect([...a.heights]).toEqual([301, 302, 303, 310, 320, 330]);
    expect([...b.heights]).toEqual([...a.heights]);
    expect(heightAt(a, 2, 1)).toBe(330);
    expect(() => decodeTerrain(new ArrayBuffer(4), { ...meta, rowOrder: 'south-first' })).toThrow(/expected 12/);
  });
});

const P: Provenance = { basis: 'estimated', sources: ['test'], note: 'made up for the test' };

/**
 * A straight east-west road, alignment along y = 0 from x = 0 to x = 200. Eastbound (travel +1) on the south side:
 * a through lane 3.6 m wide for the whole length, stopping at station 150, and a right-turn lane south of it that
 * opens at station 60, reaches its 3.4 m width at station 90 and stops at station 148. Westbound on the north side.
 */
function spec(): RoadwaySpec {
  const through: LaneSpec = {
    id: 'eb',
    kind: 'through',
    travel: 1,
    a: [
      [0, 0],
      [200, 0],
    ],
    b: [
      [0, -3.6],
      [200, -3.6],
    ],
    stop: 150,
    markA: { color: 'yellow', style: 'double' },
    provenance: P,
  };
  const right: LaneSpec = {
    id: 'eb-right',
    kind: 'right',
    travel: 1,
    a: [
      [60, -3.6],
      [150, -3.6],
    ],
    b: [
      [60, -3.6],
      [90, -7.0],
      [150, -7.0],
    ],
    stop: 148,
    stopBarWidth: 0.5,
    markA: { color: 'white', style: 'solid' },
    markB: { color: 'white', style: 'solid' },
    provenance: P,
  };
  const wb: LaneSpec = {
    id: 'wb',
    kind: 'through',
    travel: -1,
    a: [
      [0, 0],
      [200, 0],
    ],
    b: [
      [0, 3.6],
      [200, 3.6],
    ],
    stop: 170,
    markB: { color: 'white', style: 'broken' },
    provenance: P,
  };
  return {
    id: 'test-road',
    version: '0.0.1',
    frame: 'test',
    description: 'A straight road for the tests.',
    extent: { x0: 0, y0: -20, x1: 200, y1: 20 },
    alignments: {
      main: {
        name: 'Main',
        points: [
          [0, 0],
          [100, 0],
          [200, 0],
        ],
        provenance: P,
      },
    },
    legs: [{ id: 'west', alignment: 'main', lanes: [through, right, wb] }],
    junctions: [
      {
        id: 'j',
        ring: [
          [150, -8],
          [170, -8],
          [170, 4],
          [150, 4],
        ],
        provenance: P,
      },
    ],
    surfaces: [],
  };
}

describe('site roadway: alignments', () => {
  const al = alignment([
    [0, 0],
    [100, 0],
    [100, 50],
  ]);

  it('measures stations along the line and places offsets to the left of travel', () => {
    expect(al.length).toBe(150);
    expect(locate(al, 40, 2).xy).toEqual([40, 2]);
    expect(locate(al, 40, -3).xy).toEqual([40, -3]);
    // Heading north on the second leg, left is west.
    expect(locate(al, 120, 2).xy[0]).toBeCloseTo(98, 9);
    expect(locate(al, 120, 2).xy[1]).toBeCloseTo(20, 9);
    expect(locate(al, 120).dir).toEqual([0, 1]);
  });

  it('finds the station and offset of a point, the inverse of placing it', () => {
    for (const [s, o] of [
      [10, 1.5],
      [70, -4],
      [130, 3],
    ]) {
      const got = stationOf(al, locate(al, s, o).xy);
      expect(got.s).toBeCloseTo(s, 9);
      expect(got.offset).toBeCloseTo(o, 9);
    }
  });

  it('interpolates a piecewise-linear list and holds its ends', () => {
    const pairs = [
      [60, 0],
      [90, 3.4],
      [150, 3.4],
    ];
    expect(valueAt(pairs, 0)).toBe(0);
    expect(valueAt(pairs, 75)).toBeCloseTo(1.7, 9);
    expect(valueAt(pairs, 200)).toBe(3.4);
  });
});

describe('site roadway: lanes, tapers and storage', () => {
  const r = buildRoadway(spec());

  it('a turn lane has three separate lengths: where it opens, how much is full width, and the taper between', () => {
    const lane = laneOf(r, 'eb-right');
    const L = laneLengths(lane);
    // It opens at station 60 and stops at 148: 88 m. It is 3.0 m wide from 60 + 30 * 3.0 / 3.4 = 86.47, so 61.5 m of
    // it is full width and 26.5 m is taper.
    expect(L.opening).toBeCloseTo(88, 1);
    expect(L.fullWidth!).toBeCloseTo(148 - (60 + (30 * FULL_WIDTH) / 3.4), 1);
    expect(L.taper!).toBeCloseTo(L.opening! - L.fullWidth!, 9);
    expect(L.widthAtStop).toBeCloseTo(3.4, 9);
    expect(width(lane.spec, 60)).toBe(0);
    expect(width(lane.spec, 75)).toBeCloseTo(1.7, 9);
  });

  it('a lane that runs to the edge of the model has no opening to report', () => {
    const L = laneLengths(laneOf(r, 'eb'));
    expect(L.opening).toBeNull();
    expect(L.taper).toBeNull();
    expect(L.fullWidth).toBeCloseTo(150, 1);
  });

  it('moving where the lane reaches full width changes the storage and the taper and not the opening', () => {
    const s = spec();
    s.legs[0].lanes[1].b = [
      [60, -3.6],
      [120, -7.0],
      [150, -7.0],
    ];
    const L = laneLengths(laneOf(buildRoadway(s), 'eb-right'));
    expect(L.opening).toBeCloseTo(88, 1);
    expect(L.fullWidth!).toBeCloseTo(148 - (60 + (60 * FULL_WIDTH) / 3.4), 1);
    expect(L.taper!).toBeGreaterThan(50);
  });

  it('centrelines run in the direction of travel and end at the far end of the lane', () => {
    const eb = laneOf(r, 'eb');
    expect(eb.centre[0]).toEqual([0, -1.8]);
    expect(eb.centre[eb.centre.length - 1]).toEqual([200, -1.8]);
    const wb = laneOf(r, 'wb');
    expect(wb.centre[0]).toEqual([200, 1.8]);
    expect(wb.centre[wb.centre.length - 1]).toEqual([0, 1.8]);
    expect([eb.entry, eb.exit, wb.entry, wb.exit]).toEqual([0, 150, 200, 170]);
  });

  it('a stop bar starts at the stop line and lies beyond it, across its own lane only', () => {
    const bar = r.stopBars.find((b) => b.lane === 'eb-right')!.ring;
    const xs = bar.map((p) => p[0]);
    const ys = bar.map((p) => p[1]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([148, 148.5]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([-7, -3.6]);
    // Westbound travels toward decreasing station: its bar lies on the low side of its stop line.
    const wb = r.stopBars.find((b) => b.lane === 'wb')!.ring.map((p) => p[0]);
    expect([Math.min(...wb), Math.max(...wb)]).toEqual([169.4, 170]);
  });

  it('lines are painted up to the stop line and only where the lane has opened', () => {
    const edge = r.markings.filter((m) => m.kind === 'right');
    expect(edge).toHaveLength(2);
    for (const m of edge) {
      const xs = m.line.map((p) => p[0]);
      expect(Math.max(...xs)).toBe(148);
      expect(Math.min(...xs)).toBeGreaterThan(60);
      expect(Math.min(...xs)).toBeLessThan(64);
    }
    // A double line is two lines either side of the edge; a broken line carries its dash pattern.
    const centre = r.markings.filter((m) => m.color === 'yellow');
    expect(centre.map((m) => m.line[0][1]).sort()).toEqual([-0.11, 0.11]);
    expect(r.markings.find((m) => m.kind === 'through' && m.color === 'white')!.dash).toEqual([3.05, 9.15]);
  });

  it('paves every lane and the junction', () => {
    expect(r.pavement).toHaveLength(4);
    expect(r.lanes.map((l) => l.spec.id)).toEqual(['eb', 'eb-right', 'wb']);
  });

  it('a registration moves every coordinate by the same displacement and changes no length', () => {
    const moved = buildRoadway(spec(), { dx: 0.59, dy: -0.27 });
    r.lanes.forEach((lane, i) => {
      lane.ring.forEach((p, k) => {
        expect(moved.lanes[i].ring[k][0]).toBeCloseTo(p[0] + 0.59, 9);
        expect(moved.lanes[i].ring[k][1]).toBeCloseTo(p[1] - 0.27, 9);
      });
      expect(laneLengths(moved.lanes[i])).toEqual(laneLengths(lane));
    });
    expect(moved.stopBars[0].ring[0][0]).toBeCloseTo(r.stopBars[0].ring[0][0] + 0.59, 9);
    // The description itself is left as it was read.
    expect(moved.spec.alignments.main.points[0]).toEqual([0.59, -0.27]);
    expect(spec().alignments.main.points[0]).toEqual([0, 0]);
  });

  it('refuses a leg on an alignment that does not exist', () => {
    const s = spec();
    s.legs[0].alignment = 'nowhere';
    expect(() => buildRoadway(s)).toThrow(/unknown alignment 'nowhere'/);
  });
});
