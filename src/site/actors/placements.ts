// Where the roadside equipment of the site scene stands: crossing gates, signal heads and the span wire they hang
// from, poles, cabinets, the stop sign. THE ONE PLACE these positions are decided.
//
// Two sources, and every placement says which it has (`basis`, `rule`):
//
//   data/site/equipment.json  what could be located in the lidar and the orthoimage (the two gate masts, poles,
//                             cabinets, two groups of objects hanging over the intersection that are read as signal
//                             heads); that the existing signal hangs from span wire (reported by the requester); which
//                             poles the wires are taken to run between (estimated: no wire is visible in the public
//                             sources); the poles and the span of the proposed Temple Street signal (conceptual design
//                             assumptions); and the design values of a span (sag, clearance).
//   rules, below              everything that file does not give, derived from the lane model: which head hangs where
//                             along a wire (over the continuation of the lane it controls), how high the wire must be
//                             attached for its lowest head to clear the pavement, the length of the gate arms, the stop
//                             sign (which the file records as NOT FOUND in the imagery).
//
// Without the file every position is estimated by rule (estimatePlacements). None of this is survey data, and nothing
// here is signal logic: a head records which displayed face it shows (src/signals/display.ts), no more. Which head
// shows which face is one table, SIGNAL_HEADS, for every stage.
import { locate, stationOf, valueAt, type Lane, type Registration, type Roadway, type XY } from '../roadway.ts';
import { UNIFIED_STAGE } from '../stage.ts';
import type { DisplayedIndications } from './types.ts';
import type { Line } from './ground.ts';

export type PlacementBasis = 'estimated' | 'measured' | 'derived' | 'reported' | 'assumed' | 'unresolved';
/** 'proposed' equipment belongs to the unified signal and is drawn only at stage 4. */
export type PlacementCondition = 'existing' | 'proposed';

interface Common {
  id: string;
  basis: PlacementBasis;
  condition: PlacementCondition;
  /** The rule the position follows, or where it was read from. */
  rule: string;
}

export interface GatePlacement extends Common {
  type: 'gate';
  /** Foot of the mast, site metres. */
  xy: XY;
  /** Direction of travel of the traffic the gate stops, radians counter-clockwise from east. */
  heading: number;
  /** Length of the arm from the mast toward the middle of the road, metres (always estimated). */
  armLength: number;
}

export interface HeadPlacement extends Common {
  type: 'signal-head';
  /** Point on the ground under the head. */
  xy: XY;
  /** Direction of travel of the traffic the head faces: the head looks back along it, at its lane's stop line. */
  heading: number;
  /** The displayed face it shows. */
  face: keyof DisplayedIndications;
  /** Three ball or protected arrow sections, or four sections on a flashing-yellow-arrow face. */
  kind: 'ball' | 'left-arrow' | 'protected-left';
  /** Its group in SIGNAL_HEADS, and the lane whose continuation it hangs over. */
  group: string;
  lane: string;
  /** The messenger wire it hangs from (a span placement's id), and where along it: 0 at `from`, 1 at `to`. */
  span: string;
  u: number;
  /**
   * Elevations, metres in the datum of the ground given to the placements: of the messenger where the hanger is
   * clamped, of the middle of the housing, and of the tether wire at the foot of the housing.
   */
  zWire: number;
  z: number;
  zTether: number;
  /** Height of the lowest part (the backplate's lower edge) above the pavement under the head, metres. */
  clearance: number;
  /** Distance beyond the stop line of its lane, along the lane's direction, and to the left of its centre line. */
  beyond: number;
  lateral: number;
}

export interface PolePlacement extends Common {
  type: 'pole';
  xy: XY;
  /** Height drawn, metres. */
  height: number;
  /** Carries a span: its height is then at least what the span's attachment needs. */
  strain?: boolean;
  /** Suspended junction at the end of the tension wire, if the box corner is set in from this pole. */
  junction?: XY;
  /** Illustrative roadside relocation when a proposed lane covers the recorded foot. */
  proposedXY?: XY;
  /** The height the equipment file records, when that is not the height drawn. */
  recordedHeight?: number;
}

export interface SpanPlacement extends Common {
  type: 'span';
  /**
   * A wire between two poles: the messenger, which carries the heads, or the tether below it, to which the foot of
   * every head is clamped. Both hang in the same curve.
   */
  kind: 'messenger' | 'tether';
  /** The signal installation it belongs to, and the poles (placement ids) it runs between. */
  installation: string;
  fromPole: string;
  toPole: string;
  from: XY;
  to: XY;
  /** Elevation of the wire at each pole. */
  zFrom: number;
  zTo: number;
  /** How far the wire hangs below the straight line between its ends at the middle of the span, metres. */
  sag: number;
}

export interface StopSignPlacement extends Common {
  type: 'stop-sign';
  xy: XY;
  heading: number;
}

export interface CabinetPlacement extends Common {
  type: 'cabinet';
  xy: XY;
  /** Plan size and height, metres. */
  size: [number, number];
  height: number;
}

export type Placement =
  GatePlacement | HeadPlacement | PolePlacement | SpanPlacement | StopSignPlacement | CabinetPlacement;

/** Height of the ground at a site point, metres in any one datum. */
export type Elevation = (x: number, y: number) => number;

/** Distance of a gate mast from the track centreline, along the road, metres (the rule used without the file). */
export const GATE_FROM_TRACK = 4.5;
/** Distance of a gate mast or a sign beyond the edge of the lane it stands beside, metres. */
const BESIDE_LANE = 1.2;

/** Spacing of the sections of a signal head (300 mm lenses), and how far its backplate reaches beyond the housing. */
export const SECTION = 0.356;
export const BACKPLATE_MARGIN = 0.13;
/** Sections of a head: red, yellow, green; or red arrow, yellow arrow, flashing yellow arrow, green arrow. */
export const sectionsOf = (kind: HeadPlacement['kind']): number => (kind === 'left-arrow' ? 4 : 3);

