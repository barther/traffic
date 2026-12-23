// Types for the simulation core.
//
// Field names follow the legacy engine exactly (S, K, heads, counters, perf ...). The migration is behavior-preserving
// and the regression suite compares the full state object field by field with the original engine, so renaming
// internal fields is deliberately left for a later, separately reviewed change. See docs/architecture/state.md for a
// glossary of every field.
import type { Box, Ground, GroundLine, Leg, Shape } from './ground.ts';
import type { Movement, MovementLedger } from './movements.ts';
import type { Behavior } from './version.ts';

/** Signal head state. 'F' (flashing yellow arrow) is used only by the northbound left arrow head NLA. */
export type SignalState = 'G' | 'Y' | 'R' | 'F';

/**
 * Signal heads. M: US 78 through. ML: US 78 protected left arrows. XS/XN: southbound and northbound Sweetwater at
 * US 78 (stages 1-3; XN also at stage 4). TS: southbound Sweetwater north of Temple (unified signal). TN: legacy
 * northbound-at-Temple head (always green). TL/TR: Temple left and right (unified signal). NLA: northbound left arrow.
 */
export type HeadKey = 'M' | 'ML' | 'XS' | 'XN' | 'TS' | 'TN' | 'TL' | 'TR' | 'NLA';
export type DrivenHead = HeadKey | 'TSL';

export interface Head {
  s: SignalState;
  since: number;
}

export type Heads = Record<HeadKey, Head> & { TSL?: Head };

/** Greens the controller wants this step (a controller decision, not yet an indication). */
export type Wants = Partial<Record<DrivenHead, number>> & { advance?: 'WB0' | 'EB0' };

// During the transition from paired lefts to paired through greens, ML
// serves the continuing left and M the waiting through lane and rights.
export interface HighwayTransition {
  through: 'EB0' | 'WB0';
  opposing: 'EL' | 'WL';
  arrow: Head;
  ball: Head;
}

export type VehicleTypeName = 'car' | 'moto' | 'bus' | 'su' | 'semi';

export interface VehicleType {
  /** Length, m. */
  len: number;
  /** Width, m. */
  w: number;
  /** Maximum acceleration, m/s². */
  a: number;
  /** First-in-line reaction time to the signal, s (scaled by the driver factor). */
  react: number;
  /** Queued reaction time to the vehicle ahead starting to move, s. */
  follow: number;
  /** Time gap kept behind a moving vehicle, s. */
  tau: number;
  /** Maximum speed, m/s. */
  vmax: number;
  /** Standstill gap to the vehicle ahead, m. */
  gap: number;
}

/** A turning movement at US 78 (all positions in metres along the path). */
export interface TurnDef {
  stop: number;
  end: number;
  head: HeadKey;
  to: string;
  at: number;
  lane: 'N' | 'S' | 'E' | 'W';
  rr?: number;
  perm?: number;
  rtor?: number;
  yieldSB?: number;
}

/** Where a vehicle switches from a through path onto a turn or a Temple path. */
export interface SwitchDef {
  /** Per-run hypothetical bay, leaving the shared site data intact. */
  bayLine?: GroundLine;
  from: string;
  at: number;
  /**
   * Where the lane the vehicle moves into has its full width: a vehicle whose rear has passed it is laterally clear of
   * the path it left. Present only in a geometry set that separates the opening of a turn lane from its full width (the
   * site set); absent, the lane is taken to be full width where it opens (`at`), as in the model set.
   */
  full?: number;
}

export type TurnTable = Record<string, TurnDef | undefined>;
export type SwitchTable = Record<string, SwitchDef | undefined>;

export interface TrainConsist {
  locos: number;
  loco: number;
  car: number;
  cars: number;
  gap: number;
  east: number;
  west: number;
}

/**
 * Constants and plan parameters. Mutable: timing plans and study options write into it (as the legacy engine did).
 * Units: seconds and metres along each path in model coordinates.
 */
