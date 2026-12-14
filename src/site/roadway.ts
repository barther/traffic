// The roadway of the site as a lane model, and everything that is derived from it.
//
// data/site/roadway.json is the one description of the physical roadway: alignments (reference lines digitized on
// the ground), and along each alignment the lanes, each lane's two edges given as offsets from the alignment that may
// change with distance. A turn lane's taper is therefore not a drawing: it is the stretch over which the lane's width
// grows from nothing (where it OPENS) to its full width (where usable storage begins). Stop lines are stations on
// lanes; junctions are the areas where lanes meet.
//
// From that one description this module derives the surfaces to pave, the lines to paint, the stop bars, the lane
// centrelines and the figures the validation reports (opening, full width, storage). Rendering, the engineering view
// and, when it is connected, the simulation all take their geometry from here, so a stop bar or a taper moved in the
// data moves everywhere.
//
// Pure geometry: no rendering and no simulation imports.

/** A point of the site frame, [x east, y north], metres. */
export type XY = number[];

/** How well a value is known (the classes the validation reports). */
export type Basis = 'measured' | 'derived' | 'estimated' | 'unresolved';

export interface Provenance {
  basis: Basis;
  /** Ids of data/site/sources.json. */
  sources: string[];
  /** What was read, where, and how precisely. */
  note: string;
}

export interface AlignmentSpec {
  name: string;
  /** Reference line, in the direction of increasing station. */
  points: XY[];
  provenance: Provenance;
}

export type LaneKind = 'through' | 'left' | 'right' | 'shared' | 'median' | 'shoulder';
export type LineStyle = 'solid' | 'broken' | 'dotted' | 'double' | 'none';

export interface MarkSpec {
  color: 'white' | 'yellow';
  style: LineStyle;
}

export interface LaneSpec {
  id: string;
  kind: LaneKind;
  /** +1 if traffic travels toward increasing station of the alignment, -1 if toward decreasing; 0 for no traffic. */
  travel: 1 | -1 | 0;
  /**
   * The lane's two edges as [station, offset] pairs, offset in metres to the LEFT of the alignment (negative: right),
   * linear between pairs. `a` and `b` are simply the two edges; which is the driver's left follows from `travel`.
   * Both run over the same range of stations. Where they meet the lane has no width: that is where it opens.
   */
  a: number[][];
  b: number[][];
  /** Station of the stop line, for a lane that ends at one. */
  stop?: number;
  /**
   * Where a single file of vehicles keeps to, when the lane's pavement is wider than one lane and nothing is painted:
   * [station, offset] pairs like the edges. Pavement beyond it is room a driver may or may not use; it is not a lane.
   */
  markedEdge?: number[][];
  /** Width of the stop bar along the lane, metres. */
  stopBarWidth?: number;
  /** Lines painted along edge a and edge b; defaults follow from the neighbours when absent. */
  markA?: MarkSpec;
  markB?: MarkSpec;
  /** The simulation movements that use the lane (ids of src/geometry/paths.ts), for the paths derived later. */
  movements?: string[];
  provenance: Provenance;
}

export interface LegSpec {
  id: string;
  alignment: string;
  lanes: LaneSpec[];
}

export interface JunctionSpec {
  id: string;
  /** Outline of the paved area where the legs meet. */
  ring: XY[];
  provenance: Provenance;
}

export interface PavementSymbol {
  /** 'arrow-left', 'arrow-right', 'arrow-through', 'arrow-through-left', 'arrow-through-right', 'rxr', ... */
  type: string;
  xy: XY;
  /** Compass bearing of the direction of travel the symbol is painted for, degrees. */
  headingDegrees: number;
  /**
   * A railroad crossing symbol as measured on the image: the length of its X along the lane, and the stations (along
   * the alignment it lies on) of the transverse line before and after it, each as [from, to]. `lettersResolved` says
   * whether its two R letters can be made out at the image's resolution; where they cannot they are drawn at the
   * standard size and place.
   */
  xLengthM?: number;
  transverseLineStations?: number[][];
  lettersResolved?: boolean;
  note?: string;
}

