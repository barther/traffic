/**
 * Signal-compliance audit of the geographic simulation: runs the engine headless on the reconstructed site under the
 * observer of src/site/compliance.ts and reports every controlled line crossed, by class.
 *
 *   node scripts/site/compliance-audit.ts                       3.0.0 and 3.0.1, four stages, 2023 AM and PM, with trains
 *   node scripts/site/compliance-audit.ts --versions 3.0.1 --stages 4 --profiles 2023AM --seeds 71,72 --minutes 60
 *   node scripts/site/compliance-audit.ts --trains 600          a train every 600 s (0: none)
 *   node scripts/site/compliance-audit.ts --set abreast,preemptPermissive   scenario options of K
 *   node scripts/site/compliance-audit.ts --flags blocked,fault             S.flags set after the warm-up
 *   node scripts/site/compliance-audit.ts --versions 3.0.0 --add KI-41      one correction on its own (--remove too)
 *   node scripts/site/compliance-audit.ts --json out.json       the summaries, and every unauthorized record
 *   node scripts/site/compliance-audit.ts --records out.jsonl   every crossing record, one a line
 *   node scripts/site/compliance-audit.ts --lines               the engine's stop lines against the painted bars
 *
 * Everything printed is simulated: counts of what the model's vehicles did at the model's lines. Nothing here is an
 * observation of the intersection.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import type { SimConstants, VehicleTypeName } from '../../src/simulation/types.ts';
import { behaviorOf, type CorrectionId, type SimulationVersion } from '../../src/simulation/version.ts';
import {
  ENTRY_CLASSES,
  linesOn,
  observeCompliance,
  type ComplianceObserver,
  type CrossingRecord,
  type EntryClass,
  type YieldFailure,
} from '../../src/site/compliance.ts';
import { pose, type SitePaths } from '../../src/site/paths.ts';
import { loadSite, type Site } from '../geometry/site-geometry.ts';

export interface AuditCase {
  version: SimulationVersion;
  stage: number;
  /** A documented profile ('2023AM', '2023PM'), or 'light' / 'heavy' for the synthetic streams. */
  profile: string;
  seed: number;
  /** Simulated minutes observed, after the warm-up. */
  minutes: number;
  /** Seconds of warm-up, observed too (a crossing during it counts). */
  warmUp?: number;
  /** A train every this many seconds (first one half an interval in); 0 or absent: none. */
  trains?: number;
  /** Options of K set before the run (scenarios and plan options). */
  set?: Partial<SimConstants>;
  /** S.flags set once the warm-up is over. */
  flags?: { blocked?: boolean; fault?: boolean };
  /** Called once after the warm-up, to stage an incident (a stalled vehicle, a test vehicle). */
  incident?: (sim: Simulation) => void;
  /** Load multiplier (S.load). */
  load?: number;
  /** Corrections added to the version's, and taken out of them: one switch measured on its own. */
  add?: CorrectionId[];
  remove?: CorrectionId[];
}

export interface AuditSummary {
  case: Omit<AuditCase, 'incident'>;
  seconds: number;
  halt: string | null;
  crossings: number;
  byClass: Record<EntryClass, number>;
  /** Unauthorized crossings by `line: reason`. */
  unauthorized: Record<string, number>;
  unauthorizedRecords: CrossingRecord[];
  /** Crossings of each class by movement. */
  byMovement: Record<string, Partial<Record<EntryClass, number>>>;
  /** Vehicles past a paired repeater location while it showed red or yellow, by movement. */
  repeaterUnderRed: Record<string, number>;
  /** Every passage of a paired repeater location, by `line movement`. */
  repeaterPassages: Record<string, number>;
  repeaterTraverses: number;
  /** Signal lines crossed while a train was called, by `movement line class`. */
  duringPreemption: Record<string, number>;
  /** Bars at the railroad crossed while a train was called, by `movement line class`. */
  railDuringPreemption: Record<string, number>;
  inconsistencies: Record<string, number>;
  yieldFailures: YieldFailure[];
  hardStops: Record<string, number>;
  /** Where vehicles stood first in line: `path line+offset` and how many did. */
  leadStops: Record<string, number>;
  /** Stage 4: vehicles that stood in the clear zone, and the seconds they stood, by cause. */
  zone: { vehicles: number; seconds: number; byCause: Record<string, { vehicles: number; seconds: number }> };
  /** The same vehicles by type. */
  zoneByType: Partial<Record<VehicleTypeName, number>>;
  repeaterStops: { vehicles: number; seconds: number; byCause: Record<string, { vehicles: number; seconds: number }> };
  counters: Record<string, number>;
  /** Mean delay by approach, s per vehicle, and the vehicles it is the mean of (the engine's S.perf.delay). */
  delay: Record<string, { n: number; mean: number }>;
  /** Vehicles that entered the model, by type. */
  served: Partial<Record<VehicleTypeName, number>>;
}