export interface SimConstants {
  dt: number;
  yellow: number;
  allRed: number;
  mainMin: number;
  swMin: number;
  gap: number;
  swMax: number;
  carry: number;
  clearGreen: number;
  warn: number;
  maxWait: number;
  fbMin: number;
  creep: number;
  entryMin: number;
  entryMax: number;
  mainMax: number;
  nlMax: number;
  templeMax: number;
  leftMax: number;
  nbMax: number;
  split: boolean;
  noSBL: boolean;
  nlProt: boolean;
  gapLeft: number;
  brake: number;
  follow: number;
  zoneStill: number;
  faultClear: number;
  tLine: number;
  rrLine: number;
  trkN: number;
  trkS: number;
  cN: number;
  xLine: number;
  boxN: number;
  boxS: number;
  blockAt: number;
  bN: number;
  bS: number;
  aN: number;
  aS: number;
  nbLoop: number;
  nbLine: number;
  nbBoxEnd: number;
  nbRR: number;
  nbTrkA: number;
  nbTrkB: number;
  nbTLine: number;
  nbClear: number;
  tStop: number;
  trStop?: number;
  tlEnd: number;
  tlMerge: number;
  trEnd: number;
  trMerge: number;
  xEB: number;
  xWB: number;
  boxW: number;
  W: number;
  L: number;
  train: TrainConsist;
  // Plan options set by timing plans (undefined until a plan sets them, exactly as in the legacy engine).
  noTW?: boolean;
  noSL?: boolean;
  twHold?: boolean;
  /**
   * Behavioural scenario, off unless set: drivers stand two abreast in the flare of the southbound approach at US 78.
   * A right-turning vehicle narrow enough for the flare (SimGeometry.flare) keeps to its right-hand side from the
   * track to the stop bar, beside the file of through and left-turning vehicles, and neither file holds the other
   * there. Does nothing on a geometry set without a flare.
   */
  abreast?: boolean;
  /**
   * Behavioural scenario, off unless set, stages 1 to 3: during railroad preemption the turns from US 78 toward the
   * crossing (eastbound left, westbound right) are not held by the engine but follow what their faces display, a
   * flashing yellow arrow and a green ball (KI-01, KI-02): they turn when there is a gap and room beyond. Off, the
   * engine holds them for as long as preemption lasts, whatever is displayed.
   */
  preemptPermissive?: boolean;
  /** No-turn-on-red rules of the unified signal; on unless explicitly false. */
  ntor?: boolean;
}

/** A leader returned by leaderOf when the leading vehicle is on a different path (positions translated). */
export interface LeaderStub {
  x: number;
  len: number;
  v: number;
  path: string;
  /**
   * For a leader found on the ground (KI-37): where this vehicle's front bumper would be on meeting the first thing
   * in its way that is not a vehicle to follow, which may lie beyond the leader. Absent: there is none in sight.
   */
  block?: number;
}

export type Leader = Vehicle | LeaderStub;

