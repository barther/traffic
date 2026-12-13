// Study configuration: a JSON document (study/configs/*.json) listing groups of runs, expanded into jobs. A job is
// one output row (a replicated set, a rail scenario aggregate or a Webster calculation); a job's units are the
// individual simulation runs, which the batch runner spreads over worker threads and checkpoints one by one.
import bestPlans from '../../data/timing/best-plans.json' with { type: 'json' };
import { existingPlan, followUpPlan, gridPlans, namedPlan, PLANS, PROFILES, SEEDS } from './plans.ts';
import { RAIL_SCENARIOS, scenarioEvents } from './scenarios.ts';
import type { Plan, RunOptions, StudyEvent } from './types.ts';

/** A plan reference in a config: a PLANS key, 'existing', 'best:P' | 'best:S' | 'best:C', a grid name such as
 * 'P45/24/8/8/16', 'grid' (every plan of the timing-search grid), a follow-up variant 'X-…' (on the hour's best P
 * maxima), or an explicit plan object with a name. */
export type PlanRef = string | (Plan & { name: string });

export interface SetGroup {
  profiles: string[] | 'all';
  /** Stages crossed with plans ... */
  stages?: number[];
  plans?: PlanRef[];
  /** ... or an explicit list of stage and plan pairs, run in this order. */
  alternatives?: { stage: number; plan: PlanRef }[];
  loads?: number[];
  seeds?: number;
  dur?: number;
  warm?: number;
  tag?: string;
  wlBay?: number[];
  elBay?: number[];
  trackShift?: number[];
  ntor?: boolean;
  trainEvery?: number;
  events?: StudyEvent[];
}

export interface RailGroup {
  profile: string;
  stages: number[];
  /** Plan for each stage, keyed by stage number. */
  plans: Record<string, PlanRef>;
  scenarios: string[] | 'all';
  reps?: number;
  dur?: number;
  warm?: number;
}

export interface StudyConfig {
  name: string;
  description?: string;
  type: 'sets' | 'rail' | 'webster';
  defaults?: { seeds?: number; dur?: number; warm?: number };
  groups?: (SetGroup | RailGroup)[];
  /** Where the hour's best plans come from (default data/timing/best-plans.json). */
  bestPlans?: BestPlans;
}

export interface BestPlans {
  searched: Record<string, Record<string, string>>;
  profileMap: Record<string, string>;
}

/** Command-line overrides applied on top of a config. */
export interface Overrides {
  seeds?: number;
  dur?: number;
  warm?: number;
  profiles?: string[];
  loads?: number[];
  bestPlans?: BestPlans;
}

export type Unit =
  | { id: string; type: 'run'; options: RunOptions }
  /** A whole replicated set run in one thread: used when the set has scripted events, because the legacy runSet
   * marks events done on objects shared by its seeds (known issue KI-19) and that has to be reproduced exactly. */
  | { id: string; type: 'set'; options: RunOptions };

export type Job =
  | { key: string; kind: 'set'; options: RunOptions; units: Unit[] }
  | { key: string; kind: 'rail'; scenario: string; stage: number; profile: string; plan: string; units: Unit[] }
  | { key: string; kind: 'webster'; profile: string; split: boolean; units: Unit[] };

const DEFAULT_BEST: BestPlans = bestPlans;

function bestName(best: BestPlans, profile: string, variant: string): string {
  const searched = best.profileMap[profile] ?? profile;
  const name = best.searched[searched]?.[variant];
  if (!name) throw new Error(`No best ${variant} plan for ${profile}`);
  return name;
}

/** Resolves a plan reference for a profile into the plan and the name rows carry (legacy planName). */
export function resolvePlanRef(
  ref: PlanRef,
  profile: string,
  best: BestPlans = DEFAULT_BEST,
): { plan: string | Plan; planName?: string }[] {
  if (typeof ref !== 'string') {
    const { name, ...plan } = ref;
    return [{ plan, planName: name }];
  }
  if (ref === 'grid') return gridPlans().map((g) => ({ plan: g.plan, planName: g.name }));
  if (PLANS[ref]) return [{ plan: ref }];
  if (ref === 'existing') return [{ plan: existingPlan(profile), planName: 'webster' }];
  if (ref.startsWith('best:')) {
    const name = bestName(best, profile, ref.slice(5));
    return [{ plan: namedPlan(name), planName: name }];
  }
  if (ref.startsWith('X-')) {
    return [{ plan: followUpPlan(ref, namedPlan(bestName(best, profile, 'P')).max!), planName: ref }];
  }
  return [{ plan: namedPlan(ref), planName: ref }];
}

const isProfile = (x: string): boolean => PROFILES.includes(x as (typeof PROFILES)[number]) || x === 'heavy';

