// Study configuration: a JSON document (study/configs/*.json) listing groups of runs, expanded into jobs. A job is
// one output row (a replicated set, a rail scenario aggregate or a Webster calculation); a job's units are the
// individual simulation runs, which the batch runner spreads over worker threads and checkpoints one by one.
import bestPlans from '../../data/timing/best-plans.json' with { type: 'json' };
import {
  existingPlan,
  FOLLOW_UP_NAMES,
  followUpPlan,
  gridPlans,
  isGridName,
  namedPlan,
  PLANS,
  PROFILES,
  SEEDS,
} from './plans.ts';
import { isSimulationVersion, SIMULATION_VERSIONS, type SimulationVersion } from '../../src/simulation/version.ts';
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
  /** Behaviour version every run of the batch uses (default SIMULATION_VERSION); see RunOptions.simulation. */
  simulation?: SimulationVersion;
}

export type Unit =
  | { id: string; type: 'run'; options: RunOptions }
  /** A whole replicated set run in one thread: used when the set has scripted events, because on 1.0.0 the legacy
   * runSet marks events done on objects shared by its seeds (known issue KI-19) and that has to be reproduced
   * exactly. Versions that correct KI-19 run the same unit with a copy of the events for each seed. */
  | { id: string; type: 'set'; options: RunOptions };

export type Job =
  | { key: string; kind: 'set'; options: RunOptions; units: Unit[] }
  | { key: string; kind: 'rail'; scenario: string; stage: number; profile: string; plan: string; units: Unit[] }
  | { key: string; kind: 'webster'; profile: string; split: boolean; units: Unit[] };

const DEFAULT_BEST: BestPlans = bestPlans;

/**
 * Best plans from a timing-search ranking (ranking.json, study/optimizer/rank.ts): each searched hour's best plan name
 * per arrangement. A profile the ranking searched maps to itself. A profile it did not search keeps the alias of the
 * archived best plans (data/timing/best-plans.json profileMap, for example 2031AM -> 2023AM), as the legacy study did for
 * the hours its grid never searched; the hour it is aliased to must then be in the ranking, or bestName() says so.
 * Before this, every alias applied even to an hour the ranking had searched, so a ranking with its own 2031AM plan
 * ran 2031AM on the 2023AM plan.
 */
export function bestPlansFromRanking(
  byProfile: Record<string, Record<string, { name: string }>>,
  aliases: Record<string, string> = DEFAULT_BEST.profileMap,
): BestPlans {
  const searched: Record<string, Record<string, string>> = {};
  for (const [p, vs] of Object.entries(byProfile)) {
    searched[p] = {};
    for (const [v, plan] of Object.entries(vs)) searched[p][v] = plan.name;
  }
  const profileMap: Record<string, string> = {};
  for (const [p, to] of Object.entries(aliases)) profileMap[p] = Object.hasOwn(searched, p) ? p : to;
  for (const p of Object.keys(searched)) profileMap[p] = p;
  return { searched, profileMap };
}

function bestName(best: BestPlans, profile: string, variant: string): string {
  const searched = best.profileMap[profile] ?? profile;
  const name = best.searched[searched]?.[variant];
  if (!name) throw new Error(`No best ${variant} plan for ${profile}`);
  return name;
}

/** The model's stages: 1 to 4 (4 is the unified signal; the engine compares the stage with === 4). */
export const STAGES: readonly number[] = [1, 2, 3, 4];

/**
 * Throws unless `v` is a stage of the model, a whole number from 1 to 4. Anything else used to run under the requested
 * label: the string "4", or 7, ran the stage 1 to 3 controller, because the engine tests the stage with === 4.
 */
export function checkStage(v: unknown, what: string): void {
  if (typeof v !== 'number' || !STAGES.includes(v))
    throw new Error(`${what} must be a whole number from 1 to 4 (got ${JSON.stringify(v)})`);
}

/** Fields a plan object may have (types.ts Plan); any other is refused, so a misspelt option is never ignored. */
const PLAN_FLAGS = ['split', 'noSBL', 'noTW', 'noSL', 'twHold', 'nlProt', 'ntor'] as const;
const PLAN_FIELDS = new Set<string>([...PLAN_FLAGS, 'max', 'mainMin', 'note', 'name']);

/**
 * Throws unless `p` is a plan object: five maximum greens above 0 (if given), true or false flags, a minimum US 78
 * green above 0 (if given), and no other fields.
 */