/**
 * The design values of a span. ASSUMPTIONS, recorded with their basis in data/site/equipment.json (spanWire), which
 * is what the scene uses; these are the same values, for a site without the file.
 */
export interface SpanDesign {
  /** Sag at the middle of the span as a share of its length. */
  sagRatio: number;
  /** Least height of the lowest part of any head, and of the tether wire, above the pavement under it, metres. */
  clearance: number;
  /** Distance of the tether wire below the messenger, metres: the tallest head and its hanger. */
  drop: number;
  /** Height of the top of a strain pole above the messenger's attachment, metres. */
  poleTop: number;
}
export const SPAN_DEFAULTS: SpanDesign = { sagRatio: 0.05, clearance: 5.2, drop: 1.6, poleTop: 0.3 };

const ESTIMATED = { basis: 'estimated', condition: 'existing' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Which head shows which face
// ---------------------------------------------------------------------------------------------------------------

export interface FaceSpec {
  /** The key of displayedIndications(S) the head shows. */
  face: keyof DisplayedIndications;
  kind: HeadPlacement['kind'];
  /** Metres to the left of the lane's centre line (negative: right). */
  left: number;
}

export interface HeadGroup {
  id: string;
  /** Where it is and what it is for, in the words of the owner's table of the arrangement. */
  location: string;
  /** The installation whose spans it hangs on. */
  installation: 'us78-sweetwater' | 'temple-sweetwater';
  /** existing: stands at every stage. proposed: stands at stage 4 only. */
  condition: PlacementCondition;
  /**
   * At stage 4 the group is a REPEATER of this group's entry control: it shows the same indication and nobody stops
   * at it. At the other stages (where it stands) it is the primary control of its own stop line.
   */
  repeats?: string;
  /**
   * The lanes it serves and the faces over each. A head hangs where the continuation of its lane beyond the stop line
   * passes under a wire; `toward` (for a repeater inside the unified intersection, which has no stop line of its own)
   * makes the line the one from the end of `lane` to the start of that lane.
   */
  lanes: { lane: string; toward?: string; faces: FaceSpec[] }[];
}

const ball = (face: keyof DisplayedIndications, left = 0): FaceSpec => ({ face, kind: 'ball', left });
const arrow = (face: keyof DisplayedIndications, left = 0): FaceSpec => ({ face, kind: 'left-arrow', left });

/**
 * EVERY SIGNAL HEAD AND THE FACE IT SHOWS, for every stage. A left-turn lane has a four-section flashing-yellow-arrow
 * face; any other lane a three-section ball. The face is a key of displayedIndications(S) (src/signals/display.ts):
 * the scene lights what that function returns for the key and decides nothing.
 *
 * Stage 4 (the unified signal) makes one intersection of the area from Temple Street to US 78. Each direction of
 * Sweetwater Road is then controlled where it ENTERS (southbound north of Temple Street, northbound at US 78) and
 * has a repeater at the far end (southbound at US 78, northbound at Temple Street). A repeater has the SAME key as
 * the ball of the control it repeats, so the two cannot show different indications: 'SB' is the unified signal's
 * southbound head at stage 4 (TS) and the US 78 southbound head at stages 1 to 3 (XS), by display.ts, not by this
 * table. tests/unit/site-signals.test.ts checks the pairing.
 *
 * A head over a lane that carries one turn reads the face of that turn (EBL, WBL, WBR; KI-40), not the shared ML or
 * M: while the engine holds the eastbound left or the westbound right (a train, a zone hold) that face shows the
 * hold, so the driver under it is not shown "go" for a movement that is held. The eastbound right lane turns away
 * from the crossing, is never held, and reads the shared ball. EBT and WBT allow independent through starts.
 */
export const SIGNAL_HEADS: readonly HeadGroup[] = [
  {
    id: 'us78-eb',
    location: 'Eastbound US 78: through and turning controls',
    installation: 'us78-sweetwater',
    condition: 'existing',
    lanes: [
      { lane: 'us78w-eb-left', faces: [arrow('EBL')] },
      { lane: 'us78w-eb-through', faces: [ball('EBT')] },
      { lane: 'us78w-eb-right', faces: [ball('M')] },
    ],
  },
  {
    id: 'us78-wb',
    location: 'Westbound US 78: through and turning controls',
    installation: 'us78-sweetwater',
    condition: 'existing',
    lanes: [
      { lane: 'us78e-wb-left', faces: [arrow('WBL')] },
      { lane: 'us78e-wb', faces: [ball('WBT')] },
      { lane: 'us78e-wb-right', faces: [ball('WBR')] },
    ],
  },
  {
    id: 'sweetwater-nb-us78',
    location: 'Northbound Sweetwater at US 78: the northbound entry control (primary at every stage)',
    installation: 'us78-sweetwater',
    condition: 'existing',
    lanes: [
      { lane: 'sww-s-nb-left', faces: [arrow('NLA')] },
      { lane: 'sww-s-nb', faces: [ball('XN')] },
    ],
  },
  {
    id: 'sweetwater-sb-us78',
    location:
      'Southbound Sweetwater at US 78: the southbound control at stages 1 to 3; at stage 4 the paired southbound repeater',
    installation: 'us78-sweetwater',
    condition: 'existing',
    repeats: 'sweetwater-sb-temple',
    // One southbound lane: the left-turn arrow face over the file of vehicles, the ball 2.4 m (8 ft) to its right,
    // over the flare.
    lanes: [{ lane: 'sww-x-sb-us78', faces: [arrow('SBL', 0), ball('SB', -2.4)] }],
  },
  {
    id: 'sweetwater-sb-temple',
    location: 'Southbound Sweetwater at Temple Street: the primary southbound entry control (stage 4)',
    installation: 'temple-sweetwater',
    condition: 'proposed',
    // Two faces for the one lane, 2.4 m (8 ft) apart: over the lane and over the centre line to its left.
    lanes: [{ lane: 'sww-n-sb', faces: [ball('SB', 0), ball('SB', 2.4)] }],
  },
  {
    id: 'sweetwater-nb-temple',
    location: 'Northbound Sweetwater at Temple Street: the paired northbound repeater (stage 4)',
    installation: 'temple-sweetwater',
    condition: 'proposed',
    repeats: 'sweetwater-nb-us78',
    lanes: [{ lane: 'sww-x-nb', toward: 'sww-n-nb', faces: [ball('XN')] }],
  },
  {
    id: 'temple-wb',
    location: 'Westbound Temple Street: controlled entry into Sweetwater Road (stage 4)',
    installation: 'temple-sweetwater',
    condition: 'proposed',
    // Every vehicle turns: a face for the left turn and one for the right, 2.4 m apart about the lane's line.
    lanes: [{ lane: 'temple-wb', faces: [ball('TL', 1.2), ball('TR', -1.2)] }],
  },
];

export type HeadRole = 'primary' | 'repeater';

/** What a group is at a stage: the control of its stop line, a repeater of another group's, or (null) not there. */
export function roleAt(group: HeadGroup, stage: number): HeadRole | null {
  const unified = stage === UNIFIED_STAGE;
  if (group.condition === 'proposed' && !unified) return null;
  return unified && group.repeats ? 'repeater' : 'primary';
}

export interface HeadRow {
  /** Placement id of the head. */
  id: string;
  group: string;
  location: string;
  lane: string;
  kind: HeadPlacement['kind'];
  /** The key of displayedIndications(S) that drives the head, and its role, at stages 1 to 4 (null: not there). */
  key: (keyof DisplayedIndications | null)[];
  role: (HeadRole | null)[];
  /** The group whose entry control it repeats at stage 4. */
  repeats?: string;
}

/**
 * Placement id of the n-th face of a lane entry: it ends with the face (a second head with the same face on a lane
 * gets a number before it).
 */
function headId(lane: string, faces: FaceSpec[], k: number): string {
  const same = faces.slice(0, k).filter((f) => f.face === faces[k].face).length;
  return `head-${lane}${same ? `-${same + 1}` : ''}-${faces[k].face}`;
}

/** SIGNAL_HEADS head by head: the key that drives each head and its role at every stage. */
export function headTable(): HeadRow[] {
  const rows: HeadRow[] = [];
  for (const g of SIGNAL_HEADS)
    for (const e of g.lanes)
      e.faces.forEach((f, k) => {
        const role = [1, 2, 3, 4].map((stage) => roleAt(g, stage));
        rows.push({
          id: headId(e.lane, e.faces, k),
          group: g.id,
          location: g.location,
          lane: e.lane,
          kind: f.kind,
          key: role.map((x) => (x ? f.face : null)),
          role,
          repeats: g.repeats,
        });
      });
  return rows;
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------------------------

interface Approach {
  /** Where the lane's traffic stops: the middle of the marked lane at its stop line. */
  xy: XY;
  /** Unit direction of travel there, and the unit vector to the driver's left. */
  dir: XY;
  left: XY;
  heading: number;
  /** Half the width of the marked lane there. */
  half: number;
}

function laneOf(r: Roadway, id: string): Lane {
  const lane = r.lanes.find((l) => l.spec.id === id);
  if (!lane) throw new Error(`The roadway has no lane '${id}': the equipment rules need it`);
  return lane;
}

/** The middle of a lane's marked width at a station, and its direction of travel there. */
function across(lane: Lane, s: number): Approach {
  const spec = lane.spec;
  const a = valueAt(spec.a, s);
  // Where a single file keeps to, when the pavement is wider than the marked lane.
  const b = spec.markedEdge ? valueAt(spec.markedEdge, s) : valueAt(spec.b, s);
  const at = locate(lane.alignment, s, (a + b) / 2);
  const t = spec.travel >= 0 ? 1 : -1;
  const dir = [at.dir[0] * t, at.dir[1] * t];
  return { xy: at.xy, dir, left: [-dir[1], dir[0]], heading: Math.atan2(dir[1], dir[0]), half: Math.abs(a - b) / 2 };
}

const stopOf = (r: Roadway, lane: string): Approach => across(laneOf(r, lane), laneOf(r, lane).exit);

/**
 * The line a lane entry's heads are set out on: from the lane's stop line straight on, or (with `toward`) from the
 * end of the lane to the start of the lane its traffic continues in.
 */
export function referenceOf(r: Roadway, e: { lane: string; toward?: string }): Approach {
  const from = stopOf(r, e.lane);
  if (!e.toward) return from;
  const next = laneOf(r, e.toward);
  const to = across(next, next.entry).xy;
  const len = dist(from.xy, to) || 1;
  const dir = [(to[0] - from.xy[0]) / len, (to[1] - from.xy[1]) / len];
  return { ...from, dir, left: [-dir[1], dir[0]], heading: Math.atan2(dir[1], dir[0]) };
}

/** Where a ray meets the line through two points: the distance along the ray, or null when they are parallel. */
function meets(p: XY, d: XY, a: XY, b: XY): number | null {
  const sx = b[0] - a[0];
  const sy = b[1] - a[1];
  const den = d[0] * sy - d[1] * sx;
  return Math.abs(den) < 1e-12 ? null : ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den;
}

const add = (p: XY, d: XY, k: number): XY => [p[0] + d[0] * k, p[1] + d[1] * k];
const dist = (a: XY, b: XY): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (from: XY, to: XY): XY => {
  const len = dist(from, to) || 1;
  return [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
};
/** Share of the way from a to b of the point of that line nearest to p. */
const along = (p: XY, a: XY, b: XY): number =>
  ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1);

/**
 * A point of a span's wire: its place in plan and its elevation, at a share u of the way from `from` to `to`. The
 * wire hangs in a parabola below the straight line between its ends (a taut wire's catenary to within a centimetre
 * at these sags; the point loads of the heads are not modelled).
 */
export function wireAt(span: SpanPlacement, u: number): { xy: XY; z: number } {
  return {
    xy: [span.from[0] + (span.to[0] - span.from[0]) * u, span.from[1] + (span.to[1] - span.from[1]) * u],
    z: span.zFrom + (span.zTo - span.zFrom) * u - 4 * span.sag * u * (1 - u),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Spans and the heads on them
// ---------------------------------------------------------------------------------------------------------------

interface PoleSpec {
  junction?: XY;
  id: string;
  at: XY;
  basis: PlacementBasis;
  rule: string;
}

interface SpanSpec {
  id: string;
  from: string;
  to: string;
  /** Ids of the head groups (SIGNAL_HEADS) that hang on it. */
  carries: string[];
  basis: PlacementBasis;
  rule: string;
}

interface InstallationSpec {
  id: string;
  condition: PlacementCondition;
  spans: SpanSpec[];
}

/** A head set out in plan on a span, before the span's height is known. */
interface Hung {
  id: string;
  group: HeadGroup;
  lane: string;
  spec: FaceSpec;
  xy: XY;
  u: number;
  heading: number;
  beyond: number;
  lateral: number;
}

/** The heads of one group on one span: each where its lane's line, moved sideways by the face's offset, passes under it. */
function setOut(r: Roadway, group: HeadGroup, a: XY, b: XY): { heads: Hung[]; missed: string[] } {
  const heads: Hung[] = [];
  const missed: string[] = [];
  for (const e of group.lanes) {
    const ref = referenceOf(r, e);
    e.faces.forEach((f, k) => {
      const id = headId(e.lane, e.faces, k);
      const start = add(ref.xy, ref.left, f.left);
      const t = meets(start, ref.dir, a, b);
      const xy = t === null ? null : add(start, ref.dir, t);
      const u = xy ? along(xy, a, b) : -1;
      // Beyond the stop line, and on the wire clear of its poles.
      if (!xy || t === null || t <= 0 || u * dist(a, b) < 1.5 || (1 - u) * dist(a, b) < 1.5) {
        missed.push(id);
        return;
      }
      // Aimed at the middle of its lane at the stop line, as a head is aimed at its approach.
      const aim = unit(ref.xy, xy);
      heads.push({
        id,
        group,
        lane: e.lane,
        spec: f,
        xy,
        u,
        heading: Math.atan2(aim[1], aim[0]),
        beyond: t,
        lateral: f.left,
      });
    });
  }
  return { heads, missed };
}

/** Where two spans cross in plan, as the share of the way along each; null when they do not. */
function crossing(a: [XY, XY], b: [XY, XY]): [number, number] | null {
  const da = [a[1][0] - a[0][0], a[1][1] - a[0][1]];
  const t = meets(a[0], da, b[0], b[1]);
  if (t === null || t <= 0.02 || t >= 0.98) return null;
  const u = along(add(a[0], da, t), b[0], b[1]);
  return u > 0.02 && u < 0.98 ? [t, u] : null;
}

/**
 * The spans of one installation with everything that hangs on them.
 *
 * Plan: a wire runs straight between its two poles; each head hangs where its lane's line passes under the wire.
 * Height: both ends of a messenger are attached at one height above the ground at their poles, the LOWEST (to 5 cm)
 * at which the lowest part of every head on the span, and the tether at the middle of the span, clears the pavement
 * under it by the design clearance, with the wire sagging by the design ratio. Two spans of an installation that
 * cross are clamped together where they cross: the lower is raised until they meet. The tether hangs in the same
 * curve `drop` below the messenger, and the foot of every housing is on it, so a three-section head has a longer
 * hanger than a four-section one.
 */
function hang(
  r: Roadway,
  inst: InstallationSpec,
  poles: Map<string, PoleSpec>,
  design: SpanDesign,
  ground: Elevation,
): { placements: Placement[]; attach: Map<string, number>; skipped: string[] } {
  const out: Placement[] = [];
  const skipped: string[] = [];
  const work: {
    spec: SpanSpec;
    a: PoleSpec;
    b: PoleSpec;
    heads: Hung[];
    sag: number;
    ga: number;
    gb: number;
    h: number;
  }[] = [];
  for (const spec of inst.spans) {
    const a = poles.get(spec.from);
    const b = poles.get(spec.to);
    if (!a || !b) {
      skipped.push(`${spec.id} (no pole '${a ? spec.to : spec.from}')`);
      continue;
    }
    const heads: Hung[] = [];
    for (const id of spec.carries) {
      const group = SIGNAL_HEADS.find((g) => g.id === id);
      if (!group) {
        skipped.push(`${spec.id}: no head group '${id}'`);
        continue;
      }
      const set = setOut(r, group, a.at, b.at);
      heads.push(...set.heads);
      skipped.push(...set.missed.map((h) => `${h} (its lane does not pass under ${spec.id})`));
    }
    const sag = design.sagRatio * dist(a.at, b.at);
    const ga = ground(a.at[0], a.at[1]);
    const gb = ground(b.at[0], b.at[1]);
    // The height of the attachments that the lowest head, and the middle of the span, need.
    const mid = add(a.at, [b.at[0] - a.at[0], b.at[1] - a.at[1]], 0.5);
    let need = 0;
    for (const p of [
      ...heads.map((h) => ({ xy: h.xy, u: h.u, below: BACKPLATE_MARGIN })),
      { xy: mid, u: 0.5, below: 0 },
    ])
      need = Math.max(
        need,
        design.clearance +
          p.below +
          design.drop +
          4 * sag * p.u * (1 - p.u) +
          ground(p.xy[0], p.xy[1]) -
          (ga + (gb - ga) * p.u),
      );
    work.push({ spec, a, b, heads, sag, ga, gb, h: Math.ceil(need / 0.05 - 1e-9) * 0.05 });
  }
  // Spans that cross are one structure there: raise the lower until the two messengers meet.
  // A perimeter shares one attachment height above grade at each corner.
  if (work.length === 4 && work.every((w, i) => w.b.id === work[(i + 1) % 4].a.id)) {
    const common = Math.max(...work.map((w) => w.h));
    for (const w of work) w.h = common;
  }
  const zAt = (w: (typeof work)[number], u: number): number => w.h + w.ga + (w.gb - w.ga) * u - 4 * w.sag * u * (1 - u);
  for (let pass = 0; pass < work.length; pass++)
    for (let i = 0; i < work.length; i++)
      for (let j = i + 1; j < work.length; j++) {
        const x = crossing([work[i].a.at, work[i].b.at], [work[j].a.at, work[j].b.at]);
        if (!x) continue;
        const d = zAt(work[i], x[0]) - zAt(work[j], x[1]);
        if (d > 0) work[j].h += d;
        else work[i].h -= d;
      }
  const attach = new Map<string, number>();
  for (const w of work) {
    for (const p of [w.a, w.b]) attach.set(p.id, Math.max(attach.get(p.id) ?? 0, w.h));
    const common = { basis: w.spec.basis, condition: inst.condition, rule: w.spec.rule };
    const messenger: SpanPlacement = {
      ...common,
      type: 'span',
      kind: 'messenger',
      id: w.spec.id,
      installation: inst.id,
      fromPole: w.a.id,
      toPole: w.b.id,
      from: w.a.at,
      to: w.b.at,
      zFrom: w.ga + w.h,
      zTo: w.gb + w.h,
      sag: w.sag,
    };
    out.push(messenger, {
      ...messenger,
      kind: 'tether',
      id: `${w.spec.id}-tether`,
      zFrom: messenger.zFrom - design.drop,
      zTo: messenger.zTo - design.drop,
      rule: `tether wire ${design.drop} m below the messenger of ${w.spec.id}, in the same curve`,
    });
    for (const h of w.heads) {
      const zWire = wireAt(messenger, h.u).z;
      const zTether = zWire - design.drop;
      out.push({
        type: 'signal-head',
        id: h.id,
        basis: inst.condition === 'proposed' ? 'assumed' : 'estimated',
        condition: inst.condition,
        rule: `hung from ${w.spec.id} over the line of lane ${h.lane}${h.lateral ? `, ${Math.abs(h.lateral)} m to its ${h.lateral > 0 ? 'left' : 'right'}` : ''}, ${h.beyond.toFixed(1)} m beyond its stop line`,
        xy: h.xy,
        heading: h.heading,
        face: h.spec.face,
        kind: h.spec.kind,
        group: h.group.id,
        lane: h.lane,
        span: w.spec.id,
        u: h.u,
        zWire,
        zTether,
        z: zTether + (sectionsOf(h.spec.kind) * SECTION) / 2,
        clearance: zTether - BACKPLATE_MARGIN - ground(h.xy[0], h.xy[1]),
        beyond: h.beyond,
        lateral: h.lateral,
      });
    }
  }
  return { placements: out, attach, skipped };
}

/** A strain pole: as tall as its span's attachment needs, and no shorter than it was recorded. */
function strainPole(
  p: PoleSpec,
  condition: PlacementCondition,
  attach: number,
  design: SpanDesign,
  recorded?: number,
): PolePlacement {
  const needed = attach + design.poleTop;
  const short = recorded !== undefined && recorded < needed - 1e-9;
  return {
    type: 'pole',
    id: p.id,
    basis: p.basis,
    condition,
    xy: p.at,
    strain: true,
    junction: p.junction,
    height: Math.max(needed, recorded ?? 0),
    recordedHeight: short ? recorded : undefined,
    rule: short
      ? `${p.rule}; drawn ${needed.toFixed(2)} m tall, the height the span's attachment needs: the ${recorded} m recorded for it is too low to carry the wire (UNRESOLVED: the recorded height, or that this pole carries the span)`
      : p.rule,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// By rule alone
// ---------------------------------------------------------------------------------------------------------------

function junctionOf(r: Roadway, id: string): XY[] {
  const j = r.spec.junctions.find((x) => x.id === id);
  if (!j) throw new Error(`The roadway has no junction outline '${id}'`);
  return j.ring;
}

/**
 * The proposed Temple Street span, by rule (the rule the positions in data/site/equipment.json were made with).
 *
 * East pole: 3 m outside the corner of the Temple Street junction outline that lies farthest to the left of the
 * southbound lane (the south-east corner of the mouth of Temple Street), away from the middle of the outline: in the
 * ground between Temple Street and the track. The span runs from it over the point 17 m beyond the Temple Street
 * stop line on that lane's line, so that the Temple Street faces hang straight ahead of that approach, and ends at
 * the west pole 4.5 m farther on, beyond the edge of Sweetwater Road.
 */
export function templeSpanByRule(r: Roadway): { east: XY; west: XY } {
  const ring = junctionOf(r, 'sweetwater-temple');
  const sb = stopOf(r, 'sww-n-sb');
  let corner = ring[0];
  for (const p of ring)
    if (p[0] * sb.left[0] + p[1] * sb.left[1] > corner[0] * sb.left[0] + corner[1] * sb.left[1]) corner = p;
  const middle: XY = [
    ring.reduce((s, p) => s + p[0], 0) / ring.length,
    ring.reduce((s, p) => s + p[1], 0) / ring.length,
  ];
  const east = add(corner, unit(middle, corner), 3);
  const temple = stopOf(r, 'temple-wb');
  const ahead = add(temple.xy, temple.dir, 17);
  return { east, west: add(ahead, unit(east, ahead), 4.5) };
}

/** The installations with no equipment file: poles and spans by rule. */
function installationsByRule(r: Roadway): { poles: PoleSpec[]; installations: InstallationSpec[] } {
  const ring = junctionOf(r, 'us78-sweetwater');
  const eb = stopOf(r, 'us78w-eb-through');
  const nb = stopOf(r, 'sww-s-nb');
  const corner = (su: number, sv: number): XY => {
    const d = [su * eb.dir[0] + sv * nb.dir[0], su * eb.dir[1] + sv * nb.dir[1]];
    const len = Math.hypot(d[0], d[1]);
    const u = [d[0] / len, d[1] / len];
    let best = ring[0];
    for (const p of ring) if (p[0] * u[0] + p[1] * u[1] > best[0] * u[0] + best[1] * u[1]) best = p;
    return add(best, u, 2.5);
  };
  const rule = 'box span by rule: a pole 2.5 m behind each corner of the junction outline, a wire along each side';
  const temple = templeSpanByRule(r);
  const proposed = 'unified signal (does not exist; a conceptual design assumption): one span across Sweetwater Road';
  const poles: PoleSpec[] = [
    { id: 'pole-NE', at: corner(1, 1), basis: 'estimated', rule },
    { id: 'pole-NW', at: corner(-1, 1), basis: 'estimated', rule },
    { id: 'pole-SE', at: corner(1, -1), basis: 'estimated', rule },
    { id: 'pole-SW', at: corner(-1, -1), basis: 'estimated', rule },
    { id: 'pole-temple-east', at: temple.east, basis: 'assumed', rule: proposed },
    { id: 'pole-temple-west', at: temple.west, basis: 'assumed', rule: proposed },
  ];
  // Each approach's faces on the wire along the far side of the junction.
  const side = (id: string, from: string, to: string, carries: string): SpanSpec => ({
    id,
    from: `pole-${from}`,
    to: `pole-${to}`,
    carries: [carries],
    basis: 'estimated',
    rule,
  });
  return {
    poles,
    installations: [
      {
        id: 'us78-sweetwater',
        condition: 'existing',
        spans: [
          side('span-north', 'NW', 'NE', 'sweetwater-nb-us78'),
          side('span-east', 'NE', 'SE', 'us78-eb'),
          side('span-south', 'SE', 'SW', 'sweetwater-sb-us78'),
          side('span-west', 'SW', 'NW', 'us78-wb'),
        ],
      },
      {
        id: 'temple-sweetwater',
        condition: 'proposed',
        spans: [
          {
            id: 'span-temple',
            from: 'pole-temple-east',
            to: 'pole-temple-west',
            carries: SIGNAL_HEADS.filter((x) => x.installation === 'temple-sweetwater').map((x) => x.id),
            basis: 'assumed',
            rule: proposed,
          },
        ],
      },
    ],
  };
}

/** The Temple Street stop sign: by rule in either case. It stands at stages 1 to 3. */
function stopSign(r: Roadway, note: string): StopSignPlacement {
  const tw = stopOf(r, 'temple-wb');
  return {
    type: 'stop-sign',
    id: 'stop-temple',
    xy: add(tw.xy, tw.left, -(tw.half + BESIDE_LANE)),
    heading: tw.heading,
    rule: `at the Temple Street stop line, ${BESIDE_LANE} m beyond the right-hand edge of the lane${note}`,
    ...ESTIMATED,
  };
}

/**
 * Every placement by rule, for a site with no equipment file.
 *
 * Signal at US 78: a box span. One pole behind each of the four corners of the junction (the outline's outermost
 * point toward the corner, and 2.5 m beyond it); a wire along each side; each approach's heads on the wire on the far
 * side of the junction, one where each lane's line passes under it.
 * Crossing: a gate mast 1.2 m beyond the right-hand edge of each approach, 4.5 m before the track centreline, its
 * arm reaching to the centre line.
 * Temple Street: a stop sign 1.2 m beyond the right-hand edge of the lane at its stop line (stages 1 to 3); under
 * the unified signal (proposed) one span across Sweetwater Road south of Temple Street (templeSpanByRule).
 */
export function estimatePlacements(
  r: Roadway,
  track: Line,
  ground: Elevation = () => 0,
  design: SpanDesign = SPAN_DEFAULTS,
): Placement[] {
  return byRule(r, track, ground, design).placements;
}

/** estimatePlacements, with the heads the rule could not hang (a lane whose line passes outside its wire). */
function byRule(
  r: Roadway,
  track: Line,
  ground: Elevation,
  design: SpanDesign,
): { placements: Placement[]; skipped: string[] } {
  const out: Placement[] = [];
  const skipped: string[] = [];
  const { poles, installations } = installationsByRule(r);
  const byId = new Map(poles.map((p) => [p.id, p]));
  for (const inst of installations) {
    const hung = hang(r, inst, byId, design, ground);
    out.push(...hung.placements);
    skipped.push(...hung.skipped);
    for (const [id, h] of hung.attach) out.push(strainPole(byId.get(id)!, inst.condition, h, design));
  }

  // The crossing gates: where the track crosses Sweetwater Road, and 4.5 m before it on each approach.
  const sweetwater = r.alignments.sweetwater;
  const crossing = stationOf(sweetwater, crossingPoint(sweetwater.points, track.points)).s;
  for (const travel of [1, -1] as const) {
    const s = crossing - travel * GATE_FROM_TRACK;
    const lane = crossingLane(r, travel, s);
    if (!lane) continue;
    const a = valueAt(lane.spec.a, s);
    const b = valueAt(lane.spec.b, s);
    // Offsets are to the left of the alignment: the driver's right is the lower one going with it, the higher against.
    const right = travel > 0 ? Math.min(a, b) : Math.max(a, b);
    const centre = travel > 0 ? Math.max(a, b) : Math.min(a, b);
    const mast = right - travel * BESIDE_LANE;
    const at = locate(sweetwater, s, mast);
    out.push({
      type: 'gate',
      id: travel > 0 ? 'gate-northbound' : 'gate-southbound',
      xy: at.xy,
      heading: Math.atan2(at.dir[1] * travel, at.dir[0] * travel),
      armLength: Math.abs(mast - centre) - 0.2,
      rule: `${GATE_FROM_TRACK} m before the track centreline, ${BESIDE_LANE} m beyond the right-hand edge of lane ${lane.spec.id}; arm to the centre line`,
      ...ESTIMATED,
    });
  }
  out.push(stopSign(r, ''));
  return { placements: out, skipped };
}

/** The point where two lines cross (the first crossing found), or the origin. */
function crossingPoint(a: XY[], b: XY[]): XY {
  for (let i = 1; i < a.length; i++) {
    const d = [a[i][0] - a[i - 1][0], a[i][1] - a[i - 1][1]];
    for (let j = 1; j < b.length; j++) {
      const t = meets(a[i - 1], d, b[j - 1], b[j]);
      const u = meets(b[j - 1], [b[j][0] - b[j - 1][0], b[j][1] - b[j - 1][1]], a[i - 1], a[i]);
      if (t !== null && u !== null && t >= 0 && t <= 1 && u >= 0 && u <= 1) return add(a[i - 1], d, t);
    }
  }
  return [0, 0];
}

/** The traffic lane of the crossing leg that runs a way and covers a station. */
function crossingLane(r: Roadway, travel: number, s: number): Lane | undefined {
  return r.lanes.find(
    (l) =>
      l.leg === 'sweetwater-crossing' &&
      l.spec.travel === travel &&
      l.spec.kind !== 'shoulder' &&
      s >= l.from &&
      s <= l.to,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// From the equipment file
// ---------------------------------------------------------------------------------------------------------------

/** The parts of data/site/equipment.json read here. */
export interface EquipmentFile {
  /** The source its coordinates were read on: the key of its registration in data/site/frame.json. */
  digitizedOn?: string;
  items?: {
    /** Given to an item something else in the file refers to (a pole a span runs to). */
    id?: string;
    type: string;
    xy: XY;
    heightM?: number;
    /** Compass bearing the item faces, degrees. */
    headingDegrees?: number;
    provenance?: { basis?: PlacementBasis; note?: string };
  }[];
  notFound?: { what: string; note: string }[];
  /** How the existing signal is supported, and what that rests on. */
  signalSupport?: { type?: string; basis?: PlacementBasis };
  /** The design values of a span (SpanDesign), each with its provenance. */
  spanWire?: Partial<
    Record<'sagRatio' | 'minimumClearance' | 'tetherBelowMessenger' | 'poleTopAboveAttachment', { value: number }>
  >;
  /** The signal installations: the poles the file adds for them and the spans between poles. */
  installations?: {
    id: string;
    condition: PlacementCondition;
    poles?: { id: string; xy: XY; basis: PlacementBasis; note?: string }[];
    tiebacks?: { id: string; xy: XY; basis: PlacementBasis; note?: string }[];
    spans?: { id: string; from: string; to: string; carries: string[]; basis: PlacementBasis; note?: string }[];
  }[];
}

/** The span design the file records, completed from the defaults. */
export function spanDesignOf(file: EquipmentFile | null): SpanDesign {
  const w = file?.spanWire;
  return {
    sagRatio: w?.sagRatio?.value ?? SPAN_DEFAULTS.sagRatio,
    clearance: w?.minimumClearance?.value ?? SPAN_DEFAULTS.clearance,
    drop: w?.tetherBelowMessenger?.value ?? SPAN_DEFAULTS.drop,
    poleTop: w?.poleTopAboveAttachment?.value ?? SPAN_DEFAULTS.poleTop,
  };
}

/**
 * Placements from the equipment file, completed by rule.
 *
 * From the file, as located: the gate masts (the arm's length is estimated: from the mast to the centre line), every
 * pole, the cabinets. From the file, as it records them: that the existing signal hangs from span wire (reported),
 * the poles each wire is taken to run between (estimated) and the heads each carries; the poles and span of the
 * proposed Temple Street signal (assumed). By rule: where each head hangs along its wire and how high the wire is
 * attached (hang, above). A pole that carries a span is drawn as tall as the attachment needs when the height the
 * file records for it is lower, and says so. The two groups the file reads as signal heads are evidence the
 * arrangement was fitted to; they are not drawn as such.
 */
export function fromData(
  r: Roadway,
  file: EquipmentFile,
  registration: Registration,
  ground: Elevation = () => 0,
): { placements: Placement[]; skipped: string[] } {
  const out: Placement[] = [];
  const skipped: string[] = [];
  const move = (xy: XY): XY => [xy[0] + registration.dx, xy[1] + registration.dy];
  const items = (file.items ?? []).map((it, i) => ({
    ...it,
    id: it.id ?? `${it.type}-${i + 1}`,
    at: move(it.xy),
    basis: it.provenance?.basis ?? 'estimated',
  }));
  const design = spanDesignOf(file);
  const sweetwater = r.alignments.sweetwater;
  const located = new Map<string, PoleSpec & { recorded?: number }>();
  for (const it of items) {
    const common = { id: it.id, basis: it.basis, condition: 'existing' as const, rule: 'data/site/equipment.json' };
    if (it.type === 'crossing-gate-mast') {
      // The file gives the bearing the mast faces: the traffic it stops comes the other way.
      const heading = ((90 - ((it.headingDegrees ?? 0) + 180)) * Math.PI) / 180;
      const st = stationOf(sweetwater, it.at);
      const travel =
        Math.cos(heading) * locate(sweetwater, st.s).dir[0] + Math.sin(heading) * locate(sweetwater, st.s).dir[1];
      const lane = crossingLane(r, travel > 0 ? 1 : -1, st.s);
      const a = lane ? valueAt(lane.spec.a, st.s) : 0;
      const b = lane ? valueAt(lane.spec.b, st.s) : 0;
      const centre = Math.abs(a - st.offset) < Math.abs(b - st.offset) ? b : a;
      out.push({
        ...common,
        type: 'gate',
        xy: it.at,
        heading,
        armLength: Math.max(2.5, Math.abs(st.offset - centre) - 0.2),
        rule: 'mast: data/site/equipment.json; arm length estimated (from the mast to the centre line)',
      });
    } else if (it.type === 'pole' || it.type === 'utility-pole')
      located.set(it.id, { id: it.id, at: it.at, basis: it.basis, rule: common.rule, recorded: it.heightM });
    else if (it.type === 'cabinet' || it.type === 'railroad-signal-cabinet')
      out.push({
        ...common,
        type: 'cabinet',
        xy: it.at,
        size: it.type === 'cabinet' ? [1, 1] : [1.5, 1],
        height: it.heightM ?? 2,
      });
    else if (it.type !== 'traffic-signal-heads') skipped.push(`${it.id} (${it.type})`);
  }

  // The signal installations: the file's spans between the located poles and the poles it adds.
  const attach = new Map<string, { h: number; condition: PlacementCondition }>();
  const added = new Map<string, PoleSpec>();
  for (const inst of file.installations ?? []) {
    for (const p of inst.poles ?? [])
      added.set(p.id, {
        id: p.id,
        at: move(p.xy),
        basis: p.basis,
        rule:
          inst.condition === 'proposed'
            ? 'data/site/equipment.json: proposed pole, a conceptual design assumption'
            : 'data/site/equipment.json: a pole the public sources do not show, added for the span (estimated)',
      });
    const supports = new Map<string, PoleSpec>([...located, ...added]);
    for (const junction of inst.tiebacks ?? []) {
      const pole = supports.get(junction.id);
      if (!pole) continue;
      pole.junction = move(junction.xy);
      supports.set(junction.id, { ...pole, at: pole.junction });
    }
    const hung = hang(
      r,
      {
        id: inst.id,
        condition: inst.condition,
        spans: (inst.spans ?? []).map((s) => ({
          ...s,
          rule:
            inst.condition === 'proposed'
              ? 'data/site/equipment.json: proposed span wire, a conceptual design assumption'
              : 'data/site/equipment.json: span wire (reported by the requester); the poles it runs between are estimated',
        })),
      },
      supports,
      design,
      ground,
    );
    out.push(...hung.placements);
    skipped.push(...hung.skipped);
    for (const [id, h] of hung.attach) {
      // A tension wire is level from the suspended corner to the roadside pole.
      const pole = located.get(id) ?? added.get(id);
      const rise = pole?.junction ? ground(pole.junction[0], pole.junction[1]) - ground(pole.at[0], pole.at[1]) : 0;
      attach.set(id, { h: Math.max(h + rise, attach.get(id)?.h ?? 0), condition: inst.condition });
    }
  }
  for (const p of located.values()) {
    const a = attach.get(p.id);
    out.push(
      a
        ? strainPole(p, 'existing', a.h, design, p.recorded)
        : {
            type: 'pole',
            id: p.id,
            basis: p.basis,
            condition: 'existing',
            rule: p.rule,
            xy: p.at,
            height: p.recorded ?? 9,
          },
    );
  }
  for (const p of added.values()) {
    const a = attach.get(p.id);
    if (a) out.push(strainPole(p, a.condition, a.h, design));
    else skipped.push(`${p.id} (no span runs to it)`);
  }
  const noSign = (file.notFound ?? []).some((n) => /stop sign/i.test(n.what));
  out.push(
    stopSign(r, noSign ? ' (NOT FOUND in the imagery or the lidar, as the equipment file records: presumed)' : ''),
  );
  return { placements: out, skipped };
}

/** The placements the scene draws: from the equipment file when there is one, otherwise all by rule. */
export function placementsFor(
  r: Roadway,
  track: Line,
  file: EquipmentFile | null,
  registration: Registration,
  ground: Elevation = () => 0,
): { placements: Placement[]; source: string; skipped: string[] } {
  const ruled = byRule(r, track, ground, spanDesignOf(file));
  if (!file?.items?.length)
    return {
      placements: ruled.placements,
      source: 'all positions estimated by rule (src/site/actors/placements.ts)',
      skipped: ruled.skipped,
    };
  const { placements, skipped } = fromData(r, file, registration, ground);
  const types = new Set(placements.map((p) => p.type));
  // Whatever the file did not give is estimated by rule.
  const signals = !types.has('signal-head');
  const rest = ruled.placements.filter(
    (p) =>
      (p.type === 'gate' && !types.has('gate')) ||
      (signals && (p.type === 'signal-head' || p.type === 'span' || (p.type === 'pole' && p.strain))),
  );
  if (signals) skipped.push(...ruled.skipped);
  const wire = file.signalSupport?.type === 'span-wire' && types.has('signal-head');
  return {
    placements: [...placements, ...rest],
    source: wire
      ? 'gate masts, poles and cabinets as located in the lidar and the orthoimage (data/site/equipment.json). The existing signal at US 78 is drawn on span wire, as the requester reports it; which poles the wires run between, one pole and a suspended corner the imagery does not show, the height of the wires and where each head hangs are estimated. The Temple Street stop sign is not visible in the imagery: its position is estimated. At stage 4 the stop sign and the stop bars inside the unified intersection are not drawn, and the Temple Street signal (poles, span wire, heads) is a conceptual design assumption, not a design'
      : 'gate masts, poles and cabinets as located in data/site/equipment.json; signal heads, their span wires, the gate arms and the stop sign estimated by rule',
    skipped,
  };
}
