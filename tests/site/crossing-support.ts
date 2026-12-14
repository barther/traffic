// What the crossing acceptance tests share: where the gate arms stand along the two paths that cross the track, a
// train that is a given observation, and the record of every vehicle that passes a gate line while the arms are not
// up.
import equipment from '../../data/site/equipment.json' with { type: 'json' };
import { loadSite } from '../../scripts/geometry/site-geometry.ts';
import { crossingSequence } from '../../src/signals/crossing-sequence.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { FT, MPH, TRAIN_OBSERVATIONS, type TrainObservation } from '../../src/simulation/train-observations.ts';
import type { SimulationVersion } from '../../src/simulation/version.ts';
import { sitePaths } from '../../src/site/live.ts';
import { pose, project, type SitePaths } from '../../src/site/paths.ts';

export { TRAIN_OBSERVATIONS };

export interface SiteFixture {
  paths: SitePaths;
  /** Station of the road crossing along the track centreline, metres. */
  crossing: number;
  /** Distance along the southbound and northbound paths at which each crosses the line of its gate arm, metres. */
  gateLine: { SB: number; NB: number };
}

let cached: SiteFixture | null = null;

/** The site's paths, the crossing's station, and the gate lines: the place along SB and NB nearest each gate mast. */
export function siteFixture(): SiteFixture {
  if (cached) return cached;
  const site = loadSite();
  const paths = sitePaths(site.roadway);
  const centre = paths.SB.rails.find((r) => r.which === 'centre')!;
  const line = site.track.centreline as [number, number][];
  const cumulative = line.reduce<number[]>(
    (d, p, i, a) => (i ? [...d, d[i - 1] + Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1])] : [0]),
    [],
  );
  const crossing = project(line, cumulative, centre.xy).at;
  const masts = equipment.items.filter((i) => i.type === 'crossing-gate-mast');
  if (masts.length !== 2) throw new Error('data/site/equipment.json: two gate masts expected');
  // The arm reaches from its mast across the lane, at right angles to it: it crosses the path where the path is
  // nearest the mast.
  const nearest = (id: 'SB' | 'NB', xy: number[]): number => {
    let best = { d: 0, gap: Infinity };
    for (let d = 0; d < paths[id].length; d += 0.02) {
      const p = pose(paths[id], d);
      const gap = Math.hypot(p.x - xy[0], p.y - xy[1]);
      if (gap < best.gap) best = { d, gap };
    }
    return best.d;
  };
  // The mast north of the track (y > 0) is the southbound traffic's; the one south of it the northbound traffic's.
  const north = masts.find((m) => m.xy[1] > 0)!;
  const south = masts.find((m) => m.xy[1] <= 0)!;
  cached = { paths, crossing, gateLine: { SB: nearest('SB', north.xy), NB: nearest('NB', south.xy) } };
  return cached;
}

/** Calls a train and makes it the given observation, whole: direction, speed and length (as addTrain does). */
export function callTrain(sim: Simulation, o: TrainObservation): void {
  const n = sim.S.trains.length;
  if (!sim.addTrain(o.direction === 'east' ? 1 : -1)) throw new Error(`the engine refused train ${o.id}`);
  const tr = sim.S.trains[n];
  tr.len = o.lengthFt * FT;
  tr.speed = o.speedMph * MPH;
  tr.obs = o.id;
}

export interface GatePassage {
  id: number;
  type: string;
  path: 'SB' | 'NB';
  /** Simulated time at which the front passed the gate line, and the train being served. */
  t: number;
  train: string;
  /** Where the arms were then (0 up, 1 down), and the phase of the sequence. */
  arm: number;
  phase: string;
  /** Where the arms were at their lowest while the vehicle was across the gate line (front past it, rear not). */
  lowestOverBody: number;
  speed: number;
}

export interface GateRun {
  version: SimulationVersion;
  stage: number;
  seed: number;
  profile: string;
  trains: number;
  /** Every front that passed a gate line while the arms were not up. */
  passages: GatePassage[];
  halt: string | null;
  /** Vehicles that passed a gate line at any time in the run. */
  crossed: number;
}

/**
 * A sustained run with every observed train in turn, recording each vehicle that passes a gate line while the arms
 * are not up: `warm` seconds of traffic, then for each train the whole sequence and `between` seconds of recovery.
 */
export function gateRun(
  version: SimulationVersion,
  stage: number,
  seed: number,
  profile = '2023PM',
  observations: readonly TrainObservation[] = TRAIN_OBSERVATIONS,
  warm = 240,
  between = 90,
): GateRun {
  const { gateLine } = siteFixture();
  const sim = createSim({ version });
  sim.S.seed = seed;
  sim.setStage(stage);
  sim.S.flags.traffic = 3;
  sim.S.profile = profile;
  const out: GateRun = { version, stage, seed, profile, trains: 0, passages: [], halt: null, crossed: 0 };
  const was = new Map<number, number>();
  const under = new Map<number, GatePassage>();
  let train = '';
  const step = (): void => {
    was.clear();
    for (const v of sim.S.veh) if (v.path === 'SB' || v.path === 'NB') was.set(v.id, v.x);
    sim.step();
    const c = crossingSequence(sim.S);
    for (const v of sim.S.veh) {
      if (v.path !== 'SB' && v.path !== 'NB') continue;
      const line = gateLine[v.path];
      const before = was.get(v.id);
      if (before !== undefined && before < line && v.x >= line) {
        out.crossed++;
        if (c.arm > 0) {
          const p: GatePassage = {
            id: v.id,
            type: v.type,
            path: v.path,
            t: sim.S.t,
            train,
            arm: c.arm,
            phase: c.phase,
            lowestOverBody: c.arm,
            speed: v.v,
          };
          out.passages.push(p);
          under.set(v.id, p);
        }
      }
      const p = under.get(v.id);
      if (p) {
        if (v.x - v.len < line) p.lowestOverBody = Math.max(p.lowestOverBody, c.arm);
        else under.delete(v.id);
      }
    }
  };
  const run = (seconds: number): void => {
    const until = sim.S.t + seconds;
    while (sim.S.t < until && !sim.S.halt) step();
  };
  run(warm);
  for (const o of observations) {
    if (sim.S.halt) break;
    train = o.id;
    callTrain(sim, o);
    out.trains++;
    while ((sim.S.pre || crossingSequence(sim.S).arm > 0) && !sim.S.halt) step();
    run(between);
  }
  out.halt = sim.S.halt;
  return out;
}
