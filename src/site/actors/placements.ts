// Where the roadside equipment of the site scene stands: crossing gates, signal heads and their supports, poles,
// cabinets, the stop sign. THE ONE PLACE these positions are decided.
//
// Two sources, and every placement says which it has (`basis`, `rule`):
//
//   data/site/equipment.json  what could be located in the lidar and the orthoimage: the two gate masts, poles,
//                             cabinets, and two groups of objects hanging over the intersection that are read as
//                             signal heads. Used as it is, moved onto the site frame by its registration.
//   rules, below              everything that file does not give, derived from the lane model and marked ESTIMATED:
//                             which head hangs where along a support, the supports themselves (the file records
//                             that span wire or mast arm is unresolved), the length of the gate arms, the stop sign
//                             (which the file records as NOT FOUND in the imagery), and the unified signal's masts
//                             (proposed equipment, which does not exist).
//
// Without the file every position is estimated by rule (estimatePlacements). None of this is survey data, and nothing
// here is signal logic: a head records which displayed face it shows (src/signals/display.ts), no more.
import { locate, stationOf, valueAt, type Lane, type Registration, type Roadway, type XY } from '../roadway.ts';
import type { DisplayedIndications } from './types.ts';
import type { Line } from './ground.ts';

export type PlacementBasis = 'estimated' | 'measured' | 'derived' | 'reported' | 'assumed' | 'unresolved';
/** 'proposed' equipment belongs to the unified signal and is drawn only while the view has Temple Street faces. */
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
  /** Direction of travel of the traffic the head faces. */
  heading: number;
  /** The displayed face it shows. */
  face: keyof DisplayedIndications;
  /** Three round sections, or the four arrow sections of a flashing-yellow-arrow left-turn face. */
  kind: 'ball' | 'left-arrow';
  /** Height of the middle of the head above the road under it, and how far above that its support is, metres. */
  height: number;
  hang: number;
}

export interface PolePlacement extends Common {
  type: 'pole';
  xy: XY;
  height: number;
}

