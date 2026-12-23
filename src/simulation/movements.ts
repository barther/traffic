// The sixteen movements and the account of demand by movement (versions with KI-39).
//
// A movement is one of the engine's sixteen paths taken as what a vehicle does at a junction: through US 78 on
// Sweetwater Road (SB, NB) or on US 78 (EB0, WB0), a turn at US 78 (EL, ER, WL, WR, NL, NR, SR, SL), a turn out of
// Temple Street (TL, TR) or into it (TE, TW). A vehicle's route is the movements it makes, in order: a Temple Street
// left that goes on to turn left at US 78 makes TL and then SL.
//
// The account is of every vehicle that asked for a movement, so that none is lost between the columns:
//   requested   arrivals generated (and vehicles sent by hand) whose route includes the movement
//   restricted  of those, never admitted because a configured restriction prohibits a movement of their route
//   waiting     generated, not restricted, still waiting at the edge of the model for room to enter
//   admitted    entered the model
//   diverted    admitted, then took another route (a Temple Street left that gave up at the stop sign and turned right,
//               a tractor-trailer that gave up the left onto US 78 before the track and went straight on, KI-104)
//   completed   admitted and finished the movement
//   in progress admitted, neither diverted nor finished: on the way to the movement or making it
//   unserved    waiting + in progress: asked for the movement, was not refused it, has not made it
// so that requested = restricted + waiting + admitted, and admitted = completed + diverted + in progress.
//
// The account only reads the simulation: it decides nothing a vehicle or the controller does.
import type { AddOptions, PendingArrival, Sim, Vehicle } from './types.ts';

export const MOVEMENTS = [
  'SB',
  'NB',
  'EB0',
  'WB0',
  'EL',
  'ER',
  'WL',
  'WR',
  'NL',
  'NR',
  'SR',
  'SL',
  'TL',
  'TR',
  'TE',
  'TW',
] as const;
export type Movement = (typeof MOVEMENTS)[number];

export const MOVEMENT_NAMES: Readonly<Record<Movement, string>> = {
  SB: 'Southbound Sweetwater, through US 78',
  NB: 'Northbound Sweetwater, through US 78',
  EB0: 'Eastbound US 78, through',
  WB0: 'Westbound US 78, through',
  EL: 'Eastbound US 78 left onto northbound Sweetwater',
  ER: 'Eastbound US 78 right onto southbound Sweetwater',
  WL: 'Westbound US 78 left onto southbound Sweetwater',
  WR: 'Westbound US 78 right onto northbound Sweetwater',
  NL: 'Northbound Sweetwater left onto westbound US 78',
  NR: 'Northbound Sweetwater right onto eastbound US 78',
  SR: 'Southbound Sweetwater right onto westbound US 78',
  SL: 'Southbound Sweetwater left onto eastbound US 78',
  TL: 'Temple Street left onto southbound Sweetwater',
  TR: 'Temple Street right onto northbound Sweetwater',
  TE: 'Northbound Sweetwater right into Temple Street',
  TW: 'Southbound Sweetwater left into Temple Street',
};

/**
 * Every route the geometry permits: the movements it makes, and how a vehicle is sent on it (the path it is added to
 * and the options it carries). Twenty routes cover the sixteen movements.
 */
export interface Route {
  id: string;
  name: string;
  movements: readonly Movement[];
  /** The path the vehicle is added to (Simulation.add) and the options that send it this way. */
  path: string;
  options: Readonly<Pick<AddOptions, 'turn' | 'us' | 'toT'>>;
}

