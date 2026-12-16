/**
 * Footprint audit of the geographic simulation: runs one scenario headless and reports every pair of vehicles whose
 * footprints intersect on the ground (src/site/footprints.ts), from the poses the scene draws (src/site/live.ts) and
 * the simulated lengths and widths.
 *
 *   node scripts/site/footprint-audit.ts [options]
 *
 *   --simulation 3.0.1   behaviour version (3.0.0 is the "before")
 *   --stage 1            plan stage, 1 to 4
 *   --profile 2023PM     a design hour of data/traffic/gdot-design-hour-volumes.json, or light, heavy (synthetic)
 *   --seed 20261212      seed of the run
 *   --duration 1800      simulated seconds
 *   --every 1            sample the footprints every this many steps of 0.05 s
 *   --trains 300,900     simulated times at which a train is called (none by default)
 *   --abreast            the side-by-side scenario (K.abreast)
 *   --without KI-37      leave out corrections of the version (comma-separated), to measure one switch on its own
 *   --poses tangent      how vehicles are laid on their line (default: the version's own; see src/site/live.ts)
 *   --list 40            print this many pairs in full (default 25; 0 for none, all for every one)
 *   --json FILE          write every pair and episode as JSON
 *
 * Everything printed is model output: simulated vehicles on the reconstructed geometry, not an observation of
 * traffic. The script reads the simulation and writes nothing to it.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createWithBehavior, type Simulation } from '../../src/simulation/engine.ts';
import { PROFILE_KEYS } from '../../src/simulation/demand.ts';
import {
  CORRECTIONS,
  behaviorOf,
  isSimulationVersion,
  type CorrectionId,
  type SimulationVersion,
} from '../../src/simulation/version.ts';
import { findOverlaps, OverlapLedger, type Footprint, type PairRecord } from '../../src/site/footprints.ts';
import { createLiveView, sitePaths, type LiveView, type PoseRule } from '../../src/site/live.ts';
import { project, type SitePaths } from '../../src/site/paths.ts';
import { loadSite, type Site } from '../geometry/site-geometry.ts';

export interface AuditOptions {
  simulation: SimulationVersion;
  stage: number;
  /** A design-hour profile key, or 'light' / 'heavy' for the synthetic streams, or 'none' for no arrivals. */
  profile: string;
  seed: number;
  /** Simulated seconds. */
  duration: number;
  /** Sample the footprints every this many steps. */
  every?: number;
  /** Simulated times at which a train is called. */
  trains?: number[];
  abreast?: boolean;
  poses?: PoseRule;
  /** Load multiplier (S.load). */
  load?: number;
  /** Corrections of the version to leave out, to measure one switch on its own. */
  without?: CorrectionId[];
  /** Called once after the engine is set up, before the first step (to set a plan option, a flag, a script). */
  setup?: (sim: Simulation) => void;
  /** Called after every step, with the footprints of the step when it was sampled. */
  each?: (sim: Simulation, footprints: Footprint[] | null) => void;
}

export interface SpawnInside {
  t: number;
  id: number;
  type: string;
  path: string;
  other: number;
  otherPath: string;
  depth: number;
}

/** A vehicle that left the simulation anywhere but off the end of a path that leaves the model. */
export interface Vanished {
  t: number;
  id: number;
  type: string;
  path: string;
  x: number;
}

export interface AuditResult {
  options: AuditOptions;
  sim: Simulation;
  ledger: OverlapLedger;
  /** Vehicles whose footprint intersected another's at the first sample after they entered. */
  spawnedInside: SpawnInside[];
  /** Vehicles that disappeared from the model without driving off the end of a path that leaves it. */
  vanished: Vanished[];
  /** Why the engine stopped the run, if it did (a vehicle on the track as a train arrived). */
  halt: string | null;
  /** Vehicles in the model at the end, vehicles that entered, arrivals still waiting at the edge. */
  entered: number;
  present: number;
  waiting: number;
  poses: PoseRule;
}

