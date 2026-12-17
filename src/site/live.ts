// The engine's state as the site scene draws it: a SiteView (actors/types.ts) made from a simulation at one instant.
//
// This is the only place where the 3.0.0 scene meets the engine, and it only reads. A vehicle is where the engine has
// it, as a distance along one of the sixteen paths, and the path is the line the engine's geometry was derived from
// (src/site/paths.ts builds both from the lane model), so the vehicle is drawn where the simulation takes it to be:
// nothing here moves, delays or steers one. Signal faces are displayedIndications(S); the gate arms and flashers
// are crossingSequence(S), a function of the simulation state at S.t: nothing here decides what a signal shows, and
// neither the gates nor the trains have any time but simulated time.
//
// What is added here is appearance only and is said to be: a train is drawn with a consist made up to its observed
// car count and length (its actual cars are unknown), a vehicle is drawn by the middle of its length (the engine's
// position is its front bumper), and where the end of one path and the line of the next do not meet exactly the
// vehicle is eased across over a few metres.
import movements from '../../data/site/movements.json' with { type: 'json' };
import railroad from '../../data/site/railroad.json' with { type: 'json' };
import { crossingSequence } from '../signals/crossing-sequence.ts';
import { displayedIndications } from '../signals/display.ts';
import { articulated, bodySpecs, combination, layBodies, type Rect } from '../simulation/bodies.ts';
import type { Simulation } from '../simulation/engine.ts';
import { JOIN_EASE, legHistory } from '../simulation/ground.ts';
import { inFlareFile, laidInFlareFile } from '../simulation/routing.ts';
import { buildConsist, TRAIN_OBSERVATIONS, type ConsistUnit } from '../simulation/train-observations.ts';
import type { Train, Vehicle } from '../simulation/types.ts';
import { articulatedBodies } from './actors/articulation.ts';
import { headingOfBearing, type GateView, type SiteView, type TrainView, type VehicleView } from './actors/types.ts';
import type { Footprint } from './footprints.ts';
import {
  buildPaths,
  pose,
  shiftedPath,
  type MovementsSpec,
  type SitePath,
  type SitePaths,
  type TrackSpec,
} from './paths.ts';
import { laneOf, stationOf, valueAt, type Roadway } from './roadway.ts';

/** The site's one track, as the paths and the trains use it. */
export function siteTrack(): TrackSpec {
  const t = railroad.tracks[0];
  return { name: t.name, centreline: t.centreline, gauge: t.gauge };
}

/** The sixteen paths on a roadway (already registered to the site frame): the lines the engine's geometry is of. */
export function sitePaths(roadway: Roadway): SitePaths {
  return buildPaths(roadway, movements as unknown as MovementsSpec, siteTrack());
}

/** The one southbound approach lane between the track and US 78, whose flare the side-by-side scenario uses. */
const FLARE_LANE = 'sww-x-sb-us78';

/** Half the length of track the engine takes the crossing to be (trainClearAt: the train's length plus 8 m). */
const HALF_CROSSING = 4;

const LEFT = new Set(['SL', 'NL', 'EL', 'WL', 'TW', 'TL']);
const RIGHT = new Set(['SR', 'NR', 'ER', 'WR', 'TE', 'TR']);

/** The indicator a driver would have on: for the turn the vehicle is heading for or is making. */
function turnSignal(v: Vehicle): 'left' | 'right' | null {
  // A Temple Street approach carries its turn as 'L' or 'R' (its path is TL until the stop line either way).
  if (v.path === 'TL' || v.path === 'TR') return v.turn === 'L' ? 'left' : v.turn === 'R' ? 'right' : null;
  const k = v.turn || v.path;
  if (v.path === 'TE' || v.path === 'TW') return v.x < 12 ? (v.path === 'TW' ? 'left' : 'right') : null;
  return LEFT.has(k) ? 'left' : RIGHT.has(k) ? 'right' : null;
}

/** Deceleration beyond which a moving vehicle's brake lights are drawn on, m/s² (as the scene's own default). */
const BRAKING = -0.3;

/** Distance over which a vehicle that changed path is eased onto the new line, metres. */
const EASE = JOIN_EASE;

/**
 * How a vehicle is laid on its line.
 *   tangent  by the middle of its length, heading along the line there: one rigid body whatever the vehicle, as the
 *            3.0.0 page drew it. On a curve the ends of a long vehicle stand well off the line.
 *   axles    as the chord of the line through its two axle points (data/traffic/vehicle-bodies.json), and a tractor
 *            and semitrailer as two such chords hinged at the kingpin: every axle point follows the line, through
 *            every change of path.
 */