export const ROUTES: readonly Route[] = [
  { id: 'SB', name: 'Southbound Sweetwater through US 78', movements: ['SB'], path: 'SB', options: {} },
  {
    id: 'SR',
    name: 'Southbound Sweetwater, right onto westbound US 78',
    movements: ['SR'],
    path: 'SB',
    options: { turn: 'SR' },
  },
  {
    id: 'SL',
    name: 'Southbound Sweetwater, left onto eastbound US 78',
    movements: ['SL'],
    path: 'SB',
    options: { turn: 'SL' },
  },
  {
    id: 'TW',
    name: 'Southbound Sweetwater, left into Temple Street',
    movements: ['TW'],
    path: 'SB',
    options: { turn: 'TW' },
  },
  {
    id: 'NB',
    name: 'Northbound Sweetwater through US 78 and Temple Street',
    movements: ['NB'],
    path: 'NB',
    options: {},
  },
  {
    id: 'NB-TE',
    name: 'Northbound Sweetwater through US 78, right into Temple Street',
    movements: ['NB', 'TE'],
    path: 'NB',
    options: { turn: 'TE' },
  },
  {
    id: 'NR',
    name: 'Northbound Sweetwater, right onto eastbound US 78',
    movements: ['NR'],
    path: 'NB',
    options: { turn: 'NR' },
  },
  { id: 'NL', name: 'Northbound Sweetwater, left onto westbound US 78', movements: ['NL'], path: 'NL', options: {} },
  { id: 'EB0', name: 'Eastbound US 78 through', movements: ['EB0'], path: 'EB0', options: {} },
  {
    id: 'EL',
    name: 'Eastbound US 78, left onto northbound Sweetwater',
    movements: ['EL'],
    path: 'EB0',
    options: { turn: 'EL' },
  },
  {
    id: 'EL-TE',
    name: 'Eastbound US 78, left onto Sweetwater, right into Temple Street',
    movements: ['EL', 'TE'],
    path: 'EB0',
    options: { turn: 'EL', toT: true },
  },
  { id: 'ER', name: 'Eastbound US 78, right onto southbound Sweetwater', movements: ['ER'], path: 'ER', options: {} },
  { id: 'WB0', name: 'Westbound US 78 through', movements: ['WB0'], path: 'WB0', options: {} },
  {
    id: 'WL',
    name: 'Westbound US 78, left onto southbound Sweetwater',
    movements: ['WL'],
    path: 'WB0',
    options: { turn: 'WL' },
  },
  {
    id: 'WR',
    name: 'Westbound US 78, right onto northbound Sweetwater',
    movements: ['WR'],
    path: 'WB0',
    options: { turn: 'WR' },
  },
  {
    id: 'WR-TE',
    name: 'Westbound US 78, right onto Sweetwater, right into Temple Street',
    movements: ['WR', 'TE'],
    path: 'WB0',
    options: { turn: 'WR', toT: true },
  },
  {
    id: 'TL-SB',
    name: 'Temple Street, left onto Sweetwater, through US 78',
    movements: ['TL', 'SB'],
    path: 'TL',
    options: { turn: 'L' },
  },
  {
    id: 'TL-SR',
    name: 'Temple Street, left onto Sweetwater, right onto westbound US 78',
    movements: ['TL', 'SR'],
    path: 'TL',
    options: { turn: 'L', us: 'SR' },
  },
  {
    id: 'TL-SL',
    name: 'Temple Street, left onto Sweetwater, left onto eastbound US 78',
    movements: ['TL', 'SL'],
    path: 'TL',
    options: { turn: 'L', us: 'SL' },
  },
  { id: 'TR', name: 'Temple Street, right onto northbound Sweetwater', movements: ['TR'], path: 'TR', options: {} },
];

/** The account of demand by movement (see the head of this file). Counts only; nothing here is derived. */
export interface MovementLedger {
  requested: Record<string, number>;
  restricted: Record<string, number>;
  admitted: Record<string, number>;
  completed: Record<string, number>;
  diverted: Record<string, number>;
  /** Drivers who gave up a movement, each counted once, at the one they gave up first. */
  gaveUp: Record<string, number>;
  /** Vehicles that left the simulation with a movement of their route unfinished. Must stay empty. */
  lost: string[];
}

export function newLedger(): MovementLedger {
  const zero = (): Record<string, number> => Object.fromEntries(MOVEMENTS.map((m) => [m, 0]));
  return {
    requested: zero(),
    restricted: zero(),
    admitted: zero(),
    completed: zero(),
    diverted: zero(),
    gaveUp: zero(),
    lost: [],
  };
}

