// Ranking of timing-search results (the December 2026 study's selection of each hour's best plan).
// Safety first: a plan is clean when no vehicle stood in the zone, on the tracks or in the US 78 intersection and no
// arrow was shown with a conflicting vehicle inside, no run halted, no green toward a coming train and no false
// clearance (violations() = 0). Clean plans rank ahead of the rest; within each group the lowest cost wins, where
// cost is seconds of delay per arriving vehicle and a vehicle still unserved at the end counts as having waited half
// the run.
// This is a grid search over listed values, not a global optimum; minimum greens, gaps and clearances are not varied.
import { namedPlan } from '../runner/plans.ts';
import type { Plan, SetResult } from '../runner/types.ts';

export interface Candidate {
  plan: string;
  cost: number;
  delay: number | null;
  left: number | null;
  lead: number;
  viol: number;
}

export interface VariantRanking {
  candidates: number;
  clean: number;
  best: string;
  bestCost: number;
  bestDelay: number | null;
  bestLeft: number | null;
  bestViol: number;
  worstCost: number;
  minViol: number;
  maxViol: number;
  top: Candidate[];
}

export interface Ranking {
  byProfile: Record<string, Record<string, Plan & { name: string }>>;
  grid: Record<string, Record<string, VariantRanking>>;
}

type Row = Pick<
  SetResult,
  | 'profile'
  | 'plan'
  | 'dur'
  | 'delayAll'
  | 'servedAll'
  | 'left'
  | 'lead'
  | 'zoneStops'
  | 'trackStops'
  | 'boxStops'
  | 'protBad'
> &
  Partial<Pick<SetResult, 'halts' | 'conflicts' | 'falseClear'>> & {
    variant?: string | null;
  };

/**
 * Safety events that disqualify a plan from the clean group: a vehicle standing in the zone, on the tracks or in the
 * US 78 intersection, an arrow shown with a conflicting vehicle inside, and (counted since the review of 3.0.1) a run
 * halted by a vehicle on the tracks at a train's arrival, a green toward the crossing in the last 5 s before a train,
 * and a movement released on a timed clearance with a vehicle in its path. The archived grid has none of the last
 * three, so its ranking is unchanged.
 */
export const violations = (r: Row): number =>
  r.zoneStops + r.trackStops + r.boxStops + r.protBad + (r.halts ?? 0) + (r.conflicts ?? 0) + (r.falseClear ?? 0);

/** Delay per arriving vehicle, unserved vehicles counted as having waited half the run. */
export function cost(r: Row): number {
  const d = r.delayAll.mean ?? 0;
  const n = r.servedAll.mean ?? 0;
  const left = r.left.mean ?? 0;
  // A row with no arriving vehicle has no delay per vehicle: refused, rather than ranked as NaN (which sorts anywhere).
  if (n + left === 0) throw new Error(`Row ${String(r.plan)} (${r.profile}) has no arriving vehicles to rank`);
  return +((d * n + (left * r.dur) / 2) / (n + left)).toFixed(1);
}

/**
 * The conditions a row records besides its plan. Plans are only comparable under the same ones, so every row of a
 * ranking group (one profile and arrangement) must share them.
 */
export const RANK_CONDITIONS = [
  'stage',
  'load',
  'dur',
  'reps',
  'tag',
  'wlBay',
  'elBay',
  'trackShift',
  'ntor',
  'trainEvery',
  'events',
] as const;

const conditionsOf = (r: Row): string =>
  JSON.stringify(RANK_CONDITIONS.map((k) => (r as unknown as Record<string, unknown>)[k] ?? null));

/**
 * Ranks grid rows per profile and arrangement (P, S, C). Ties keep the order of the rows given. Refuses rows that
 * mix conditions within a group (for example two demand levels, which would let a plan run at 50 % beat one run at
 * 150 %), and a plan that appears twice in a group, because the result would depend on which run of it came last.
 */
export function rankGrid(rows: Row[], topN = 5): Ranking {
  const out: Ranking = { byProfile: {}, grid: {} };
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const name = String(r.plan);
    const v = r.variant || name[0];
    const k = `${r.profile}|${v}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  for (const [k, rs] of groups) {
    const [profile, v] = k.split('|');
    const conds = [...new Set(rs.map(conditionsOf))];
    if (conds.length > 1)
      throw new Error(
        `Cannot rank ${profile} arrangement ${v}: its rows were run under different conditions (${RANK_CONDITIONS.join(', ')}): ${conds.join(' vs ')}. Rank each condition separately.`,
      );
    const seen = new Set<string>();
    for (const r of rs) {
      const name = String(r.plan);
      if (seen.has(name))
        throw new Error(`Cannot rank ${profile} arrangement ${v}: plan ${name} appears more than once.`);
      seen.add(name);
    }
  }
  // Arrangements are listed C, S, P as in the archived best.json; profiles in the order their rows appear.
  const order = (k: string): number => 'CSP'.indexOf(k.split('|')[1]);
  const profiles = [...new Set(rows.map((r) => r.profile))];
  const keys = [...groups.keys()].sort(
    (a, b) => profiles.indexOf(a.split('|')[0]) - profiles.indexOf(b.split('|')[0]) || order(a) - order(b),
  );
  for (const k of keys) {
    const rs = groups.get(k)!;
    const [profile, v] = k.split('|');
    const cands = rs.map((r) => ({
      plan: String(r.plan),
      cost: cost(r),
      delay: r.delayAll.mean,
      left: r.left.mean,
      lead: r.lead,
      viol: violations(r),
    }));
    const ranked = cands
      .map((c, i) => ({ c, i }))
      .sort((a, b) => Number(a.c.viol > 0) - Number(b.c.viol > 0) || a.c.cost - b.c.cost || a.i - b.i)
      .map((x) => x.c);
    const b = ranked[0];
    (out.grid[profile] ||= {})[v] = {
      candidates: cands.length,
      clean: cands.filter((c) => c.viol === 0).length,
      best: b.plan,
      bestCost: b.cost,
      bestDelay: b.delay,
      bestLeft: b.left,
      bestViol: b.viol,
      worstCost: Math.max(...cands.map((c) => c.cost)),
      minViol: Math.min(...cands.map((c) => c.viol)),
      maxViol: Math.max(...cands.map((c) => c.viol)),
      top: ranked.slice(0, topN),
    };
    (out.byProfile[profile] ||= {})[v] = Object.assign({ name: b.plan }, namedPlan(b.plan));
  }
  return out;
}
