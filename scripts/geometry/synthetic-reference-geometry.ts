/**
 * Builds data/reference/synthetic-reference-geometry.json: a reference dataset made from the model's own geometry.
 *
 *   node scripts/geometry/synthetic-reference-geometry.ts          write the dataset
 *   node scripts/geometry/synthetic-reference-geometry.ts --check  exit 1 if the dataset is out of date
 *
 * It exists so that the reference-geometry code (the dataset format, the alignment, the topology checks, the review
 * and the overlay) can be exercised and tested without any geometry of the real intersection. Every coordinate in it
 * is computed from the simulation's drawing paths (src/geometry/paths.ts, bent by warp()) and from the model's
 * constants: it describes the model, not the ground, and is labelled so wherever it is shown.
 *
 * Because it is the model, measuring it against the model must give the model back; tests/unit/reference-geometry
 * .test.ts relies on that, and on known changes made to copies of it showing up as exactly those changes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { warp } from '../../src/geometry/coordinates.ts';
import { geom } from '../../src/geometry/paths.ts';
import {
  MODEL_CROSSING,
  REFERENCE_SCHEMA,
  distance,
  modelToLocal,
  type LayerProvenance,
  type ReferenceGeometry,
  type ReferenceJoin,
  type ReferenceLine,
  type ReferencePath,
  type ReferencePolygon,
  type XY,
} from '../../src/geometry/reference-geometry.ts';
import { buildConstants, buildSwitches, buildTurns, FIXED } from '../../src/simulation/parameters.ts';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const SYNTHETIC = join(ROOT, 'data/reference/synthetic-reference-geometry.json');

const VERSION = '1.0.0';
/** Spacing of the vertices along a path, metres. */
const STEP = 1;
/** The synthetic local frame has its origin on the model's crossing point. */
const ALIGN = { dx: MODEL_CROSSING.x, dy: MODEL_CROSSING.y };

const round = (v: number): number => Math.round(v * 1e6) / 1e6;
/** Straight model coordinates to the synthetic local frame, through the true layout. */
const L = (x: number, y: number): XY => {
  const w = warp(x, y, 0);
  return modelToLocal([w.x, w.y], ALIGN).map(round);
};

