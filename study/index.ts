// Public API of the headless study runner, for scripts and tests that import it instead of using the CLI.
export { runOne, runSet, aggregateSet, migratedEngine, APPS, type EngineFactory } from './runner/run.ts';
export {
  PLANS,
  SEEDS,
  PROFILES,
  existingPlan,
  namedPlan,
  followUpPlan,
  gridPlans,
  resolvePlan,
} from './runner/plans.ts';
export { RAIL_SCENARIOS, railScenario, scenarioEvents, railAggregate, type RailRow } from './runner/scenarios.ts';
export {
  expandConfig,
  resolvePlanRef,
  canonical,
  type StudyConfig,
  type Overrides,
  type Job,
  type Unit,
} from './runner/config.ts';
export { runBatch, assembleRows, summarize, type BatchOptions, type BatchOutcome } from './runner/batch.ts';
export { stat, webster, LOS_SIG, LOS_STOP } from './analysis/stats.ts';
export { compareRows, readRows, rowKey } from './analysis/compare.ts';
export { rankGrid, cost, violations, type Ranking } from './optimizer/rank.ts';
export type * from './runner/types.ts';