let cachedSite: Site | null = null;
let cachedPaths: SitePaths | null = null;

/** The site, its paths and the station of the road crossing along the track, loaded once. */
export function siteContext(): { site: Site; paths: SitePaths; crossing: number } {
  cachedSite ??= loadSite();
  cachedPaths ??= sitePaths(cachedSite.roadway);
  const site = cachedSite;
  const centre = cachedPaths.SB.rails.find((r) => r.which === 'centre')!;
  const cumulative = site.track.centreline.reduce<number[]>(
    (d, p, i, a) => (i ? [...d, d[i - 1] + Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1])] : [0]),
    [],
  );
  const crossing = project(site.track.centreline as [number, number][], cumulative, centre.xy).at;
  return { site, paths: cachedPaths, crossing };
}

/** An engine set up for a scenario, with the live view the scene would read. */
export function setUp(o: AuditOptions): { sim: Simulation; live: LiveView } {
  const { site, paths, crossing } = siteContext();
  const B = behaviorOf(o.simulation);
  const out = new Set(o.without);
  const corrections = B.corrections.filter((id) => !out.has(id));
  const sim = createWithBehavior({ ...B, corrections, has: (id) => !out.has(id) && B.has(id) });
  sim.S.seed = o.seed;
  if (o.profile === 'light' || o.profile === 'heavy') sim.S.flags.traffic = o.profile === 'light' ? 1 : 2;
  else if (o.profile === 'none') sim.S.flags.external = true;
  else {
    if (!PROFILE_KEYS.includes(o.profile)) throw new Error(`Unknown profile '${o.profile}'`);
    sim.S.profile = o.profile;
    sim.S.flags.traffic = 3;
  }
  if (o.load) sim.S.load = o.load;
  sim.setStage(o.stage);
  if (o.abreast) sim.K.abreast = true;
  o.setup?.(sim);
  const live = createLiveView(sim, paths, crossing, site.roadway, o.poses ? { poses: o.poses } : {});
  return { sim, live };
}

/** Runs a scenario and collects every footprint overlap. */
export function audit(o: AuditOptions): AuditResult {
  const every = o.every ?? 1;
  if (!Number.isSafeInteger(every) || every < 1) throw new Error('--every needs a positive integer');
  if (!Number.isInteger(o.stage) || o.stage < 1 || o.stage > 4) throw new Error('--stage needs 1 to 4');
  if (!Number.isSafeInteger(o.seed) || o.seed < 0) throw new Error('--seed needs a nonnegative integer');
  if (o.trains?.some((t) => !Number.isFinite(t) || t < 0)) throw new Error('--trains needs nonnegative times');
  for (const id of o.without ?? []) if (!Object.hasOwn(CORRECTIONS, id)) throw new Error('Unknown correction ' + id);
  const { sim, live } = setUp(o);
  const ledger = new OverlapLedger(every * sim.K.dt * 1.5);
  const trains = [...(o.trains ?? [])].sort((a, b) => a - b);
  const steps = Math.round(o.duration / sim.K.dt);
  if (!Number.isSafeInteger(steps) || steps < 1) throw new Error('--duration must cover at least one step');
  const known = new Set<number>();
  const spawnedInside: SpawnInside[] = [];
  const vanished: Vanished[] = [];
  /** Where the model ends on each path: only a vehicle whose rear has passed it may leave the simulation. */
  const exits = sim.G.pathEnd as Record<string, number | undefined>;
  let before = new Map<number, { type: string; path: string; x: number; len: number }>();
  for (let i = 1; i <= steps; i++) {
    while (trains.length && trains[0] <= sim.S.t) {
      trains.shift();
      sim.addTrain();
    }
    sim.step();
    // The view is taken at every step, as the page takes it: it follows each vehicle through its changes of path.
    live.view();
    const fresh = sim.S.veh.filter((v) => !known.has(v.id));
    let fps: Footprint[] | null = null;
    if (i % every === 0 || fresh.length) {
      fps = live.footprints();
      const overlaps = findOverlaps(fps);
      if (i % every === 0) ledger.record(sim.S.t, overlaps);
      for (const v of fresh) {
        known.add(v.id);
        for (const ov of overlaps) {
          if (ov.a.id !== v.id && ov.b.id !== v.id) continue;
          const other = ov.a.id === v.id ? ov.b : ov.a;
          spawnedInside.push({
            t: sim.S.t,
            id: v.id,
            type: v.type,
            path: v.path,
            other: other.id,
            otherPath: other.path,
            depth: Math.round(ov.depth * 1000) / 1000,
          });
        }
      }
    }
    // Every vehicle that was there a step ago is still there, or had driven off the end of the model.
    const now = new Map<number, { type: string; path: string; x: number; len: number }>();
    for (const v of sim.S.veh) now.set(v.id, { type: v.type, path: v.path, x: v.x, len: v.len });
    for (const [id, w] of before) {
      if (now.has(id)) continue;
      const end = exits[w.path];
      // It moved at most one step further than where it was last seen (11 m/s for 0.05 s).
      if (end === undefined || w.x - w.len + 0.6 < end)
        vanished.push({ t: sim.S.t, id, type: w.type, path: w.path, x: Math.round(w.x * 100) / 100 });
    }
    before = now;
    o.each?.(sim, i % every === 0 ? fps : null);
    if (sim.S.halt) break;
  }
  return {
    options: o,
    sim,
    ledger,
    spawnedInside,
    vanished,
    halt: sim.S.halt,
    entered: sim.S.nid,
    present: sim.S.veh.length,
    waiting: sim.S.pend.length,
    poses: live.poses,
  };
}