/** The movements an arrival will make, from what it carries (its stream, its turn at US 78, whether it enters Temple). */
export function routeOfArrival(e: Pick<PendingArrival, 'path' | 'turn' | 'us' | 'toT' | 'lr'>): Movement[] {
  const temple: Movement[] = e.toT ? ['TE'] : [];
  switch (e.path) {
    case 'EB0':
      return e.turn === 'EL' ? ['EL', ...temple] : e.turn === 'ER' ? ['ER'] : ['EB0'];
    case 'ER':
      return ['ER'];
    case 'WB0':
      return e.turn === 'WL' ? ['WL'] : e.turn === 'WR' ? ['WR', ...temple] : ['WB0'];
    case 'NL':
      return ['NL'];
    case 'NB':
      return e.turn === 'NR' ? ['NR'] : e.turn === 'NL' ? ['NL'] : e.turn === 'TE' ? ['NB', 'TE'] : ['NB'];
    case 'SB': {
      if (e.turn === 'TW') return ['TW'];
      const at78 = e.turn === 'SR' || e.turn === 'SL' ? e.turn : e.us;
      return [at78 === 'SR' ? 'SR' : at78 === 'SL' ? 'SL' : 'SB'];
    }
    case 'TP':
    case 'TL':
      if (e.lr === 'R' || e.turn === 'R') return ['TR'];
      return ['TL', e.us === 'SR' ? 'SR' : e.us === 'SL' ? 'SL' : 'SB'];
    case 'TR':
      return ['TR'];
    default:
      return [];
  }
}

/**
 * Why a route is not permitted at the present stage and plan, or null when it is. The only restrictions the model
 * has are the ones a timing plan of the unified signal sets: southbound lefts prohibited at Temple Street, at US 78
 * or both (K.noSBL, K.noTW, K.noSL). A restricted arrival is not admitted and is not rerouted (KI-05); it is counted.
 */
export function restriction(sim: Sim, route: readonly string[]): string | null {
  const K = sim.K;
  if (sim.S.stage !== 4) return null;
  if (route.includes('TW') && (K.noSBL || K.noTW))
    return 'The timing plan prohibits the southbound left into Temple Street under the unified signal.';
  if (route.includes('SL') && (K.noSBL || K.noSL))
    return 'The timing plan prohibits the southbound left onto eastbound US 78 under the unified signal.';
  return null;
}

const bump = (counts: Record<string, number>, route: readonly string[]): void => {
  for (const m of route) counts[m] = (counts[m] ?? 0) + 1;
};

/** An arrival has been generated: it asks for every movement of its route. Returns the route. */
export function requested(sim: Sim, e: PendingArrival): Movement[] {
  const route = routeOfArrival(e);
  e.route = route;
  if (sim.S.mv) bump(sim.S.mv.requested, route);
  return route;
}

/** An arrival is refused by a configured restriction: it is counted, not queued. */
export function restricted(sim: Sim, route: readonly string[]): void {
  if (sim.S.mv) bump(sim.S.mv.restricted, route);
}

/**
 * A vehicle has entered the model. One that came from an arrival carries the route already asked for; one sent by
 * hand (the page, a test) asks for its route now.
 */
export function admitted(sim: Sim, v: Vehicle, route: readonly Movement[] | undefined, o: AddOptions): void {
  const mv = sim.S.mv;
  if (!mv) return;
  if (!route) {
    route = routeOfArrival({ path: v.path, turn: v.turn, us: o.us, toT: o.toT });
    bump(mv.requested, route);
  }
  v.route = [...route];
  bump(mv.admitted, route);
}

/** An admitted vehicle gives up the movement it was to make next, and what was to follow it, for another movement. */
export function giveUp(sim: Sim, v: Vehicle, to: Movement): void {
  const mv = sim.S.mv;
  if (!mv || !v.route?.length) return;
  mv.gaveUp[v.route[0]]++;
  bump(mv.diverted, v.route);
  v.route = [to];
  mv.requested[to]++;
  mv.admitted[to]++;
}

/**
 * Follows a vehicle through its route after it has moved: `from` is the path it was on before this step. A turn is
 * finished when the vehicle passes from the turn's path onto the path it joins; a through movement, and a turn into
 * Temple Street, when its rear has left the junction.
 */