let site: Site | null = null;
/** The site's paths, built once. */
export function auditPaths(): SitePaths {
  site ??= loadSite();
  return site.paths;
}

/** A simulation set up for a case, not yet run. */
export function setUp(c: AuditCase): Simulation {
  const sim = createSim({ version: c.version });
  if (c.add?.length || c.remove?.length) {
    const B = behaviorOf(c.version);
    const set = new Set<CorrectionId>(B.corrections);
    for (const id of c.add ?? []) set.add(id);
    for (const id of c.remove ?? []) set.delete(id);
    sim.context.B = { ...B, corrections: [...set], has: (id) => set.has(id) };
    sim.reset();
  }
  sim.S.seed = c.seed;
  sim.setStage(c.stage);
  if (c.profile === 'light' || c.profile === 'heavy') sim.S.flags.traffic = c.profile === 'light' ? 1 : 2;
  else {
    sim.S.flags.traffic = 3;
    sim.S.profile = c.profile;
  }
  if (c.load) sim.S.load = c.load;
  Object.assign(sim.K, c.set ?? {});
  return sim;
}

/** Runs one case under the observer. `paths` turns the footprint check on (auditPaths()). */
export function audit(c: AuditCase, paths?: SitePaths): { summary: AuditSummary; observer: ComplianceObserver } {
  const sim = setUp(c);
  const o = observeCompliance(sim, paths);
  const S = sim.S;
  const warm = c.warmUp ?? 120;
  const total = warm + c.minutes * 60;
  const seen = new Set<number>();
  const served: Partial<Record<VehicleTypeName, number>> = {};
  let nextTrain = c.trains ? warm + c.trains / 2 : Infinity;
  let staged = false;
  const steps = Math.round(total / sim.K.dt);
  for (let i = 0; i < steps && !S.halt; i++) {
    if (!staged && S.t >= warm) {
      staged = true;
      if (c.flags?.blocked) S.flags.blocked = true;
      if (c.flags?.fault) S.flags.fault = true;
      c.incident?.(sim);
    }
    if (S.t >= nextTrain && !S.pre) {
      sim.addTrain();
      nextTrain += c.trains!;
    }
    o.step();
    for (const v of S.veh)
      if (!seen.has(v.id)) {
        seen.add(v.id);
        served[v.type] = (served[v.type] ?? 0) + 1;
      }
  }
  const { incident: _incident, ...plain } = c;
  void _incident;
  return { summary: summarize(plain, sim, o, served), observer: o };
}

function tally(into: Record<string, { vehicles: number; seconds: number }>, key: string, seconds: number): void {
  const e = (into[key] ??= { vehicles: 0, seconds: 0 });
  e.vehicles++;
  e.seconds += seconds;
}

