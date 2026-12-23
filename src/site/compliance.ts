// Signal compliance of a running simulation: an observer that watches every controlled line a vehicle crosses and
// says, for each crossing, what the vehicle's face displayed, what the controller permitted, and why the engine let
// it pass. It only reads. It calls no engine function that writes (sigStop, fullStop, limitFor and the right-on-red
// rules keep notes on the vehicle; none of them is called here), it adds no field to the state, and a run observed is
// to the bit the run unobserved (tests/unit/compliance-observer.test.ts).
//
// What it reads is the engine's own notion of each line and each movement: the stop lines are K.tLine, K.rrLine,
// K.xLine, K.nbLine, K.nbRR, K.tStop, K.xEB, K.xWB and TURN[...].stop on whatever path the vehicle is on when its
// front bumper passes them, and the movement is the vehicle's own turn. Nothing here depends on which path a
// movement happens to travel on before its turn lane opens.
//
// Classes of a crossing (EntryClass). Everything the observer cannot explain by one of the others is `unauthorized`:
// the classification proves a reason or does not give one.
//
//   protected            a green arrow, or a phase that runs alone (Temple Street under the unified signal)
//   green                a green ball, for a movement that does not have to yield
//   permissive           a turn that must yield and did so on a flashing yellow arrow or a green ball
//   right-on-red         a right turn on red after a complete stop, where no rule forbids it; the stop is verified
//                        here from the vehicle's own speed and position, not taken from the engine
//   committed            entered on yellow by a vehicle that could not stop when the yellow began, by the engine's
//                        own stopping rule (sigStop: 3 m/s²), evaluated here at the same instant on the
//                        controlling head, including independently driven left arrows
//   preemption-clearance the track-clearance green of railroad preemption (stages 1 to 3)
//   repeater-traverse    stage 4: passing a paired repeater location, which is not a stop line at that stage
//   stop-sign            Temple Street under stop control (stages 1 to 3), after a complete stop
//   rail-clear           a bar at the railroad crossed with no train called
//   rail-warning         a bar at the railroad crossed while a train is called and the crossing is not yet closed
//   rail-committed       crossed while the crossing was closed (gateOn: with KI-44, from the arms starting down until
//                        they are up again) by a vehicle that could not stop when it closed (the engine's rule:
//                        6.5 m/s²)
//   unauthorized         anything else: on red, on yellow though able to stop, a right on red without a complete stop
//                        or where no turn on red applies, a held movement, the gates down and able to stop
//
// Besides the crossings it keeps: the seconds each face spent showing "go" for a movement the engine holds, or
// "stop" for one it allows (inconsistencies); under the unified signal, the time every vehicle stood in the clear
// zone and the observer's reading of why (zoneStanding), and the stops at the paired repeater locations; and, when
// it is given the paths of the site, every time the footprints of two vehicles on conflicting movements overlapped
// inside a junction (yieldFailures).
import { gateOn } from '../signals/crossing.ts';
import { displayedIndications, type DisplayedIndications } from '../signals/display.ts';
import { highwayHead, movementPermission, turnLocked } from '../signals/permissions.ts';
import { acrossAhead, nbNearTemple, nbOncoming } from '../simulation/conflicts.ts';
import type { Simulation } from '../simulation/engine.ts';
import { exitRoom, inBox, inZone } from '../simulation/occupancy.ts';
import { dual, leftFile } from '../simulation/path-a.ts';
import type { DrivenHead, Sim, SignalState, Vehicle, VehicleTypeName } from '../simulation/types.ts';
import { pose, type SitePaths } from './paths.ts';

export type EntryClass =
  | 'protected'
  | 'green'
  | 'permissive'
  | 'right-on-red'
  | 'committed'
  | 'preemption-clearance'
  | 'repeater-traverse'
  | 'stop-sign'
  | 'rail-clear'
  | 'rail-warning'
  | 'rail-committed'
  | 'unauthorized';

export const ENTRY_CLASSES: readonly EntryClass[] = [
  'protected',
  'green',
  'permissive',
  'right-on-red',
  'committed',
  'preemption-clearance',
  'repeater-traverse',
  'stop-sign',
  'rail-clear',
  'rail-warning',
  'rail-committed',
  'unauthorized',
];

export type LineControl = 'signal' | 'repeater' | 'rail' | 'stop-sign';

/** A line of the engine on one path, and what controls it at the present stage. */
export interface ControlledLine {
  /** The engine's name for it: a key of K, or `TURN.<movement>.stop`. */
  key: string;
  path: string;
  /** Distance along the path, metres. */
  at: number;
  control: LineControl;
  /** The head whose state the engine reads there (signal and repeater lines). */
  head?: DrivenHead;
}

