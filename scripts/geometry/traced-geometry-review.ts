/**
 * Builds docs/engineering/traced-geometry-review.md: the traced geometry (data/reference/traced-geometry.json)
 * measured against the model geometry the simulation uses (data/geometry/model-geometry.json through
 * src/simulation/parameters.ts, and the drawing paths of src/geometry/paths.ts).
 *
 *   node scripts/geometry/traced-geometry-review.ts          write the review
 *   node scripts/geometry/traced-geometry-review.ts --check  exit 1 if the review is out of date
 *
 * The review is generated so that it cannot drift from the two datasets: tests/unit/traced-geometry.test.ts fails when
 * it is stale. It runs no simulation and changes no input. Every figure in it is a distance between two digitized
 * lines, or between two model constants; none is a field measurement.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import traced from '../../data/reference/traced-geometry.json' with { type: 'json' };
import { SK } from '../../src/geometry/coordinates.ts';
import { geom } from '../../src/geometry/paths.ts';
import {
  checkJoin,
  crossings,
  distance,
  insideTerrain,
  localBearing,
  modelAlignment,
  pathNamed,
  pointAt,
  polylineLength,
  project,
  stationOfVertex,
  topologyProblems,
  tracedCrossing,
  TRACED_MODEL_PATHS,
  type TracedGeometry,
  type XY,
} from '../../src/geometry/traced.ts';
import { buildConstants, buildSwitches, buildTurns, DATA_VERSIONS, FIXED } from '../../src/simulation/parameters.ts';
import { SIMULATION_VERSION } from '../../src/simulation/version.ts';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const REVIEW = join(ROOT, 'docs/engineering/traced-geometry-review.md');

const G = traced as unknown as TracedGeometry;
const K = buildConstants();
const TURNS = buildTurns() as Record<string, { stop: number; end: number }>;
/** Where a vehicle leaves a through path; ER and NL have no entry (they are lanes of their own in the model). */
const SWITCHES = buildSwitches() as Record<string, { from: string; at: number }>;

const FT = 0.3048;
/** Lateral offset, metres, at which the review counts a turn lane as fully clear of the lane it left (10 ft). */
export const FULL_OFFSET = 3.0;
/** Distance from a rail to the edge of the model's track clearance zone: (trkS - trkN) / 2 less half the gauge. */
const MODEL_RAILS = [87.38, 88.82];
const MODEL_TRACK_CENTRE = (K.trkN + K.trkS) / 2;
const CLEARANCE_FROM_RAIL = K.trkS - MODEL_RAILS[1];

// ---------------------------------------------------------------------------------------------------------------
// Traced features
// ---------------------------------------------------------------------------------------------------------------

const P = (name: string): XY[] => pathNamed(G, name).xy;
const named = <T extends { name: string }>(list: T[], name: string): T => {
  const f = list.find((x) => x.name === name);
  if (!f) throw new Error(`no traced feature '${name}'`);
  return f;
};
const bar = (name: string): XY[] => named(G.layers.stopBars, name).ring;
const rail = (name: string): XY[] => named(G.layers.rails, name).xy;
const marking = (name: string): XY[] => named(G.layers.markings, name).xy;
const curb = (name: string): XY[] => named(G.layers.curbs, name).xy;

/** Station on the path of its first crossing of the line, or undefined when it does not cross it. */
const firstCrossing = (path: XY[], line: XY[]): number | undefined => crossings(path, line)[0]?.station;
const must = (x: number | undefined, what: string): number => {
  if (x === undefined) throw new Error(`traced geometry: ${what}`);
  return x;
};
const centroid = (ring: XY[]): XY => {
  const pts = ring.slice(0, -1);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
};
/** Station on the path abreast of a stop bar it does not cross. */
const abreast = (path: XY[], ring: XY[]): number => project(path, centroid(ring)).station;
const joinStation = (turn: string, endpoint: string): number => {
  const j = G.joins.find((x) => x.turn === turn && x.endpoint === endpoint);
  if (!j) throw new Error(`no join for ${turn} ${endpoint}`);
  return stationOfVertex(P(j.sharedPath), j.vertex);
};

// ---------------------------------------------------------------------------------------------------------------
// Model polylines: the drawing paths sampled in straight model coordinates
// ---------------------------------------------------------------------------------------------------------------

const modelLine = (path: string, from: number, to: number): XY[] => {
  const out: XY[] = [];
  const n = Math.max(1, Math.round((to - from) / 0.1));
  for (let i = 0; i <= n; i++) {
    const g = geom(path, from + ((to - from) * i) / n, 1);
    out.push([g.x, g.y]);
  }
  return out;
};

// ---------------------------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------------------------

const m = (x: number | undefined, digits = 1): string =>
  x === undefined || Number.isNaN(x) ? 'n/a' : x.toFixed(digits);
const ft = (x: number | undefined): string => (x === undefined || Number.isNaN(x) ? 'n/a' : (x / FT).toFixed(0));
const mft = (x: number | undefined): string => (x === undefined ? 'not traced' : `${m(x)} m (${ft(x)} ft)`);
const signed = (x: number | undefined): string =>
  x === undefined || Number.isNaN(x)
    ? 'n/a'
    : Math.abs(x) < 0.05
      ? '0.0'
      : (x >= 0 ? '+' : '-') + Math.abs(x).toFixed(1);