function summarize(
  c: Omit<AuditCase, 'incident'>,
  sim: Simulation,
  o: ComplianceObserver,
  served: Partial<Record<VehicleTypeName, number>>,
): AuditSummary {
  const unauthorized: Record<string, number> = {};
  const byMovement: AuditSummary['byMovement'] = {};
  const repeaterUnderRed: Record<string, number> = {};
  const repeaterPassages: Record<string, number> = {};
  const duringPreemption: Record<string, number> = {};
  const railDuringPreemption: Record<string, number> = {};
  let repeaterTraverses = 0;
  const bad: CrossingRecord[] = [];
  for (const r of o.records) {
    const m = (byMovement[r.movement] ??= {});
    m[r.cls] = (m[r.cls] ?? 0) + 1;
    if (r.cls === 'unauthorized') {
      const k = `${r.line}: ${r.reason}`;
      unauthorized[k] = (unauthorized[k] ?? 0) + 1;
      bad.push(r);
    }
    if (r.preempt && (r.control === 'signal' || r.control === 'rail')) {
      const into = r.control === 'signal' ? duringPreemption : railDuringPreemption;
      const k = `${r.movement} ${r.line} ${r.cls}`;
      into[k] = (into[k] ?? 0) + 1;
    }
    if (r.cls === 'repeater-traverse') {
      repeaterTraverses++;
      const k = `${r.line} ${r.movement}`;
      repeaterPassages[k] = (repeaterPassages[k] ?? 0) + 1;
      if (r.displayed !== 'G') repeaterUnderRed[k] = (repeaterUnderRed[k] ?? 0) + 1;
    }
  }
  const zone: AuditSummary['zone'] = { vehicles: 0, seconds: 0, byCause: {} };
  const zoneByType: AuditSummary['zoneByType'] = {};
  for (const z of o.zoneStanding()) {
    // The engine's own threshold for a vehicle standing in the zone: one second.
    if (z.seconds < 1) continue;
    zone.vehicles++;
    zoneByType[z.type] = (zoneByType[z.type] ?? 0) + 1;
    zone.seconds += z.seconds;
    for (const [cause, s] of Object.entries(z.byCause)) tally(zone.byCause, cause, s);
  }
  const repeaterStops: AuditSummary['repeaterStops'] = { vehicles: 0, seconds: 0, byCause: {} };
  for (const r of o.repeaterStops()) {
    if (r.seconds < 1) continue;
    repeaterStops.vehicles++;
    repeaterStops.seconds += r.seconds;
    tally(repeaterStops.byCause, `${r.line}: ${r.cause}`, r.seconds);
  }
  const C = sim.S.counters as unknown as Record<string, number>;
  return {
    case: c,
    seconds: sim.S.t,
    halt: sim.S.halt,
    crossings: o.records.length,
    byClass: o.counts(),
    unauthorized,
    unauthorizedRecords: bad,
    byMovement,
    repeaterUnderRed,
    repeaterPassages,
    repeaterTraverses,
    duringPreemption,
    railDuringPreemption,
    inconsistencies: Object.fromEntries(o.inconsistencies().map((i) => [i.what, Math.round(i.seconds * 100) / 100])),
    yieldFailures: o.yieldFailures,
    hardStops: o.hardStops,
    leadStops: Object.fromEntries(
      o
        .leadStops()
        .map((l) => [
          `${l.path} ${l.at.toFixed(1)} (${l.line}${l.past >= 0 ? '+' : ''}${l.past.toFixed(2)})`,
          l.vehicles,
        ]),
    ),
    zone,
    zoneByType,
    repeaterStops,
    counters: {
      stood: C.stood,
      zoneSec: Math.round(C.zoneSec * 100) / 100,
      boxStood: C.boxStood,
      blockages: C.blockages,
      held: C.held,
      hard: C.hard,
      protBad: C.protBad,
      trackMargin: C.trackMargin ?? 0,
      unserved: sim.S.pend.length,
    },
    delay: Object.fromEntries(
      Object.entries(sim.S.perf.delay).map(([k, d]) => [
        k,
        { n: d.n, mean: d.n ? Math.round((d.s / d.n) * 10) / 10 : 0 },
      ]),
    ),
    served,
  };
}