function profilesOf(p: string[] | 'all', o: Overrides): string[] {
  const list = p === 'all' ? [...PROFILES] : p;
  for (const x of list) if (!isProfile(x)) throw new Error(`Unknown profile '${x}'`);
  return o.profiles ? list.filter((x) => o.profiles!.includes(x)) : list;
}

/** Throws unless `v` is a whole number of replications the study has seeds for (1 to SEEDS.length). */
export function checkReplications(v: unknown, what: string): void {
  if (v === undefined) return;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > SEEDS.length)
    throw new Error(`${what} must be a whole number from 1 to ${SEEDS.length} (the study has ${SEEDS.length} seeds)`);
}

/** Throws unless `v` (when given) is a finite number above `min`, or at least `min` with `orEqual`. */
export function checkNumber(v: unknown, what: string, min: number, orEqual = false): void {
  if (v === undefined) return;
  if (typeof v !== 'number' || !Number.isFinite(v) || (orEqual ? v < min : v <= min))
    throw new Error(`${what} must be a finite number ${orEqual ? 'of at least' : 'above'} ${min} (got ${String(v)})`);
}

/** Throws unless `v` (when given) is a whole number of at least `min`. */
export function checkInteger(v: unknown, what: string, min: number): void {
  if (v === undefined) return;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min)
    throw new Error(`${what} must be a whole number of at least ${min} (got ${String(v)})`);
}

/** Checks the run length options shared by configs, groups, overrides and single runs. */
function checkTiming(x: { dur?: unknown; warm?: unknown }, where: string): void {
  checkNumber(x.dur, `${where} dur`, 0);
  checkNumber(x.warm, `${where} warm`, 0, true);
}

function checkLoads(loads: unknown, where: string): void {
  if (loads === undefined) return;
  if (!Array.isArray(loads) || !loads.length) throw new Error(`${where} loads must be a non-empty list`);
  for (const l of loads) checkNumber(l, `${where} load`, 0);
}

/**
 * Validates command-line (or API) overrides: replications 1 to SEEDS.length, known profiles, loads above 0, a
 * duration above 0 and a warm-up of at least 0. Bad values are refused rather than silently turned into other runs.
 */
export function validateOverrides(o: Overrides): void {
  checkReplications(o.seeds, 'seeds');
  checkTiming(o, 'override');
  if (o.profiles !== undefined) {
    if (!o.profiles.length) throw new Error('profiles must name at least one design hour');
    const unknown = o.profiles.filter((p) => !isProfile(p));
    if (unknown.length)
      throw new Error(`Unknown profile(s) ${unknown.join(', ')}. Known: ${[...PROFILES, 'heavy'].join(', ')}`);
  }
  checkLoads(o.loads, 'override');
}

/** Validates the options of one run or replicated set given directly (`run --options`). */
export function validateRunOptions(o: RunOptions): void {
  if (!isProfile(o.profile)) throw new Error(`Unknown profile '${String(o.profile)}'`);
  checkReplications(o.seeds, 'seeds');
  checkNumber(o.load, 'load', 0);
  checkTiming(o, 'run');
}

function alternativesOf(s: SetGroup): { stage: number; plan: PlanRef }[] {
  if (s.alternatives) return s.alternatives;
  if (!s.stages || !s.plans) throw new Error('A set group needs alternatives, or stages and plans');
  return s.stages.flatMap((stage) => s.plans!.map((plan) => ({ stage, plan })));
}

/** Stable JSON (sorted keys) for hashing. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object')
    return (
      '{' +
      Object.keys(v)
        .sort()
        .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
        .map((k) => JSON.stringify(k) + ':' + canonical((v as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(v);
}

export type Hasher = (s: string) => string;

function setUnits(o: RunOptions, hash: Hasher): Unit[] {
  if (o.events && o.events.length) return [{ id: hash(canonical({ type: 'set', o })), type: 'set', options: o }];
  const n = o.seeds || 5;
  const units: Unit[] = [];
  for (let i = 0; i < n; i++) {
    const r: RunOptions = Object.assign({}, o, { seed: SEEDS[i] });
    delete r.seeds;
    units.push({ id: hash(canonical({ type: 'run', r })), type: 'run', options: r });
  }
  return units;
}

/** A configuration that, with the given overrides, would run nothing. */
export class EmptyBatchError extends Error {
  override name = 'EmptyBatchError';
}

/**
 * Expands a config into jobs, in output order, after validating it and the overrides (replications, profiles, loads,
 * durations and warm-ups). Throws EmptyBatchError when nothing would run.
 */