function table(head: string[], rows: string[][]): string {
  return [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

export interface Row {
  what: string;
  model: number | undefined;
  traced: number | undefined;
  note?: string;
}

const compare = (rows: Row[], modelHead: string, tracedHead: string): string =>
  table(
    ['Feature', modelHead, tracedHead, 'Traced minus model, m', 'How the traced figure is taken'],
    rows.map((r) => [
      r.what,
      r.model === undefined ? 'none' : m(r.model),
      r.traced === undefined ? 'not traced' : m(r.traced),
      r.model === undefined || r.traced === undefined ? 'n/a' : signed(r.traced - r.model),
      r.note ?? '',
    ]),
  );

// ---------------------------------------------------------------------------------------------------------------
// Measurements
// ---------------------------------------------------------------------------------------------------------------

/** Positions along southbound Sweetwater, metres beyond the centreline of the track (negative: before it). */
export function southbound(): Row[] {
  const S = P('South Travel');
  const nr = must(firstCrossing(S, rail('north rail')), 'South Travel does not cross the north rail');
  const sr = must(firstCrossing(S, rail('south rail')), 'South Travel does not cross the south rail');
  const c = (nr + sr) / 2;
  const rel = (s: number | undefined): number | undefined => (s === undefined ? undefined : s - c);
  const wb = geom('WB0', K.W - 58.4, 1).y;
  const eb = geom('EB0', 58.4, 1).y;
  return [
    {
      what: 'Southbound left into Temple Street leaves the path',
      model: SWITCHES.TW.at - MODEL_TRACK_CENTRE,
      traced: rel(joinStation('South to Temple Travel', 'start')),
      note: 'Join of South to Temple Travel',
    },
    {
      what: 'Temple Street left turn joins the path',
      model: K.tlMerge - MODEL_TRACK_CENTRE,
      traced: rel(joinStation('Temple to South Travel', 'end')),
      note: 'Join of Temple to South Travel',
    },
    {
      what: 'Stop line before the railroad',
      model: K.rrLine - MODEL_TRACK_CENTRE,
      traced: rel(firstCrossing(S, bar('stop bar south RR'))),
      note: 'Near edge of "stop bar south RR"',
    },
    {
      what: 'North rail',
      model: MODEL_RAILS[0] - MODEL_TRACK_CENTRE,
      traced: rel(nr),
      note: 'Crossing of "north rail"',
    },
    {
      what: 'South rail',
      model: MODEL_RAILS[1] - MODEL_TRACK_CENTRE,
      traced: rel(sr),
      note: 'Crossing of "south rail"',
    },
    {
      what: 'Southbound right turn leaves the path',
      model: SWITCHES.SR.at - MODEL_TRACK_CENTRE,
      traced: rel(joinStation('South to West Travel', 'start')),
      note: 'Join of South to West Travel',
    },
    {
      what: 'Southbound left turn leaves the path',
      model: SWITCHES.SL.at - MODEL_TRACK_CENTRE,
      traced: rel(joinStation('South to East Travel', 'start')),
      note: 'Join of South to East Travel',
    },
    {
      what: 'Stop line at US 78',
      model: K.xLine - MODEL_TRACK_CENTRE,
      traced: rel(firstCrossing(S, bar('stop bar south 78'))),
      note: 'Near edge of "stop bar south 78"',
    },
    {
      what: 'Westbound US 78 through path crosses',
      model: wb - MODEL_TRACK_CENTRE,
      traced: rel(firstCrossing(S, P('West Travel'))),
      note: 'Crossing of West Travel',
    },
    {
      what: 'Eastbound US 78 through path crosses',
      model: eb - MODEL_TRACK_CENTRE,
      traced: rel(firstCrossing(S, P('East Travel'))),
      note: 'Crossing of East Travel',
    },
    {
      what: 'Northbound stop line at US 78 (far side of the intersection)',
      model: K.L - K.nbLine - MODEL_TRACK_CENTRE,
      traced: rel(abreast(S, bar('stop bar north 78'))),
      note: 'Abreast of "stop bar north 78"',
    },
  ];
}

/** Positions along northbound Sweetwater, metres before the centreline of the track (negative: beyond it). */
export function northbound(): Row[] {
  const N = P('North Travel');
  const nr = must(firstCrossing(N, rail('north rail')), 'North Travel does not cross the north rail');
  const sr = must(firstCrossing(N, rail('south rail')), 'North Travel does not cross the south rail');
  const c = (nr + sr) / 2;
  const rel = (s: number | undefined): number | undefined => (s === undefined ? undefined : c - s);
  const modelCentre = (K.nbTrkA + K.nbTrkB) / 2;
  const left = crossings(P('North to West Travel'), bar('stop bar north to west'))[0];
  return [
    {
      what: 'Left-turn lane opens',
      model: undefined,
      traced: rel(joinStation('North to West Travel', 'start')),
      note: 'Join of North to West Travel. The model gives the left turn its own lane from the edge of the model',
    },
    {
      what: 'Stop line at US 78, left-turn lane',
      model: modelCentre - TURNS.NL.stop,
      traced: left ? rel(project(N, left.xy).station) : undefined,
      note: 'Near edge of "stop bar north to west", carried onto North Travel',
    },
    {
      what: 'Stop line at US 78, through and right lane',
      model: modelCentre - K.nbLine,
      traced: rel(firstCrossing(N, bar('stop bar north 78'))),
      note: 'Near edge of "stop bar north 78"',
    },
    {
      what: 'Stop point before the railroad',
      model: modelCentre - K.nbRR,
      traced: rel(firstCrossing(N, bar('stop bar north RR'))),
      note: 'Near edge of "stop bar north RR"',
    },
    {
      what: 'South rail',
      model: MODEL_RAILS[1] - MODEL_TRACK_CENTRE,
      traced: rel(sr),
      note: 'Crossing of "south rail"',
    },
    {
      what: 'North rail',
      model: MODEL_RAILS[0] - MODEL_TRACK_CENTRE,
      traced: rel(nr),
      note: 'Crossing of "north rail"',
    },
    {
      what: 'Northbound right into Temple Street leaves the path',
      model: modelCentre - SWITCHES.TE.at,
      traced: rel(joinStation('North to Temple Travel', 'start')),
      note: 'Join of North to Temple Travel',
    },
    {
      what: 'Temple Street right turn joins the path (stop control, stages 1 to 3)',
      model: modelCentre - FIXED.trMergeExisting,
      traced: rel(joinStation('Temple to North Travel', 'end')),
      note: 'Join of Temple to North Travel',
    },
  ];
}

/**
 * Where a traced curb stops running along US 78 and starts to curve into Sweetwater: walking toward Sweetwater, the
 * vertex before the first segment that turns more than 15 degrees from the westbound through path.
 */
function tangentPoint(curbLine: XY[], towardEnd: boolean): XY {
  const W = P('West Travel');
  const pts = towardEnd ? curbLine : [...curbLine].reverse();
  // Only the run along US 78: vertices within 8 m of the westbound path.
  let started = false;
  for (let i = 1; i < pts.length; i++) {
    const near = Math.abs(project(W, pts[i - 1]).offset) < 8;
    if (!near) {
      if (started) return pts[i - 1];
      continue;
    }
    started = true;
    const d = pointAt(W, project(W, pts[i - 1]).station).dir;
    const seg = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]];
    const cos = Math.abs(seg[0] * d[0] + seg[1] * d[1]) / Math.hypot(seg[0], seg[1]);
    if (cos < Math.cos((15 * Math.PI) / 180)) return pts[i - 1];
  }
  throw new Error('traced curb has no corner');
}