/** Sums summaries (the same version, stage and profile over several seeds). */
export function total(list: AuditSummary[]): {
  crossings: number;
  byClass: Record<EntryClass, number>;
  unauthorized: Record<string, number>;
  inconsistencies: Record<string, number>;
  yieldFailures: number;
  hardStops: number;
  zone: AuditSummary['zone'];
  repeaterStops: AuditSummary['repeaterStops'];
  repeaterUnderRed: Record<string, number>;
  repeaterTraverses: number;
  halts: number;
} {
  const byClass = Object.fromEntries(ENTRY_CLASSES.map((k) => [k, 0])) as Record<EntryClass, number>;
  const add = (into: Record<string, number>, from: Record<string, number>): void => {
    for (const [k, n] of Object.entries(from)) into[k] = Math.round(((into[k] ?? 0) + n) * 100) / 100;
  };
  const addCause = (into: AuditSummary['zone'], from: AuditSummary['zone']): void => {
    into.vehicles += from.vehicles;
    into.seconds += from.seconds;
    for (const [k, e] of Object.entries(from.byCause)) {
      const t = (into.byCause[k] ??= { vehicles: 0, seconds: 0 });
      t.vehicles += e.vehicles;
      t.seconds += e.seconds;
    }
  };
  const out = {
    crossings: 0,
    byClass,
    unauthorized: {} as Record<string, number>,
    inconsistencies: {} as Record<string, number>,
    yieldFailures: 0,
    hardStops: 0,
    zone: { vehicles: 0, seconds: 0, byCause: {} } as AuditSummary['zone'],
    repeaterStops: { vehicles: 0, seconds: 0, byCause: {} } as AuditSummary['repeaterStops'],
    repeaterUnderRed: {} as Record<string, number>,
    repeaterTraverses: 0,
    halts: 0,
  };
  for (const s of list) {
    out.crossings += s.crossings;
    for (const k of ENTRY_CLASSES) byClass[k] += s.byClass[k];
    add(out.unauthorized, s.unauthorized);
    add(out.inconsistencies, s.inconsistencies);
    add(out.repeaterUnderRed, s.repeaterUnderRed);
    out.repeaterTraverses += s.repeaterTraverses;
    out.yieldFailures += s.yieldFailures.length;
    out.hardStops += Object.values(s.hardStops).reduce((a, b) => a + b, 0);
    addCause(out.zone, s.zone);
    addCause(out.repeaterStops, s.repeaterStops);
    if (s.halt) out.halts++;
  }
  return out;
}

export interface LineCheck {
  path: string;
  line: string;
  at: number;
  /** The lane whose stop station the line is, when it is one, and the bar painted there (0: none painted). */
  lane: string | null;
  barWidth: number | null;
  /** Distance from the point of the path at the line to the near edge of that lane's stop bar, metres. */
  offBar: number | null;
  note: string;
}

/** Every line the engine stops vehicles at, against the stop station of the lane model it was derived from. */
export function lineChecks(version: SimulationVersion = '3.0.1'): LineCheck[] {
  site ??= loadSite();
  const out: LineCheck[] = [];
  const seenLines = new Set<string>();
  for (const stage of [1, 4]) {
    const sim = createSim({ version });
    sim.setStage(stage);
    for (const path of Object.keys(site.paths)) {
      for (const line of linesOn(sim.context, path)) {
        const id = `${path}.${line.key}`;
        if (seenLines.has(id)) continue;
        seenLines.add(id);
        const p = pose(site.paths[path], line.at);
        // The nearest stop station of the path, as the lane model has it.
        let best: { lane: string; at: number } | null = null;
        for (const s of site.paths[path].stops)
          if (!best || Math.abs(s.at - line.at) < Math.abs(best.at - line.at)) best = s;
        const bar = best ? site.roadway.stopBars.find((b) => b.lane === best!.lane) : undefined;
        let off: number | null = null;
        if (bar) {
          const [a, b] = [bar.ring[0], bar.ring[1]];
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          off = Math.abs((p.x - a[0]) * dy - (p.y - a[1]) * dx) / Math.hypot(dx, dy);
        }
        const spec = best ? site.roadway.lanes.find((l) => l.spec.id === best!.lane)?.spec : undefined;
        out.push({
          path,
          line: line.key,
          at: line.at,
          lane: best && Math.abs(best.at - line.at) < 1 ? best.lane : null,
          barWidth: spec?.stopBarWidth ?? null,
          offBar: best && Math.abs(best.at - line.at) < 1 ? off : null,
          note:
            best && Math.abs(best.at - line.at) < 1
              ? (spec?.stopBarWidth ?? 0.6) === 0
                ? 'no bar painted: the line is taken level with the lane beside it'
                : ''
              : 'no stop station of the lane model here',
        });
      }
    }
  }
  return out;
}

// ---- command line ---------------------------------------------------------------------------------------------

function args(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = 'true';
    else {
      out[a.slice(2)] = next;
      i++;
    }
  }
  return out;
}