export type PoseRule = 'tangent' | 'axles';

export interface LiveOptions {
  /** Default: 'tangent' for simulation 3.0.0 (kept as it was, the "before" of 3.0.1), 'axles' for every later one. */
  poses?: PoseRule;
}

export interface LiveView {
  /**
   * The view at the engine's present state. alpha is the driver's fraction of a step (DriverTick.alpha): it is passed
   * through for the scene's interpolation and places the trains between steps.
   */
  view(alpha?: number): SiteView;
  /**
   * The ground every vehicle occupies at the engine's present state, for the footprint-intersection detector
   * (footprints.ts): the same poses view() gives the scene and the simulated length and width. Call it after view()
   * at the same state. Reads only.
   */
  footprints(): Footprint[];
  /** The rule vehicles are laid by. */
  readonly poses: PoseRule;
  /** The widest gap, metres, between the end of a path and the place on the next where the engine continues, so far. */
  readonly worstJoin: { path: string; from: string; gap: number } | null;
}

/** One change of path a vehicle has made: the same place as a distance on the path left and on the path joined. */
interface Leg {
  from: string;
  to: string;
  end: number;
  at: number;
  /** How far the end of the path left stands from the place on the path joined, site metres. */
  dx: number;
  dy: number;
}

/**
 * A view of one simulation on the site's paths. `crossing` is the station of the road crossing along the track
 * centreline (Actors.track.crossing).
 */