export interface TrackToHighway {
  what: string;
  traced: number;
  model: number | undefined;
}

/** Candidate readings of "between tracks and highway" along the southbound path. */
export function trackToHighway(): TrackToHighway[] {
  const S = P('South Travel');
  const nr = must(firstCrossing(S, rail('north rail')), 'north rail');
  const sr = must(firstCrossing(S, rail('south rail')), 'south rail');
  const stop = must(firstCrossing(S, bar('stop bar south 78')), 'stop bar south 78');
  // The north curb line of US 78 carried straight across the mouth of Sweetwater.
  const a = tangentPoint(curb('northwest curb'), true);
  const b = tangentPoint(curb('northeast curb 1'), true);
  const edge = must(firstCrossing(S, [a, b]), 'the southbound path does not reach the US 78 curb line');
  const wb = must(firstCrossing(S, P('West Travel')), 'West Travel');
  const modelWb = geom('WB0', K.W - 58.4, 1).y;
  return [
    {
      what: 'South rail to the near edge of the southbound stop bar',
      traced: stop - sr,
      model: K.xLine - MODEL_RAILS[1],
    },
    {
      what: 'Centreline of the track to the near edge of the stop bar',
      traced: stop - (nr + sr) / 2,
      model: K.xLine - MODEL_TRACK_CENTRE,
    },
    { what: 'North rail to the near edge of the stop bar', traced: stop - nr, model: K.xLine - MODEL_RAILS[0] },
    {
      what: `Edge of the track clearance zone as the model defines it (south rail + ${m(CLEARANCE_FROM_RAIL, 2)} m) to the near edge of the stop bar`,
      traced: stop - sr - CLEARANCE_FROM_RAIL,
      model: K.xLine - K.trkS,
    },
    {
      what: 'South rail to the north curb line of US 78 carried across Sweetwater',
      traced: edge - sr,
      model: K.boxN - MODEL_RAILS[1],
    },
    {
      what: 'Edge of the track clearance zone (as above) to that curb line',
      traced: edge - sr - CLEARANCE_FROM_RAIL,
      model: K.boxN - K.trkS,
    },
    {
      what: 'South rail to the centre of the westbound through path',
      traced: wb - sr,
      model: modelWb - MODEL_RAILS[1],
    },
    { what: 'Near edge of the stop bar to the US 78 curb line', traced: edge - stop, model: K.boxN - K.xLine },
  ];
}