export interface Vehicle {
  id: number;
  path: string;
  type: VehicleTypeName;
  T: VehicleType;
  len: number;
  x: number;
  v: number;
  cautious: boolean;
  mustStop: boolean;
  dwell: number;
  goAt: number | null;
  turn: string;
  stopped: number;
  waitClear: number;
  everStopped: boolean;
  released: boolean;
  second: boolean;
  done: boolean;
  onTrk: number;
  blk: boolean;
  missed: boolean;
  tracked: boolean;
  origin: string;
  hue: number;
  rf: number;
  w: number;
  hw: number;
  st: number;
  mt: number;
  out: boolean;
  grp: string;
  app: string;
  t0: number;
  // Created lazily by the engine, exactly as in the legacy engine.
  stall?: { x: number; until: number };
  yk?: string;
  ys?: boolean;
  /**
   * KI-101: a driver turning left from Sweetwater Road who has pulled into the US 78 intersection to wait for a gap:
   * where it waits, along its path, and whether it has yet to leave that place.
   */
  waitAt?: number;
  waiting?: boolean;
  /** KI-101: what it stands there for is its gap, and its light has not turned red. */
  forGap?: boolean;
  _ld?: number;
  _lv?: number;
  _L?: Leader | null;
  _lead?: boolean;
  rtT?: number;
  zs?: number;
  zflag?: boolean;
  bs?: number;
  bflag?: boolean;
  heldCnt?: boolean;
  crept?: boolean;
  qg?: number;
  from?: string;
  nbDone?: boolean;
  fx?: number;
  us?: string;
  toT?: boolean;
  stopDone?: boolean;
  stopT?: number;
  headT?: number;
  /** KI-104: how long it has stood first in line before the track to turn left, s. */
  leftT?: number;
  /**
   * The arrival stream the vehicle came from (versions with KI-36), where that is no longer its entry path: an
   * eastbound right enters on EB0 and comes from stream ER.
   */
  stream?: string;
  /** The movements of its route the vehicle has still to make, in order (versions with KI-39). */
  route?: Movement[];
  /** The changes of path the vehicle has made, latest first, while part of it is still behind the join (KI-37). */
  legs?: Leg[];
  /** Where the vehicle is on the ground, kept until it moves (KI-37). */
  _g?: Shape;
  /** The vehicle waited this step to give way to traffic with priority (KI-37; set by limitFor). */
  yielding?: boolean;
  /** KI-102: on its way from the railroad stop line it could not go through US 78 this step, so it holds no way there. */
  kept?: boolean;
  /** The vehicle's body laid at marks along its route, kept while the route stays the same (KI-37). */
  _marks?: { key: string; at: Map<number, Box[]> };
  /** What the vehicle last found in its way on the ground, kept while it stands (KI-37). */
  _look?: { t: number; x: number; path: string; reach: number; found: LeaderStub | null };
  /** When the vehicle was last kept at its stop line because the way through the junction was not free (KI-37). */
  _held?: number;
  /** When the vehicle entered the junction it is in: set while it is committed to its way through it (KI-37). */
  cT?: number;
}

export interface AddOptions {
  cautious?: boolean;
  tracked?: boolean;
  turn?: string;
  /** The turn the vehicle will make at US 78 once it has joined southbound Sweetwater from Temple Street (SR, SL). */
  us?: string;
  /** The vehicle will turn right into Temple Street after turning onto northbound Sweetwater from US 78. */
  toT?: boolean;
  /** The movements of an arrival already counted as requested (versions with KI-39); absent for a vehicle sent by hand. */
  route?: readonly Movement[];
}

/** An arrival waiting off the edge of the model (or about to enter). */
export interface PendingArrival {
  path: string;
  t: number;
  type: VehicleTypeName;
  turn?: string;
  toT?: boolean;
  cautious?: boolean;
  us?: string;
  lr?: string;
  /** The movements the arrival will make (versions with KI-39). */
  route?: Movement[];
}

export interface Train {
  dir: number;
  arriveAt: number;
  len: number;
  speed: number;
  /** The tracks have been checked as the train arrived (1.0.0: the single sample 0.4 s before arrival). */
  checked: boolean;
  /** A vehicle was on the tracks in the 0.4 s before arrival (versions that correct KI-27). */
  margin?: boolean;
  /** The observed train this one is (versions with KI-35): an id of data/scenarios/train-observations.json. */
  obs?: string;
}

export interface Preempt {
  westRequest?: number;
  westDone?: boolean;
  start: number;
  phase: 'xfer' | 'clear' | 'hold';
  clearAt: number;
}

export interface ZoneHold {
  where: string;
  since: number;
}

export interface Calls {
  sl?: boolean;
  c: boolean;
  nb: boolean;
  b: boolean;
  a: boolean;
  d: boolean;
  e: boolean;
  el: boolean;
  wl: boolean;
  nl: boolean;
  fb: boolean;
  recall: boolean;
}

