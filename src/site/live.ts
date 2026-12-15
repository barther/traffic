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
import type { Simulation } from '../simulation/engine.ts';
import { inFlareFile } from '../simulation/routing.ts';
import { buildConsist, TRAIN_OBSERVATIONS, type ConsistUnit } from '../simulation/train-observations.ts';
import type { Train, Vehicle } from '../simulation/types.ts';
import { headingOfBearing, type GateView, type SiteView, type TrainView, type VehicleView } from './actors/types.ts';
import { buildPaths, pose, type MovementsSpec, type SitePath, type SitePaths, type TrackSpec } from './paths.ts';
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

/** Distance over which a vehicle that changed path is eased onto the new line, metres. */
const EASE = 8;

export interface LiveView {
  /**
   * The view at the engine's present state. alpha is the driver's fraction of a step (DriverTick.alpha): it is passed
   * through for the scene's interpolation and places the trains between steps.
   */
  view(alpha?: number): SiteView;
  /** The widest gap, metres, between the end of a path and the place on the next where the engine continues, so far. */
  readonly worstJoin: { path: string; from: string; gap: number } | null;
}

/**
 * A view of one simulation on the site's paths. `crossing` is the station of the road crossing along the track
 * centreline (Actors.track.crossing).
 */
export function createLiveView(sim: Simulation, paths: SitePaths, crossing: number, roadway?: Roadway): LiveView {
  const S = sim.S;
  const flareLane = roadway ? laneOf(roadway, FLARE_LANE) : null;
  /** The path the engine had each vehicle on at the last view, and the handover it last made. */
  const engineOn = new Map<number, string>();
  const came = new Map<number, { from: string; to: string; end: number; at: number; dx: number; dy: number }>();
  const consists = new Map<string, readonly ConsistUnit[]>();
  let worst: LiveView['worstJoin'] = null;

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
    if ((path.id !== 'SB' && path.id !== 'SR') || !inFlareFile(sim.context, v)) return 0;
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

  function vehicle(v: Vehicle): VehicleView | null {
    let path = paths[v.path];
    if (!path) return null;
    // The engine's position is the front bumper; the vehicle is drawn by the middle of its length, which is still on
    // the path it came from for half a length after the front has passed onto the next: on the curve of a turn it is
    // completing, or on Sweetwater Road as it turns off into Temple Street.
    let centre = v.x - v.len / 2;
    const on = engineOn.get(v.id);
    if (on !== undefined && on !== v.path) {
      const h = handover(on, v.path);
      if (h && paths[on]) {
        // Where the two lines do not meet exactly (the proposed Temple Street right-turn lane, placed by assumption
        // beside the existing one), the difference is eased out over the next few metres.
        const a = pose(paths[on], h.end);
        const b = pose(path, h.at);
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (!worst || gap > worst.gap) worst = { path: v.path, from: on, gap };
        came.set(v.id, { from: on, to: v.path, ...h, dx: a.x - b.x, dy: a.y - b.y });
      } else came.delete(v.id);
    }
    engineOn.set(v.id, v.path);
    const c = came.get(v.id);
    let dx = 0;
    let dy = 0;
    if (c && c.to === v.path) {
      if (centre < c.at) {
        path = paths[c.from];
        centre = c.end - (c.at - centre);
      } else {
        const k = 1 - (centre - c.at) / EASE;
        if (k > 0) {
          // Smoothstep, so the vehicle neither jumps nor kinks as it settles onto the line.
          const w = k * k * (3 - 2 * k);
          dx = c.dx * w;
          dy = c.dy * w;
        } else came.delete(v.id);
      }
    } else if (c) came.delete(v.id);
    const p = place(v, path, centre);
    const x = p.x + dx;
    const y = p.y + dy;
    let heading = headingOfBearing(p.bearing);
    if (p.shift) {
      // Moving over: the vehicle points along the line it is actually following.
      const a = place(v, path, centre - 0.5);
      const b = place(v, path, centre + 0.5);
      heading = Math.atan2(b.y - a.y, b.x - a.x);
    }
    return {
      id: v.id,
      type: v.type,
      length: v.len,
      width: v.T.w,
      speed: v.v,
      position: { x, y },
      heading,
      turnSignal: turnSignal(v),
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
          came.delete(id);
        }
      const t = S.t - (1 - alpha) * sim.K.dt;
      const trains: TrainView[] = S.trains.map((tr) => {
        const direction = tr.dir > 0 ? 1 : -1;
        return {
          id: `${tr.obs ?? 'train'}@${tr.arriveAt.toFixed(2)}`,
          units: units(tr),
          // The head reaches the near edge of the crossing at arriveAt, as the engine's occupancy has it.
          head: crossing + direction * ((t - tr.arriveAt) * tr.speed - HALF_CROSSING),
          direction,
          speed: tr.speed,
        };
      });
      return {
        time: S.t,
        stage: S.stage,
        alpha,
        step: sim.K.dt,
        vehicles,
        trains,
        signals: displayedIndications(S),
        gates: gates(),
      };
    },
    get worstJoin() {
      return worst;
    },
  };
}