/** Stop bar to stop bar across the US 78 intersection. */
export function intersectionSize(): Row[] {
  const S = P('South Travel');
  const E = P('East Travel');
  const W = P('West Travel');
  const N = P('North Travel');
  const sb = must(firstCrossing(S, bar('stop bar south 78')), 'stop bar south 78');
  const eb = must(firstCrossing(E, bar('stop bar 78E')), 'stop bar 78E');
  const wb = must(firstCrossing(W, bar('stop bar 78W')), 'stop bar 78W');
  const nb = must(firstCrossing(N, bar('stop bar north 78')), 'stop bar north 78');
  const width = (ring: XY[]): number => Math.max(distance(ring[0], ring[1]), distance(ring[1], ring[2]));
  return [
    {
      what: 'Southbound stop line to the northbound stop line, along the southbound path',
      model: K.L - K.nbLine - K.xLine,
      traced: abreast(S, bar('stop bar north 78')) - sb,
      note: 'Near edge of "stop bar south 78" to abreast of "stop bar north 78"',
    },
    {
      what: 'Eastbound stop line to the westbound stop line, along the eastbound path',
      model: K.boxW,
      traced: abreast(E, bar('stop bar 78W')) - eb,
      note: 'Near edge of "stop bar 78E" to abreast of "stop bar 78W"',
    },
    {
      what: 'Eastbound stop line to the southbound path',
      model: 58.4 - K.xEB,
      traced: must(firstCrossing(E, S), 'East Travel does not cross South Travel') - eb,
      note: 'Near edge of "stop bar 78E" to the crossing of South Travel',
    },
    {
      what: 'Westbound stop line to the northbound path',
      model: K.W - K.xWB - geom('NB', K.L - geom('WB0', K.xWB, 1).y, 1).x,
      traced: must(firstCrossing(W, N), 'West Travel does not cross North Travel') - wb,
      note: 'Near edge of "stop bar 78W" to the crossing of North Travel',
    },
    {
      what: 'Northbound stop line to the eastbound through path',
      model: K.L - K.nbLine - geom('EB0', 65.15, 1).y,
      traced: must(firstCrossing(N, E), 'North Travel does not cross East Travel') - nb,
      note: 'Near edge of "stop bar north 78" to the crossing of East Travel',
    },
    {
      what: 'Width of the southbound stop bar at US 78',
      model: undefined,
      traced: width(bar('stop bar south 78')),
      note: 'Long side of "stop bar south 78". The model has one southbound lane at the stop line',
    },
  ];
}

export interface Bay {
  name: string;
  modelPath: string;
  /** Opening of the bay to the stop line, along the turning path. */
  model: { open: number | undefined; full: number | undefined };
  traced: { open: number; full: number | undefined; stopIs: string; laneLine: number | undefined };
}

/**
 * Distance before the stop line at which the turning path first stands FULL_OFFSET or more to the side of the path it
 * left, and stays there to the stop line.
 */
function fullOffsetBeforeStop(turn: XY[], parent: XY[], stop: number): number | undefined {
  let from: number | undefined;
  for (let s = 0; s <= stop; s += 0.05) {
    const off = Math.abs(project(parent, pointAt(turn, s).xy).offset);
    if (off >= FULL_OFFSET) from ??= s;
    else from = undefined;
  }
  return from === undefined ? undefined : stop - from;
}

export function bays(): Bay[] {
  const out: Bay[] = [];
  const defs = [
    {
      name: 'Eastbound left',
      traced: 'East to North Travel',
      parent: 'East Travel',
      bar: 'stop bar 78E',
      line: '78 east to north',
      model: 'EL',
      modelParent: 'EB0',
    },
    {
      name: 'Eastbound right',
      traced: 'East to South Travel',
      parent: 'East Travel',
      bar: 'stop bar 78E',
      line: '78 east to south',
      model: 'ER',
      modelParent: 'EB0',
    },
    {
      name: 'Westbound left',
      traced: 'West to South Travel',
      parent: 'West Travel',
      bar: 'stop bar 78W',
      line: '78 west to south',
      model: 'WL',
      modelParent: 'WB0',
    },
    {
      name: 'Westbound right',
      traced: 'West to North Travel',
      parent: 'West Travel',
      bar: 'stop bar 78W',
      line: '78 west to north',
      model: 'WR',
      modelParent: 'WB0',
    },
    {
      name: 'Northbound left',
      traced: 'North to West Travel',
      parent: 'North Travel',
      bar: 'stop bar north to west',
      line: 'sweetwater north to west',
      model: 'NL',
      modelParent: 'NB',
    },
  ] as const;
  for (const d of defs) {
    const turn = P(d.traced);
    const parent = P(d.parent);
    const crossed = firstCrossing(turn, bar(d.bar));
    const stop = crossed ?? abreast(turn, bar(d.bar));
    const sw = SWITCHES[d.model] as { from: string; at: number } | undefined;
    const modelStop = TURNS[d.model].stop;
    let model: Bay['model'] = { open: undefined, full: undefined };
    if (sw) {
      const mTurn = modelLine(d.model, sw.at, modelStop);
      const mParent = modelLine(d.modelParent, 0, d.modelParent === 'NB' ? K.L : K.W);
      model = { open: modelStop - sw.at, full: fullOffsetBeforeStop(mTurn, mParent, modelStop - sw.at) };
    }
    out.push({
      name: d.name,
      modelPath: d.model,
      model,
      traced: {
        open: stop,
        full: fullOffsetBeforeStop(turn, parent, stop),
        stopIs: crossed === undefined ? `abreast of "${d.bar}" (the bar is not traced across this lane)` : `"${d.bar}"`,
        laneLine: polylineLength(marking(d.line)),
      },
    });
  }
  return out;
}

export interface CurbProfile {
  /** Distance before the westbound stop bar, m. */
  before: number;
  /** Curb to the centre of the westbound through path, m. */
  curb: number;
}

