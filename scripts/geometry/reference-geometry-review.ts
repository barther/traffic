/**
 * Measures a reference dataset (src/geometry/reference-geometry.ts) against the model geometry the simulation uses
 * (data/geometry/model-geometry.json through src/simulation/parameters.ts, and the drawing paths of
 * src/geometry/paths.ts), and writes the result as a Markdown review.
 *
 *   node scripts/geometry/reference-geometry-review.ts <dataset.json> [--out <review.md>]
 *
 * The review is written beside the dataset (<dataset>.review.md) unless --out says otherwise. A review of a dataset
 * that is kept out of the repository belongs out of the repository too: its tables are derived from the dataset.
 *
 * It runs no simulation and changes no input. Every figure in it is a distance between two lines of the dataset, or
 * between two model constants; none is a field measurement. Features are found by the roles they declare (ROLES)
 * and by the simulation path each path corresponds to, never by what a source happened to call them; a section that
 * needs a feature the dataset does not have says so instead of failing.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SK } from '../../src/geometry/coordinates.ts';
import { geom } from '../../src/geometry/paths.ts';
import {
  checkJoin,
  crossings,
  distance,
  insideTerrain,
  lineOfRole,
  localBearing,
  modelAlignment,
  networkProblems,
  parseReferenceGeometry,
  pathOfModel,
  pointAt,
  polylineLength,
  project,
  referenceCrossing,
  stationOfVertex,
  stopBarOfRole,
  type ReferenceGeometry,
  type XY,
} from '../../src/geometry/reference-geometry.ts';
import { buildConstants, buildSwitches, buildTurns, DATA_VERSIONS, FIXED } from '../../src/simulation/parameters.ts';
import { SIMULATION_VERSION } from '../../src/simulation/version.ts';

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
const mft = (x: number | undefined): string => (x === undefined ? 'not in the dataset' : `${m(x)} m (${ft(x)} ft)`);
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
  dataset: number | undefined;
  note?: string;
}

const compare = (rows: Row[], modelHead: string, datasetHead: string): string =>
  table(
    ['Feature', modelHead, datasetHead, 'Dataset minus model, m', 'How the dataset figure is taken'],
    rows.map((r) => [
      r.what,
      r.model === undefined ? 'none' : m(r.model),
      r.dataset === undefined ? 'not in the dataset' : m(r.dataset),
      r.model === undefined || r.dataset === undefined ? 'n/a' : signed(r.dataset - r.model),
      r.note ?? '',
    ]),
  );

export interface TrackToHighway {
  what: string;
  dataset: number;
  model: number | undefined;
}
export interface Bay {
  name: string;
  modelPath: string;
  /** Opening of the bay to the stop line, along the turning path. */
  model: { open: number | undefined; full: number | undefined };
  dataset: { open: number; full: number | undefined; stopIs: string; laneLine: number | undefined };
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
export interface CurbProfile {
  /** Distance before the westbound stop bar, m. */
  before: number;
  /** Curb to the centre of the westbound through path, m. */
  curb: number;
}
export interface Leg {
  leg: string;
  /** Angle the model's true layout bends the leg from its straight axis, degrees (positive: toward north or east). */
  model: number;
  dataset: number;
  how: string;
}
export interface TerrainSummary {
  path: string;
  length: number;
  outside: number;
  crest?: { station: number; height: number; fromTrackCentre: number };
}
// ---------------------------------------------------------------------------------------------------------------
// Features of the dataset
// ---------------------------------------------------------------------------------------------------------------

/** Thrown when the dataset lacks a feature a measurement needs. */
export class MissingFeature extends Error {}