export function expandConfig(cfg: StudyConfig, hash: Hasher, o: Overrides = {}): Job[] {
  const jobs = expandJobs(cfg, hash, o);
  // A batch that would run nothing (a profile filter that matches no group, an empty group list) is a mistake, not a
  // complete result. Webster batches are calculations and have rows but no runs.
  const where = `Configuration '${cfg.name}'`;
  if (!jobs.length) throw new EmptyBatchError(`${where} expands to no rows with these options`);
  if (cfg.type !== 'webster' && !jobs.some((j) => j.units.length))
    throw new EmptyBatchError(`${where} expands to no runs`);
  return jobs;
}

function expandJobs(cfg: StudyConfig, hash: Hasher, o: Overrides): Job[] {
  validateOverrides(o);
  if (!['sets', 'rail', 'webster'].includes(cfg.type)) throw new Error(`Unknown configuration type '${cfg.type}'`);
  const best = o.bestPlans || cfg.bestPlans || DEFAULT_BEST;
  const d = cfg.defaults || {};
  checkReplications(d.seeds, 'defaults.seeds');
  checkTiming(d, 'defaults');
  const jobs: Job[] = [];
  if (cfg.type === 'webster') {
    for (const profile of profilesOf('all', o))
      for (const split of [false, true])
        jobs.push({ key: `webster|${profile}|${split}`, kind: 'webster', profile, split, units: [] });
    return jobs;
  }
  for (const [gi, g] of (cfg.groups || []).entries()) {
    const where = `group ${gi + 1}`;
    checkTiming(g, where);
    if (cfg.type === 'rail') {
      const r = g as RailGroup;
      if (!isProfile(r.profile)) throw new Error(`Unknown profile '${r.profile}' in rail ${where}`);
      checkReplications(r.reps, `rail ${where} reps`);
      if (o.profiles && !o.profiles.includes(r.profile)) continue;
      const reps = o.seeds ?? r.reps ?? d.seeds ?? 3;
      const names = r.scenarios === 'all' ? RAIL_SCENARIOS.map((s) => s.name) : r.scenarios;
      for (const stage of r.stages) {
        const ref = r.plans[String(stage)];
        if (ref == null) throw new Error(`Rail group has no plan for stage ${stage}`);
        const [{ plan, planName }] = resolvePlanRef(ref, r.profile, best);
        // The legacy rail row labels the existing signal 'existing' and the unified signal by its plan's name.
        const label = stage === 4 ? planName || (typeof plan === 'string' ? plan : 'custom') : 'existing';
        for (const scenario of names) {
          const units: Unit[] = [];
          for (let i = 0; i < reps; i++) {
            const opt: RunOptions = {
              stage,
              profile: r.profile,
              plan,
              seed: SEEDS[i],
              events: scenarioEvents(scenario),
            };
            const dur = o.dur ?? r.dur ?? d.dur;
            const warm = o.warm ?? r.warm ?? d.warm;
            if (dur != null) opt.dur = dur;
            if (warm != null) opt.warm = warm;
            units.push({ id: hash(canonical({ type: 'run', opt })), type: 'run', options: opt });
          }
          jobs.push({
            key: `rail|${scenario}|${stage}|${r.profile}|${label}`,
            kind: 'rail',
            scenario,
            stage,
            profile: r.profile,
            plan: label,
            units,
          });
        }
      }
      continue;
    }
    const s = g as SetGroup;
    checkReplications(s.seeds, `${where} seeds`);
    checkLoads(s.loads, where);
    for (const profile of profilesOf(s.profiles, o))
      for (const load of o.loads ?? s.loads ?? [1])
        for (const wlBay of s.wlBay ?? [undefined])
          for (const elBay of s.elBay ?? [undefined])
            for (const trackShift of s.trackShift ?? [undefined])
              for (const { stage, plan: ref } of alternativesOf(s))
                for (const { plan, planName } of resolvePlanRef(ref, profile, best)) {
                  const opt: RunOptions = {
                    stage,
                    profile,
                    load,
                    plan,
                    seeds: o.seeds ?? s.seeds ?? d.seeds ?? 5,
                    dur: o.dur ?? s.dur ?? d.dur ?? 3600,
                  };
                  if (planName) opt.planName = planName;
                  const warm = o.warm ?? s.warm ?? d.warm;
                  if (warm != null) opt.warm = warm;
                  if (s.tag) opt.tag = s.tag;
                  if (wlBay != null) opt.wlBay = wlBay;
                  if (elBay != null) opt.elBay = elBay;
                  if (trackShift != null) opt.trackShift = trackShift;
                  if (s.ntor === false) opt.ntor = false;
                  if (s.trainEvery) opt.trainEvery = s.trainEvery;
                  if (s.events) opt.events = s.events.map((e) => Object.assign({}, e));
                  const key = canonical({ ...opt, events: opt.events?.length });
                  jobs.push({ key, kind: 'set', options: opt, units: setUnits(opt, hash) });
                }
  }
  return jobs;
}