export interface Counters {
  served: number;
  nbServed: number;
  maxWait: number;
  missed: number;
  second: number;
  blockages: number;
  empty: number;
  stood: number;
  zoneSec: number;
  turns: number;
  boxSec: number;
  boxStood: number;
  held: number;
  hard: number;
  protBad: number;
  unverified: number;
  falseClear: number;
  /**
   * Trains with a vehicle on the tracks in the last 0.4 s before they arrived, which had left the tracks when the train
   * reached the crossing (versions that correct KI-27; absent in 1.0.0, where such a vehicle stops the run).
   */
  trackMargin?: number;
}

export interface LogEntry {
  t: number;
  text: string;
  kind: string;
}

export interface ScriptEntry {
  at: number;
  fn: () => void;
}

export interface PhaseStat {
  n: number;
  served: number;
  green: number;
  unused: number;
}

export interface QueueEntry {
  v: Vehicle;
  i: number;
  p: string;
  t0: number;
  m: number | null;
  c: number | null;
}

export interface ArrowEvent {
  v: Vehicle;
  t0: number;
  move: number | null;
  cross: number | null;
}

export interface Perf {
  wait: Record<string, number[]>;
  head: Record<string, number>;
  nl: { move: number | null; cross: number | null }[];
  nlFail: number;
  mlStart: number[][];
  delay: Record<string, { n: number; s: number }>;
  trip: Record<string, { n: number; s: number }>;
  lastQ: QueueEntry[] | null;
  hwSum: number;
  hwN: number;
  first: number[];
  cur: string;
  ag: boolean;
  mg: boolean;
  sg: boolean;
  ev: ArrowEvent | null;
  q: QueueEntry[] | null;
  sbLast: number | null;
  sbIdx: number;
  sbT0: number;
  gid: number;
  ph: Record<string, PhaseStat>;
}

export type TestStatus = 'pass' | 'fail';

/** A running acceptance test (scorecard). Optional fields are the per-test bookkeeping of the legacy checks. */
export interface TestRun {
  id: string;
  t0: number;
  done: boolean;
  status: TestStatus | null;
  note: string;
  tr: Vehicle[];
  /** The vehicle a single-vehicle, train or detector-failure test sent and judges (KI-33, 2.0.0 and later). */
  v?: Vehicle | null;
  vL?: Vehicle | null;
  vR?: Vehicle | null;
  vA?: Vehicle | null;
  vN?: Vehicle | null;
  vS?: Vehicle | null;
  vT?: Vehicle | null;
  yT?: number;
  lag?: number;
  held?: boolean;
  where?: string;
  main?: boolean;
  freed?: number;
  arm?: boolean;
  [key: string]: unknown;
}

export interface Flags {
  /** 0 none, 1 light synthetic, 2 heavy synthetic, 3 documented profile S.profile. */
  traffic: number;
  blocked: boolean;
  fault: boolean;
  external: boolean;
}

/**
 * The movements the engine holds whatever their heads show, as of one step (versions that correct KI-40): the turns
 * toward the railroad while the turn lock holds them (EL, WR), and under the unified signal the southbound left a
 * plan prohibits (SL) and the northbound left a plan lets turn only on its green arrow (NL). Written with the head
 * states (src/signals/indications.ts) from the rules in src/signals/permissions.ts; read by the displayed indications.
 */
export interface HeldMovements {
  /** S.t of the step it was written in. */
  t: number;
  EL: boolean;
  WR: boolean;
  SL: boolean;
  NL: boolean;
  /**
   * KI-64 (versions that correct it): the clearance shown on the faces of held movements. EL, WR: until when the face
   * shows yellow after the hold began under a "go" face (null: red). NL: the northbound left arrow's yellow ends a
   * green arrow (a yellow after the flashing one is a hold of the plan's, shown red).
   */
  clear?: { EL: number | null; WR: number | null; NL: boolean };
}