/** Everything the review measures, for one dataset. */
export function createReview(G: ReferenceGeometry) {
  const P = (model: string): XY[] => {
    const f = pathOfModel(G, model);
    if (!f) throw new MissingFeature(`no path for the simulation path ${model}`);
    return f.xy;
  };
  const bar = (role: string): XY[] => {
    const f = stopBarOfRole(G, role);
    if (!f) throw new MissingFeature(`no stop bar with the role ${role}`);
    return f.ring;
  };
  const line = (role: string): XY[] => {
    const f = lineOfRole(G, role);
    if (!f) throw new MissingFeature(`no line with the role ${role}`);
    return f.xy;
  };
  const rail = line;
  const marking = line;
  const curb = line;

  /** Station on the path of its first crossing of the line, or undefined when it does not cross it. */
  const firstCrossing = (path: XY[], other: XY[]): number | undefined => crossings(path, other)[0]?.station;
  const must = (x: number | undefined, what: string): number => {
    if (x === undefined) throw new MissingFeature(what);
    return x;
  };
  const centroid = (ring: XY[]): XY => {
    const pts = ring.slice(0, -1);
    return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  };
  /** Station on the path abreast of a stop bar it does not cross. */
  const abreast = (path: XY[], ring: XY[]): number => project(path, centroid(ring)).station;
  /** Distance along the shared path to where the path of a simulation path joins it. */
  const joinStation = (model: string, endpoint: string): number => {
    const name = pathOfModel(G, model)?.name;
    const j = G.joins.find((x) => x.turn === name && x.endpoint === endpoint);
    if (!j) throw new MissingFeature(`no join for the ${endpoint} of ${model}`);
    const shared = G.layers.paths.features.find((x) => x.name === j.sharedPath);
    if (!shared) throw new MissingFeature(`no path named ${j.sharedPath}`);
    return stationOfVertex(shared.xy, j.vertex);
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Measurements
  // ---------------------------------------------------------------------------------------------------------------

  /** Positions along southbound Sweetwater, metres beyond the centreline of the track (negative: before it). */
  function southbound(): Row[] {
    const S = P('SB');
    const nr = must(firstCrossing(S, rail('rail.north')), 'SB does not cross the rail.north');
    const sr = must(firstCrossing(S, rail('rail.south')), 'SB does not cross the rail.south');
    const c = (nr + sr) / 2;
    const rel = (s: number | undefined): number | undefined => (s === undefined ? undefined : s - c);
    const wb = geom('WB0', K.W - 58.4, 1).y;
    const eb = geom('EB0', 58.4, 1).y;
    return [
      {
        what: 'Southbound left into Temple Street leaves the path',
        model: SWITCHES.TW.at - MODEL_TRACK_CENTRE,
        dataset: rel(joinStation('TW', 'start')),
        note: 'Join of TW',
      },
      {
        what: 'Temple Street left turn joins the path',
        model: K.tlMerge - MODEL_TRACK_CENTRE,
        dataset: rel(joinStation('TL', 'end')),
        note: 'Join of TL',
      },
      {
        what: 'Stop line before the railroad',
        model: K.rrLine - MODEL_TRACK_CENTRE,
        dataset: rel(firstCrossing(S, bar('stop.SB.rr'))),
        note: 'Near edge of stop.SB.rr',
      },
      {
        what: 'North rail',
        model: MODEL_RAILS[0] - MODEL_TRACK_CENTRE,
        dataset: rel(nr),
        note: 'Crossing of rail.north',
      },
      {
        what: 'South rail',
        model: MODEL_RAILS[1] - MODEL_TRACK_CENTRE,
        dataset: rel(sr),
        note: 'Crossing of rail.south',
      },
      {
        what: 'Southbound right turn leaves the path',
        model: SWITCHES.SR.at - MODEL_TRACK_CENTRE,
        dataset: rel(joinStation('SR', 'start')),
        note: 'Join of SR',
      },
      {
        what: 'Southbound left turn leaves the path',
        model: SWITCHES.SL.at - MODEL_TRACK_CENTRE,
        dataset: rel(joinStation('SL', 'start')),
        note: 'Join of SL',
      },
      {
        what: 'Stop line at US 78',
        model: K.xLine - MODEL_TRACK_CENTRE,
        dataset: rel(firstCrossing(S, bar('stop.SB.us78'))),
        note: 'Near edge of stop.SB.us78',
      },
      {
        what: 'Westbound US 78 through path crosses',
        model: wb - MODEL_TRACK_CENTRE,
        dataset: rel(firstCrossing(S, P('WB0'))),
        note: 'Crossing of WB0',
      },
      {
        what: 'Eastbound US 78 through path crosses',
        model: eb - MODEL_TRACK_CENTRE,
        dataset: rel(firstCrossing(S, P('EB0'))),
        note: 'Crossing of EB0',
      },
      {
        what: 'Northbound stop line at US 78 (far side of the intersection)',
        model: K.L - K.nbLine - MODEL_TRACK_CENTRE,
        dataset: rel(abreast(S, bar('stop.NB.us78'))),
        note: 'Abreast of stop.NB.us78',
      },
    ];
  }

  /** Positions along northbound Sweetwater, metres before the centreline of the track (negative: beyond it). */
  function northbound(): Row[] {
    const N = P('NB');
    const nr = must(firstCrossing(N, rail('rail.north')), 'NB does not cross the rail.north');
    const sr = must(firstCrossing(N, rail('rail.south')), 'NB does not cross the rail.south');
    const c = (nr + sr) / 2;
    const rel = (s: number | undefined): number | undefined => (s === undefined ? undefined : c - s);
    const modelCentre = (K.nbTrkA + K.nbTrkB) / 2;
    const left = crossings(P('NL'), bar('stop.NL'))[0];
    return [
      {
        what: 'Left-turn lane opens',
        model: undefined,
        dataset: rel(joinStation('NL', 'start')),
        note: 'Join of NL. The model gives the left turn its own lane from the edge of the model',
      },
      {
        what: 'Stop line at US 78, left-turn lane',
        model: modelCentre - TURNS.NL.stop,
        dataset: left ? rel(project(N, left.xy).station) : undefined,
        note: 'Near edge of stop.NL, carried onto NB',
      },
      {
        what: 'Stop line at US 78, through and right lane',
        model: modelCentre - K.nbLine,
        dataset: rel(firstCrossing(N, bar('stop.NB.us78'))),
        note: 'Near edge of stop.NB.us78',
      },
      {
        what: 'Stop point before the railroad',
        model: modelCentre - K.nbRR,
        dataset: rel(firstCrossing(N, bar('stop.NB.rr'))),
        note: 'Near edge of stop.NB.rr',
      },
      {
        what: 'South rail',
        model: MODEL_RAILS[1] - MODEL_TRACK_CENTRE,
        dataset: rel(sr),
        note: 'Crossing of rail.south',
      },
      {
        what: 'North rail',
        model: MODEL_RAILS[0] - MODEL_TRACK_CENTRE,
        dataset: rel(nr),
        note: 'Crossing of rail.north',
      },
      {
        what: 'Northbound right into Temple Street leaves the path',
        model: modelCentre - SWITCHES.TE.at,
        dataset: rel(joinStation('TE', 'start')),
        note: 'Join of TE',
      },
      {
        what: 'Temple Street right turn joins the path (stop control, stages 1 to 3)',
        model: modelCentre - FIXED.trMergeExisting,
        dataset: rel(joinStation('TR', 'end')),
        note: 'Join of TR',
      },
    ];
  }

  /**
   * Where a curb stops running along US 78 and starts to curve into Sweetwater. Walking toward Sweetwater along the
   * part of the curb within 8 m of the westbound through path: the vertex after which every segment is turned more
   * than 15 degrees from that path. A taper turns the curb too, but the curb straightens again after it; the corner
   * is the turn it does not come back from.
   */
  function tangentPoint(curbLine: XY[]): XY {
    const W = P('WB0');
    let corner: XY | undefined;
    let last = curbLine[0];
    for (let i = 1; i < curbLine.length; i++) {
      const a = curbLine[i - 1];
      const b = curbLine[i];
      if (Math.abs(project(W, a).offset) >= 8) {
        if (corner) break;
        continue;
      }
      const d = pointAt(W, project(W, a).station).dir;
      const cos = Math.abs((b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1]) / (distance(a, b) || 1);
      if (cos >= Math.cos((15 * Math.PI) / 180)) corner = undefined;
      else corner ??= a;
      last = a;
    }
    if (!corner) throw new MissingFeature(`a curb of US 78 has no corner into Sweetwater (it ends near ${last})`);
    return corner;
  }

  function trackToHighway(): TrackToHighway[] {
    const S = P('SB');
    const nr = must(firstCrossing(S, rail('rail.north')), 'rail.north');
    const sr = must(firstCrossing(S, rail('rail.south')), 'rail.south');
    const stop = must(firstCrossing(S, bar('stop.SB.us78')), 'stop.SB.us78');
    // The north curb line of US 78 carried straight across the mouth of Sweetwater.
    const a = tangentPoint(curb('curb.us78.northwest'));
    const b = tangentPoint(curb('curb.us78.northeast'));
    const edge = must(firstCrossing(S, [a, b]), 'the southbound path does not reach the US 78 curb line');
    const wb = must(firstCrossing(S, P('WB0')), 'WB0');
    const modelWb = geom('WB0', K.W - 58.4, 1).y;
    return [
      {
        what: 'South rail to the near edge of the southbound stop bar',
        dataset: stop - sr,
        model: K.xLine - MODEL_RAILS[1],
      },
      {
        what: 'Centreline of the track to the near edge of the stop bar',
        dataset: stop - (nr + sr) / 2,
        model: K.xLine - MODEL_TRACK_CENTRE,
      },
      { what: 'North rail to the near edge of the stop bar', dataset: stop - nr, model: K.xLine - MODEL_RAILS[0] },
      {
        what: `Edge of the track clearance zone as the model defines it (south rail + ${m(CLEARANCE_FROM_RAIL, 2)} m) to the near edge of the stop bar`,
        dataset: stop - sr - CLEARANCE_FROM_RAIL,
        model: K.xLine - K.trkS,
      },
      {
        what: 'South rail to the north curb line of US 78 carried across Sweetwater',
        dataset: edge - sr,
        model: K.boxN - MODEL_RAILS[1],
      },
      {
        what: 'Edge of the track clearance zone (as above) to that curb line',
        dataset: edge - sr - CLEARANCE_FROM_RAIL,
        model: K.boxN - K.trkS,
      },
      {
        what: 'South rail to the centre of the westbound through path',
        dataset: wb - sr,
        model: modelWb - MODEL_RAILS[1],
      },
      { what: 'Near edge of the stop bar to the US 78 curb line', dataset: edge - stop, model: K.boxN - K.xLine },
    ];
  }

  /** Stop bar to stop bar across the US 78 intersection. */
  function intersectionSize(): Row[] {
    const S = P('SB');
    const E = P('EB0');
    const W = P('WB0');
    const N = P('NB');
    const sb = must(firstCrossing(S, bar('stop.SB.us78')), 'stop.SB.us78');
    const eb = must(firstCrossing(E, bar('stop.EB')), 'stop.EB');
    const wb = must(firstCrossing(W, bar('stop.WB')), 'stop.WB');
    const nb = must(firstCrossing(N, bar('stop.NB.us78')), 'stop.NB.us78');
    const width = (ring: XY[]): number => Math.max(distance(ring[0], ring[1]), distance(ring[1], ring[2]));
    return [
      {
        what: 'Southbound stop line to the northbound stop line, along the southbound path',
        model: K.L - K.nbLine - K.xLine,
        dataset: abreast(S, bar('stop.NB.us78')) - sb,
        note: 'Near edge of stop.SB.us78 to abreast of stop.NB.us78',
      },
      {
        what: 'Eastbound stop line to the westbound stop line, along the eastbound path',
        model: K.boxW,
        dataset: abreast(E, bar('stop.WB')) - eb,
        note: 'Near edge of stop.EB to abreast of stop.WB',
      },
      {
        what: 'Eastbound stop line to the southbound path',
        model: 58.4 - K.xEB,
        dataset: must(firstCrossing(E, S), 'EB0 does not cross SB') - eb,
        note: 'Near edge of stop.EB to the crossing of SB',
      },
      {
        what: 'Westbound stop line to the northbound path',
        model: K.W - K.xWB - geom('NB', K.L - geom('WB0', K.xWB, 1).y, 1).x,
        dataset: must(firstCrossing(W, N), 'WB0 does not cross NB') - wb,
        note: 'Near edge of stop.WB to the crossing of NB',
      },
      {
        what: 'Northbound stop line to the eastbound through path',
        model: K.L - K.nbLine - geom('EB0', 65.15, 1).y,
        dataset: must(firstCrossing(N, E), 'NB does not cross EB0') - nb,
        note: 'Near edge of stop.NB.us78 to the crossing of EB0',
      },
      {
        what: 'Width of the southbound stop bar at US 78',
        model: undefined,
        dataset: width(bar('stop.SB.us78')),
        note: 'Long side of stop.SB.us78. The model has one southbound lane at the stop line',
      },
    ];
  }

  function bays(): Bay[] {
    const out: Bay[] = [];
    const defs = [
      {
        name: 'Eastbound left',
        dataset: 'EL',
        parent: 'EB0',
        bar: 'stop.EB',
        line: 'laneLine.EL',
        model: 'EL',
        modelParent: 'EB0',
      },
      {
        name: 'Eastbound right',
        dataset: 'ER',
        parent: 'EB0',
        bar: 'stop.EB',
        line: 'laneLine.ER',
        model: 'ER',
        modelParent: 'EB0',
      },
      {
        name: 'Westbound left',
        dataset: 'WL',
        parent: 'WB0',
        bar: 'stop.WB',
        line: 'laneLine.WL',
        model: 'WL',
        modelParent: 'WB0',
      },
      {
        name: 'Westbound right',
        dataset: 'WR',
        parent: 'WB0',
        bar: 'stop.WB',
        line: 'laneLine.WR',
        model: 'WR',
        modelParent: 'WB0',
      },
      {
        name: 'Northbound left',
        dataset: 'NL',
        parent: 'NB',
        bar: 'stop.NL',
        line: 'laneLine.NL',
        model: 'NL',
        modelParent: 'NB',
      },
    ] as const;
    for (const d of defs) {
      const turn = P(d.dataset);
      const parent = P(d.parent);
      const crossed = firstCrossing(turn, bar(d.bar));
      const stop = crossed ?? abreast(turn, bar(d.bar));
      const sw = SWITCHES[d.model] as { from: string; at: number } | undefined;
      const modelStop = TURNS[d.model].stop;
      let model: Bay['model'] = { open: undefined, full: undefined };
      if (sw) {
        // In the model's own measure, the path coordinate the engine works in: the taper is counted along the lane.
        const mParent = modelLine(d.modelParent, 0, d.modelParent === 'NB' ? K.L : K.W);
        let from: number | undefined;
        for (let c = sw.at; c <= modelStop + 1e-9; c += 0.05) {
          const g = geom(d.model, c, 1);
          if (Math.abs(project(mParent, [g.x, g.y]).offset) >= FULL_OFFSET) from ??= c;
          else from = undefined;
        }
        model = { open: modelStop - sw.at, full: from === undefined ? undefined : modelStop - from };
      }
      out.push({
        name: d.name,
        modelPath: d.model,
        model,
        dataset: {
          open: stop,
          full: fullOffsetBeforeStop(turn, parent, stop),
          stopIs: crossed === undefined ? `abreast of ${d.bar} (the bar does not reach across this lane)` : d.bar,
          laneLine: polylineLength(marking(d.line)),
        },
      });
    }
    return out;
  }

  /** The north curb of the east approach against the westbound through path: the right-turn lane's widening. */
  function eastApproachCurb(): {
    profile: CurbProfile[];
    base: number;
    opens: number;
    gained: (w: number) => number | undefined;
  } {
    const W = P('WB0');
    const stop = must(firstCrossing(W, bar('stop.WB')), 'stop.WB');
    const c = curb('curb.us78.northeast');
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
  function turnLengths(): Row[] {
    const rows: Row[] = [];
    const turns: [string, string, string, string][] = [
      ['EL', 'EL', 'stop.EB', 'Eastbound left'],
      ['ER', 'ER', 'stop.EB', 'Eastbound right'],
      ['WL', 'WL', 'stop.WB', 'Westbound left'],
      ['WR', 'WR', 'stop.WB', 'Westbound right'],
      ['NL', 'NL', 'stop.NL', 'Northbound left'],
      ['NR', 'NR', 'stop.NB.us78', 'Northbound right'],
      ['SR', 'SR', 'stop.SB.us78', 'Southbound right'],
      ['SL', 'SL', 'stop.SB.us78', 'Southbound left'],
    ];
    for (const [id, name, b, label] of turns) {
      const t = P(name);
      const crossed = firstCrossing(t, bar(b));
      const stop = crossed ?? abreast(t, bar(b));
      rows.push({
        what: label,
        model: TURNS[id].end - TURNS[id].stop,
        dataset: polylineLength(t) - stop,
        note:
          crossed === undefined
            ? `From abreast of ${b} (the bar does not reach across this lane)`
            : `From the near edge of ${b}`,
      });
    }
    const tl = P('TL');
    const tr = P('TR');
    const tStop = must(firstCrossing(tl, bar('stop.temple')), 'stop.temple');
    rows.push({
      what: 'Temple Street left',
      model: K.tlEnd - K.tStop,
      dataset: polylineLength(tl) - tStop,
      note: 'From the near edge of stop.temple',
    });
    rows.push({
      what: 'Temple Street right',
      model: K.trEnd - K.tStop,
      dataset: polylineLength(tr) - must(firstCrossing(tr, bar('stop.temple')), 'stop.temple'),
      note: 'From the near edge of stop.temple',
    });
    return rows;
  }

  /** Other distances the Temple Street rules depend on. */
  function temple(): Row[] {
    const S = P('SB');
    const merge = joinStation('TL', 'end');
    return [
      {
        what: 'Temple left joins the southbound path, to the stop line before the railroad',
        model: K.rrLine - K.tlMerge,
        dataset: must(firstCrossing(S, bar('stop.SB.rr')), 'stop.SB.rr') - merge,
        note: 'Join of TL to the near edge of stop.SB.rr',
      },
      {
        what: 'Southbound left into Temple leaves, to where the Temple left joins (southbound path)',
        model: K.tlMerge - SWITCHES.TW.at,
        dataset: merge - joinStation('TW', 'start'),
        note: 'Between the two joins on SB',
      },
      {
        what: 'Northbound right into Temple leaves, to where the Temple right joins (northbound path)',
        model: FIXED.trMergeExisting - SWITCHES.TE.at,
        dataset: joinStation('TR', 'end') - joinStation('TE', 'start'),
        note: 'Between the two joins on NB',
      },
      {
        what: 'Temple right turn leaves the Temple left path, after the Temple stop bar',
        model: 0,
        dataset: joinStation('TR', 'start') - must(firstCrossing(P('TL'), bar('stop.temple')), 'stop.temple'),
        note: 'Join of TR on TL, from the near edge of stop.temple. One approach lane in both',
      },
      {
        what: 'Width of the northbound stop bar before the railroad',
        model: undefined,
        dataset: Math.max(
          distance(bar('stop.NB.rr')[0], bar('stop.NB.rr')[1]),
          distance(bar('stop.NB.rr')[1], bar('stop.NB.rr')[2]),
        ),
        note: 'Long side of stop.NB.rr; NB crosses it',
      },
    ];
  }

  /** Direction of each leg against the frame axes: drawing only, the simulation is one-dimensional along each path. */
  function legs(): Leg[] {
    const deg = (r: number): number => (r * 180) / Math.PI;
    // Dataset: rise of local Y per metre of local X (or X per Y for Sweetwater) between two points of a line.
    const slope = (line: XY[], from: number, to: number): { dx: number; dy: number } => {
      const a = pointAt(line, from).xy;
      const b = pointAt(line, to).xy;
      return { dx: b[0] - a[0], dy: b[1] - a[1] };
    };
    const E = P('EB0');
    const sE = must(firstCrossing(E, P('NB')), 'EB0 does not cross NB');
    const east = slope(E, sE + 20, polylineLength(E));
    const west = slope(E, 0, must(firstCrossing(E, bar('stop.EB')), 'stop.EB') - 20);
    const t = marking('centreline.temple');
    const te = [t[0], t[t.length - 1]].sort((p, q) => p[0] - q[0]);
    const tm = { dx: te[1][0] - te[0][0], dy: te[1][1] - te[0][1] };
    const S = P('SB');
    const south = slope(S, must(firstCrossing(S, E), 'SB does not cross EB0') + 20, polylineLength(S));
    const r = rail('rail.north');
    const here = project(r, referenceCrossing(G)).xy;
    const ends = [r[0], r[r.length - 1]].sort((p, q) => p[0] - q[0]);
    const railWest = { dx: ends[0][0] - here[0], dy: ends[0][1] - here[1] };
    const railEast = { dx: ends[1][0] - here[0], dy: ends[1][1] - here[1] };
    return [
      {
        leg: 'US 78 east of Sweetwater',
        model: deg(Math.atan(SK.e)),
        dataset: deg(Math.atan2(east.dy, east.dx)),
        how: 'EB0 from 20 m past Sweetwater to its end',
      },
      {
        leg: 'US 78 west of Sweetwater',
        model: 0,
        dataset: deg(Math.atan2(-west.dy, west.dx)),
        how: 'EB0 from its start to 20 m before the stop bar; positive is toward north going west',
      },
      {
        leg: 'Temple Street',
        model: deg(Math.atan(SK.t)),
        dataset: deg(Math.atan2(tm.dy, tm.dx)),
        how: 'centreline.temple, end to end',
      },
      {
        leg: 'Track west of Sweetwater',
        model: deg(Math.atan(SK.w)),
        dataset: deg(Math.atan2(railWest.dy, -railWest.dx)),
        how: 'rail.north from the crossing to its west end (a chord of a curve); positive is toward north going west',
      },
      {
        leg: 'Track east of Sweetwater',
        model: 0,
        dataset: deg(Math.atan2(railEast.dy, railEast.dx)),
        how: 'rail.north from the crossing to its east end (a chord of a curve)',
      },
      {
        leg: 'Sweetwater south of US 78',
        model: deg(Math.atan(SK.s)),
        dataset: deg(Math.atan2(south.dx, -south.dy)),
        how: 'SB from 20 m past US 78 to its end; positive is toward east going south',
      },
    ];
  }

  function terrain(): TerrainSummary[] {
    const T = G.terrain;
    if (!T) throw new MissingFeature('the dataset has no terrain');
    return G.layers.paths.features.map((p) => {
      const hs = T.pathHeights[p.name] ?? [];
      const len = polylineLength(p.xy);
      // Length outside the terrain, sampled every 0.25 m.
      let outside = 0;
      for (let s = 0; s < len; s += 0.25) if (!insideTerrain(pointAt(p.xy, s).xy, T)) outside += 0.25;
      const out: TerrainSummary = { path: p.name, length: len, outside };
      if (p.model === 'SB' || p.model === 'NB') {
        const nr = must(firstCrossing(p.xy, rail('rail.north')), 'rail.north');
        const sr = must(firstCrossing(p.xy, rail('rail.south')), 'rail.south');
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
        // Positive: the crest is beyond the centreline of the track going south.
        if (best > -Infinity)
          out.crest = { station: at, height: best, fromTrackCentre: p.model === 'SB' ? at - c : c - at };
      }
      return out;
    });
  }

  /** The track bed in the terrain against the dataset's rails (terrain.trackBed in the dataset). */
  function trackBed(): { n: number; median: number; min: number; max: number; width: number } {
    const s = G.terrain?.trackBed?.samples;
    if (!s?.length) throw new MissingFeature('the dataset records no track bed in its terrain');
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

  // -------------------------------------------------------------------------------------------------------------
  // The document
  // -------------------------------------------------------------------------------------------------------------

  function buildReview(): string {
    const o: string[] = [];
    const p = (...lines: string[]): void => void o.push(...lines, '');
    /** A section; if the dataset lacks a feature it needs, the section says which instead of the review failing. */
    const section = (title: string, write: () => void): void => {
      p(`## ${title}`);
      const mark = o.length;
      try {
        write();
      } catch (e) {
        if (!(e instanceof MissingFeature)) throw e;
        o.length = mark;
        p(`Not taken: ${e.message}.`);
      }
    };
    const L = G.layers;

    p(`# Reference geometry against the model geometry: ${G.title}`);
    p(
      '<!-- Generated by scripts/geometry/reference-geometry-review.ts from a reference dataset and the model geometry.',
      '     Do not edit: change the data or the script and regenerate. -->',
    );
    p(
      `Dataset \`${G.id}@${G.version}\` against \`${DATA_VERSIONS.geometry}\` (the geometry simulation ${SIMULATION_VERSION} runs on).`,
    );
    p(
      '**Every figure here is a distance between lines of the dataset, or between constants of the model. ' +
        'Nothing in this file is a field measurement, and no simulation was run to produce it.** ' +
        'A difference says the dataset and the model disagree; it does not say which one is right. ' +
        'No model value was changed because of it.',
    );

    p('## Provenance of each layer');
    p(
      table(
        ['Layer', 'Features', 'Sources', 'Basis', 'Condition', 'Confidence', 'Method', 'Reuse'],
        [
          ...(['curbs', 'rails', 'markings', 'stopBars', 'paths'] as const).map(
            (k) => [k, String(L[k].features.length), L[k].provenance] as const,
          ),
          ...(G.terrain
            ? [['terrain', String(Object.keys(G.terrain.pathHeights).length), G.terrain.provenance] as const]
            : []),
        ].map(([k, n, v]) => [k, n, v.sources.join(', '), v.basis, v.condition, v.confidence, v.method, v.reuse]),
      ),
    );

    section('Frames and alignment', () => {
      const a = modelAlignment(G);
      const gd = G.frame.geodetic;
      p(
        `The dataset's frame is in metres with +X at bearing ${G.frame.xBearing}° and +Y at bearing ${G.frame.yBearing}°` +
          (gd
            ? ` (computed from its projection and rotation: ${localBearing(1, 0, gd).toFixed(1)}° and ${localBearing(0, 1, gd).toFixed(1)}°)`
            : ' (as stated; the dataset is not georeferenced)') +
          ', right-handed seen from above. The model draws x east and y south, so the dataset is placed on it by a translation and a mirror of Y, with no rotation and no scale: ' +
          `model x = dataset x + ${m(a.dx, 2)} and model y = ${m(a.dy, 2)} minus dataset y. ` +
          (G.alignment.type === 'crossing'
            ? `The translation puts the dataset's crossing point, where its Sweetwater centreline meets the centreline of its track, (${m(referenceCrossing(G)[0], 2)}, ${m(referenceCrossing(G)[1], 2)}) m, on the model's crossing point (60, ${MODEL_TRACK_CENTRE}).`
            : 'The translation is stated by the dataset.'),
      );
    });

    section('Topology and units', () => {
      const problems = networkProblems(G);
      p(
        `${L.paths.features.length} directed paths, ${G.joins.length} joins, ${L.curbs.features.length} curbs, ${L.rails.features.length} rails, ` +
          `${L.markings.features.length} markings and ${L.stopBars.features.length} stop bars. ` +
          (problems.length
            ? `**As a network of the sixteen simulation paths it has problems: ${problems.join('; ')}.**`
            : 'It is a complete network of the sixteen simulation paths: every join is an exact shared vertex, every turn leaves and merges in the direction of the path it shares the vertex with, and no path has a repeated vertex.'),
      );
      p(
        table(
          ['Path', 'Simulation path', 'Length, m', 'Source grid length, US survey ft', 'Reversed by the importer'],
          L.paths.features.map((x) => [
            x.name,
            x.model ?? 'none',
            m(polylineLength(x.xy), 2),
            x.gridLengthUSft === undefined ? 'n/a' : x.gridLengthUSft.toFixed(2),
            x.reversed === undefined ? 'n/a' : x.reversed ? 'yes' : 'no',
          ]),
        ),
      );
      p(
        'Path lengths are those of the pieces in the dataset, not of the model paths: a through path runs as far as the dataset goes, and a turn runs from where it was split off to where it rejoins.',
      );
      if (G.joins.length)
        p(
          table(
            ['Turn', 'End', 'Shared path', 'Vertex', 'Distance along the shared path, m', 'Direction cosine'],
            G.joins.map((j) => {
              const c = checkJoin(G, j);
              return [j.turn, j.endpoint, j.sharedPath, String(j.vertex), m(c.station, 2), c.alignment.toFixed(2)];
            }),
          ),
        );
    });

    section('Along southbound Sweetwater', () => {
      const rows = southbound();
      p('Metres beyond the centreline of the track, along the southbound path (negative: before the track).');
      p(compare(rows, 'Model, m', 'Dataset, m'));
    });

    section('Along northbound Sweetwater', () => {
      const rows = northbound();
      p('Metres before the centreline of the track, along the northbound path (negative: beyond the track).');
      p(compare(rows, 'Model, m', 'Dataset, m'));
    });

    section('Between the track and US 78', () => {
      const rows = trackToHighway();
      p(
        'Readings of the distance between the track and the highway, all along the southbound path, beside the same distance in the model. ' +
          'A roadside sign at the crossing reads "33 FEET BETWEEN TRACKS & HIGHWAY" (10.1 m); which two points it refers to is not established, and none of these is a statement about the sign.',
      );
      p(
        table(
          ['From, to', 'Dataset', 'Model'],
          rows.map((r) => [r.what, mft(r.dataset), r.model === undefined ? 'none' : mft(r.model)]),
        ),
      );
    });

    section('The US 78 intersection', () => {
      p(compare(intersectionSize(), 'Model, m', 'Dataset, m'));
    });

    section('Turn bays: opening, taper and full width', () => {
      const rows = bays();
      p(
        `"Opens" is the distance from where the turning path leaves the through path to the stop line, along the turning path. ` +
          `"Full offset" is the part of that distance over which the turning path stands at least ${FULL_OFFSET.toFixed(1)} m (10 ft) to the side of the path it left, continuously to the stop line; the rest is taper. ` +
          "Both are taken the same way on the dataset's paths and on the model's drawing paths. A path is a lane centre, so its taper is that of whoever drew it, not necessarily a design taper. " +
          'The lane line is the marking between the two lanes.',
      );
      p(
        table(
          [
            'Bay',
            'Model: opens, m',
            'Model: full offset, m',
            'Dataset: opens, m',
            'Dataset: full offset, m',
            'Dataset: taper, m',
            'Dataset lane line, m',
            'Dataset stop line',
          ],
          rows.map((b) => [
            `${b.name} (${b.modelPath})`,
            b.model.open === undefined ? 'own lane from the model edge' : m(b.model.open),
            b.model.open === undefined ? 'whole lane' : m(b.model.full),
            m(b.dataset.open),
            m(b.dataset.full),
            b.dataset.full === undefined ? 'n/a' : m(b.dataset.open - b.dataset.full),
            m(b.dataset.laneLine),
            b.dataset.stopIs,
          ]),
        ),
      );
    });

    section('The westbound right-turn lane on the curb of the east approach', () => {
      const ec = eastApproachCurb();
      p(
        "The north curb of the east approach gives a reading of the westbound right-turn lane that does not depend on the dataset's path. " +
          `Far from the intersection the curb runs ${m(ec.base, 2)} m from the centre of the westbound through path (the median 50 to 80 m before the stop bar). ` +
          `It starts to widen ${m(ec.opens)} m before the westbound stop bar, has gained 3.0 m (10 ft) by ${m(ec.gained(3.0))} m before it and 3.3 m (11 ft) by ${m(ec.gained(3.3))} m before it. ` +
          `The model opens the lane ${m(TURNS.WR.stop - SWITCHES.WR.at)} m before the stop line and draws it at full width after an 8 m taper.`,
      );
      p(
        table(
          ['Before the westbound stop bar, m', ...ec.profile.map((x) => String(x.before))],
          [['North curb to the centre of the westbound through path, m', ...ec.profile.map((x) => m(x.curb))]],
        ),
      );
    });

    section('Stop line to the end of each turn', () => {
      const rows = turnLengths();
      p(
        'How far a turning vehicle travels from its stop line to the point where it is on its new path. In the model this is the end of the turn arc; in a dataset it is where the turn was rejoined to the receiving path, which may be further downstream than the end of the physical turn.',
      );
      p(compare(rows, 'Model, m', 'Dataset, m'));
    });

    section('Temple Street', () => {
      p(compare(temple(), 'Model, m', 'Dataset, m'));
    });

    section('Leg directions', () => {
      const rows = legs();
      p(
        'Degrees from the frame axis. These affect only how the 3D view draws the legs: the simulation is one-dimensional along each path, so a leg angle changes no simulated result.',
      );
      p(
        table(
          ['Leg', 'Model (3D view), °', 'Dataset, °', 'How the dataset figure is taken'],
          rows.map((l) => [l.leg, l.model.toFixed(1), l.dataset.toFixed(1), l.how]),
        ),
      );
    });

    section('Terrain coverage and the crest', () => {
      const ter = terrain();
      const T = G.terrain!;
      const cov = T.coverage;
      p(
        `The terrain covers ${cov.xMin} to ${cov.xMax} m in dataset X and ${cov.yMin} to ${cov.yMax} m in dataset Y. ` +
          'Heights exist only inside it; where a path runs beyond it, its height is unknown (not zero).',
      );
      const outside = ter.filter((x) => x.outside > 0);
      if (outside.length)
        p(
          table(
            ['Path', 'Length, m', 'Outside the terrain, m'],
            outside.map((x) => [x.path, m(x.length), m(x.outside)]),
          ),
        );
      const crests = ter.filter((x) => x.crest);
      if (crests.length) {
        const zero = G.frame.geodetic?.originNavd88Ft;
        p(
          'The highest ground sample within 30 m of the track, along each Sweetwater path (ground heights, not rail heights):',
        );
        p(
          table(
            [
              'Path',
              'Crest height above the frame zero, m',
              'Crest elevation, ft NAVD88',
              'Crest south of the centreline of the track, m',
            ],
            crests.map((x) => [
              x.path,
              m(x.crest!.height, 2),
              zero === undefined ? 'n/a' : (zero + x.crest!.height / FT).toFixed(1),
              signed(x.crest!.fromTrackCentre),
            ]),
          ),
        );
      }
    });

    section('How the terrain registers with the rails', () => {
      const tb = trackBed();
      p(
        `${G.terrain!.trackBed!.rule.split(' Each sample')[0]} ` +
          `Over ${tb.n} such sections the centre of the bed lies ${m(Math.abs(tb.median), 2)} m ${tb.median < 0 ? 'toward -Y' : 'toward +Y'} of the centreline of the dataset's rails ` +
          `(median; range ${m(Math.min(Math.abs(tb.max), Math.abs(tb.min)), 2)} to ${m(Math.max(Math.abs(tb.max), Math.abs(tb.min)), 2)} m), and the bed is ${m(tb.width, 1)} m wide (median). ` +
          'The terrain and the rails therefore disagree by about that much across the track; along the track the comparison says nothing. Neither is corrected for it.',
      );
    });
    return o.join('\n').trimEnd() + '\n';
  }

  return {
    southbound,
    northbound,
    trackToHighway,
    intersectionSize,
    bays,
    eastApproachCurb,
    turnLengths,
    temple,
    legs,
    terrain,
    trackBed,
    buildReview,
  };
}

export type Review = ReturnType<typeof createReview>;

/** Reads a dataset file, refusing one the reference-geometry module cannot read. */
export function readDataset(file: string): ReferenceGeometry {
  const parsed = parseReferenceGeometry(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.ok) throw new Error(`${file} is not a reference dataset:\n  ${parsed.problems.join('\n  ')}`);
  return parsed.dataset;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const o = args.indexOf('--out');
  const out = o >= 0 ? args.splice(o, 2)[1] : undefined;
  const file = args[0];
  if (!file) {
    console.error('usage: node scripts/geometry/reference-geometry-review.ts <dataset.json> [--out <review.md>]');
    process.exit(2);
  }
  const target = resolve(out ?? file.replace(/\.json$/, '') + '.review.md');
  writeFileSync(target, createReview(readDataset(resolve(file))).buildReview());
  console.log(`Wrote ${target}`);
}
