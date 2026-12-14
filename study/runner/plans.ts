// Timing plans, seeds and plan names of the study (legacy PLANS, SEEDS, gridPlans; the existing signal's Webster maxima).
import studyPlans from '../../data/timing/study-plans.json' with { type: 'json' };
import type { Plan } from './types.ts';

export const PLANS: Readonly<Record<string, Plan>> = studyPlans.plans;
/** Replication seeds. A set of n replications uses the first n, so every alternative sees the same arrivals. */
export const SEEDS: readonly number[] = studyPlans.seeds;

/** Documented design-hour profiles. */
export const PROFILES = [
  '2023AM',
  '2023PM',
  '2031AM',
  '2031PM',
  '2033AM',
  '2033PM',
  '2051AM',
  '2051PM',
  '2053AM',
  '2053PM',
] as const;

const late = (p: string): boolean => p.startsWith('2051') || p.startsWith('2053');

/** The existing signal's maximum greens used for a profile in the December 2026 runs (Webster's method). */
export function existingPlan(profile: string): Plan {
  const src = late(profile) ? studyPlans.existingSignal.late : studyPlans.existingSignal.early;
  return { max: [...src.max], split: src.split };
}

/** Whether `name` has the form of a grid plan name: P, S or C followed by five maximum greens, e.g. 'P45/24/8/8/16'. */
export const isGridName = (name: string): boolean => /^[PSC]\d+(\/\d+){4}$/.test(name);

/**
 * Parses a grid plan name: P (southbound lefts prohibited), S (split), C (as proposed), followed by the five maximum
 * greens, e.g. 'P45/24/8/8/16'.
 */
export function namedPlan(name: string): Plan {
  const k = name[0];
  if (!isGridName(name)) throw new Error(`Not a grid plan name: '${name}'`);
  const max = name.slice(1).split('/').map(Number);
  return { max, split: k === 'S', noSBL: k === 'P' };
}

const FOLLOW_UP = studyPlans.followUp as Record<string, Plan | string>;

/** Names of the follow-up variants (X-*); the table's other entries (its description) are not plans. */
export const FOLLOW_UP_NAMES: readonly string[] = Object.keys(FOLLOW_UP).filter(
  (k) => typeof FOLLOW_UP[k] === 'object',
);

/** Follow-up variants (X-*) on the hour's maxima. */
export function followUpPlan(name: string, max: number[]): Plan {
  // Own entries only: an inherited name such as 'constructor' is not a plan.
  if (!FOLLOW_UP_NAMES.includes(name)) throw new Error(`Unknown follow-up plan '${name}'`);
  return Object.assign({ max: [...max], split: false }, FOLLOW_UP[name] as Plan);
}

export interface GridPlan {
  name: string;
  plan: Plan;
}

/** The candidate grid of the December 2026 timing search, in the legacy order. */
export function gridPlans(): GridPlan[] {
  const G: GridPlan[] = [];
  const g = studyPlans.grid;
  for (const m of g.P.main)
    for (const s of g.P.sw)
      for (const l of g.P.lefts) {
        const max = [m, s, g.P.arrow, g.P.temple, l];
        G.push({ name: 'P' + max.join('/'), plan: { max, split: false, noSBL: true } });
      }
  for (const m of g.S.main)
    for (const s of g.S.sb)
      for (const n of g.S.nb)
        for (const l of g.S.lefts) {
          const max = [m, s, n, g.S.temple, l];
          G.push({ name: 'S' + max.join('/'), plan: { max, split: true, noSBL: false } });
        }
  for (const m of g.C.main)
    for (const s of g.C.sw)
      for (const l of g.C.lefts) {
        const max = [m, s, g.C.arrow, g.C.temple, l];
        G.push({ name: 'C' + max.join('/'), plan: { max, split: false, noSBL: false } });
      }
  return G;
}

/** Resolves a plan given by name (PLANS key, grid name, 'existing') or object. */
export function resolvePlan(plan: string | Plan | undefined, profile: string): Plan {
  if (plan == null) return PLANS.placeholder;
  if (typeof plan !== 'string') return plan;
  if (Object.hasOwn(PLANS, plan)) return PLANS[plan];
  if (plan === 'existing' || plan === 'webster') return existingPlan(profile);
  return namedPlan(plan);
}