export interface RoadwaySpec {
  id: string;
  version: string;
  frame: string;
  /** The source its coordinates were read from: the key of its registration in data/site/frame.json. */
  digitizedOn?: string;
  description: string;
  /** The area the roadway layer covers, for the renderer. */
  extent: { x0: number; y0: number; x1: number; y1: number };
  alignments: Record<string, AlignmentSpec>;
  legs: LegSpec[];
  junctions: JunctionSpec[];
  /** Symbols painted on the pavement (turn arrows, railroad crossing symbols): evidence of how a lane is used. */
  symbols?: PavementSymbol[];
  /** Paved areas that are not lanes: aprons, gore areas, the crossing panels. */
  surfaces: { id: string; kind: 'asphalt' | 'concrete' | 'shoulder'; ring: XY[]; provenance: Provenance }[];
}

// ---------------------------------------------------------------------------------------------------------------
// Alignments
// ---------------------------------------------------------------------------------------------------------------

export interface Alignment {
  points: XY[];
  /** Station of each point. */
  stations: number[];
  length: number;
}

export function alignment(points: XY[]): Alignment {
  const stations = [0];
  for (let i = 1; i < points.length; i++)
    stations.push(stations[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, stations, length: stations[stations.length - 1] };
}

/** The point at a station and offset (metres to the left), and the unit direction of the alignment there. */
export function locate(al: Alignment, s: number, offset = 0): { xy: XY; dir: XY } {
  const n = al.points.length;
  let i = 1;
  while (i < n - 1 && al.stations[i] < s) i++;
  const a = al.points[i - 1];
  const b = al.points[i];
  const len = al.stations[i] - al.stations[i - 1] || 1;
  const t = (s - al.stations[i - 1]) / len;
  const dx = (b[0] - a[0]) / len;
  const dy = (b[1] - a[1]) / len;
  // Left of (dx, dy) is (-dy, dx).
  return { xy: [a[0] + (b[0] - a[0]) * t - dy * offset, a[1] + (b[1] - a[1]) * t + dx * offset], dir: [dx, dy] };
}

/** Station and offset (to the left) of the point of the alignment nearest to p. */
export function stationOf(al: Alignment, p: XY): { s: number; offset: number } {
  let best = { s: 0, offset: 0 };
  let bestD = Infinity;
  for (let i = 1; i < al.points.length; i++) {
    const a = al.points[i - 1];
    const b = al.points[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    if (!len2) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
    const qx = a[0] + dx * t;
    const qy = a[1] + dy * t;
    const d = Math.hypot(p[0] - qx, p[1] - qy);
    if (d < bestD) {
      bestD = d;
      const cross = dx * (p[1] - a[1]) - dy * (p[0] - a[0]);
      best = { s: al.stations[i - 1] + t * Math.sqrt(len2), offset: cross >= 0 ? d : -d };
    }
  }
  return best;
}

/** Value of a piecewise-linear [station, value] list at a station (held at its ends). */
export function valueAt(pairs: number[][], s: number): number {
  if (s <= pairs[0][0]) return pairs[0][1];
  for (let i = 1; i < pairs.length; i++)
    if (s <= pairs[i][0]) {
      const [s0, v0] = pairs[i - 1];
      const [s1, v1] = pairs[i];
      return s1 === s0 ? v1 : v0 + ((v1 - v0) * (s - s0)) / (s1 - s0);
    }
  return pairs[pairs.length - 1][1];
}

// ---------------------------------------------------------------------------------------------------------------
// Lanes
// ---------------------------------------------------------------------------------------------------------------

/**
 * Width at which a turn lane counts as full width: storage that is clear of the lane beside it (3.0 m, 10 ft). A lane
 * that is narrower than that at its own stop line is full width once it has 95% of the width it has there.
 */
export const FULL_WIDTH = 3.0;

export interface Lane {
  spec: LaneSpec;
  leg: string;
  alignment: Alignment;
  /** Range of stations the lane exists over. */
  from: number;
  to: number;
  /** Station where traffic enters the lane and where it leaves it (the stop line, when it has one). */
  entry: number;
  exit: number;
  /** Outline of the lane's surface. */
  ring: XY[];
  /** Centreline in the direction of travel (or of increasing station when there is no travel). */
  centre: XY[];
  /** Stations of `centre`. */
  centreStations: number[];
}

const STEP = 1;

function stationsBetween(spec: LaneSpec): number[] {
  const set = new Set<number>();
  for (const p of [...spec.a, ...spec.b]) set.add(p[0]);
  const lo = Math.max(spec.a[0][0], spec.b[0][0]);
  const hi = Math.min(spec.a[spec.a.length - 1][0], spec.b[spec.b.length - 1][0]);
  for (let s = Math.ceil(lo / STEP) * STEP; s < hi; s += STEP) set.add(s);
  if (spec.stop !== undefined) set.add(spec.stop);
  return [...set].filter((s) => s >= lo && s <= hi).sort((x, y) => x - y);
}

export function width(spec: LaneSpec, s: number): number {
  return Math.abs(valueAt(spec.a, s) - valueAt(spec.b, s));
}

export function buildLane(spec: LaneSpec, leg: string, al: Alignment): Lane {
  const ss = stationsBetween(spec);
  const edgeA = ss.map((s) => locate(al, s, valueAt(spec.a, s)).xy);
  const edgeB = ss.map((s) => locate(al, s, valueAt(spec.b, s)).xy);
  const from = ss[0];
  const to = ss[ss.length - 1];
  const mid = ss.map((s) => locate(al, s, (valueAt(spec.a, s) + valueAt(spec.b, s)) / 2).xy);
  const forward = spec.travel >= 0;
  const stop = spec.stop;
  return {
    spec,
    leg,
    alignment: al,
    from,
    to,
    entry: forward ? from : to,
    exit: stop ?? (forward ? to : from),
    ring: [...edgeA, ...edgeB.reverse()],
    centre: forward ? mid : [...mid].reverse(),
    centreStations: forward ? ss : [...ss].reverse(),
  };
}

export interface LaneLengths {
  /** Stop line back to where the lane opens (its width leaves zero), metres along the alignment. */
  opening: number | null;
  /** Stop line back to where the lane first has its full width (see FULL_WIDTH) and keeps it to the stop line. */
  fullWidth: number | null;
  /** opening - fullWidth: the taper. */
  taper: number | null;
  /** Width at the stop line. */
  widthAtStop: number;
}

/** Opening, full-width length and taper of a lane that ends at a stop line: three separate quantities. */
export function laneLengths(lane: Lane): LaneLengths {
  const spec = lane.spec;
  const stop = spec.stop;
  if (stop === undefined) return { opening: null, fullWidth: null, taper: null, widthAtStop: NaN };
  const back = spec.travel >= 0 ? -1 : 1;
  const far = spec.travel >= 0 ? lane.from : lane.to;
  let opening: number | null = null;
  let full: number | null = null;
  let stillFull = true;
  const reach = Math.abs(far - stop);
  const enough = Math.min(FULL_WIDTH, 0.95 * width(spec, stop));
  for (let i = 0; i * 0.05 <= reach + 1e-9; i++) {
    const d = i * 0.05;
    const w = width(spec, stop + back * d);
    if (stillFull && w >= enough) full = d;
    else stillFull = false;
    // The lane opens where its width leaves zero: the first station, going back from the stop line, with none.
    if (w <= 1e-9) {
      opening = d;
      break;
    }
    opening = d;
  }
  // A lane that is still open at its far end does not open within the model: it has no opening to report.
  const openAtFar = width(spec, far) > 0.05;
  return {
    opening: openAtFar ? null : opening,
    fullWidth: full,
    taper: openAtFar || opening === null || full === null ? null : opening - full,
    widthAtStop: width(spec, stop),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The derived roadway
// ---------------------------------------------------------------------------------------------------------------

export interface Marking {
  kind: string;
  color: 'white' | 'yellow';
  /** Width, metres. */
  width: number;
  /** Dash pattern, metres on and off; solid when absent. */
  dash?: number[];
  line: XY[];
}

export interface Roadway {
  spec: RoadwaySpec;
  version: string;
  extent: { x0: number; y0: number; x1: number; y1: number };
  alignments: Record<string, Alignment>;
  lanes: Lane[];
  /** Surfaces to pave, as polygons of rings. */
  pavement: XY[][][];
  shoulders: XY[][][];
  concrete: XY[][][];
  markings: Marking[];
  stopBars: { id: string; lane: string; ring: XY[] }[];
  symbols: PavementSymbol[];
}

const LINE = 0.12;
const DASH: Record<LineStyle, number[] | undefined> = {
  solid: undefined,
  double: undefined,
  // 10 ft stripes, 30 ft gaps: the standard broken lane line.
  broken: [3.05, 9.15],
  // 2 ft dots, 4 ft gaps: a line a driver may cross into a turn lane.
  dotted: [0.61, 1.22],
  none: undefined,
};

function markLines(edge: XY[], al: Alignment, mark: MarkSpec, kind: string): Marking[] {
  if (mark.style === 'none' || edge.length < 2) return [];
  if (mark.style !== 'double') return [{ kind, color: mark.color, width: LINE, dash: DASH[mark.style], line: edge }];
  // Two lines 0.1 m apart, either side of the edge.
  const shift = (d: number): XY[] =>
    edge.map((p) => {
      const st = stationOf(al, p);
      return locate(al, st.s, st.offset + d).xy;
    });
  return [
    { kind, color: mark.color, width: LINE, line: shift(0.11) },
    { kind, color: mark.color, width: LINE, line: shift(-0.11) },
  ];
}

/** A displacement that brings coordinates read from one source onto the site frame (data/site/frame.json). */
export interface Registration {
  dx: number;
  dy: number;
}

/**
 * Everything derived from the roadway description. The description keeps its coordinates as they were read from its
 * source; `registration` moves every one of them onto the site frame as they are used.
 */
export function buildRoadway(input: RoadwaySpec, registration: Registration = { dx: 0, dy: 0 }): Roadway {
  const move = (p: XY): XY => [p[0] + registration.dx, p[1] + registration.dy];
  const spec: RoadwaySpec =
    registration.dx === 0 && registration.dy === 0
      ? input
      : {
          ...input,
          alignments: Object.fromEntries(
            Object.entries(input.alignments).map(([id, a]) => [id, { ...a, points: a.points.map(move) }]),
          ),
          junctions: input.junctions.map((j) => ({ ...j, ring: j.ring.map(move) })),
          surfaces: input.surfaces.map((x) => ({ ...x, ring: x.ring.map(move) })),
          symbols: input.symbols?.map((x) => ({ ...x, xy: move(x.xy) })),
        };
  const alignments: Record<string, Alignment> = {};
  for (const [id, a] of Object.entries(spec.alignments)) alignments[id] = alignment(a.points);
  const lanes: Lane[] = [];
  const markings: Marking[] = [];
  const stopBars: Roadway['stopBars'] = [];
  const pavement: XY[][][] = [];
  const shoulders: XY[][][] = [];
  const concrete: XY[][][] = [];
  for (const leg of spec.legs) {
    const al = alignments[leg.alignment];
    if (!al) throw new Error(`Leg ${leg.id} refers to an unknown alignment '${leg.alignment}'`);
    for (const ls of leg.lanes) {
      const lane = buildLane(ls, leg.id, al);
      lanes.push(lane);
      (ls.kind === 'shoulder' ? shoulders : pavement).push([lane.ring]);
      // Lines stop at the stop line: nothing is painted through a junction.
      const paintFrom = ls.stop !== undefined && ls.travel < 0 ? ls.stop : lane.from;
      const paintTo = ls.stop !== undefined && ls.travel > 0 ? ls.stop : lane.to;
      const ss = stationsBetween(ls).filter((s) => s >= paintFrom && s <= paintTo);
      for (const [edge, mark] of [
        [ls.a, ls.markA],
        [ls.b, ls.markB],
      ] as const) {
        if (!mark) continue;
        // Paint only where the lane has opened, so a taper's line starts where the lane does.
        const pts = ss.filter((s) => width(ls, s) > 0.3).map((s) => locate(al, s, valueAt(edge, s)).xy);
        markings.push(...markLines(pts, al, mark, ls.kind));
      }
      if (ls.stop !== undefined) {
        const w = ls.stopBarWidth ?? 0.6;
        // `stop` is the edge a vehicle stops at; the bar lies beyond it.
        const far = ls.stop + Math.sign(ls.travel || 1) * w;
        const a0 = valueAt(ls.a, ls.stop);
        const b0 = valueAt(ls.b, ls.stop);
        stopBars.push({
          id: `stop:${ls.id}`,
          lane: ls.id,
          ring: [
            locate(al, ls.stop, a0).xy,
            locate(al, ls.stop, b0).xy,
            locate(al, far, b0).xy,
            locate(al, far, a0).xy,
          ],
        });
      }
    }
  }
  for (const j of spec.junctions) pavement.push([j.ring]);
  for (const s of spec.surfaces)
    (s.kind === 'concrete' ? concrete : s.kind === 'shoulder' ? shoulders : pavement).push([s.ring]);
  return {
    spec,
    version: spec.version,
    extent: spec.extent,
    alignments,
    lanes,
    pavement,
    shoulders,
    concrete,
    markings,
    stopBars,
    symbols: spec.symbols ?? [],
  };
}

/** The lane of an id. */
export function laneOf(r: Roadway, id: string): Lane {
  const l = r.lanes.find((x) => x.spec.id === id);
  if (!l) throw new Error(`The roadway has no lane '${id}'`);
  return l;
}