function main(): void {
  const a = args(process.argv.slice(2));
  if (a.lines) {
    for (const l of lineChecks())
      console.log(
        `${l.path.padEnd(4)} ${l.line.padEnd(14)} ${l.at.toFixed(2).padStart(7)}  ${(l.lane ?? '-').padEnd(18)} bar ${String(l.barWidth ?? '-').padStart(4)}  off ${l.offBar == null ? '   -' : l.offBar.toFixed(2)}  ${l.note}`,
      );
    return;
  }
  const versions = (a.versions ?? '3.0.0,3.0.1').split(',') as SimulationVersion[];
  const stages = (a.stages ?? '1,2,3,4').split(',').map(Number);
  const profiles = (a.profiles ?? '2023AM,2023PM').split(',');
  const seeds = (a.seeds ?? '20261212,71,72').split(',').map(Number);
  const minutes = Number(a.minutes ?? 30);
  const trains = Number(a.trains ?? 600);
  const set: Record<string, boolean> = {};
  for (const k of (a.set ?? '').split(',').filter(Boolean)) set[k] = true;
  const flags: Record<string, boolean> = {};
  for (const k of (a.flags ?? '').split(',').filter(Boolean)) flags[k] = true;
  const add = (a.add ?? '').split(',').filter(Boolean) as CorrectionId[];
  const remove = (a.remove ?? '').split(',').filter(Boolean) as CorrectionId[];
  const paths = a.nofootprints ? undefined : auditPaths();
  const all: AuditSummary[] = [];
  const recordsOut: string[] = [];
  for (const version of versions)
    for (const stage of stages)
      for (const profile of profiles) {
        const group: AuditSummary[] = [];
        for (const seed of seeds) {
          const { summary, observer } = audit(
            { version, stage, profile, seed, minutes, trains, set: set as Partial<SimConstants>, flags, add, remove },
            paths,
          );
          group.push(summary);
          all.push(summary);
          if (a.records)
            for (const r of observer.records) recordsOut.push(JSON.stringify({ version, profile, seed, ...r }));
        }
        const t = total(group);
        console.log(
          `\n== ${version} stage ${stage} ${profile}, seeds ${seeds.join(' ')}, ${minutes} min each, trains every ${trains} s`,
        );
        console.log(
          `   crossings ${t.crossings}: ` +
            ENTRY_CLASSES.filter((k) => t.byClass[k])
              .map((k) => `${k} ${t.byClass[k]}`)
              .join(', '),
        );
        for (const [k, n] of Object.entries(t.unauthorized)) console.log(`   UNAUTHORIZED ${n} x ${k}`);
        for (const [k, n] of Object.entries(t.inconsistencies)) console.log(`   face/permission: ${k}: ${n} s`);
        if (t.repeaterTraverses)
          console.log(
            `   repeater locations passed ${t.repeaterTraverses}; while not green: ` +
              (Object.entries(t.repeaterUnderRed)
                .map(([k, n]) => `${k} ${n}`)
                .join(', ') || 'none'),
          );
        if (t.yieldFailures) {
          const by: Record<string, number> = {};
          for (const s of group)
            for (const f of s.yieldFailures) {
              const k = `${f.kind} ${f.a.movement} [${f.a.entry}] into ${f.b.movement} [${f.b.entry}]`;
              by[k] = (by[k] ?? 0) + 1;
            }
          console.log(`   footprint overlaps of conflicting movements: ${t.yieldFailures}`);
          for (const [k, n] of Object.entries(by).sort((x, y) => y[1] - x[1])) console.log(`      ${n} x ${k}`);
        }
        if (t.hardStops) console.log(`   brought to rest in one step at a line: ${t.hardStops}`);
        if (stage === 4) {
          console.log(`   stood in the clear zone: ${t.zone.vehicles} vehicles, ${t.zone.seconds.toFixed(0)} s`);
          for (const [k, e] of Object.entries(t.zone.byCause).sort((x, y) => y[1].seconds - x[1].seconds))
            console.log(`      ${e.vehicles} vehicles, ${e.seconds.toFixed(0)} s: ${k}`);
          console.log(
            `   stops at a paired repeater location: ${t.repeaterStops.vehicles} vehicles, ${t.repeaterStops.seconds.toFixed(0)} s`,
          );
          for (const [k, e] of Object.entries(t.repeaterStops.byCause))
            console.log(`      ${e.vehicles} vehicles, ${e.seconds.toFixed(0)} s: ${k}`);
        }
        if (t.halts)
          console.log(
            `   HALTED runs: ${t.halts} (${group
              .map((s) => s.halt)
              .filter(Boolean)
              .join(' | ')})`,
          );
      }
  if (a.json) writeFileSync(a.json, JSON.stringify(all, null, 1));
  if (a.records) writeFileSync(a.records, recordsOut.join('\n') + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
