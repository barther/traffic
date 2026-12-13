// Reconstruct the run configuration behind each row of the archived December 2026 study results
// (legacy/sweetwater-study-results.zip), so the rows can be re-executed and compared exactly.
//
// The archive stores outputs, not inputs. Inputs are recovered from each row's own fields (stage, profile, load, plan
// name, reps, dur, tag, wlBay, trackShift) and from the documented conventions of the study:
//   - seeds are the first `reps` entries of SEEDS, warm-up 300 s (the study script's defaults);
//   - "webster" is the existing signal with Webster maximum greens, [58,32,6,8,10] for 2023-2033 and [76,41,6,9,12]
//     for 2051-2053 (stated in legacy/sweetwater-study.js);
//   - P/S/C plan names encode the maximum greens and the arrangement (lefts prohibited / split / as proposed);
//   - X-* plan names (left.jsonl, tw.jsonl) are the follow-up variants described in the findings ("Which southbound
//     left causes the trouble"): all run the northbound left on its arrow only with the hour's best P maxima.
// Where a convention is a reconstruction rather than a recorded fact it is marked `inferred` in the output.
import { SEEDS, webster, namedPlan, bestP, railScenarios } from './baseline-suite.mjs';

export const X_PLANS = {
  'X-noUS78': { noSL: true, nlProt: true },
  'X-noTemple': { noTW: true, nlProt: true },
  'X-arrowonly': { nlProt: true },
  'X-noUS78-hold': { noSL: true, twHold: true, nlProt: true },
};

/** Options for runSet() reproducing one archived runSet row (final, capacity, x, left, tw, grid). */
export function setOptions(row) {
  const o = { stage: row.stage, profile: row.profile, load: row.load, seeds: row.reps, dur: row.dur };
  let inferred = [];
  if (row.tag != null) o.tag = row.tag;
  if (row.wlBay != null) o.wlBay = row.wlBay;
  if (row.trackShift != null) o.trackShift = row.trackShift;
  if (row.plan === 'webster') {
    o.plan = webster(row.profile);
    o.planName = 'webster';
  } else if (/^[PSC]\d/.test(row.plan)) {
    o.plan = namedPlan(row.plan);
    o.planName = row.plan;
  } else if (X_PLANS[row.plan]) {
    o.plan = Object.assign({ max: namedPlan(bestP(row.profile)).max, split: false }, X_PLANS[row.plan]);
    o.planName = row.plan;
    inferred.push('X-plan options and maxima reconstructed from the findings text');
  } else if (row.plan === 'placeholder' || row.plan === 'split' || row.plan === 'nolefts') {
    o.plan = row.plan;
  } else throw new Error('unknown plan ' + row.plan);
  return { options: o, inferred };
}

/** Rail rows: the legacy rail command with PLAN_JSON for the unified signal; the existing signal's plan was not recorded. */
export function railRuns(row, existingPlan) {
  const sc = railScenarios()[row.scenario];
  if (!sc) throw new Error('unknown scenario ' + row.scenario);
  const plan = row.stage === 4 ? Object.assign(namedPlan(row.plan), { name: row.plan }) : existingPlan;
  const runs = [];
  for (let i = 0; i < row.reps; i++)
    runs.push({
      stage: row.stage,
      profile: row.profile,
      plan,
      seed: SEEDS[i],
      events: sc.map((e) => Object.assign({}, e)),
    });
  return runs;
}

/** The legacy rail command's aggregation of its runs, verbatim in effect. */
export function railAggregate(row, rs, stat) {
  return {
    scenario: row.scenario,
    stage: row.stage,
    profile: row.profile,
    plan: row.stage === 4 ? row.plan : 'existing',
    reps: rs.length,
    zoneStops: rs.reduce((a, r) => a + r.zoneStops, 0),
    zoneSec: +rs.reduce((a, r) => a + r.zoneSec, 0).toFixed(1),
    trackStops: rs.reduce((a, r) => a + r.trackStops, 0),
    boxStops: rs.reduce((a, r) => a + r.boxStops, 0),
    halts: rs.filter((r) => r.halt).length,
    conflicts: rs.filter((r) => r.conflict).length,
    protBad: +rs.reduce((a, r) => a + r.protBad, 0).toFixed(1),
    hard: rs.reduce((a, r) => a + r.hard, 0),
    stalls: rs.reduce((a, r) => a + r.stalls, 0),
    holdSec: +rs.reduce((a, r) => a + r.holdSec, 0).toFixed(1),
    falseClear: rs.reduce((a, r) => a + r.falseClear, 0),
    unverified: rs.reduce((a, r) => a + r.unverified, 0),
    delayAll: stat(rs.map((r) => r.delayAll)),
    left: stat(rs.map((r) => r.left)),
    lead: Math.max(...rs.map((r) => r.lead)),
    recovery: rs.map((r) => r.recovery),
  };
}

/** Paths at which two JSON values differ (first `limit`). */
export function jsonDiff(a, b, path = '', out = [], limit = 12) {
  if (out.length >= limit) return out;
  if (Object.is(a, b)) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push({ path: path || '(root)', archived: a, reproduced: b });
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) jsonDiff(a[k], b[k], path ? path + '.' + k : k, out, limit);
  return out;
}