export function createLiveView(
  sim: Simulation,
  paths: SitePaths,
  crossing: number,
  roadway?: Roadway,
  options: LiveOptions = {},
): LiveView {
  const S = sim.S;
  const rule: PoseRule = options.poses ?? (sim.version === '3.0.0' ? 'tangent' : 'axles');
  const flareLane = roadway ? laneOf(roadway, FLARE_LANE) : null;
  /** The path the engine had each vehicle on at the last view, and the changes of path it has made, latest first. */
  const engineOn = new Map<number, string>();
  const legs = new Map<number, Leg[]>();
  /**
   * The engine's vehicle each id was last seen on. A restart or a change of stage (reset) numbers vehicles from 1
   * again, so an id can come back as another vehicle; what was kept for the earlier one (its path, its changes of
   * path) is then not this vehicle's and is forgotten.
   */
  const vehicleOf = new Map<number, Vehicle>();
  /** Each vehicle's speed at the last simulated time it was seen, and its acceleration up to then (brake lights). */
  const motion = new Map<number, { t: number; v: number; accel: number }>();
  const consists = new Map<string, readonly ConsistUnit[]>();
  let worst: LiveView['worstJoin'] = null;
  // The Temple Street right turn under the unified signal, in a version that gives it the proposed right-turn lane
  // (KI-36): the existing lane as far as the proposed one opens, then beside it. Earlier versions keep the vehicle on
  // the existing lane's line for the whole street, as the 3.0.0 page drew it.
  const tr = sim.G.templeRight;
  const proposedRight =
    tr && sim.behavior.has('KI-36') && paths.TR
      ? shiftedPath(paths.TR, 'TR', tr.open, tr.full, [tr.shift[0], tr.shift[1]])
      : null;
  /** The line a path runs on at the present stage. */
  const lineOf = (id: string): SitePath => (id === 'TR' && proposedRight && S.stage === 4 ? proposedRight : paths[id]);

  /** Trains seen, kept until their last car has left the drawn track (see view()). */
  const departing = new Map<string, Train>();
  let lastT = -Infinity;
  let lastStage = S.stage;
  const trackLength = (() => {
    const c = siteTrack().centreline;
    let d = 0;
    for (let i = 1; i < c.length; i++) d += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
    return d;
  })();
  const trainId = (tr: Train): string => `${tr.obs ?? 'train'}@${tr.arriveAt.toFixed(2)}`;

  function units(tr: Train): readonly ConsistUnit[] {
    const key = tr.obs ?? 'K';
    let u = consists.get(key);
    if (!u) {
      const o = TRAIN_OBSERVATIONS.find((x) => x.id === tr.obs);
      if (o) u = buildConsist(o).units;
      else {
        // A version without observed trains: the engine's one consist (K.train), couplers included in each unit.
        const T = sim.K.train;
        u = [
          ...Array.from({ length: T.locos }, () => ({ type: 'locomotive', length: T.loco + T.gap })),
          ...Array.from({ length: T.cars }, () => ({ type: 'boxcar-50', length: T.car + T.gap })),
        ];
      }
      consists.set(key, u);
    }
    return u;
  }

  /**
   * Where a path hands over to the next, as the engine does it: the distance on the path left and the distance on
   * the path joined that are the same place. null: the two share their distances (a turn lane opening off its lane).
   */
  function handover(from: string, to: string): { end: number; at: number } | null {
    const K = sim.K;
    const tc = sim.TURN[from];
    if (tc && tc.to === to) return { end: tc.end, at: tc.at };
    if (from === 'TL' && to === 'SB') return { end: K.tlEnd, at: K.tlMerge };
    if (from === 'TR' && to === 'NB') return { end: K.trEnd, at: S.stage === 4 ? K.trMerge : sim.G.trMergeExisting };
    const sw = sim.SWITCH[to];
    if (sw && sw.from === from && (to === 'TE' || to === 'TW')) return { end: sw.at, at: 0 };
    return null;
  }

  /**
   * The side-by-side scenario (K.abreast): how far to the right of its path a vehicle of the right-hand file is drawn
   * at a distance along the southbound path or the right turn that continues it. The engine keeps both files on the
   * one path and only stops them holding each other; where the second file stands is the lane model's flare: midway
   * between the single file's edge and the kerb line. The vehicle moves over as it crosses the track and comes back to
   * the line of its turn as it makes it. 0 for every other vehicle, and when the scenario is off.
   */
  function flareShift(v: Vehicle, path: SitePath, d: number): number {
    const flare = sim.G.flare;
    if (!flareLane || !flare || !sim.K.abreast || !flareLane.spec.markedEdge) return 0;
    if (path.id !== 'SB' && path.id !== 'SR') return 0;
    // Under the axles rule the rear of a vehicle that has just finished its right turn is still laid in the file it
    // turned from; the 3.0.0 rule drops it onto the line at once, as that page drew it.
    if (!(rule === 'axles' ? laidInFlareFile(sim.context, v) : inFlareFile(sim.context, v))) return 0;
    const K = sim.K;
    const smooth = (k: number): number => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
    let w: number;
    if (d <= K.xLine) w = smooth((d - K.trkN) / (flare.from + 2 - K.trkN));
    else if (path.id === 'SR') w = 1 - smooth((d - K.xLine) / (sim.TURN.SR!.end - K.xLine));
    else w = 1;
    if (w <= 0) return 0;
    const at = pose(paths.SB, Math.min(d, K.xLine));
    const st = stationOf(flareLane.alignment, [at.x, at.y]);
    const beside = (valueAt(flareLane.spec.markedEdge, st.s) + valueAt(flareLane.spec.b, st.s)) / 2;
    return w * Math.abs(beside - st.offset);
  }

  /** A point of a path, moved to the right of travel by the flare shift (see above). */
  function place(v: Vehicle, path: SitePath, d: number): { x: number; y: number; bearing: number; shift: number } {
    const p = pose(path, d);
    const shift = flareShift(v, path, d);
    if (!shift) return { x: p.x, y: p.y, bearing: p.heading, shift: 0 };
    const b = (p.heading * Math.PI) / 180;
    return { x: p.x + shift * Math.cos(b), y: p.y - shift * Math.sin(b), bearing: p.heading, shift };
  }

  /**
   * Notes a change of path since the last view. A turn or an exit continues on another line (a leg is kept, so that
   * the part of the vehicle still behind the join is drawn on the line it came along); a turn lane opening off its
   * lane shares its lane's distances and points, so the legs behind it simply carry on under the new name.
   */
  function track(v: Vehicle): void {
    if (vehicleOf.get(v.id) !== v) {
      vehicleOf.set(v.id, v);
      engineOn.delete(v.id);
      legs.delete(v.id);
      motion.delete(v.id);
    }
    const on = engineOn.get(v.id);
    engineOn.set(v.id, v.path);
    if (on === undefined || on === v.path) return;
    const chain = legs.get(v.id) ?? [];
    const h = handover(on, v.path);
    if (h && paths[on] && paths[v.path]) {
      // Where the two lines do not meet exactly (the proposed Temple Street right-turn lane, placed by assumption
      // beside the existing one), the difference is eased out over the next few metres.
      const a = pose(lineOf(on), h.end);
      const b = pose(lineOf(v.path), h.at);
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      if (!worst || gap > worst.gap) worst = { path: v.path, from: on, gap };
      chain.unshift({ from: on, to: v.path, ...h, dx: a.x - b.x, dy: a.y - b.y });
      if (chain.length > 4) chain.length = 4;
    } else for (const leg of chain) if (leg.to === on) leg.to = v.path;
    legs.set(v.id, chain);
  }

  /**
   * The point of the ground at a distance along the vehicle's present path, which may lie behind the place where it
   * joined that path: then it is on the line the vehicle came along, at the distance that is the same place.
   */
  function locate(v: Vehicle, d: number): { x: number; y: number; bearing: number; shift: number } {
    let id = v.path;
    let dx = 0;
    let dy = 0;
    const chain = legs.get(v.id);
    if (chain)
      for (const leg of chain) {
        if (leg.to !== id) break;
        if (d < leg.at) {
          id = leg.from;
          d = leg.end - (leg.at - d);
          continue;
        }
        const k = 1 - (d - leg.at) / EASE;
        if (k > 0) {
          // Smoothstep, so the vehicle neither jumps nor kinks as it settles onto the line.
          const w = k * k * (3 - 2 * k);
          dx = leg.dx * w;
          dy = leg.dy * w;
        }
        break;
      }
    const line = lineOf(id);
    const p = place(v, line, d);
    // Beyond either end of a path (a vehicle not yet wholly inside the model, or leaving it) the vehicle is on the
    // straight continuation of the path. (The 3.0.0 rule holds it at the end point, as that page drew it.)
    const over = d < 0 ? d : d > line.length ? d - line.length : 0;
    if (over && rule === 'axles') {
      const b = (p.bearing * Math.PI) / 180;
      return { x: p.x + over * Math.sin(b) + dx, y: p.y + over * Math.cos(b) + dy, bearing: p.bearing, shift: p.shift };
    }
    return { x: p.x + dx, y: p.y + dy, bearing: p.bearing, shift: p.shift };
  }

  /** Forgets the legs the whole vehicle has passed and settled beyond. */
  function prune(v: Vehicle): void {
    const chain = legs.get(v.id);
    if (!chain?.length) return;
    if (chain[0].to !== v.path || v.x - v.len > chain[0].at + legHistory(v)) legs.delete(v.id);
  }

  /** The 3.0.0 rule: the middle of the vehicle's length on the line, heading along the line there. */
  function tangent(v: Vehicle): Rect {
    const centre = v.x - v.len / 2;
    const p = locate(v, centre);
    let heading = headingOfBearing(p.bearing);
    if (p.shift) {
      // Moving over: the vehicle points along the line it is actually following.
      const a = locate(v, centre - 0.5);
      const b = locate(v, centre + 0.5);
      heading = Math.atan2(b.y - a.y, b.x - a.x);
    }
    return { x: p.x, y: p.y, heading, length: v.len, width: v.T.w };
  }

  /**
   * The rectangles a vehicle occupies: by the rule in force, from the simulated length and width. A tractor and
   * semitrailer is placed by the scene's own function (articulatedBodies) with the figures the engine uses
   * (combination, src/simulation/bodies.ts): the two bodies drawn are the two the detector tests and the engine
   * reserves.
   */
  const poses = new WeakMap<Vehicle, { key: string; rects: Rect[] }>();
  function bodiesOf(v: Vehicle): Rect[] {
    if (rule === 'tangent') return [tangent(v)];
    if (articulated(v.type)) {
      // Several frames and the footprint observer can read one pose. A join,
      // flare change or new vehicle must never inherit the previous geometry.
      const key = [v.path, v.x, v.len, v.T.w, v.turn, v.from, S.stage, sim.K.abreast, legs.get(v.id)?.length].join('|');
      const cached = poses.get(v);
      if (cached?.key === key) return cached.rects;
      const rects = articulatedBodies(combination(v.len, v.T.w), (d) => locate(v, d), v.x).map((b) => ({
        x: b.position.x,
        y: b.position.y,
        heading: b.heading,
        length: b.length,
        width: b.width,
      }));
      poses.set(v, { key, rects });
      return rects;
    }
    return layBodies(bodySpecs(v.type, v.len), v.T.w, (back) => {
      const p = locate(v, v.x - back);
      const h = headingOfBearing(p.bearing);
      return { x: p.x, y: p.y, ux: Math.cos(h), uy: Math.sin(h) };
    });
  }

  /**
   * Whether the vehicle's brake lights are on: while it slows by more than BRAKING (over the simulated time since it
   * was last seen at an earlier time; several frames can show one step) and while it stands.
   */
  function braking(v: Vehicle): boolean {
    const m = motion.get(v.id);
    let accel = 0;
    if (m && S.t === m.t) accel = m.accel;
    else if (m && S.t > m.t) accel = (v.v - m.v) / (S.t - m.t);
    motion.set(v.id, { t: S.t, v: v.v, accel });
    return v.v < 0.05 || accel < BRAKING;
  }

  function vehicle(v: Vehicle): VehicleView | null {
    if (!paths[v.path]) return null;
    track(v);
    prune(v);
    // The engine's position is the front bumper. The scene is given the middle of the vehicle's length and the
    // heading of its leading body: for a tractor and semitrailer that is the tractor, laid so that its nose is where
    // the engine has the front bumper. An articulated vehicle also carries each of its bodies, front first: the
    // same rectangles the footprint detector tests, so that what is drawn is what is tested.
    const rects = bodiesOf(v);
    const lead = rects[0];
    const back = (v.len - lead.length) / 2;
    return {
      id: v.id,
      type: v.type,
      length: v.len,
      width: v.T.w,
      speed: v.v,
      braking: braking(v),
      position: { x: lead.x - Math.cos(lead.heading) * back, y: lead.y - Math.sin(lead.heading) * back },
      heading: lead.heading,
      turnSignal: turnSignal(v),
      ...(rects.length > 1
        ? {
            bodies: rects.map((r) => ({
              position: { x: r.x, y: r.y },
              heading: r.heading,
              length: r.length,
              width: r.width,
            })),
          }
        : {}),
    };
  }

  function footprint(v: Vehicle): Footprint | null {
    if (!paths[v.path]) return null;
    const rects = bodiesOf(v);
    const lead = rects[0];
    const back = (v.len - lead.length) / 2;
    return {
      id: v.id,
      type: v.type,
      path: v.path,
      turn: v.turn,
      origin: v.origin,
      front: v.x,
      speed: v.v,
      length: v.len,
      width: v.T.w,
      position: { x: lead.x - Math.cos(lead.heading) * back, y: lead.y - Math.sin(lead.heading) * back },
      heading: lead.heading,
      bodies: articulated(v.type) ? rects.map((r) => ({ ...r })) : rects,
    };
  }

  /** The gate arms and flashers: the crossing sequence at the engine's present time, whatever the frame. */
  function gates(): GateView {
    const c = crossingSequence(S);
    return { arm: c.arm, flasher: c.flasher, phase: c.phase };
  }

  return {
    view(alpha = 1) {
      const vehicles: VehicleView[] = [];
      const seen = new Set<number>();
      for (const v of S.veh) {
        const out = vehicle(v);
        if (out) vehicles.push(out);
        seen.add(v.id);
      }
      for (const id of engineOn.keys())
        if (!seen.has(id)) {
          engineOn.delete(id);
          legs.delete(id);
          vehicleOf.delete(id);
          motion.delete(id);
        }
      // Trains are placed between steps by the driver's fraction of a step. A halted engine takes no more steps (its
      // time stands still while the driver's fraction keeps cycling), so the trains stand where the engine stopped.
      const t = S.halt ? S.t : S.t - (1 - alpha) * sim.K.dt;
      // A train is drawn from the engine's record of it while the engine keeps one, and from what that record said
      // (direction, speed, arrival) after the engine has let it go, until its last car has left the drawn track: the
      // engine forgets a train once its tail is 130 m past the crossing, still well inside the site. A train is drawn
      // where simulated time puts it, so this changes nothing the engine decides. A restart (time going back) or a
      // stage change starts the record afresh.
      if (S.t < lastT || S.stage !== lastStage) departing.clear();
      lastT = S.t;
      lastStage = S.stage;
      for (const tr of S.trains) departing.set(trainId(tr), tr);
      const trains: TrainView[] = [];
      for (const [id, tr] of departing) {
        const direction = tr.dir > 0 ? 1 : -1;
        // The head reaches the near edge of the crossing at arriveAt, as the engine's occupancy has it.
        const head = crossing + direction * ((t - tr.arriveAt) * tr.speed - HALF_CROSSING);
        const tail = head - direction * tr.len;
        if (!S.trains.includes(tr) && (direction > 0 ? tail > trackLength : tail < 0)) {
          departing.delete(id);
          continue;
        }
        trains.push({ id, units: units(tr), head, direction, speed: tr.speed });
      }
      return {
        time: S.t,
        stage: S.stage,
        alpha: S.halt ? 1 : alpha,
        step: sim.K.dt,
        vehicles,
        trains,
        signals: displayedIndications(S),
        gates: gates(),
      };
    },
    footprints() {
      const out: Footprint[] = [];
      for (const v of S.veh) {
        const f = footprint(v);
        if (f) out.push(f);
      }
      return out;
    },
    poses: rule,
    get worstJoin() {
      return worst;
    },
  };
}