export function buildSynthetic(): ReferenceGeometry & Record<string, unknown> {
  const K = buildConstants();
  const T = buildTurns() as Record<string, { stop: number; end: number; to: string; at: number }>;
  const S = buildSwitches() as Record<string, { from: string; at: number }>;

  const provenance = (method: string): LayerProvenance => ({
    sources: ['legacy-model'],
    basis: 'derived',
    condition: 'model',
    confidence: 'n/a',
    unit: 'm',
    method,
    reuse: 'Computed from the model in this repository; no outside source.',
  });

  /** Vertices of a simulation path between two positions, every STEP and at each position in `at`. */
  const along = (path: string, from: number, to: number, at: number[] = []): { c: number; xy: XY }[] => {
    const cs = new Set<number>([from, to, ...at.filter((c) => c > from && c < to)]);
    for (let c = Math.ceil(from / STEP) * STEP; c < to; c += STEP) cs.add(c);
    const sorted = [...cs].sort((a, b) => a - b);
    // Drop a regular vertex that falls within a centimetre of a required one.
    const kept = sorted.filter(
      (c, i) =>
        at.includes(c) ||
        c === from ||
        c === to ||
        !sorted.some((d, j) => j !== i && at.includes(d) && Math.abs(d - c) < 0.01),
    );
    return kept.map((c) => {
      const g = geom(path, c, 1);
      return { c, xy: L(g.x, g.y) };
    });
  };

  // Where each through path is joined: the positions at which a turn leaves it or arrives on it.
  const leaves: Record<string, number[]> = { SB: [], NB: [], EB0: [], WB0: [] };
  for (const [id, s] of Object.entries(S)) if (leaves[s.from] && !['TE', 'TW'].includes(id)) leaves[s.from].push(s.at);
  for (const t of Object.values(T)) leaves[t.to].push(t.at);
  // The eastbound right and the northbound left are lanes of their own in the model; here they open at the edge.
  leaves.EB0.push(0);
  leaves.NB.push(0);
  leaves.NB.push(S.TE.at, FIXED.trMergeExisting);
  leaves.SB.push(S.TW.at, K.tlMerge);

  const through: Record<string, { c: number; xy: XY }[]> = {
    SB: along('SB', 0, K.L, leaves.SB),
    NB: along('NB', 0, K.L, leaves.NB),
    EB0: along('EB0', 0, K.W, leaves.EB0),
    WB0: along('WB0', 0, K.W, leaves.WB0),
  };
  const names: Record<string, string> = {
    SB: 'Southbound Sweetwater',
    NB: 'Northbound Sweetwater',
    EB0: 'Eastbound US 78',
    WB0: 'Westbound US 78',
    EL: 'Eastbound left',
    ER: 'Eastbound right',
    WL: 'Westbound left',
    WR: 'Westbound right',
    NL: 'Northbound left',
    NR: 'Northbound right',
    SR: 'Southbound right',
    SL: 'Southbound left',
    TL: 'Temple left',
    TR: 'Temple right',
    TE: 'Northbound right into Temple',
    TW: 'Southbound left into Temple',
  };
  const paths: ReferencePath[] = [];
  const joins: ReferenceJoin[] = [];
  const vertexAt = (list: { c: number; xy: XY }[], c: number): { index: number; xy: XY } => {
    const index = list.findIndex((v) => v.c === c);
    if (index < 0) throw new Error(`synthetic geometry: no vertex at ${c}`);
    return { index, xy: list[index].xy };
  };
  for (const id of ['SB', 'NB', 'EB0', 'WB0'])
    paths.push({ name: names[id], model: id, xy: through[id].map((v) => v.xy) });

  /** A turn: from a vertex of the path it leaves, along its own drawing path, to a vertex of the path it joins. */
  const turn = (
    id: string,
    start: { path: string; list: { c: number; xy: XY }[]; c: number } | null,
    body: { c: number; xy: XY }[],
    end: { path: string; list: { c: number; xy: XY }[]; c: number } | null,
  ): { c: number; xy: XY }[] => {
    let pts = body;
    if (start) {
      const v = vertexAt(start.list, start.c);
      pts = [{ c: NaN, xy: v.xy }, ...pts.filter((p) => distance(p.xy, v.xy) > 0.5)];
      joins.push({ turn: names[id], endpoint: 'start', sharedPath: names[start.path], vertex: v.index, xy: v.xy });
    }
    if (end) {
      const v = vertexAt(end.list, end.c);
      pts = [...pts.filter((p) => distance(p.xy, v.xy) > 0.5), { c: NaN, xy: v.xy }];
      joins.push({ turn: names[id], endpoint: 'end', sharedPath: names[end.path], vertex: v.index, xy: v.xy });
    }
    paths.push({ name: names[id], model: id, xy: pts.map((p) => p.xy) });
    return pts;
  };
  for (const id of ['EL', 'WL', 'WR', 'NR', 'SR', 'SL']) {
    const s = S[id];
    const t = T[id];
    turn(id, { path: s.from, list: through[s.from], c: s.at }, along(id, s.at, t.end), {
      path: t.to,
      list: through[t.to],
      c: t.at,
    });
  }
  // Lanes of their own in the model: joined to the through path at the edge, with a synthetic 8 m opening.
  turn('ER', { path: 'EB0', list: through.EB0, c: 0 }, along('ER', 8, T.ER.end), {
    path: T.ER.to,
    list: through[T.ER.to],
    c: T.ER.at,
  });
  turn('NL', { path: 'NB', list: through.NB, c: 0 }, along('NL', 8, T.NL.end), {
    path: T.NL.to,
    list: through[T.NL.to],
    c: T.NL.at,
  });
  // Temple Street: one approach lane; the right turn splits from the left turn 2.5 m before the stop line.
  const split = K.tStop - 2.5;
  const tl = turn('TL', null, along('TL', 0, K.tlEnd, [split]), { path: 'SB', list: through.SB, c: K.tlMerge });
  turn('TR', { path: 'TL', list: tl, c: split }, along('TR', split, K.trEnd), {
    path: 'NB',
    list: through.NB,
    c: FIXED.trMergeExisting,
  });
  // Into Temple Street: the southbound left merges into the northbound right's path 20 m along it.
  const te = turn('TE', { path: 'NB', list: through.NB, c: S.TE.at }, along('TE', 0, FIXED.templeExit, [20]), null);
  // TE and TW run along the same line east of the turns; TW reaches TE's 20 m vertex 5.03 m later along its own path.
  turn('TW', { path: 'SB', list: through.SB, c: S.TW.at }, along('TW', 0, 20 + (9.74 - 4.71) - 1), {
    path: 'TE',
    list: te,
    c: 20,
  });

  const line = (name: string, role: string | undefined, pts: number[][]): ReferenceLine => {
    // Long straight pieces are cut every 5 m so that warp() bends them as it bends the paths.
    const xy: XY[] = [];
    pts.forEach((p, i) => {
      if (i) {
        const a = pts[i - 1];
        const n = Math.max(1, Math.ceil(Math.hypot(p[0] - a[0], p[1] - a[1]) / 5));
        for (let k = 1; k <= n; k++) xy.push(L(a[0] + ((p[0] - a[0]) * k) / n, a[1] + ((p[1] - a[1]) * k) / n));
      } else xy.push(L(p[0], p[1]));
    });
    return role ? { name, role, xy } : { name, xy };
  };
  const rect = (name: string, role: string, x0: number, y0: number, x1: number, y1: number): ReferencePolygon => ({
    name,
    role,
    ring: [L(x0, y0), L(x1, y0), L(x1, y1), L(x0, y1), L(x0, y0)],
  });
  /** A quarter-circle corner from (x0, y0) to (x1, y1), bulging toward (cx, cy)'s opposite corner. */
  const corner = (x0: number, y0: number, x1: number, y1: number): number[][] => {
    const out: number[][] = [];
    for (let k = 1; k < 6; k++) {
      const a = (k / 6) * (Math.PI / 2);
      out.push([x0 + (x1 - x0) * Math.sin(a), y1 + (y0 - y1) * Math.cos(a)]);
    }
    return out;
  };
  const nbStopY = K.L - K.nbLine;
  const wbStopX = K.W - K.xWB;
  const BAR = 0.5;

  const dataset = {
    schema: REFERENCE_SCHEMA,
    id: 'synthetic-model-geometry',
    version: VERSION,
    title: 'Synthetic example: the model drawn as a reference dataset',
    description:
      "A synthetic reference dataset computed from the simulation's own drawing paths and constants. It describes the model, not the real intersection: it contains no surveyed, traced or otherwise observed geometry, and comparing it with the model can only give the model back. It exists to exercise and test the reference-geometry format, alignment, checks, review and overlay. Generated by scripts/geometry/synthetic-reference-geometry.ts; do not edit by hand.",
    sources: ['legacy-model'],
    unit: 'm',
    condition: 'model',
    basis: 'derived',
    confidence: 'n/a',
    frame: {
      units: 'm',
      xBearing: 68.97,
      yBearing: 338.97,
      note: "Not georeferenced. The axes are the model's own (x east, y north of its north arrow), with the origin on the model's crossing point.",
    },
    alignment: { type: 'crossing' as const },
    layers: {
      curbs: {
        provenance: provenance(
          "Edges of the pavement the model's ground painter draws (rendering/overhead.ts), with quarter-circle corners.",
        ),
        features: [
          line('US 78 north curb, west of Sweetwater', 'curb.us78.northwest', [
            [-50, 102.6],
            [51.75, 102.6],
            ...corner(51.75, 102.6, 56.75, 97.6),
            [56.75, 97.6],
            [56.75, 0],
          ]),
          line('US 78 north curb, east of Sweetwater', 'curb.us78.northeast', [
            [160, 104.3],
            [104, 104.3],
            [96, 101.2],
            [68.25, 101.2],
            ...corner(68.25, 101.2, 63.25, 96.2),
            [63.25, 96.2],
            [63.25, 78],
          ]),
          line('US 78 south curb, west of Sweetwater', undefined, [
            [-50, 116.7],
            [52.75, 116.7],
            ...corner(52.75, 116.7, 56.75, 120.7),
            [56.75, 120.7],
            [56.75, 200],
          ]),
          line('US 78 south curb, east of Sweetwater', undefined, [
            [160, 118.6],
            [70.9, 118.6],
            ...corner(70.9, 118.6, 66.9, 122.6),
            [66.9, 122.6],
            [66.9, 200],
          ]),
        ],
      },
      rails: {
        provenance: provenance('The two rails the model draws, 0.72 m either side of the centreline of its track.'),
        features: [
          line('North rail', 'rail.north', [
            [-50, 87.38],
            [56.75, 87.38],
            [160, 87.38],
          ]),
          line('South rail', 'rail.south', [
            [-50, 88.82],
            [56.75, 88.82],
            [160, 88.82],
          ]),
        ],
      },
      markings: {
        provenance: provenance("Centre lines and lane lines the model's ground painter draws."),
        features: [
          line('Sweetwater centreline north of the track', 'centreline.sweetwater.north', [
            [60, 75],
            [60, 84.8],
          ]),
          line('Sweetwater centreline south of the track', 'centreline.sweetwater.south', [
            [60, 91.4],
            [60, 101],
          ]),
          line('Eastbound left lane line', 'laneLine.EL', [
            [S.EL.at, 109.3],
            [K.xEB, 109.3],
          ]),
          line('Eastbound right lane line', 'laneLine.ER', [
            [0, 112.9],
            [K.xEB, 112.9],
          ]),
          line('Westbound left lane line', 'laneLine.WL', [
            [K.W - S.WL.at, 107.9],
            [wbStopX, 107.9],
          ]),
          line('Westbound right lane line', 'laneLine.WR', [
            [K.W - S.WR.at, 104.3],
            [wbStopX, 104.3],
          ]),
          line('Northbound left lane line', 'laneLine.NL', [
            [63.4, K.L],
            [63.4, nbStopY],
          ]),
          line('Temple Street centreline', 'centreline.temple', [
            [66, 70],
            [K.W, 70],
          ]),
        ],
      },
      stopBars: {
        provenance: provenance("Half-metre bars whose near edge is the model's stop line for each approach."),
        features: [
          rect('Southbound stop bar before the railroad', 'stop.SB.rr', 56.75, K.rrLine, 60, K.rrLine + BAR),
          rect('Southbound stop bar at US 78', 'stop.SB.us78', 56.75, K.xLine, 60, K.xLine + BAR),
          rect('Northbound stop bar before the railroad', 'stop.NB.rr', 60, K.L - K.nbRR - BAR, 63.25, K.L - K.nbRR),
          rect('Northbound stop bar at US 78', 'stop.NB.us78', 63.4, nbStopY - BAR, 66.9, nbStopY),
          rect('Northbound left stop bar at US 78', 'stop.NL', 60, nbStopY - BAR, 63.4, nbStopY),
          rect('Eastbound stop bar', 'stop.EB', K.xEB, 106.2, K.xEB + BAR, 116.7),
          rect('Westbound stop bar', 'stop.WB', wbStopX - BAR, 101.2, wbStopX, 111.4),
          rect('Temple Street stop bar', 'stop.temple', K.W - K.tStop - BAR, 66.8, K.W - K.tStop, 70),
        ],
      },
      paths: {
        provenance: provenance(
          "The simulation's sixteen drawing paths (geometry/paths.ts, stage 1), a vertex every metre, each turn joined to the paths it leaves and enters at the model's switch and merge positions.",
        ),
        features: paths,
      },
    },
    joins,
  };
  return dataset;
}

/** One point per line; everything else indented. */
export function serialize(dataset: unknown): string {
  return (
    JSON.stringify(dataset, null, 1).replace(/\[\n\s+(-?[\d.e+-]+|null)(,\n\s+(-?[\d.e+-]+|null))*\n\s+\]/g, (m) =>
      m.replace(/\s+/g, '').replace(/,/g, ', '),
    ) + '\n'
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = serialize(buildSynthetic());
  if (process.argv.includes('--check')) {
    if (readFileSync(SYNTHETIC, 'utf8') !== text) {
      console.error(
        'data/reference/synthetic-reference-geometry.json is out of date: run node scripts/geometry/synthetic-reference-geometry.ts',
      );
      process.exit(1);
    }
  } else {
    writeFileSync(SYNTHETIC, text);
    console.log(`Wrote ${SYNTHETIC}`);
  }
}