export interface CrossingRecord {
  /** Vehicle id and type. */
  id: number;
  type: VehicleTypeName;
  /** Where it entered the model and what it is doing there: `SB:through`, `SB:SL`, `Temple:L`, `EB:EL` ... */
  movement: string;
  stage: number;
  /** Simulated time of the step in which the front bumper passed the line, s. */
  t: number;
  /** The path it was on and its front bumper along it after that step, m. */
  path: string;
  x: number;
  /** The line: its name, position and what controls it. */
  line: string;
  lineAt: number;
  control: LineControl;
  /** The key of displayedIndications() its driver reads there, and what it showed ('' for a line no face controls). */
  face: keyof DisplayedIndications | '';
  displayed: SignalState | 'gates-up' | 'warning' | 'gates-down' | 'stop-sign' | '';
  /** The head the engine read and its state. */
  head: DrivenHead | '';
  headState: SignalState | '';
  /** movementPermission() for a turning movement; for any other, what its head allows. */
  permission: string;
  /** Speed after the step, m/s. */
  speed: number;
  cls: EntryClass;
  /** Why, in words: the reason the class was given, or what makes the crossing unauthorized. */
  reason: string;
  /** Railroad preemption was active, and its phase. */
  preempt: '' | 'xfer' | 'clear' | 'hold';
  /** Seconds the vehicle had stood within 0.8 m of the line before crossing (right on red, stop sign). */
  stoodFor: number;
}

export interface Inconsistency {
  /** `stage 4: SL face SBL=F while stop (normal)` */
  what: string;
  seconds: number;
}

export interface ZoneStanding {
  id: number;
  type: VehicleTypeName;
  movement: string;
  /** Seconds standing in the zone, by cause (the observer's reading of the engine's state). */
  byCause: Record<string, number>;
  seconds: number;
}

export interface RepeaterStop {
  id: number;
  type: VehicleTypeName;
  movement: string;
  t: number;
  /** `xLine` (southbound at US 78) or `nbTLine` (northbound at Temple Street). */
  line: string;
  cause: string;
  seconds: number;
}

export interface YieldFailure {
  t: number;
  stage: number;
  /** The vehicle that had to yield (less right of way; between equals, the later to enter), then the other. */
  a: { id: number; type: VehicleTypeName; movement: string; path: string; x: number; v: number; entry: string };
  b: { id: number; type: VehicleTypeName; movement: string; path: string; x: number; v: number; entry: string };
  /** crossing: their paths cross; merge: one joins the other's lane, or both join the same lane. */
  kind: 'crossing' | 'merge';
  /** Deepest overlap of the two footprints, metres, and for how long they overlapped. */
  depth: number;
  seconds: number;
  xy: [number, number];
}

/** A place where vehicles came to rest first in line (held by something other than the vehicle ahead). */
export interface LeadStop {
  path: string;
  /** Front bumper, to 0.1 m. */
  at: number;
  /** The nearest line of the engine on that path, and how far past it (+) or short of it (-) the bumper stood. */
  line: string;
  past: number;
  vehicles: number;
}

export interface ComplianceObserver {
  /** Advances the simulation by one step and observes it. */
  step(): void;
  advance(seconds: number): void;
  readonly records: CrossingRecord[];
  /** Crossings by class. */
  counts(): Record<EntryClass, number>;
  inconsistencies(): Inconsistency[];
  zoneStanding(): ZoneStanding[];
  repeaterStops(): RepeaterStop[];
  readonly yieldFailures: YieldFailure[];
  /** Vehicles brought to rest in one step from more than 1.5 m/s at a line (the engine's `hard` clamp), by line. */
  readonly hardStops: Record<string, number>;
  /** Where vehicles stood first in line, against the engine's lines: the stopping locations a viewer sees. */
  leadStops(): LeadStop[];
}

const LEFTS = new Set(['SL', 'TW', 'NL', 'EL', 'WL']);
const APPROACH: Record<string, string> = {
  SB: 'SB',
  NB: 'NB',
  NL: 'NB',
  EB0: 'EB',
  ER: 'EB',
  WB0: 'WB',
  TL: 'Temple',
  TR: 'Temple',
};

/** The turn a vehicle is making or heading for: a turning path it is on, else its own turn; '' for through. */
export function intentOf(sim: Sim, v: Vehicle): string {
  if (sim.TURN[v.path] || v.path === 'TE' || v.path === 'TW') return v.path;
  return v.turn || '';
}

/** `SB:through`, `SB:SL`, `Temple:L>SL`, `EB:EL` ...: the approach a vehicle entered on and what it is doing. */
export function movementOf(sim: Sim, v: Vehicle): string {
  const app = APPROACH[v.origin] ?? v.origin;
  if (app === 'Temple') {
    const lr = v.path === 'TR' || v.turn === 'R' ? 'R' : 'L';
    if (v.path === 'TL' || v.path === 'TR') return `Temple:${lr}${v.us ? '>' + v.us : ''}`;
    if (v.path === 'NB' || v.path === 'TE') return 'Temple:R';
    return `Temple:L${intentOf(sim, v) ? '>' + intentOf(sim, v) : ''}`;
  }
  const done = v.from ? `${v.from}` : '';
  return `${app}:${intentOf(sim, v) || done || 'through'}`;
}