export interface SpanPlacement extends Common {
  type: 'span';
  /** A span wire between two poles, or a mast arm from a pole. */
  kind: 'wire' | 'arm';
  from: XY;
  to: XY;
  /** Height above the road at the middle of the span, metres. */
  height: number;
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

/** Distance of a gate mast from the track centreline, along the road, metres (the rule used without the file). */
export const GATE_FROM_TRACK = 4.5;
/** Distance of a gate mast or a sign beyond the edge of the lane it stands beside, metres. */
const BESIDE_LANE = 1.2;
/** Height of the middle of a signal head above the road: its lowest part clears 5.2 m (17 ft). */
const HEAD_HEIGHT = 5.95;
const HANG = 0.95;
const WIRE_HEIGHT = 6.9;
const POLE_HEIGHT = 8.4;

const ESTIMATED = { basis: 'estimated', condition: 'existing' } as const;
const PROPOSED = { basis: 'estimated', condition: 'proposed' } as const;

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

type FaceSpec = { face: keyof DisplayedIndications; kind: HeadPlacement['kind']; left: number };

/**
 * The approaches of the US 78 junction, their lanes, and the faces over each lane (lateral offsets in metres to the
 * driver's left). A left-turn lane has a four-section flashing-yellow-arrow face; any other lane a three-section
 * ball. This table is what a head shows, not where it is.
 */
const APPROACHES: Record<'EB' | 'WB' | 'NB' | 'SB', { lane: string; faces: FaceSpec[] }[]> = {
  EB: [
    { lane: 'us78w-eb-left', faces: [{ face: 'ML', kind: 'left-arrow', left: 0 }] },
    { lane: 'us78w-eb-through', faces: [{ face: 'M', kind: 'ball', left: 0 }] },
    { lane: 'us78w-eb-right', faces: [{ face: 'M', kind: 'ball', left: 0 }] },
  ],
  WB: [
    { lane: 'us78e-wb-left', faces: [{ face: 'ML', kind: 'left-arrow', left: 0 }] },
    { lane: 'us78e-wb', faces: [{ face: 'M', kind: 'ball', left: 0 }] },
    { lane: 'us78e-wb-right', faces: [{ face: 'M', kind: 'ball', left: 0 }] },
  ],
  NB: [
    { lane: 'sww-s-nb-left', faces: [{ face: 'NLA', kind: 'left-arrow', left: 0 }] },
    { lane: 'sww-s-nb', faces: [{ face: 'XN', kind: 'ball', left: 0 }] },
  ],
  SB: [
    {
      // One southbound lane: the left-turn arrow face and the ball side by side over it.
      lane: 'sww-x-sb-us78',
      faces: [
        { face: 'SBL', kind: 'left-arrow', left: 1.1 },
        { face: 'SB', kind: 'ball', left: -1.1 },
      ],
    },
  ],
};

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

/** Farthest distance along a ray at which it crosses a ring, or 0. */
function leaves(ring: XY[], p: XY, d: XY): number {
  let far = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const sx = b[0] - a[0];
    const sy = b[1] - a[1];
    const den = d[0] * sy - d[1] * sx;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den;
    const u = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / den;
    if (t > 0 && u >= 0 && u <= 1) far = Math.max(far, t);
  }
  return far;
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

/** The heads of one approach, each where its lane's centreline, continued straight, passes under a support line. */
function headsOn(
  r: Roadway,
  approach: keyof typeof APPROACHES,
  support: [XY, XY],
  o: { height: number; hang: number; rule: string; fallback: number },
): HeadPlacement[] {
  const out: HeadPlacement[] = [];
  for (const h of APPROACHES[approach]) {
    const ap = stopOf(r, h.lane);
    const t = meets(ap.xy, ap.dir, support[0], support[1]);
    const under = add(ap.xy, ap.dir, t !== null && t > 0 ? t : o.fallback);
    for (const f of h.faces)
      out.push({
        type: 'signal-head',
        id: `head-${h.lane}-${f.face}`,
        xy: add(under, ap.left, f.left),
        heading: ap.heading,
        face: f.face,
        kind: f.kind,
        height: o.height,
        hang: o.hang,
        rule: `${o.rule}, over the continuation of lane ${h.lane}`,
        ...ESTIMATED,
      });
  }
  return out;
}

/** The stop sign and the unified signal's masts: by rule in either case. */
function templeStreet(r: Roadway, stopSignNote: string): Placement[] {
  const out: Placement[] = [];
  const temple = r.spec.junctions.find((j) => j.id === 'sweetwater-temple');
  if (!temple) throw new Error('The roadway has no Temple Street junction outline');
  const tw = stopOf(r, 'temple-wb');
  out.push({
    type: 'stop-sign',
    id: 'stop-temple',
    xy: add(tw.xy, tw.left, -(tw.half + BESIDE_LANE)),
    heading: tw.heading,
    rule: `at the Temple Street stop line, ${BESIDE_LANE} m beyond the right-hand edge of the lane${stopSignNote}`,
    ...ESTIMATED,
  });
  // The unified signal (proposed): a mast arm on the far side of the Temple Street junction for each approach.
  const mast = (id: string, ap: Approach, faces: { face: keyof DisplayedIndications; left: number }[]): void => {
    const under = add(ap.xy, ap.dir, leaves(temple.ring, ap.xy, ap.dir) + 2);
    const pole = add(under, ap.left, -(ap.half + 4));
    const rule = 'unified signal (does not exist): a mast arm 2 m beyond the far side of the Temple Street junction';
    out.push({ type: 'pole', id: `${id}-pole`, xy: pole, height: 6.6, rule, ...PROPOSED });
    const tip = add(under, ap.left, Math.max(...faces.map((f) => f.left)) + 0.4);
    out.push({ type: 'span', kind: 'arm', id: `${id}-arm`, from: pole, to: tip, height: 6.4, rule, ...PROPOSED });
    for (const f of faces)
      out.push({
        type: 'signal-head',
        id: `${id}-${f.face}`,
        xy: add(under, ap.left, f.left),
        heading: ap.heading,
        face: f.face,
        kind: 'ball',
        height: 5.75,
        hang: 0.65,
        rule,
        ...PROPOSED,
      });
  };
  mast('temple-mast', tw, [
    { face: 'TL', left: 0.9 },
    { face: 'TR', left: -0.9 },
  ]);
  mast('southbound-mast', stopOf(r, 'sww-n-sb'), [{ face: 'SB', left: 0 }]);
  return out;
}

/**
 * Every placement by rule, for a site with no equipment file.
 *
 * Signal at US 78: a box span. One pole behind each of the four corners of the junction (the outline's outermost
 * point toward the corner, and 2.5 m beyond it); a span wire along each side; for each approach, heads on the wire
 * on the far side of the junction, one where each approach lane's centreline, continued straight, passes under it.
 * Crossing: a gate mast 1.2 m beyond the right-hand edge of each approach, 4.5 m before the track centreline, its
 * arm reaching to the centre line.
 * Temple Street: a stop sign 1.2 m beyond the right-hand edge of the lane at its stop line; under the unified signal
 * (proposed) mast arms on the far side of the Temple Street junction for Temple Street and for southbound Sweetwater.
 */
export function estimatePlacements(r: Roadway, track: Line): Placement[] {
  const out: Placement[] = [];
  const junction = r.spec.junctions.find((j) => j.id === 'us78-sweetwater');
  if (!junction) throw new Error('The roadway has no US 78 junction outline');
  const eb = stopOf(r, 'us78w-eb-through');
  const nb = stopOf(r, 'sww-s-nb');
  const corner = (su: number, sv: number): XY => {
    const d = [su * eb.dir[0] + sv * nb.dir[0], su * eb.dir[1] + sv * nb.dir[1]];
    const len = Math.hypot(d[0], d[1]);
    const u = [d[0] / len, d[1] / len];
    let best = junction.ring[0];
    for (const p of junction.ring) if (p[0] * u[0] + p[1] * u[1] > best[0] * u[0] + best[1] * u[1]) best = p;
    return add(best, u, 2.5);
  };
  const poles = { NE: corner(1, 1), NW: corner(-1, 1), SE: corner(1, -1), SW: corner(-1, -1) };
  const rule = 'box span: a pole 2.5 m behind each corner of the junction outline';
  for (const [k, xy] of Object.entries(poles))
    out.push({ type: 'pole', id: `pole-${k}`, xy, height: POLE_HEIGHT, rule, ...ESTIMATED });
  // The far side of each approach.
  const sides: Record<keyof typeof APPROACHES, [XY, XY]> = {
    NB: [poles.NW, poles.NE],
    EB: [poles.NE, poles.SE],
    SB: [poles.SE, poles.SW],
    WB: [poles.SW, poles.NW],
  };
  for (const k of Object.keys(sides) as (keyof typeof sides)[]) {
    const [from, to] = sides[k];
    out.push({ type: 'span', kind: 'wire', id: `span-${k}`, from, to, height: WIRE_HEIGHT, rule, ...ESTIMATED });
    out.push(
      ...headsOn(r, k, sides[k], {
        height: HEAD_HEIGHT,
        hang: HANG,
        rule: 'on the far-side span wire',
        fallback: leaves(junction.ring, stopOf(r, APPROACHES[k][0].lane).xy, stopOf(r, APPROACHES[k][0].lane).dir) + 2,
      }),
    );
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
  out.push(...templeStreet(r, ''));
  return out;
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

/** The parts of data/site/equipment.json read here. */
export interface EquipmentFile {
  /** The source its coordinates were read on: the key of its registration in data/site/frame.json. */
  digitizedOn?: string;
  items?: {
    type: string;
    xy: XY;
    heightM?: number;
    /** Compass bearing the item faces, degrees. */
    headingDegrees?: number;
    provenance?: { basis?: PlacementBasis; note?: string };
  }[];
  notFound?: { what: string; note: string }[];
}

/**
 * Placements from the equipment file, completed by rule.
 *
 * From the file, as located: the gate masts (the arm's length is estimated: from the mast to the centre line), every
 * pole, the cabinets. The two groups the file reads as signal heads give where heads hang and how high, not which
 * head is which, and the file leaves the support unresolved. The rule here: each group belongs to the approach whose
 * lanes pass under it beyond their stop line, and hangs from an arm from the nearest pole within 16 m; that
 * approach's heads are put along the line from the pole through the group, one over the continuation of each lane.
 * An approach with no group gets an arm from whichever of those poles stands beyond its stop line, square to its
 * lanes. The arms are drawn as mast arms; that is an assumption about an unresolved support.
 */
export function fromData(
  r: Roadway,
  file: EquipmentFile,
  registration: Registration,
): { placements: Placement[]; skipped: string[] } {
  const out: Placement[] = [];
  const skipped: string[] = [];
  const items = (file.items ?? []).map((it, i) => ({
    ...it,
    id: `${it.type}-${i + 1}`,
    at: [it.xy[0] + registration.dx, it.xy[1] + registration.dy] as XY,
    basis: it.provenance?.basis ?? 'estimated',
  }));
  const sweetwater = r.alignments.sweetwater;
  const poles: { id: string; at: XY }[] = [];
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
    } else if (it.type === 'pole' || it.type === 'utility-pole') {
      out.push({ ...common, type: 'pole', xy: it.at, height: it.heightM ?? 9 });
      poles.push({ id: it.id, at: it.at });
    } else if (it.type === 'cabinet' || it.type === 'railroad-signal-cabinet')
      out.push({
        ...common,
        type: 'cabinet',
        xy: it.at,
        size: it.type === 'cabinet' ? [1, 1] : [1.5, 1],
        height: it.heightM ?? 2,
      });
    else if (it.type !== 'traffic-signal-heads') skipped.push(`${it.id} (${it.type})`);
  }

  // Signal heads: which approach each observed group serves, and the arm it hangs from.
  const junction = r.spec.junctions.find((j) => j.id === 'us78-sweetwater');
  const supports = new Map<
    keyof typeof APPROACHES,
    { pole: { id: string; at: XY }; through: XY; height: number; seen: boolean }
  >();
  const signalPoles = new Map<string, { id: string; at: XY }>();
  for (const g of items.filter((it) => it.type === 'traffic-signal-heads')) {
    let best: keyof typeof APPROACHES | null = null;
    let bestOff = 6;
    for (const k of Object.keys(APPROACHES) as (keyof typeof APPROACHES)[])
      for (const h of APPROACHES[k]) {
        const ap = stopOf(r, h.lane);
        const ahead = (g.at[0] - ap.xy[0]) * ap.dir[0] + (g.at[1] - ap.xy[1]) * ap.dir[1];
        const off = Math.abs((g.at[0] - ap.xy[0]) * ap.left[0] + (g.at[1] - ap.xy[1]) * ap.left[1]);
        // Far side: well beyond the stop line, past the middle of the junction.
        if (ahead > 10 && off < bestOff) {
          bestOff = off;
          best = k;
        }
      }
    const pole = poles.filter((p) => dist(p.at, g.at) < 16).sort((a, b) => dist(a.at, g.at) - dist(b.at, g.at))[0];
    if (!best || !pole || supports.has(best)) {
      skipped.push(`${g.id} (no approach or pole it can be tied to)`);
      continue;
    }
    supports.set(best, { pole, through: g.at, height: g.heightM ?? HEAD_HEIGHT + 0.5, seen: true });
    signalPoles.set(pole.id, pole);
  }
  if (supports.size && junction) {
    for (const k of Object.keys(APPROACHES) as (keyof typeof APPROACHES)[]) {
      if (supports.has(k)) continue;
      // No group seen for this approach: an arm from a signal pole beyond its stop line, square to its lanes.
      const ap = stopOf(r, APPROACHES[k][0].lane);
      const pole = [...signalPoles.values()]
        .filter((p) => (p.at[0] - ap.xy[0]) * ap.dir[0] + (p.at[1] - ap.xy[1]) * ap.dir[1] > 8)
        .sort((a, b) => dist(a.at, ap.xy) - dist(b.at, ap.xy))[0];
      if (!pole) continue;
      // Toward the lanes: to the driver's right when the pole stands on the left.
      const side = (pole.at[0] - ap.xy[0]) * ap.left[0] + (pole.at[1] - ap.xy[1]) * ap.left[1] > 0 ? -1 : 1;
      supports.set(k, { pole, through: add(pole.at, ap.left, side), height: HEAD_HEIGHT + 0.5, seen: false });
    }
    for (const [k, s] of supports) {
      const heads = headsOn(r, k, [s.pole.at, s.through], {
        height: s.height - 0.5,
        hang: 0.7,
        rule: s.seen
          ? `on the line from ${s.pole.id} through the group of objects the equipment file reads as signal heads`
          : `no head of this approach was located: on an assumed arm from ${s.pole.id}, square to the lanes`,
        fallback: leaves(junction.ring, stopOf(r, APPROACHES[k][0].lane).xy, stopOf(r, APPROACHES[k][0].lane).dir) + 2,
      });
      const far = heads.reduce((m, h) => Math.max(m, dist(h.xy, s.pole.at)), 0);
      const len = dist(s.through, s.pole.at) || 1;
      out.push(...heads, {
        type: 'span',
        kind: 'arm',
        id: `arm-${k}`,
        from: s.pole.at,
        to: add(s.pole.at, [(s.through[0] - s.pole.at[0]) / len, (s.through[1] - s.pole.at[1]) / len], far + 0.6),
        height: s.height + 0.2,
        rule: 'assumed mast arm: the equipment file records the signal support as unresolved',
        basis: 'unresolved',
        condition: 'existing',
      });
    }
  }
  const noSign = (file.notFound ?? []).some((n) => /stop sign/i.test(n.what));
  out.push(
    ...templeStreet(
      r,
      noSign ? ' (NOT FOUND in the imagery or the lidar, as the equipment file records: presumed)' : '',
    ),
  );
  return { placements: out, skipped };
}

/** The placements the scene draws: from the equipment file when there is one, otherwise all by rule. */
export function placementsFor(
  r: Roadway,
  track: Line,
  file: EquipmentFile | null,
  registration: Registration,
): { placements: Placement[]; source: string; skipped: string[] } {
  if (!file?.items?.length)
    return {
      placements: estimatePlacements(r, track),
      source: 'all positions estimated by rule (src/site/actors/placements.ts)',
      skipped: [],
    };
  const { placements, skipped } = fromData(r, file, registration);
  const types = new Set(placements.map((p) => p.type));
  // Whatever the file did not give is estimated by rule.
  const rest = estimatePlacements(r, track).filter(
    (p) =>
      p.condition === 'existing' &&
      ((p.type === 'gate' && !types.has('gate')) ||
        (!types.has('signal-head') && (p.type === 'signal-head' || p.type === 'pole' || p.type === 'span'))),
  );
  return {
    placements: [...placements, ...rest],
    source:
      'gate masts, poles and cabinets as located in data/site/equipment.json; signal heads, their arms, the gate arms and the stop sign estimated by rule',
    skipped,
  };
}