export function follow(sim: Sim, v: Vehicle, from: string): void {
  const mv = sim.S.mv;
  const r = v.route;
  if (!mv || !r) return;
  const K = sim.K;
  const G = sim.G;
  for (let guard = 0; guard < 3 && r.length; guard++) {
    const m = r[0];
    let done = false;
    if (v.path !== from) {
      if (from === 'TL' && v.path === 'TR' && m === 'TL') {
        // Gave up the left at the stop sign and turned right: the left, and what was to follow it, is not made.
        giveUp(sim, v, 'TR');
        return;
      }
      if (from === m && sim.TURN[m]?.to === v.path) done = true;
      else if (m === 'TL' && from === 'TL' && v.path === 'SB') done = true;
      else if (m === 'TR' && from === 'TR' && v.path === 'NB') done = true;
      // A long vehicle turns into Temple Street before its rear has left the US 78 intersection behind it.
      else if (m === 'NB' && from === 'NB' && v.path === 'TE') done = true;
    }
    if (!done && v.path === m) {
      const rear = v.x - v.len;
      if (m === 'SB') done = rear >= K.boxS;
      else if (m === 'NB') done = rear >= K.nbBoxEnd;
      else if (m === 'EB0') done = rear >= G.ebBoxEnd;
      else if (m === 'WB0') done = rear >= G.wbBoxEnd;
      else if (m === 'TE') done = rear >= (G.teJunctionEnd ?? 0);
      else if (m === 'TW') done = rear >= (G.twJunctionEnd ?? 0);
    }
    if (!done) return;
    r.shift();
    mv.completed[m]++;
    from = v.path;
  }
}

/** A vehicle has left the simulation: every movement of its route should be behind it. */
export function left(sim: Sim, v: Vehicle): void {
  const mv = sim.S.mv;
  if (mv && v.route?.length)
    mv.lost.push(`#${v.id} ${v.type} left on ${v.path} at ${v.x.toFixed(1)} m with ${v.route.join(', ')} unfinished`);
}

export interface MovementStats {
  movement: Movement;
  name: string;
  requested: number;
  restricted: number;
  waiting: number;
  admitted: number;
  diverted: number;
  completed: number;
  inProgress: number;
  unserved: number;
}

/** The account as a table, one row a movement. null on a version that keeps no account. */
export function movementStats(sim: Sim): MovementStats[] | null {
  const mv = sim.S.mv;
  if (!mv) return null;
  const waiting: Record<string, number> = {};
  const inProgress: Record<string, number> = {};
  for (const e of sim.S.pend) for (const m of e.route ?? []) waiting[m] = (waiting[m] ?? 0) + 1;
  for (const v of sim.S.veh) for (const m of v.route ?? []) inProgress[m] = (inProgress[m] ?? 0) + 1;
  return MOVEMENTS.map((m) => ({
    movement: m,
    name: MOVEMENT_NAMES[m],
    requested: mv.requested[m],
    restricted: mv.restricted[m],
    waiting: waiting[m] ?? 0,
    admitted: mv.admitted[m],
    diverted: mv.diverted[m],
    completed: mv.completed[m],
    inProgress: inProgress[m] ?? 0,
    unserved: (waiting[m] ?? 0) + (inProgress[m] ?? 0),
  }));
}

/**
 * Everything the account cannot account for: a movement whose columns do not add up, a vehicle that left with a
 * movement unfinished, an arrival or a vehicle that carries no route. Empty when every vehicle is accounted for.
 */
export function unaccounted(sim: Sim): string[] {
  const stats = movementStats(sim);
  if (!stats) return ['This version keeps no account of demand by movement.'];
  const out = [...sim.S.mv!.lost];
  for (const s of stats) {
    if (s.requested !== s.restricted + s.waiting + s.admitted)
      out.push(
        `${s.movement}: requested ${s.requested} is not restricted ${s.restricted} + waiting ${s.waiting} + admitted ${s.admitted}`,
      );
    if (s.admitted !== s.completed + s.diverted + s.inProgress)
      out.push(
        `${s.movement}: admitted ${s.admitted} is not completed ${s.completed} + diverted ${s.diverted} + in progress ${s.inProgress}`,
      );
  }
  for (const e of sim.S.pend) if (!e.route) out.push(`An arrival on ${e.path} at ${e.t} s carries no route`);
  for (const v of sim.S.veh) if (!v.route) out.push(`Vehicle #${v.id} on ${v.path} carries no route`);
  return out;
}