const fmt = (x: number, n = 2): string => x.toFixed(n);

/** One pair as a line of the table: the deepest moment of its first episode. */
export function describePair(p: PairRecord): string {
  const e = p.episodes.reduce((best, x) => (x.depth > best.depth ? x : best), p.episodes[0]);
  const who = (q: typeof e.a): string =>
    `#${q.id} ${q.type} ${q.path}${q.turn ? `>${q.turn}` : ''} (from ${q.origin}) front ${fmt(q.front)} m at ` +
    `(${fmt(q.x)}, ${fmt(q.y)}) bearing ${fmt(q.bearing, 1)} ${fmt(q.length, 1)}x${fmt(q.width, 1)} m ${fmt(q.speed, 1)} m/s`;
  return (
    `${p.movements.padEnd(9)} t ${fmt(p.first)} to ${fmt(p.episodes[p.episodes.length - 1].to)} s, ` +
    `${p.episodes.length} episode${p.episodes.length > 1 ? 's' : ''}, deepest ${fmt(e.depth)} m at ${fmt(e.at)} s\n` +
    `    ${who(e.a)}\n    ${who(e.b)}`
  );
}

export function report(r: AuditResult, list: number): string {
  const o = r.options;
  const s = r.ledger.summary();
  const lines: string[] = [];
  lines.push(
    `Footprint audit (simulated): simulation ${o.simulation}, stage ${o.stage}, ${o.profile}, seed ${o.seed}, ` +
      `${o.duration} s${o.trains?.length ? `, trains at ${o.trains.join(', ')} s` : ''}${o.abreast ? ', side by side on' : ''}` +
      `${o.without?.length ? `, without ${o.without.join(', ')}` : ''}, ` +
      `poses ${r.poses}, sampled every ${(o.every ?? 1) * r.sim.K.dt} s`,
  );
  lines.push(
    `Vehicles entered ${r.entered}, in the model at the end ${r.present}, arrivals waiting at the edge ${r.waiting}.`,
  );
  lines.push(
    `Distinct overlapping pairs: ${s.pairs}; episodes: ${s.episodes}; deepest ${fmt(s.depth)} m; ` +
      `samples with an overlap: ${s.samplesWithOverlap} of ${s.samples}.`,
  );
  lines.push(`Vehicles that entered inside another: ${r.spawnedInside.length}.`);
  lines.push(`Vehicles that disappeared anywhere but off the end of the model: ${r.vanished.length}.`);
  if (r.halt) lines.push(`The engine stopped the run at ${fmt(r.sim.S.t)} s: ${r.halt}`);
  for (const x of r.vanished.slice(0, 20))
    lines.push(`  t ${fmt(x.t)} s  #${x.id} ${x.type} on ${x.path} at ${fmt(x.x)} m`);
  if (s.pairs) {
    lines.push('', 'By pair of paths (pairs, episodes, deepest):');
    for (const m of r.ledger.byMovements())
      lines.push(
        `  ${m.movements.padEnd(9)} ${String(m.pairs).padStart(5)} ${String(m.episodes).padStart(6)}  ${fmt(m.depth)} m`,
      );
  }
  if (r.spawnedInside.length) {
    lines.push('', 'Entered inside another vehicle:');
    for (const x of r.spawnedInside.slice(0, list || r.spawnedInside.length))
      lines.push(
        `  t ${fmt(x.t)} s  #${x.id} ${x.type} on ${x.path} inside #${x.other} on ${x.otherPath}, ${fmt(x.depth)} m`,
      );
  }
  const pairs = r.ledger.list();
  if (list && pairs.length) {
    lines.push('', `Pairs (${Math.min(list, pairs.length)} of ${pairs.length}):`);
    for (const p of pairs.slice(0, list)) lines.push('  ' + describePair(p));
  }
  return lines.join('\n');
}