export function checkPlanObject(p: unknown, what: string): void {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error(`${what} must be a plan object`);
  const o = p as Record<string, unknown>;
  const unknown = Object.keys(o).filter((k) => !PLAN_FIELDS.has(k));
  if (unknown.length)
    throw new Error(`${what} has unknown field(s) ${unknown.join(', ')}; a plan has ${[...PLAN_FIELDS].join(', ')}`);
  if (o.max !== undefined) {
    if (!Array.isArray(o.max) || o.max.length !== 5)
      throw new Error(`${what} max must be a list of five maximum greens (s)`);
    o.max.forEach((m, i) => checkNumber(m, `${what} max[${i}]`, 0));
  }
  for (const f of PLAN_FLAGS)
    if (o[f] !== undefined && typeof o[f] !== 'boolean') throw new Error(`${what} ${f} must be true or false`);
  checkNumber(o.mainMin, `${what} mainMin`, 0);
}

const PLAN_FORMS = `a plan of data/timing/study-plans.json (${Object.keys(PLANS).join(', ')}), existing, best:P, best:S, best:C, grid, a grid name such as P45/24/8/8/16, a follow-up (${FOLLOW_UP_NAMES.join(', ')}) or a plan object with a name`;

/**
 * Throws unless `ref` is a plan reference of a configuration (see PlanRef). Checked for every reference of a
 * configuration before anything runs, whatever profiles the options select; whether the hour has a best plan is
 * checked when the reference is resolved for it.
 */
export function checkPlanRef(ref: unknown, what: string): void {
  if (ref && typeof ref === 'object' && !Array.isArray(ref)) {
    const name = (ref as { name?: unknown }).name;
    if (typeof name !== 'string' || !name)
      throw new Error(`${what}: a plan object needs a name (the plan label of its rows)`);
    checkPlanObject(ref, `${what} (${name})`);
    return;
  }
  if (typeof ref === 'string') {
    if (ref === 'grid' || ref === 'existing' || Object.hasOwn(PLANS, ref) || isGridName(ref)) return;
    if (/^best:[PSC]$/.test(ref) || FOLLOW_UP_NAMES.includes(ref)) return;
  }
  throw new Error(`${what}: unknown plan ${JSON.stringify(ref)}; a plan is ${PLAN_FORMS}`);
}