/** Lines in travel order. On the shared SB path, intent selects the lane's head under dual-left control. */
export function linesOn(sim: Sim, path: string, intent = ''): ControlledLine[] {
  const { K, S } = sim;
  const st4 = S.stage === 4;
  const tc = sim.TURN[path];
  const line = (key: string, at: number, control: LineControl, head?: DrivenHead): ControlledLine =>
    head ? { key, path, at, control, head } : { key, path, at, control };
  if (path === 'SB') {
    const head = dual(sim) && leftFile(intent) ? 'TSL' : 'TS';
    return [
      // The bar north of Temple Street is the unified signal's entry line. At stages 1 to 3 no signal controls it
      // (drivers leaving the mouth of Temple Street clear stop there, or 2.6 m further on without KI-42).
      ...(st4 ? [line('tLine', K.tLine, 'signal', head)] : []),
      line('rrLine', K.rrLine, 'rail'),
      st4 ? line('xLine', K.xLine, 'repeater', head) : line('xLine', K.xLine, 'signal', 'XS'),
    ];
  }
  if (path === 'NB')
    return [
      line('nbLine', K.nbLine, 'signal', 'XN'),
      line('nbRR', K.nbRR, 'rail'),
      ...(st4 ? [line('nbTLine', K.nbTLine, 'repeater', 'XN')] : []),
    ];
  if (path === 'EB0') return [line('xEB', K.xEB, 'signal', 'M')];
  if (path === 'WB0') return [line('xWB', K.xWB, 'signal', 'M')];
  if (path === 'TL') return [st4 ? line('tStop', K.tStop, 'signal', 'TL') : line('tStop', K.tStop, 'stop-sign')];
  if (path === 'TR') return st4 ? [line('tStop', K.trStop ?? K.tStop, 'signal', 'TR')] : [];
  if (tc) {
    if (dual(sim) && tc.yieldSB) return [line(`TURN.${path}.stop`, tc.stop, 'signal', 'NLA')];
    // The southbound turns are served by the southbound head: XS at the existing signal, TS under the unified one.
    const head = tc.head === 'XS' && st4 ? 'TS' : tc.head;
    return [line(`TURN.${path}.stop`, tc.stop, 'signal', head)];
  }
  return [];
}

/** The key of displayedIndications() a driver making this movement reads at this line. */
export function faceOf(line: ControlledLine, intent: string): keyof DisplayedIndications | '' {
  if (line.control === 'rail' || line.control === 'stop-sign') return '';
  switch (line.path) {
    case 'SB':
      return line.head === 'TSL' || (intent === 'SL' && line.key === 'xLine') ? 'SBL' : 'SB';
    case 'NB':
      return 'XN';
    case 'NL':
      return 'NLA';
    case 'EB0':
      return 'EBT';
    case 'WB0':
      return 'WBT';
    case 'EL':
      return 'EBL';
    case 'WL':
      return 'WBL';
    case 'WR':
      return 'WBR';
    case 'TL':
      return 'TL';
    case 'TR':
      return 'TR';
    case 'SR':
      return 'SB';
    case 'SL':
      return 'SBL';
    case 'NR':
      return 'XN';
    default:
      return 'M';
  }
}

interface Snapshot {
  path: string;
  x: number;
  v: number;
}

interface Watch {
  /** Seconds at rest within 0.8 m of a line, by line key. */
  rest: Map<string, number>;
  /** Could the vehicle stop when a yellow began: by `line@since`. */
  yellow: Map<string, boolean>;
  /** Could it stop when the gates came down: by `line@start`. */
  gate: Map<string, boolean>;
  /** The class it last entered a signal line with, for the yield record. */
  entry: string;
  entryT: number;
  lastCause: string;
  repeater: RepeaterStop | null;
}

const EPS = 1e-9;

/** Right of way an entry carries, for saying which of two vehicles in each other's way had to yield. */
const RANK: Record<string, number> = { 'right-on-red': 1, 'stop-sign': 1, permissive: 2 };

/**
 * Observes a simulation. `paths` (the site's sixteen paths, src/site/live.ts sitePaths or
 * scripts/geometry/site-geometry.ts loadSite) turns on the footprint check of conflicting movements; without it only
 * the lines are observed.
 */
