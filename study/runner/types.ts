// Types of the headless study runner.
import type { SimulationVersion } from '../../src/simulation/version.ts';
import type { Standstill } from './standstill.ts';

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
  /** Trains with a vehicle on the tracks only in the 0.4 s before they arrived (versions that correct KI-27). */
  trackMargin?: number;
  /**
   * Version 1.0.0 (the legacy measurement, KI-31): seconds from the gates rising until the waiting count is back within
   * 2 of the count when the train was called, one per recovery observed, -1 for one still open when the run ended. A
   * recovery cut short by the next train is reported as recovered at that train's call. Absent from runs on a version
   * that corrects KI-31, which report `trains` and `episodes` instead.
   */
  recovery?: number[];
  /** Each train's recovery, in order, with interrupted ones censored (versions that correct KI-31). */
  trains?: TrainRecovery[];
  /** Congestion episodes of two or more trains whose recoveries overlapped (versions that correct KI-31). */
  episodes?: CongestionEpisode[];
  cycles: number;
  /**
   * Versions that correct KI-50: the trains the run asked for, how many were called, how many had to wait for the
   * crossing to be free first and for how long in all (s), and how many were still waiting when the run ended.
   */
  trainCalls?: { asked: number; called: number; deferred: number; deferredSec: number; waitingAtEnd: number };
  stalls: number;
  holdSec: number;
  /** Versions that correct KI-103: the longest any vehicle stood still in the run, the warm-up included. */
  standstill?: Standstill;
  /**
   * Versions that correct KI-104: drivers who gave up a turn and went another way, by the turn: a left out of Temple
   * Street (TL), made a right; a tractor-trailer's left onto US 78 (SL), driven straight on. They are served and their
   * delay is that of the way they took.
   */
  gaveUp?: Record<string, number>;
}

/**
 * One train's recovery (versions that correct KI-31). Times are seconds after the warm-up; the waiting count is
 * sampled every 5 s, as in the legacy measurement.
 */
export interface TrainRecovery {
  /** When the train was called (preemption started). */
  called: number;
  /** When the gates rose (preemption ended); null when the run ended first. */
  cleared: number | null;
  /** Vehicles waiting (on the network and pending at its edges) when the train was called. */
  queueAtCall: number;
  /** Seconds from the gates rising until the waiting count was back within 2 of queueAtCall; null when censored. */
  recovery: number | null;
  /**
   * Why the recovery was not observed: 'next-train', another train was called first; 'end', the run ended first. A
   * censored recovery took at least `atLeast` seconds; nothing more is known about it.
   */
  censored: null | 'next-train' | 'end';
  /** For a censored recovery: seconds from the gates rising (0 if they had not risen) until the observation ended. */
  atLeast?: number;
}

/**
 * Successive trains whose recoveries overlapped: from the first train's call until the waiting count is back within 2
 * of the count at that call, after the last train's gates have risen (versions that correct KI-31).
 */
export interface CongestionEpisode {
  /** Trains in the episode (2 or more). */
  trains: number;
  /** When the first train was called. */
  called: number;
  /** When the last train's gates rose; null when the run ended first. */
  cleared: number | null;
  /** Vehicles waiting when the first train was called. */
  queueAtCall: number;
  /** Seconds from the last train's gates rising until the episode recovered; null when censored. */
  recovery: number | null;
  /** Seconds from the first call until the episode recovered; null when censored. */
  duration: number | null;
  /** 'end': the run ended before the episode recovered. */
  censored: null | 'end';
  /** For a censored episode: seconds from the first call until the run ended. */
  atLeast?: number;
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
  /** Summed over the runs (versions that correct KI-27). */
  trackMargin?: number;
  /** Per run (version 1.0.0; see RunResult.recovery). */
  recovery?: number[][];
  /** Per run (versions that correct KI-31). */
  trains?: TrainRecovery[][];
  episodes?: CongestionEpisode[][];
  /** Per run (versions that correct KI-50; see RunResult.trainCalls). */
  trainCalls?: (RunResult['trainCalls'] | null)[];
  /** Per run (versions that correct KI-103; see RunResult.standstill). */
  standstill?: (Standstill | null)[];
  /** Per run (versions that correct KI-104; see RunResult.gaveUp). */
  gaveUp?: Record<string, number>[];
}