export interface SimState {
  stage: number;
  recallMin: number;
  seed: number;
  load: number;
  profile: string;
  flags: Flags;
  t: number;
  veh: Vehicle[];
  pend: PendingArrival[];
  nid: number;
  ph: string;
  st4: string;
  rings?: { south: boolean; north: boolean; lastSouth: number; lastNorth: number; through?: number };
  next4: string;
  stSince: number;
  trains: Train[];
  pre: Preempt | null;
  preEndT: number | null;
  halt: string | null;
  test: TestRun | null;
  alarm: boolean;
  faultSince: number | null;
  lastB: number;
  lastExt: number;
  lastA: number;
  lastD: number;
  lastE: number;
  sw0: number;
  callSB: boolean;
  conflict: boolean;
  tracked: Vehicle | null;
  mainNeed: number;
  swStart: number;
  script: ScriptEntry[];
  log: LogEntry[];
  calls: Partial<Calls>;
  trainDir: number;
  counters: Counters;
  zoneAlarm: boolean;
  zoneHold: ZoneHold | null;
  highway?: HighwayTransition;
  lastM: number;
  cyc: { sw?: number; tem?: number; interrupt?: number; lastOpposing?: number };
  swSince: number | null;
  temSince: number | null;
  next: Record<string, number>;
  lastL: number;
  phSince: number;
  swEnd: number;
  perf: Perf;
  heads: Heads;
  /** The account of demand by movement (versions with KI-39; absent otherwise). */
  mv?: MovementLedger;
  /** Movements held whatever their heads show (versions that correct KI-40; absent otherwise). */
  held?: HeldMovements;
}

/**
 * Positions the legacy engine wrote as literals in its rules (fixedPoints of the geometry data, KI-16). Metres along
 * the path each belongs to.
 */
export interface FixedPoints {
  trMergeExisting: number;
  templeExit: number;
  twTurnPoint: number;
  twWaitPoint: number;
  twReach: number;
  keepClearTemple: number;
  templeConflictSB: number;
  templeQueueSB: number;
  nbTempleReach: number;
  nbTempleConflict: number;
  wbOpposingReach: number;
  wbConflictForEL: number;
  ebOpposingReach: number;
  ebConflictForWL: number;
  wrStop: number;
  erStop: number;
  ebRightOnRedReach: number;
  wlPastStop: number;
  wlApproach: number;
  elPastStop: number;
  elApproach: number;
  elLoop: readonly [number, number];
  wlLoop: readonly [number, number];
  zoneStallPoint: number;
}

/**
 * A point where a path crosses another: the other path, the distance along each, and how far short of the crossing
 * the front of a vehicle on each stands clear of the other path (for the widest vehicle type on both).
 */
export interface PathCrossing {
  readonly path: string;
  readonly at: number;
  readonly otherAt: number;
  readonly clear: number;
  readonly otherClear: number;
}

/** The geometry sets an engine can run on (src/simulation/version.ts says which version runs on which). */
export type GeometrySetName = 'model' | 'site';

/**
 * The geometry of one simulation that is not in K, TURN or SWITCH: the fixed points, and the positions the legacy
 * engine computed from the model's shared lengths (one length for both Sweetwater paths, one for both US 78 paths, one
 * intersection length for both US 78 directions, one stop line for the northbound through and left lanes). They are
 * per path here, so that a geometry set whose paths are not mirror images of each other can state them. The model set
 * fills them with the legacy expressions, evaluated once when the engine is created from values nothing changes
 * afterwards (K.L, K.W, K.boxN, K.boxS, K.boxW, K.xEB, K.xWB, K.nbLoop, K.nbLine), so every number is the one the
 * legacy engine computed at each use. Fixed for the life of the engine: the study's geometry options (track shift, turn
 * bays) write to K and SWITCH, as before, and to nothing here.
 */
