// Railroad and failure scenarios (legacy study rail command): the scenario data and the aggregation of its runs.
import railScenarios from '../../data/scenarios/rail-scenarios.json' with { type: 'json' };
import { stat } from '../analysis/stats.ts';
import type { Standstill } from './standstill.ts';
import type { CongestionEpisode, RunResult, Stat, StudyEvent, TrainRecovery } from './types.ts';

export interface RailScenario {
  name: string;
  events: StudyEvent[];
}

export const RAIL_SCENARIOS: readonly RailScenario[] = railScenarios.scenarios as RailScenario[];

export function railScenario(name: string): RailScenario {
  const s = RAIL_SCENARIOS.find((x) => x.name === name);
  if (!s) throw new Error(`Unknown rail scenario '${name}'. Known: ${RAIL_SCENARIOS.map((x) => x.name).join('; ')}`);
  return s;
}

/** A fresh copy of a scenario's events: every run gets its own, as the legacy rail command did. */
export function scenarioEvents(name: string): StudyEvent[] {
  return railScenario(name).events.map((e) => Object.assign({}, e));
}

export interface RailRow {
  scenario: string;
  stage: number;
  profile: string;
  plan: string;
  reps: number;
  zoneStops: number;
  zoneSec: number;
  trackStops: number;
  boxStops: number;
  halts: number;
  conflicts: number;
  protBad: number;
  hard: number;
  stalls: number;
  holdSec: number;
  falseClear: number;
  unverified: number;
  /** Summed over the runs (versions that correct KI-27). */
  trackMargin?: number;
  delayAll: Stat;
  left: Stat;
  lead: number;
  /** Per run (version 1.0.0; see RunResult.recovery). */
  recovery?: number[][];
  /** Per run: each train's recovery, and congestion episodes of two or more trains (versions that correct KI-31). */
  trains?: TrainRecovery[][];
  episodes?: CongestionEpisode[][];
  trainCalls?: (RunResult['trainCalls'] | null)[];
  /** Per run (versions that correct KI-103; see RunResult.standstill). */
  standstill?: (Standstill | null)[];
  /** Per run (versions that correct KI-104; see RunResult.gaveUp). */
  gaveUp?: Record<string, number>[];
}

/** The legacy rail command's row: counts summed over the runs, delay and unserved as mean and 95 % half-width. */
export function railAggregate(
  scenario: string,
  stage: number,
  profile: string,
  plan: string,
  rs: RunResult[],
): RailRow {
  return {
    scenario,
    stage,
    profile,
    plan,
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
    ...(rs.some((r) => r.trackMargin !== undefined)
      ? { trackMargin: rs.reduce((a, r) => a + (r.trackMargin ?? 0), 0) }
      : {}),
    delayAll: stat(rs.map((r) => r.delayAll)),
    left: stat(rs.map((r) => r.left)),
    lead: Math.max(...rs.map((r) => r.lead)),
    ...(rs.some((r) => r.trainCalls) ? { trainCalls: rs.map((r) => r.trainCalls ?? null) } : {}),
    ...(rs.some((r) => r.trains)
      ? { trains: rs.map((r) => r.trains ?? []), episodes: rs.map((r) => r.episodes ?? []) }
      : { recovery: rs.map((r) => r.recovery as number[]) }),
    ...(rs.some((r) => r.standstill) ? { standstill: rs.map((r) => r.standstill ?? null) } : {}),
    ...(rs.some((r) => r.gaveUp) ? { gaveUp: rs.map((r) => r.gaveUp ?? {}) } : {}),
  };
}
