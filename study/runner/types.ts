// Types of the headless study runner.
import type { SimulationVersion } from '../../src/simulation/version.ts';

/** A timing plan: maximum greens [US 78 through, Sweetwater/southbound, NB-left arrow/northbound, Temple, US 78 lefts]. */
export interface Plan {
  max?: number[];
  split?: boolean;
  noSBL?: boolean;
  noTW?: boolean;
  noSL?: boolean;
  twHold?: boolean;
  nlProt?: boolean;
  /** false: run without the unified signal's no-turn-on-red rules. */
  ntor?: boolean;
  /** Override of the US 78 minimum green, s. */
  mainMin?: number;
  note?: string;
  name?: string;
}

/** A scripted event, at seconds after the warm-up. */
export type StudyEvent =
  | { type: 'train'; dir?: number; at: number; done?: boolean }
  | { type: 'block'; on: boolean; at: number; done?: boolean }
  | { type: 'fault'; on: boolean; at: number; done?: boolean }
  | { type: 'stall'; at: number; for?: number; done?: boolean };

/** Options of one run (legacy runOne) or one replicated set (legacy runSet, with `seeds`). */
export interface RunOptions {
  stage: number;
  /** A documented profile key (e.g. '2023PM') or 'heavy' for the synthetic Heavy stream. */
  profile: string;
  load?: number;
  plan?: string | Plan;
  planName?: string;
  seed?: number;
  /** Number of replications for a set (the first n study seeds). */
  seeds?: number;
  /** Warm-up, s (default 300). */
  warm?: number;
  /** Measured duration after the warm-up, s (default 3600). */
  dur?: number;
  events?: StudyEvent[];
  /** Call a train every this many seconds after the warm-up, alternating direction. */
  trainEvery?: number;
  /** Westbound / eastbound US 78 left-turn bay length, m (model default 31.5 and 30). */
  wlBay?: number;
  elBay?: number;
  /** Move the railroad this many metres toward US 78. */
  trackShift?: number;
  ntor?: boolean;
  tag?: string;
  /**
   * Behaviour version of the engine (src/simulation/version.ts; default SIMULATION_VERSION). Set only when a batch or
   * a run names one, so the options, unit ids and rows of runs that do not are what they were before versions existed.
   */
  simulation?: SimulationVersion;
}

export type Approach = 'EB' | 'WB' | 'NB' | 'SB' | 'Temple';

export interface Stat {
  mean: number | null;
  ci: number | null;
  n: number;
}

/** Result of one run, field for field as the legacy study script produced it. */
export interface RunResult {
  stage: number;
  profile: string;
  load: number;
  plan: string;
  seed: number | undefined;
  halt: boolean;
  conflict: boolean;
  delay: Record<string, number | null>;
  served: Record<string, number>;
  delayInt: number | null;
  delayAll: number | null;
  servedAll: number;
  trip: Record<string, number | null>;
  tripAll: number | null;
  tripN: number;
  left: number;
  leftBy: Record<string, number>;
  qMax: Record<string, number>;
  qMean: Record<string, number>;
  growth: number[];
  lead: number;
  leadGrp: string;
  longest: number;
  p95: number;
  zoneStops: number;
  zoneSec: number;
  boxStops: number;
  trackStops: number;
  protBad: number;
  unverified: number;
  falseClear: number;
  hard: number;
  empty: number;
  recovery: number[];
  cycles: number;
  stalls: number;
  holdSec: number;
}

/** Result of a replicated set, field for field as the legacy study script produced it. */
export interface SetResult {
  tag: string | null;
  wlBay: number | null;
  trackShift: number | null;
  /** Only in rows of sets that set them (not in the legacy rows): see aggregateSet. */
  elBay?: number;
  ntor?: false;
  trainEvery?: number;
  /** Signature of the set's scripted events (canonical JSON, without the runs' done marks). */
  events?: string;
  stage: number;
  profile: string;
  load: number;
  plan: string | Plan;
  reps: number;
  dur: number;
  variant: string | null;
  delay: Record<string, Stat>;
  served: Record<string, number | null>;
  qMax: Record<string, number>;
  trip: Record<string, Stat>;
  tripAll: Stat;
  delayInt: Stat;
  delayAll: Stat;
  servedAll: Stat;
  left: Stat;
  p95: Stat;
  lead: number;
  longest: number;
  leadGrp: string;
  zoneStops: number;
  zoneSec: number;
  boxStops: number;
  trackStops: number;
  protBad: number;
  unverified: number;
  falseClear: number;
  hard: number;
  halts: number;
  conflicts: number;
  growth: number[];
  recovery: number[][];
}