function main(argv: string[]): void {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--abreast') continue;
    if (!/^--(simulation|stage|profile|seed|duration|every|trains|without|poses|list|json)$/.test(flag))
      throw new Error('Unknown argument ' + flag);
    const value = argv[++i];
    if (!value?.trim() || value.startsWith('--') || values.has(flag)) throw new Error(flag + ' needs one value');
    values.set(flag, value);
  }
  const arg = (name: string, fallback: string) => values.get('--' + name) ?? fallback;
  const simulation = arg('simulation', '3.0.1');
  if (!isSimulationVersion(simulation)) throw new Error(`Unknown simulation version '${simulation}'`);
  const poses = arg('poses', '');
  if (poses && poses !== 'tangent' && poses !== 'axles') throw new Error(`Unknown pose rule '${poses}'`);
  const options: AuditOptions = {
    simulation,
    stage: Number(arg('stage', '1')),
    profile: arg('profile', '2023PM'),
    seed: Number(arg('seed', '20261212')),
    duration: Number(arg('duration', '1800')),
    every: Number(arg('every', '1')),
    trains: arg('trains', '').split(',').filter(Boolean).map(Number),
    abreast: argv.includes('--abreast'),
    without: arg('without', '').split(',').filter(Boolean) as CorrectionId[],
    ...(poses ? { poses: poses as PoseRule } : {}),
  };
  const listArg = arg('list', '25');
  if (listArg !== 'all' && (!Number.isSafeInteger(Number(listArg)) || Number(listArg) < 0))
    throw new Error('--list needs a nonnegative integer or all');
  const result = audit(options);
  console.log(report(result, listArg === 'all' ? Infinity : Number(listArg)));
  const json = arg('json', '');
  if (json)
    writeFileSync(
      json,
      JSON.stringify(
        {
          note: 'Model output: simulated vehicles on the reconstructed geometry. Not an observation.',
          options: { ...options, setup: undefined, each: undefined },
          summary: result.ledger.summary(),
          byMovements: result.ledger.byMovements(),
          spawnedInside: result.spawnedInside,
          vanished: result.vanished,
          halt: result.halt,
          pairs: result.ledger.list(),
        },
        null,
        1,
      ),
    );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