export function observeCompliance(simulation: Simulation, paths?: SitePaths): ComplianceObserver {
  const sim = simulation.context;
  const { S, K } = sim;
  const records: CrossingRecord[] = [];
  const watch = new Map<number, Watch>();
  const before = new Map<number, Snapshot>();
  const bad = new Map<string, number>();
  const zone = new Map<number, ZoneStanding>();
  const repeaters: RepeaterStop[] = [];
  const yieldFailures: YieldFailure[] = [];
  const overlapping = new Map<string, YieldFailure>();
  const hardStops: Record<string, number> = {};
  const lead = new Map<string, LeadStop>();
  const conflicts = paths ? conflictTable(paths) : null;
  let closure = 0;
  let wasClosed = false;

  /** The transverse bar north of Temple Street, which is painted at every stage and is a signal line only at 4. */
  const bar: ControlledLine = { key: 'tLine', path: 'SB', at: K.tLine, control: 'signal' };

  const of = (v: Vehicle): Watch => {
    let w = watch.get(v.id);
    if (!w) {
      w = {
        rest: new Map(),
        yellow: new Map(),
        gate: new Map(),
        entry: 'not entered',
        entryT: -1,
        lastCause: '',
        repeater: null,
      };
      watch.set(v.id, w);
    }
    return w;
  };

  /** What a head allows a movement that is not in the turn table. */
  const headPermission = (s: SignalState): string => (s === 'G' ? 'permitted' : 'stop');

  function laneHead(line: ControlledLine, k: DrivenHead) {
    if (k === 'ML' || (k === 'M' && (line.path === 'EB0' || line.path === 'WB0'))) return highwayHead(S, line.path);
    return S.heads[k]!;
  }

  function permissionOf(intent: string, line: ControlledLine): string {
    if (line.control === 'rail') return gateOn(sim) ? 'stop' : 'permitted';
    if (line.control === 'stop-sign') return 'stop, then yield';
    // TW shares the southbound arrow with SL but has no entry in the turn table.
    if (sim.TURN[intent] || line.head === 'TSL') return movementPermission(sim, intent);
    return headPermission(laneHead(line, line.head!).s);
  }

  /** Right turns on red the arrangement forbids, whatever the driver did (the unified signal's rules, behavior.ts). */
  function noTurnOnRed(path: string): string {
    if (S.stage !== 4) return '';
    if (path === 'WR') return 'no turn on red into the clear zone under the unified signal';
    if (path === 'TR' && K.ntor !== false) return 'no turn on red out of Temple Street under the unified signal';
    if (path === 'ER' && K.ntor !== false && (S.pre || S.st4 === 'SW' || S.st4 === 'TEMPLE' || S.st4 === 'CLR'))
      return 'no turn on red onto southbound Sweetwater while the zone is in use';
    return '';
  }

  function classify(
    line: ControlledLine,
    intent: string,
    w: Watch,
  ): { cls: EntryClass; reason: string; stood: number } {
    const H = S.heads;
    const stood = w.rest.get(line.key) ?? 0;
    const out = (cls: EntryClass, reason: string): { cls: EntryClass; reason: string; stood: number } => ({
      cls,
      reason,
      stood,
    });
    if (line.control === 'rail') {
      // The crossing is closed for as long as the engine says so (gateOn): with KI-44 that runs on after the release
      // of preemption, until the arms are up again.
      if (!gateOn(sim))
        return S.pre
          ? out('rail-warning', `train called ${(S.t - S.pre.start).toFixed(1)} s ago, the crossing not yet closed`)
          : out('rail-clear', 'no train called');
      return w.gate.get(`${line.key}@${closure}`) === false
        ? out('rail-committed', 'could not stop when the crossing closed')
        : out('unauthorized', 'entered the crossing while it was closed, able to stop');
    }
    if (line.control === 'stop-sign')
      return stood >= 1 - 1e-6
        ? out('stop-sign', `stopped ${stood.toFixed(2)} s at the stop sign`)
        : out('unauthorized', `passed the stop sign after ${stood.toFixed(2)} s at rest`);
    if (line.control === 'repeater') {
      const face = line.key === 'xLine' ? 'southbound' : 'northbound';
      return out(
        'repeater-traverse',
        `paired ${face} repeater location, repeating ${line.head} (${laneHead(line, line.head!).s})`,
      );
    }
    const h = laneHead(line, line.head!);
    const tc = sim.TURN[line.path];
    // The yellow rule, for whichever head's yellow the driver is facing.
    const onYellow = (head: DrivenHead): { cls: EntryClass; reason: string; stood: number } =>
      w.yellow.get(`${line.key}@${head}@${laneHead(line, head).since}`) === false
        ? out('committed', `yellow ${head}: could not stop when it began`)
        : out('unauthorized', `entered on yellow ${head} though able to stop when it began`);
    const onRed = (rightOnRed: boolean): { cls: EntryClass; reason: string; stood: number } => {
      if (!rightOnRed) return out('unauthorized', `entered on red ${line.head}`);
      const no = noTurnOnRed(line.path);
      if (no) return out('unauthorized', `right on red: ${no}`);
      return stood >= 1 - 1e-6
        ? out('right-on-red', `right on red after ${stood.toFixed(2)} s stopped at the line`)
        : out('unauthorized', `right on red after only ${stood.toFixed(2)} s at rest at the line`);
    };
    if (tc && turnLocked(sim, tc))
      return out('unauthorized', 'entered while the engine holds the turn (preemption or zone hold)');
    // The controller's permission for the movement the driver is making, whatever the face shows and whichever path
    // the vehicle is on: a left onto US 78 under a plan that prohibits it is unauthorized, not permissive.
    if (sim.TURN[intent] && movementPermission(sim, intent) === 'prohibited')
      return out('unauthorized', `entered ${intent}, which the controller prohibits (the plan or a hold)`);
    if (line.path === 'EL' || line.path === 'WL') {
      if (h.s === 'G') return out('protected', 'green arrow');
      if (h.s === 'Y') return onYellow('ML');
      if (H.M.s === 'G') return out('permissive', 'flashing yellow arrow, after yielding');
      if (H.M.s === 'Y') return onYellow('M');
      return onRed(false);
    }
    // KI-85 drives these arrows independently of the through balls. Neither left is permissive.
    if (line.head === 'TSL' || line.head === 'NLA') {
      if (h.s === 'G') return out('protected', 'green arrow');
      return h.s === 'Y' ? onYellow(line.head) : onRed(false);
    }
    if (line.path === 'NL') {
      // Under a plan that protects the left, its yellow arrow is the yellow rule's (KI-58: a driver who could not stop
      // when the arrow ended goes on). Otherwise, the arrow's yellow at the end of its protected interval with the
      // through green still up (KI-59) lets the left turn after yielding, as under the flashing arrow that follows.
      if (H.NLA.s === 'Y' && S.stage === 4 && K.nlProt) return onYellow('NLA');
      if (H.NLA.s === 'Y' && h.s === 'G')
        return out('permissive', 'yellow arrow ending the protected interval, after yielding');
      if (h.s === 'G') {
        if (H.NLA.s === 'G') return out('protected', 'green arrow');
        if (S.stage === 4 && K.nlProt)
          return out('unauthorized', 'turned on the flashing arrow under a plan that holds this left');
        return out('permissive', 'flashing yellow arrow, after yielding');
      }
      return h.s === 'Y' ? onYellow('XN') : onRed(false);
    }
    if (line.path === 'TL' || line.path === 'TR') {
      if (h.s === 'G')
        return line.path === 'TL'
          ? out('protected', 'Temple Street phase: no conflicting movement has a green')
          : out('green', 'green ball');
      return h.s === 'Y' ? onYellow(line.head!) : onRed(line.path === 'TR');
    }
    if (h.s === 'G') {
      if (S.pre && line.head === 'XS') return out('preemption-clearance', 'track-clearance green');
      if (LEFTS.has(intent))
        return K.split && S.stage === 4
          ? out('protected', 'split phasing: the opposing approach is red')
          : out('permissive', `left on the green ball${intent === 'SL' ? ' (flashing yellow arrow face)' : ''}`);
      return out('green', 'green ball');
    }
    if (h.s === 'Y') return onYellow(line.head!);
    return onRed(!!tc?.rtor || (line.path === 'NB' && intent === 'NR'));
  }

  /** Before the step: where every vehicle is, as the engine's rules will read it. */
  function snapshot(): void {
    before.clear();
    for (const v of S.veh) before.set(v.id, { path: v.path, x: v.x, v: v.v });
  }

  /**
   * The decisions the engine takes once and the observer repeats at the same instant from the same numbers: whether a
   * vehicle can still stop when a yellow begins (sigStop: line - x >= v²/6 - 0.05) and when the gates come down
   * (line - x >= v²/13 - 0.05).
   */
  function decisions(b: Snapshot, w: Watch, lines: ControlledLine[]): void {
    for (const line of lines) {
      if (b.x > line.at + 0.2) continue;
      if (line.control === 'signal') {
        const heads: DrivenHead[] =
          line.path === 'EL' || line.path === 'WL'
            ? ['ML', 'M']
            : line.path === 'NL' && line.head !== 'NLA'
              ? ['NLA', line.head!]
              : [line.head!];
        for (const k of heads) {
          const h = laneHead(line, k);
          if (h.s !== 'Y') continue;
          const key = `${line.key}@${k}@${h.since}`;
          if (!w.yellow.has(key)) w.yellow.set(key, line.at - b.x >= (b.v * b.v) / 6 - 0.05);
        }
      } else if (line.control === 'rail' && gateOn(sim)) {
        const key = `${line.key}@${closure}`;
        if (!w.gate.has(key)) w.gate.set(key, line.at - b.x >= (b.v * b.v) / 13 - 0.05);
      }
    }
  }

  function crossings(v: Vehicle, b: Snapshot, w: Watch): void {
    // On the path it was on before the step: the same distances hold across a turn lane opening off its lane, and no
    // line lies within a step of a join.
    const x1 = v.path === b.path ? v.x : b.x + v.v * K.dt;
    const intent = intentOf(sim, v);
    const lines = linesOn(sim, b.path, intent);
    decisions(b, w, lines);
    for (const line of lines) {
      if (!(b.x <= line.at + EPS && x1 > line.at + EPS)) continue;
      const face = faceOf(line, intent);
      const d = displayedIndications(S);
      const c = classify(line, intent, w);
      const rail = line.control === 'rail';
      records.push({
        id: v.id,
        type: v.type,
        movement: movementOf(sim, v),
        stage: S.stage,
        t: S.t,
        path: b.path,
        x: x1,
        line: line.key,
        lineAt: line.at,
        control: line.control,
        face,
        displayed: rail
          ? gateOn(sim)
            ? 'gates-down'
            : S.pre
              ? 'warning'
              : 'gates-up'
          : line.control === 'stop-sign'
            ? 'stop-sign'
            : face
              ? (d[face] as SignalState)
              : '',
        head: line.head ?? '',
        headState: line.head ? laneHead(line, line.head).s : '',
        permission: permissionOf(intent, line),
        speed: v.v,
        cls: c.cls,
        reason: c.reason,
        preempt: S.pre ? S.pre.phase : '',
        stoodFor: c.stood,
      });
      if (line.control === 'signal' || line.control === 'stop-sign') {
        w.entry = c.cls;
        w.entryT = S.t;
      }
    }
  }

  /** Time at rest within 0.8 m of each line ahead: the complete stop of a right on red and of the stop sign. */
  function resting(v: Vehicle, b: Snapshot, w: Watch): void {
    const still = v.v < 0.05;
    for (const line of linesOn(sim, v.path)) {
      if (v.x > line.at + 0.2) continue;
      if (still && line.at - v.x < 0.8) w.rest.set(line.key, (w.rest.get(line.key) ?? 0) + K.dt);
      // The engine's clamp: brought to rest at a limit in one step. Counted by the line it happened at.
      if (still && b.v > 1.5 && Math.abs(v.x - line.at) < 1e-6 && v.path === b.path)
        hardStops[line.key] = (hardStops[line.key] ?? 0) + 1;
    }
  }

  /** Standing behind the vehicle ahead (within 0.1 m of the gap it keeps), not at a limit of its own. */
  const queued = (v: Vehicle): boolean => !!v._L && Math.abs((v._ld as number) - v.x) < 0.1;

  /** A vehicle that has just come to rest first in line: where, against the lines of its path. */
  function leadStop(v: Vehicle, b: Snapshot): void {
    if (!(v.v < 0.05 && b.v >= 0.05) || queued(v) || (v.stall && S.t < v.stall.until)) return;
    let best: ControlledLine | null = null;
    for (const line of [...linesOn(sim, v.path), ...(v.path === 'SB' && S.stage < 4 ? [bar] : [])])
      if (!best || Math.abs(line.at - v.x) < Math.abs(best.at - v.x)) best = line;
    const at = Math.round(v.x * 10) / 10;
    const key = `${v.path}@${at.toFixed(1)}`;
    let e = lead.get(key);
    if (!e) {
      e = {
        path: v.path,
        at,
        line: best?.key ?? '',
        past: best ? Math.round((v.x - best.at) * 100) / 100 : 0,
        vehicles: 0,
      };
      lead.set(key, e);
    }
    e.vehicles++;
  }

  /**
   * Why a vehicle is standing in the clear zone, read from the engine's state. The observer's reading, by position:
   * it does not ask the engine (limitFor writes), and it says `unexplained` when none of its readings fits.
   */
  function standingCause(v: Vehicle, depth = 0): string {
    const near = (x: number): boolean => Math.abs(v.x - x) < 0.35;
    // Held short of a vehicle across its path: the engine holds there only under KI-41 (behavior.ts), on every path
    // that crosses another, southbound through US 78 as well as northbound.
    const across = (): boolean => sim.B.has('KI-41') && acrossAhead(sim, v) !== null;
    if (v.stall && S.t < v.stall.until) return 'stalled vehicle';
    const L = v._L;
    // Behind another vehicle: the cause is whatever holds the head of that queue.
    const behind = (ahead: Vehicle | null): string => {
      if (!ahead) return 'queued behind a turning vehicle';
      if (ahead.stall && S.t < ahead.stall.until) return 'behind a stalled vehicle';
      if (depth > 12) return 'queued';
      const head = standingCause(ahead, depth + 1);
      return head.startsWith('queued behind: ') || head === 'behind a stalled vehicle'
        ? head
        : `queued behind: ${head}`;
    };
    if (L && queued(v)) return behind('id' in L ? L : null);
    if (v.path === 'SB') {
      const xl = v.turn === 'SR' ? 'W' : v.turn === 'SL' ? 'E' : 'S';
      if (S.flags.blocked && v.x <= K.blockAt && v.x > K.boxS - 1) return 'blocked receiving lane';
      if (near(K.xLine)) {
        if (S.heads.M.s !== 'R') return 'held at the southbound repeater location: US 78 is not red';
        if (v.turn === 'SL' && nbOncoming(sim)) return 'permissive left waiting for a gap (southbound left onto US 78)';
        if (!exitRoom(sim, v, xl)) return 'no receiving space beyond US 78';
        return 'starting up at the southbound repeater location';
      }
      if (near(K.rrLine)) {
        if (gateOn(sim)) return 'gates down';
        // Held at the bar because the vehicle ahead stands where this one would have to: that vehicle's cause.
        if (L && 'id' in L && L.v < 0.05) return behind(L);
        return 'no receiving space beyond the track';
      }
      if (v.turn === 'TW' && near(sim.G.twWaitPoint) && nbNearTemple(sim))
        return 'permissive left waiting for a gap (southbound left into Temple Street)';
      if (across()) return 'a vehicle is across the lane ahead';
      if (S.flags.blocked) return 'blocked receiving lane';
    } else if (v.path === 'NB') {
      if (near(K.nbRR)) {
        if (gateOn(sim)) return 'gates down';
        if (L && 'id' in L && L.v < 0.05) return behind(L);
        return 'no receiving space beyond the track';
      }
      if (across()) return 'a vehicle is across the lane ahead';
    } else if (v.path === 'TL' || v.path === 'TR') return 'Temple Street turn waiting to join Sweetwater Road';
    else if (sim.TURN[v.path]) return 'turn waiting for its receiving lane';
    return 'unexplained';
  }

  function zoneWatch(v: Vehicle, w: Watch): void {
    if (S.stage !== 4) return;
    const still = v.v < 0.05;
    const through = v.path === 'EB0' || v.path === 'WB0';
    if (still && !through && inZone(sim, v)) {
      let cause = standingCause(v);
      // The reaction time after whatever held it is part of that stop.
      if (/starting up|unexplained/.test(cause)) cause = w.lastCause || cause;
      w.lastCause = cause;
      let z = zone.get(v.id);
      if (!z) {
        z = { id: v.id, type: v.type, movement: movementOf(sim, v), byCause: {}, seconds: 0 };
        zone.set(v.id, z);
      }
      z.byCause[cause] = (z.byCause[cause] ?? 0) + K.dt;
      z.seconds += K.dt;
      // A stop at a paired repeater location: the head of a queue standing at the line, whatever holds it.
      const at =
        v.path === 'SB' && Math.abs(v.x - K.xLine) < 0.35
          ? 'xLine'
          : v.path === 'NB' && Math.abs(v.x - K.nbTLine) < 0.35
            ? 'nbTLine'
            : '';
      if (at && !queued(v)) {
        if (!w.repeater || w.repeater.line !== at) {
          w.repeater = { id: v.id, type: v.type, movement: movementOf(sim, v), t: S.t, line: at, cause, seconds: 0 };
          repeaters.push(w.repeater);
        }
        w.repeater.seconds += K.dt;
      }
    } else if (!still) w.lastCause = '';
  }

  /** Seconds a face shows "go" for a movement the engine holds, or "stop" for one it allows. */
  function consistency(): void {
    const d = displayedIndications(S);
    for (const m of Object.keys(sim.TURN)) {
      const line = linesOn(sim, m)[0];
      // The southbound turns are read at the entry line of the stage, on the southbound path.
      const face = m === 'SR' ? 'SB' : m === 'SL' ? 'SBL' : faceOf(line, m);
      if (!face) continue;
      const shown = d[face];
      const perm = movementPermission(sim, m);
      const go = shown === 'G' || shown === 'F';
      const allowed = perm === 'protected' || perm === 'permitted' || perm === 'permissive';
      // A right on red after a stop is a movement allowed under a red face; that is what the face means.
      if (go === allowed || (!go && shown !== 'R') || (shown === 'R' && perm === 'stop')) continue;
      const ctx = S.pre ? 'preemption' : S.zoneHold ? 'zone hold' : 'normal';
      const key = `stage ${S.stage}: ${m} face ${face}=${shown} while ${perm} (${ctx})`;
      bad.set(key, (bad.get(key) ?? 0) + K.dt);
    }
  }

  // ---- footprints of conflicting movements -------------------------------------------------------------------

  /** A point of a vehicle, `s` metres along its path, which may lie on the path it has just left. */
  function point(v: Vehicle, s: number): [number, number] {
    const P = paths!;
    let path = v.path;
    if (v.path === 'TE' || v.path === 'TW') {
      if (s < 0) {
        path = sim.SWITCH[v.path]!.from;
        s += sim.SWITCH[v.path]!.at;
      }
    } else if (v.from && sim.TURN[v.from] && sim.TURN[v.from]!.to === v.path && s < sim.TURN[v.from]!.at) {
      const tc = sim.TURN[v.from]!;
      path = v.from;
      s = tc.end - (tc.at - s);
    } else if (v.path === 'SB' && v.origin === 'TL' && s < K.tlMerge) {
      path = 'TL';
      s = K.tlEnd - (K.tlMerge - s);
    } else if (v.path === 'NB' && (v.origin === 'TR' || v.origin === 'TL') && !v.from) {
      const m = S.stage === 4 ? K.trMerge : sim.G.trMergeExisting;
      if (s < m) {
        path = 'TR';
        s = K.trEnd - (m - s);
      }
    }
    const p = pose(P[path], s);
    return [p.x, p.y];
  }

  /**
   * The path a vehicle is still coming off: the turn or the Temple Street approach it has just left, until its rear
   * is 2 m past the join; otherwise the path it is on.
   */
  function lineage(v: Vehicle): string {
    const rear = v.x - v.len;
    const tc = v.from ? sim.TURN[v.from] : undefined;
    if (tc && tc.to === v.path && rear < tc.at + 2) return v.from!;
    if (v.path === 'SB' && v.origin === 'TL' && rear < K.tlMerge + 2) return 'TL';
    if (v.path === 'NB' && !v.from && (v.origin === 'TR' || v.origin === 'TL')) {
      const m = S.stage === 4 ? K.trMerge : sim.G.trMergeExisting;
      if (rear < m + 2) return 'TR';
    }
    return v.path;
  }

  /** Discs along the vehicle, its width across, from bumper to bumper: a footprint that follows the curve. */
  function discs(v: Vehicle): { r: number; c: [number, number][] } {
    const r = v.T.w / 2;
    const c: [number, number][] = [];
    const a = v.x - r;
    const b = v.x - v.len + r;
    if (b >= a) c.push(point(v, v.x - v.len / 2));
    else {
      const n = Math.max(1, Math.ceil((a - b) / 0.6));
      for (let i = 0; i <= n; i++) c.push(point(v, a + ((b - a) * i) / n));
    }
    return { r, c };
  }

  function footprints(): void {
    if (!paths || !conflicts) return;
    // Vehicles with any part inside either junction, or on a turn.
    const near: Vehicle[] = [];
    for (const v of S.veh) {
      const p = v.path;
      const inJunction =
        inBox(sim, v) ||
        (p === 'TL' && v.x > K.tStop) ||
        (p === 'TR' && v.x > (K.trStop ?? K.tStop)) ||
        ((p === 'TE' || p === 'TW') && v.x - v.len < 20) ||
        (p === 'SB' && v.x > K.tLine && v.x - v.len < K.tlMerge + 6) ||
        (p === 'NB' && v.x > K.nbTrkB && v.x - v.len < K.nbClear + 12) ||
        lineage(v) !== p;
      if (inJunction && paths[p]) near.push(v);
    }
    const live = new Set<string>();
    const shape = new Map<number, { r: number; c: [number, number][] }>();
    const fp = (v: Vehicle): { r: number; c: [number, number][] } => {
      let s = shape.get(v.id);
      if (!s) {
        s = discs(v);
        shape.set(v.id, s);
      }
      return s;
    };
    for (let i = 0; i < near.length; i++)
      for (let j = i + 1; j < near.length; j++) {
        const A = near[i];
        const B = near[j];
        const kind = conflicts.get(`${lineage(A)}|${lineage(B)}`) ?? conflicts.get(`${A.path}|${B.path}`);
        if (!kind) continue;
        const a = fp(A);
        const b = fp(B);
        let depth = 0;
        let at: [number, number] = [0, 0];
        for (const p of a.c)
          for (const q of b.c) {
            const d = a.r + b.r - Math.hypot(p[0] - q[0], p[1] - q[1]);
            if (d > depth) {
              depth = d;
              at = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
            }
          }
        // Two centimetres of the rounded ends touching is not a vehicle in the way.
        if (depth < 0.05) continue;
        const key = A.id < B.id ? `${A.id}|${B.id}` : `${B.id}|${A.id}`;
        live.add(key);
        let f = overlapping.get(key);
        if (!f) {
          // Who had to yield: the one whose entry gave it less right of way (a turn on red or from a stop sign
          // yields to everything, a permissive turn to a green); between equals, the one that entered later, since
          // the other was already in the junction.
          const wa = of(A);
          const wb = of(B);
          const ra = RANK[wa.entry] ?? 3;
          const rb = RANK[wb.entry] ?? 3;
          const aYields = ra !== rb ? ra < rb : wa.entryT >= wb.entryT;
          const later = aYields ? [A, B, wa, wb] : [B, A, wb, wa];
          const side = (v: Vehicle, w: Watch): YieldFailure['a'] => ({
            id: v.id,
            type: v.type,
            movement: movementOf(sim, v),
            path: v.path,
            x: v.x,
            v: v.v,
            entry: w.entry,
          });
          f = {
            t: S.t,
            stage: S.stage,
            a: side(later[0] as Vehicle, later[2] as Watch),
            b: side(later[1] as Vehicle, later[3] as Watch),
            kind,
            depth,
            seconds: 0,
            xy: at,
          };
          overlapping.set(key, f);
          yieldFailures.push(f);
        }
        f.seconds += K.dt;
        if (depth > f.depth) {
          f.depth = depth;
          f.xy = at;
        }
      }
    for (const key of overlapping.keys()) if (!live.has(key)) overlapping.delete(key);
  }

  function step(): void {
    snapshot();
    simulation.step();
    if (S.halt) return;
    // One number for each time the crossing closes, for the decision a driver takes once when it does.
    const closed = gateOn(sim);
    if (closed && !wasClosed) closure++;
    wasClosed = closed;
    const present = new Set<number>();
    for (const v of S.veh) {
      present.add(v.id);
      const b = before.get(v.id);
      const w = of(v);
      if (b) {
        crossings(v, b, w);
        resting(v, b, w);
        leadStop(v, b);
      }
      zoneWatch(v, w);
    }
    for (const id of watch.keys()) if (!present.has(id)) watch.delete(id);
    consistency();
    footprints();
  }

  return {
    step,
    advance(seconds) {
      const n = Math.round(seconds / K.dt);
      for (let i = 0; i < n; i++) step();
    },
    records,
    counts() {
      const out = Object.fromEntries(ENTRY_CLASSES.map((c) => [c, 0])) as Record<EntryClass, number>;
      for (const r of records) out[r.cls]++;
      return out;
    },
    inconsistencies: () => [...bad].map(([what, seconds]) => ({ what, seconds })).sort(byWhat),
    zoneStanding: () => [...zone.values()],
    repeaterStops: () => repeaters,
    yieldFailures,
    hardStops,
    leadStops: () => [...lead.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.at - b.at)),
  };
}

const byWhat = (a: Inconsistency, b: Inconsistency): number => (a.what < b.what ? -1 : a.what > b.what ? 1 : 0);

/**
 * Which pairs of paths conflict inside a junction: they cross, one joins the other, or both join the same lane.
 * A path that opens off another (a turn lane off its through lane) is not a conflict of this kind: its vehicles follow
 * each other, which is car following and not yielding.
 */
export function conflictTable(paths: SitePaths): Map<string, 'crossing' | 'merge'> {
  const out = new Map<string, 'crossing' | 'merge'>();
  const set = (a: string, b: string, kind: 'crossing' | 'merge'): void => {
    if (a === b) return;
    if (!out.has(`${a}|${b}`)) out.set(`${a}|${b}`, kind);
    if (!out.has(`${b}|${a}`)) out.set(`${b}|${a}`, kind);
  };
  const ids = Object.keys(paths);
  for (const id of ids) for (const c of paths[id].crossings) set(id, c.path, 'crossing');
  for (const id of ids) {
    const j = paths[id].joins;
    if (!j) continue;
    set(id, j.path, 'merge');
    for (const other of ids) if (other !== id && paths[other].joins?.path === j.path) set(id, other, 'merge');
  }
  return out;
}