/** The north curb of the east approach against the westbound through path: the right-turn lane's widening. */
export function eastApproachCurb(): {
  profile: CurbProfile[];
  base: number;
  opens: number;
  gained: (w: number) => number | undefined;
} {
  const W = P('West Travel');
  const stop = must(firstCrossing(W, bar('stop bar 78W')), 'stop bar 78W');
  const c = curb('northeast curb 1');
  const at = (before: number): number => {
    // Curb offset where the normal to the westbound path at this station meets the curb.
    const p = pointAt(W, stop - before);
    const n = [p.dir[1], -p.dir[0]];
    const hit = crossings([p.xy, [p.xy[0] + n[0] * 12, p.xy[1] + n[1] * 12]], c)[0];
    return hit ? hit.station : NaN;
  };
  const profile: CurbProfile[] = [];
  for (let b = 0; b <= 80; b += 5) profile.push({ before: b, curb: at(b) });
  // The width before the widening: the median of the curb offsets 50 to 80 m before the stop bar.
  const far = profile.filter((x) => x.before >= 50 && !Number.isNaN(x.curb)).map((x) => x.curb);
  const base = [...far].sort((x, y) => x - y)[Math.floor(far.length / 2)];
  const gained = (w: number): number | undefined => {
    let from: number | undefined;
    for (let b = 80; b >= 0; b -= 0.1) {
      const o = at(b);
      if (Number.isNaN(o)) continue;
      if (o - base >= w) from ??= b;
      else from = undefined;
    }
    return from;
  };
  return { profile, base, opens: gained(0.3) ?? NaN, gained };
}

/** Stop line to the end of each turn at US 78 and Temple Street: how far a turning vehicle travels to its new path. */
export function turnLengths(): Row[] {
  const rows: Row[] = [];
  const turns: [string, string, string, string][] = [
    ['EL', 'East to North Travel', 'stop bar 78E', 'Eastbound left'],
    ['ER', 'East to South Travel', 'stop bar 78E', 'Eastbound right'],
    ['WL', 'West to South Travel', 'stop bar 78W', 'Westbound left'],
    ['WR', 'West to North Travel', 'stop bar 78W', 'Westbound right'],
    ['NL', 'North to West Travel', 'stop bar north to west', 'Northbound left'],
    ['NR', 'North to East Travel', 'stop bar north 78', 'Northbound right'],
    ['SR', 'South to West Travel', 'stop bar south 78', 'Southbound right'],
    ['SL', 'South to East Travel', 'stop bar south 78', 'Southbound left'],
  ];
  for (const [id, name, b, label] of turns) {
    const t = P(name);
    const crossed = firstCrossing(t, bar(b));
    const stop = crossed ?? abreast(t, bar(b));
    rows.push({
      what: label,
      model: TURNS[id].end - TURNS[id].stop,
      traced: polylineLength(t) - stop,
      note:
        crossed === undefined ? `From abreast of "${b}" (not traced across this lane)` : `From the near edge of "${b}"`,
    });
  }
  const tl = P('Temple to South Travel');
  const tr = P('Temple to North Travel');
  const tStop = must(firstCrossing(tl, bar('stop bar temple')), 'stop bar temple');
  rows.push({
    what: 'Temple Street left',
    model: K.tlEnd - K.tStop,
    traced: polylineLength(tl) - tStop,
    note: 'From the near edge of "stop bar temple"',
  });
  rows.push({
    what: 'Temple Street right',
    model: K.trEnd - K.tStop,
    traced: polylineLength(tr) - must(firstCrossing(tr, bar('stop bar temple')), 'stop bar temple'),
    note: 'From the near edge of "stop bar temple"',
  });
  return rows;
}

/** Other distances the Temple Street rules depend on. */
export function temple(): Row[] {
  const S = P('South Travel');
  const merge = joinStation('Temple to South Travel', 'end');
  return [
    {
      what: 'Temple left joins the southbound path, to the stop line before the railroad',
      model: K.rrLine - K.tlMerge,
      traced: must(firstCrossing(S, bar('stop bar south RR')), 'stop bar south RR') - merge,
      note: 'Join of Temple to South Travel to the near edge of "stop bar south RR"',
    },
    {
      what: 'Southbound left into Temple leaves, to where the Temple left joins (southbound path)',
      model: K.tlMerge - SWITCHES.TW.at,
      traced: merge - joinStation('South to Temple Travel', 'start'),
      note: 'Between the two joins on South Travel',
    },
    {
      what: 'Northbound right into Temple leaves, to where the Temple right joins (northbound path)',
      model: FIXED.trMergeExisting - SWITCHES.TE.at,
      traced: joinStation('Temple to North Travel', 'end') - joinStation('North to Temple Travel', 'start'),
      note: 'Between the two joins on North Travel',
    },
    {
      what: 'Temple right turn leaves the Temple left path, after the Temple stop bar',
      model: 0,
      traced:
        joinStation('Temple to North Travel', 'start') -
        must(firstCrossing(P('Temple to South Travel'), bar('stop bar temple')), 'stop bar temple'),
      note: 'Join of Temple to North Travel on Temple to South Travel, from the near edge of "stop bar temple". One approach lane in both',
    },
    {
      what: 'Width of the northbound stop bar before the railroad',
      model: undefined,
      traced: Math.max(
        distance(bar('stop bar north RR')[0], bar('stop bar north RR')[1]),
        distance(bar('stop bar north RR')[1], bar('stop bar north RR')[2]),
      ),
      note: 'Long side of "stop bar north RR"; North Travel crosses it',
    },
  ];
}