/** Resolves a plan reference for a profile into the plan and the name rows carry (legacy planName). */
export function resolvePlanRef(
  ref: PlanRef,
  profile: string,
  best: BestPlans = DEFAULT_BEST,
): { plan: string | Plan; planName?: string }[] {
  checkPlanRef(ref, 'plan');
  if (typeof ref !== 'string') {
    const { name, ...plan } = ref;
    return [{ plan, planName: name }];
  }
  if (ref === 'grid') return gridPlans().map((g) => ({ plan: g.plan, planName: g.name }));
  // Own entries only: an inherited name such as 'constructor' is not a plan.
  if (Object.hasOwn(PLANS, ref)) return [{ plan: ref }];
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

const EVENT_FIELDS: Record<string, { required: string[]; optional: string[] }> = {
  train: { required: ['at'], optional: ['dir'] },
  block: { required: ['at', 'on'], optional: [] },
  fault: { required: ['at', 'on'], optional: [] },
  stall: { required: ['at'], optional: ['for'] },
};

/**
 * Checks scripted events: a known type, a start time of at least 0 s, the fields that type needs with values of the
 * right kind, and no other field (a misspelt field would otherwise be ignored, and `done` would skip the event).
 */
export function checkEvents(events: unknown, where: string): void {
  if (events === undefined) return;
  if (!Array.isArray(events)) throw new Error(`${where} events must be a list`);
  events.forEach((e: unknown, i) => {
    const w = `${where} event ${i + 1}`;
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error(`${w} must be an object`);
    const ev = e as Record<string, unknown>;
    const spec = typeof ev.type === 'string' && Object.hasOwn(EVENT_FIELDS, ev.type) ? EVENT_FIELDS[ev.type] : null;
    if (!spec)
      throw new Error(
        `${w} type must be one of ${Object.keys(EVENT_FIELDS).join(', ')} (got ${JSON.stringify(ev.type)})`,
      );
    for (const k of Object.keys(ev))
      if (k !== 'type' && !spec.required.includes(k) && !spec.optional.includes(k))
        throw new Error(`${w} (${String(ev.type)}) has an unknown field '${k}'`);
    for (const k of spec.required) if (ev[k] === undefined) throw new Error(`${w} (${String(ev.type)}) needs '${k}'`);
    checkNumber(ev.at, `${w} at`, 0, true);
    if (ev.on !== undefined && typeof ev.on !== 'boolean') throw new Error(`${w} on must be true or false`);
    if (ev.dir !== undefined && ev.dir !== 1 && ev.dir !== -1)
      throw new Error(`${w} dir must be 1 (eastbound) or -1 (westbound) (got ${JSON.stringify(ev.dir)})`);
    checkNumber(ev.for, `${w} for`, 0);
  });
}

/** Throws unless every value of `list` (when given) is a finite number of at least `min`. */
function checkNumberList(list: unknown, what: string, min: number): void {
  if (list === undefined) return;
  if (!Array.isArray(list) || !list.length) throw new Error(`${what} must be a non-empty list of numbers`);
  for (const v of list) checkNumber(v, what, min, true);
}

/**
 * Checks the scenario options of a run or a set group: the geometry overrides (bay lengths in metres, 0 meaning the
 * model's bay; a track shift in metres), the train interval, right on red, the tag, a single run's seed and the
 * events. Each is used as a number or a flag in the engine, so a wrong kind of value (a string track shift would be
 * concatenated onto the track positions) is refused before anything runs.
 */
function checkScenario(
  o: { wlBay?: unknown; elBay?: unknown; trackShift?: unknown; trainEvery?: unknown; ntor?: unknown; tag?: unknown },
  where: string,
  lists: boolean,
): void {
  if (lists) {
    checkNumberList(o.wlBay, `${where} wlBay`, 0);
    checkNumberList(o.elBay, `${where} elBay`, 0);
    checkNumberList(o.trackShift, `${where} trackShift`, -Infinity);
  } else {
    checkNumber(o.wlBay, `${where} wlBay`, 0, true);
    checkNumber(o.elBay, `${where} elBay`, 0, true);
    checkNumber(o.trackShift, `${where} trackShift`, -Infinity);
  }
  checkNumber(o.trainEvery, `${where} trainEvery`, 0);
  if (o.ntor !== undefined && typeof o.ntor !== 'boolean') throw new Error(`${where} ntor must be true or false`);
  if (o.tag !== undefined && typeof o.tag !== 'string') throw new Error(`${where} tag must be a string`);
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
/** Throws unless `v` is absent or a behaviour version the engine can run. */
export function checkSimulationVersion(v: unknown, what: string): void {
  if (v !== undefined && !isSimulationVersion(v))
    throw new Error(
      `${what} must be a simulation version of the engine (${Object.keys(SIMULATION_VERSIONS).join(', ')}), got ${JSON.stringify(v)}`,
    );
}

export function validateOverrides(o: Overrides): void {
  checkSimulationVersion(o.simulation, 'simulation');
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

/**
 * Validates the options of one run or replicated set given directly (`run --options`): the stage, the profile, the
 * plan, replications, load, duration and warm-up. A run resolves a plan given by name in the plan table only (as the
 * legacy run command did), so a name must be one of its entries; any other plan is given as a plan object.
 */
export function validateRunOptions(o: RunOptions): void {
  checkStage(o.stage, 'stage');
  if (!isProfile(o.profile)) throw new Error(`Unknown profile '${String(o.profile)}'`);
  if (typeof o.plan === 'string') {
    if (!Object.hasOwn(PLANS, o.plan))
      throw new Error(
        `Unknown plan '${o.plan}': a single run takes a plan of data/timing/study-plans.json (${Object.keys(PLANS).join(', ')}) or a plan object {"max": [...], "split": false, ...}; existing, best:*, grid names and follow-ups are resolved in configurations (run --config)`,
      );
  } else if (o.plan !== undefined) checkPlanObject(o.plan, 'plan');
  if (o.planName !== undefined && typeof o.planName !== 'string') throw new Error('planName must be a string');
  checkReplications(o.seeds, 'seeds');
  checkNumber(o.load, 'load', 0);
  checkTiming(o, 'run');
  if (o.seed !== undefined && (typeof o.seed !== 'number' || !Number.isSafeInteger(o.seed)))
    throw new Error(`seed must be a whole number (got ${JSON.stringify(o.seed)})`);
  checkScenario(o, 'run', false);
  checkEvents(o.events, 'run');
  checkSimulationVersion(o.simulation, 'simulation');
}

/** A set group's stage and plan pairs, in run order, after checking every stage and plan reference in them. */
function alternativesOf(s: SetGroup, where: string): { stage: number; plan: PlanRef }[] {
  let alternatives: { stage: number; plan: PlanRef }[];
  if (s.alternatives !== undefined) {
    if (!Array.isArray(s.alternatives) || !s.alternatives.length)
      throw new Error(`${where} alternatives must be a non-empty list of {stage, plan}`);
    alternatives = s.alternatives;
  } else {
    if (!s.stages || !s.plans) throw new Error('A set group needs alternatives, or stages and plans');
    if (!Array.isArray(s.stages) || !s.stages.length) throw new Error(`${where} stages must be a non-empty list`);
    if (!Array.isArray(s.plans) || !s.plans.length) throw new Error(`${where} plans must be a non-empty list`);
    alternatives = s.stages.flatMap((stage) => s.plans!.map((plan) => ({ stage, plan })));
  }
  for (const [i, a] of alternatives.entries()) {
    const which = s.alternatives !== undefined ? `${where} alternative ${i + 1}` : where;
    if (!a || typeof a !== 'object') throw new Error(`${which} must be {stage, plan}`);
    checkStage(a.stage, `${which} stage`);
    checkPlanRef(a.plan, `${which} plan`);
  }
  return alternatives;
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

/**
 * The overrides that act on a configuration of this type, and the names of those that do not: a rail row has no load
 * (its scenarios run at the hour's demand), and a Webster row is a calculation, with no runs to replicate, time or
 * load. `all` gives every configuration the same options, so the others are not refused; a batch records only those
 * that acted (its manifest and saved configuration then say what it ran).
 */
export function applicableOverrides(cfg: StudyConfig, o: Overrides): { applied: Overrides; ignored: string[] } {
  const inert: (keyof Overrides)[] =
    cfg.type === 'rail' ? ['loads'] : cfg.type === 'webster' ? ['seeds', 'dur', 'warm', 'loads', 'bestPlans'] : [];
  const applied: Overrides = { ...o };
  const ignored: string[] = [];
  for (const k of inert)
    if (o[k] !== undefined) {
      delete applied[k];
      ignored.push(k);
    }
  return { applied, ignored };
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
      // Stages and plans are checked whatever profiles the options select.
      if (!Array.isArray(r.stages) || !r.stages.length)
        throw new Error(`rail ${where} stages must be a non-empty list`);
      for (const stage of r.stages) {
        checkStage(stage, `rail ${where} stage`);
        const ref = r.plans?.[String(stage)];
        if (ref == null) throw new Error(`Rail group has no plan for stage ${stage}`);
        checkPlanRef(ref, `rail ${where} plan for stage ${stage}`);
        if (ref === 'grid')
          throw new Error(`rail ${where} plan for stage ${stage}: a rail row runs one plan, not grid`);
      }
      if (o.profiles && !o.profiles.includes(r.profile)) continue;
      const reps = o.seeds ?? r.reps ?? d.seeds ?? 3;
      const names = r.scenarios === 'all' ? RAIL_SCENARIOS.map((s) => s.name) : r.scenarios;
      for (const stage of r.stages) {
        const ref = r.plans[String(stage)];
        const [{ plan, planName }] = resolvePlanRef(ref, r.profile, best);
        // The legacy rail row labels the existing signal 'existing' and the unified signal by its plan's name. Another
        // plan at stages 1 to 3 is labelled by its own name, so that its rows are not taken for the existing timing.
        const named = planName || (typeof plan === 'string' ? plan : 'custom');
        const label = stage === 4 ? named : ref === 'existing' ? 'existing' : named;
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
            if (o.simulation) opt.simulation = o.simulation;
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
    checkScenario(s, where, true);
    checkEvents(s.events, where);
    const alternatives = alternativesOf(s, where);
    for (const profile of profilesOf(s.profiles, o))
      for (const load of o.loads ?? s.loads ?? [1])
        for (const wlBay of s.wlBay ?? [undefined])
          for (const elBay of s.elBay ?? [undefined])
            for (const trackShift of s.trackShift ?? [undefined])
              for (const { stage, plan: ref } of alternatives)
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
                  if (o.simulation) opt.simulation = o.simulation;
                  const key = canonical({ ...opt, events: opt.events?.length });
                  jobs.push({ key, kind: 'set', options: opt, units: setUnits(opt, hash) });
                }
  }
  return jobs;
}