export interface SimGeometry extends FixedPoints {
  /** The geometry set these positions come from, and the id and version of its data. */
  readonly set: GeometrySetName;
  readonly data: string;
  /**
   * Where each path ends: a vehicle whose rear has passed it has left the model. Model: K.L for SB and NB,
   * fixedPoints.templeExit for TE and TW, K.W + 2 for EB0 and WB0.
   */
  readonly pathEnd: Readonly<Record<'SB' | 'NB' | 'EB0' | 'WB0' | 'TE' | 'TW', number>>;
  /**
   * The same for a vehicle on any other path (a turn or a Temple approach, which it always leaves by joining another
   * path first). Model: K.W + 2.
   */
  readonly pathEndOther: number;
  /** South edge of the US 78 intersection on the northbound path. Model: K.L - K.boxS. */
  readonly nbBoxStart: number;
  /** North edge of the US 78 intersection on the northbound path, as the box-busy check reads it. Model: K.L - K.boxN. */
  readonly nbBoxNorth: number;
  /** Far edge of the US 78 intersection on the eastbound and westbound paths. Model: K.xEB + K.boxW, K.xWB + K.boxW. */
  readonly ebBoxEnd: number;
  readonly wbBoxEnd: number;
  /** The northbound left-turn lane's detector, on the NL path. Model: [K.nbLoop, K.nbLine + 0.5], the through lane's. */
  readonly nlLoop: readonly [number, number];
  /**
   * The flare of the southbound approach at US 78, where the pavement beyond the single file can hold a second
   * vehicle: the stretch of the SB path it runs over (from `from` to K.xLine), its narrowest width, and the side
   * clearance a driver is taken to need. Read only by the side-by-side scenario (K.abreast). Absent in a geometry set
   * that has no such pavement (the model set), where the scenario does nothing.
   */
  readonly flare?: { readonly from: number; readonly width: number; readonly margin: number };
  /**
   * The line of every path on the ground, for versions that keep the bodies of vehicles on different paths apart
   * (KI-37), and the side clearance, in all, a driver is taken to keep from a vehicle of another path. Absent in a
   * geometry set that has no ground (the model set, which is a schematic), where those versions do nothing more.
   */
  readonly ground?: Ground;
  readonly sideClearance?: number;
  /** The same clearance from a vehicle of another path that is standing. */
  readonly standingClearance?: number;
  /** Where the two turns into Temple Street leave the outline of its junction, along the TE and TW paths. */
  readonly teJunctionEnd?: number;
  readonly twJunctionEnd?: number;
  /**
   * The proposed right-turn lane of Temple Street under the unified signal: where it opens and where it is full
   * width, as distances along the Temple Street approach (the TL and TR paths share them). Read only by versions with
   * KI-36, at stage 4: before `open`, left and right turns share the one existing lane. Absent in a geometry set that
   * does not state it (the model set), where the right turn keeps a path of its own for the whole approach. The
   * engine reads the two distances; the displacement is for whoever places the lane on the ground.
   */
  readonly templeRight?: {
    readonly open: number;
    readonly full: number;
    /** The displacement of the proposed lane and its turn from the existing ones, site metres east and north. */
    readonly shift: readonly [number, number];
  };
  /**
   * Every point where two paths cross, by path: the other path, the distance along this one and along the other, and
   * the distance short of the crossing at which a vehicle on each is clear of the other. Read only by the rules of KI-41 that nobody drives into a vehicle standing across its path. Absent in a
   * geometry set that does not state them (the model set), where that rule does nothing.
   */
  readonly crossings?: Readonly<Record<string, readonly PathCrossing[]>>;
}

/** The engine context passed to every core function: state, constants, per-instance tables and random streams. */
export interface Sim {
  /** The behaviour version this engine runs and the corrections it applies (src/simulation/version.ts). */
  B: Behavior;
  S: SimState;
  K: SimConstants;
  /** Geometry that is not in K, TURN or SWITCH (see SimGeometry). */
  G: SimGeometry;
  TYPES: Record<VehicleTypeName, VehicleType>;
  TURN: TurnTable;
  SWITCH: SwitchTable;
  /** Random stream state by stream key (legacy RS). */
  rs: Record<string, number>;
  /**
   * The vehicles by path, for finding the vehicle ahead without looking at every vehicle (routing.ts, byPath). Kept
   * by the engine, rebuilt at each step and whenever a vehicle changes path (pathChanged) or the list of vehicles
   * changes. Holds nothing the results depend on.
   */
  idx?: { gen: number; t: number; veh: Vehicle[]; len: number; by: Map<string, Vehicle[]> };
  /** Bumped whenever the engine moves a vehicle onto another path. */
  gen?: number;
}