export interface Leg {
  leg: string;
  /** Angle the model's true layout bends the leg from its straight axis, degrees (positive: toward north or east). */
  model: number;
  traced: number;
  how: string;
}

/** Direction of each leg against the frame axes: drawing only, the simulation is one-dimensional along each path. */
export function legs(): Leg[] {
  const deg = (r: number): number => (r * 180) / Math.PI;
  // Traced: rise of local Y per metre of local X (or X per Y for Sweetwater) between two points of a line.
  const slope = (line: XY[], from: number, to: number): { dx: number; dy: number } => {
    const a = pointAt(line, from).xy;
    const b = pointAt(line, to).xy;
    return { dx: b[0] - a[0], dy: b[1] - a[1] };
  };
  const E = P('East Travel');
  const sE = must(firstCrossing(E, P('North Travel')), 'East Travel does not cross North Travel');
  const east = slope(E, sE + 20, polylineLength(E));
  const west = slope(E, 0, must(firstCrossing(E, bar('stop bar 78E')), 'stop bar 78E') - 20);
  const t = marking('centerline temple');
  const tm = { dx: t[t.length - 1][0] - t[0][0], dy: t[t.length - 1][1] - t[0][1] };
  const S = P('South Travel');
  const south = slope(S, must(firstCrossing(S, E), 'South Travel does not cross East Travel') + 20, polylineLength(S));
  const r = rail('north rail');
  const railWest = {
    dx: r[0][0] - project(r, tracedCrossing(G)).xy[0],
    dy: r[0][1] - project(r, tracedCrossing(G)).xy[1],
  };
  const railEast = {
    dx: r[r.length - 1][0] - project(r, tracedCrossing(G)).xy[0],
    dy: r[r.length - 1][1] - project(r, tracedCrossing(G)).xy[1],
  };
  return [
    {
      leg: 'US 78 east of Sweetwater',
      model: deg(Math.atan(SK.e)),
      traced: deg(Math.atan2(east.dy, east.dx)),
      how: 'East Travel from 20 m past Sweetwater to its end',
    },
    {
      leg: 'US 78 west of Sweetwater',
      model: 0,
      traced: deg(Math.atan2(-west.dy, west.dx)),
      how: 'East Travel from its start to 20 m before the stop bar; positive is toward north going west',
    },
    {
      leg: 'Temple Street',
      model: deg(Math.atan(SK.t)),
      traced: deg(Math.atan2(tm.dy, tm.dx)),
      how: '"centerline temple", end to end',
    },
    {
      leg: 'Track west of Sweetwater',
      model: deg(Math.atan(SK.w)),
      traced: deg(Math.atan2(railWest.dy, -railWest.dx)),
      how: '"north rail" from the crossing to its west end (a chord of a curve); positive is toward north going west',
    },
    {
      leg: 'Track east of Sweetwater',
      model: 0,
      traced: deg(Math.atan2(railEast.dy, railEast.dx)),
      how: '"north rail" from the crossing to its east end (a chord of a curve)',
    },
    {
      leg: 'Sweetwater south of US 78',
      model: deg(Math.atan(SK.s)),
      traced: deg(Math.atan2(south.dx, -south.dy)),
      how: 'South Travel from 20 m past US 78 to its end; positive is toward east going south',
    },
  ];
}

export interface TerrainSummary {
  path: string;
  length: number;
  outside: number;
  crest?: { station: number; height: number; fromTrackCentre: number };
}

export function terrain(): TerrainSummary[] {
  const T = G.terrain;
  return G.layers.paths.map((p) => {
    const hs = T.pathHeights[p.name];
    const len = polylineLength(p.xy);
    // Length outside the mesh, sampled every 0.25 m.
    let outside = 0;
    for (let s = 0; s < len; s += 0.25) if (!insideTerrain(pointAt(p.xy, s).xy, T)) outside += 0.25;
    const out: TerrainSummary = { path: p.name, length: len, outside };
    if (p.name === 'South Travel' || p.name === 'North Travel') {
      const nr = must(firstCrossing(p.xy, rail('north rail')), 'north rail');
      const sr = must(firstCrossing(p.xy, rail('south rail')), 'south rail');
      const c = (nr + sr) / 2;
      // The highest sample within 30 m of the track.
      let best = -Infinity;
      let at = 0;
      hs.forEach((h, k) => {
        const s = k * T.pathHeightStep;
        if (h !== null && Math.abs(s - c) <= 30 && h > best) {
          best = h;
          at = s;
        }
      });
      // Positive: the crest is south of the centreline of the traced track.
      out.crest = { station: at, height: best, fromTrackCentre: p.name === 'South Travel' ? at - c : c - at };
    }
    return out;
  });
}

/** The track bed in the terrain against the traced rails (terrain.trackBed in the dataset). */
export function trackBed(): { n: number; median: number; min: number; max: number; width: number } {
  const s = G.terrain.trackBed.samples;
  const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const off = s.map((x) => x[1]);
  return {
    n: s.length,
    median: median(off),
    min: Math.min(...off),
    max: Math.max(...off),
    width: median(s.map((x) => x[2])),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------------------------------------------

export function buildReview(): string {
  const a = modelAlignment(G);
  const tc = tracedCrossing(G);
  const problems = topologyProblems(G);
  const o: string[] = [];
  const p = (...lines: string[]): void => void o.push(...lines, '');

  p('# Traced geometry against the model geometry');
  p(
    '<!-- Generated by scripts/geometry/traced-geometry-review.ts from data/reference/traced-geometry.json and the',
    '     model geometry. Do not edit: change the data or the script and regenerate. -->',
  );
  p(
    `Dataset \`${G.id}@${G.version}\` against \`${DATA_VERSIONS.geometry}\` (the geometry simulation ${SIMULATION_VERSION} runs on). ` +
      'This file is generated; [traced-geometry.md](traced-geometry.md) explains the dataset, the overlay and what these figures do and do not show.',
  );
  p(
    '**Every figure here is a distance between lines digitized over imagery, or between constants of the model. ' +
      'Nothing was surveyed or checked in the field, and no simulation was run to produce this file.** ' +
      'A difference says the tracing and the model disagree; it does not say which one is right. ' +
      'No model value was changed because of it.',
  );

  p('## Frames and alignment');
  p(
    `The traced frame is in metres with +X at bearing ${G.frame.xBearing}° and +Y at bearing ${G.frame.yBearing}° ` +
      `(computed from the frame: ${localBearing(1, 0, G.frame).toFixed(1)}° and ${localBearing(0, 1, G.frame).toFixed(1)}°), ` +
      'right-handed seen from above. The model draws x east and y south, so the overlay mirrors Y and applies no rotation and no scale. ' +
      `The traced crossing point, where the Sweetwater centreline meets the centreline of the traced track, is (${m(tc[0], 2)}, ${m(tc[1], 2)}) m; ` +
      `it is placed on the model's crossing point (60, ${MODEL_TRACK_CENTRE}), which gives model x = traced x + ${m(a.dx, 2)} and model y = ${m(a.dy, 2)} minus traced y.`,
  );

  p('## Topology and units');
  p(
    `${G.layers.paths.length} directed paths, ${G.joins.length} joins, ${G.layers.curbs.length} curbs, ${G.layers.rails.length} rails, ` +
      `${G.layers.markings.length} markings and ${G.layers.stopBars.length} stop bars. ` +
      (problems.length
        ? `**Topology problems: ${problems.join('; ')}.**`
        : 'Every join is an exact shared vertex, every turn leaves and merges in the direction of the path it shares the vertex with, and no path has a repeated vertex.'),
  );
  p(
    table(
      ['Traced path', 'Model path', 'Traced length, m', 'Grid length, US survey ft', 'Reversed by the package'],
      G.layers.paths.map((x) => [
        x.name,
        TRACED_MODEL_PATHS[x.name],
        m(polylineLength(x.xy), 2),
        x.gridLengthUSft.toFixed(2),
        x.reversed ? 'yes' : 'no',
      ]),
    ),
  );
  p(
    'Path lengths are those of the traced pieces, not of the model paths: the through paths run to the edge of the tracing, and a turn runs from where the tracer split it off to where it rejoins. ' +
      'Local metres and grid feet describe the same lines; their ratio differs from the US survey foot by the grid scale factor of the projection, under 0.05%.',
  );
  p(
    table(
      ['Turn', 'End', 'Shared path', 'Vertex', 'Distance along the shared path, m', 'Direction cosine'],
      G.joins.map((j) => {
        const c = checkJoin(G, j);
        return [j.turn, j.endpoint, j.sharedPath, String(j.vertex), m(c.station, 2), c.alignment.toFixed(2)];
      }),
    ),
  );

  p('## Along southbound Sweetwater');
  p(
    'Metres beyond the centreline of the track, along the southbound path (negative: before the track). The traced figures are along South Travel.',
  );
  p(compare(southbound(), 'Model, m', 'Traced, m'));

  p('## Along northbound Sweetwater');
  p(
    'Metres before the centreline of the track, along the northbound path (negative: beyond the track). The traced figures are along North Travel.',
  );
  p(compare(northbound(), 'Model, m', 'Traced, m'));

  p('## Between the track and US 78');
  p(
    'The roadside sign reads "33 FEET BETWEEN TRACKS & HIGHWAY" (10.1 m). The package does not establish which two points the sign refers to, and the tracing cannot. ' +
      'These are the distances the tracing gives for the readings that suggest themselves, all along the southbound path, beside the same distance in the model. None is a statement about the sign.',
  );
  p(
    table(
      ['From, to', 'Traced', 'Model'],
      trackToHighway().map((r) => [r.what, mft(r.traced), r.model === undefined ? 'none' : mft(r.model)]),
    ),
  );

  p('## The US 78 intersection');
  p(compare(intersectionSize(), 'Model, m', 'Traced, m'));

  p('## Turn bays: opening, taper and full width');
  p(
    `"Opens" is the distance from where the turning path leaves the through path to the stop line, along the turning path. ` +
      `"Full offset" is the part of that distance over which the turning path stands at least ${FULL_OFFSET.toFixed(1)} m (10 ft) to the side of the path it left, continuously to the stop line; the rest is taper. ` +
      "Both are taken the same way on the traced paths and on the model's drawing paths. A traced path is a hand-drawn lane centre, so its taper is the tracer's, not a design taper. " +
      'The lane line is the traced marking between the two lanes.',
  );
  p(
    table(
      [
        'Bay',
        'Model: opens, m',
        'Model: full offset, m',
        'Traced: opens, m',
        'Traced: full offset, m',
        'Traced: taper, m',
        'Traced lane line, m',
        'Traced stop line',
      ],
      bays().map((b) => [
        `${b.name} (${b.modelPath})`,
        b.model.open === undefined ? 'own lane from the model edge' : m(b.model.open),
        b.model.open === undefined ? 'whole lane' : m(b.model.full),
        m(b.traced.open),
        m(b.traced.full),
        b.traced.full === undefined ? 'n/a' : m(b.traced.open - b.traced.full),
        m(b.traced.laneLine),
        b.traced.stopIs,
      ]),
    ),
  );
  const ec = eastApproachCurb();
  p(
    'The westbound right-turn lane can also be read from the traced north curb of the east approach, which is independent of the traced path. ' +
      `Far from the intersection the curb runs ${m(ec.base, 2)} m from the centre of the westbound through path (the median 50 to 80 m before the stop bar). ` +
      `It starts to widen ${m(ec.opens)} m before the westbound stop bar, has gained 3.0 m (10 ft) by ${m(ec.gained(3.0))} m before it and 3.3 m (11 ft) by ${m(ec.gained(3.3))} m before it. ` +
      `The model opens the lane ${m(TURNS.WR.stop - SWITCHES.WR.at)} m before the stop line and draws it at full width after an 8 m taper.`,
  );
  p(
    table(
      ['Before the westbound stop bar, m', ...ec.profile.map((x) => String(x.before))],
      [['Traced north curb to the centre of the westbound through path, m', ...ec.profile.map((x) => m(x.curb))]],
    ),
  );

  p('## Stop line to the end of each turn');
  p(
    'How far a turning vehicle travels from its stop line to the point where it is on its new path. In the model this is the end of the turn arc; on the tracing it is where the tracer rejoined the receiving path, which may be further downstream than the end of the physical turn.',
  );
  p(compare(turnLengths(), 'Model, m', 'Traced, m'));

  p('## Temple Street');
  p(compare(temple(), 'Model, m', 'Traced, m'));

  p('## Leg directions');
  p(
    'Degrees from the frame axis. These affect only how the 3D view draws the legs: the simulation is one-dimensional along each path, so a leg angle changes no simulated result.',
  );
  p(
    table(
      ['Leg', 'Model (3D view), °', 'Traced, °', 'How the traced figure is taken'],
      legs().map((l) => [l.leg, l.model.toFixed(1), l.traced.toFixed(1), l.how]),
    ),
  );

  p('## Terrain coverage and the crest');
  const cov = G.terrain.coverage;
  p(
    `The terrain mesh covers the square ${cov.xMin} to ${cov.xMax} m in traced X and ${cov.yMin} to ${cov.yMax} m in traced Y. ` +
      'Heights exist only inside it; the paths below run beyond it, and their heights there are unknown (not zero).',
  );
  const ter = terrain();
  p(
    table(
      ['Traced path', 'Length, m', 'Outside the terrain, m'],
      ter.filter((x) => x.outside > 0).map((x) => [x.path, m(x.length), m(x.outside)]),
    ),
  );
  const tb = trackBed();
  p(
    `How well the terrain and the tracing register can be told from the one feature both show sharply, the track bed. ${G.terrain.trackBed.rule.split(' Each sample')[0]} ` +
      `Over ${tb.n} such sections the centre of the bed lies ${m(Math.abs(tb.median), 2)} m ${tb.median < 0 ? 'toward -Y (south-southeast)' : 'toward +Y (north-northwest)'} of the centreline of the traced rails ` +
      `(median; range ${m(Math.abs(tb.max), 2)} to ${m(Math.abs(tb.min), 2)} m), and the bed is ${m(tb.width, 1)} m wide (median). ` +
      'The two sources therefore disagree by about that much across the track; along the track the comparison says nothing. ' +
      'Neither source is corrected for it: the overlay draws the tracing as traced.',
  );
  p(
    'The highest ground sample within 30 m of the track, along each Sweetwater path (1 m samples of the 2020 lidar ground surface; not rail heights):',
  );
  p(
    table(
      [
        'Path',
        'Crest height above the frame origin, m',
        'Crest elevation, ft NAVD88',
        'Crest south of the centreline of the traced track, m',
      ],
      ter
        .filter((x) => x.crest)
        .map((x) => [
          x.path,
          m(x.crest!.height, 2),
          (G.frame.originNavd88Ft + x.crest!.height / FT).toFixed(1),
          signed(x.crest!.fromTrackCentre),
        ]),
    ),
  );
  return o.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = buildReview();
  if (process.argv.includes('--check')) {
    if (readFileSync(REVIEW, 'utf8') !== text) {
      console.error(
        'docs/engineering/traced-geometry-review.md is out of date: run node scripts/geometry/traced-geometry-review.ts',
      );
      process.exit(1);
    }
  } else {
    writeFileSync(REVIEW, text);
    console.log(`Wrote ${REVIEW}`);
  }
}
