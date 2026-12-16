// The railroad crossing's warning sequence, in simulation time: one pure function of the simulation state.
//
//   1  preemption begins                 S.pre.start (a train is called; it arrives `warn` seconds later)
//   2  the flashers start                lightsLead before the arms move
//   3  the arms start to come down       closeAt(S): the engine's gate delay after the start of preemption. From here
//                                        the engine lets no vehicle that can still stop pass the gate line (gateOn)
//   4  the arms are down                 gateDescent later
//   5  the train occupies the crossing   Train.arriveAt to trainClearAt(train)
//   6  the last car has cleared          trainClearAt of the last train
//   7  preemption is released            S.preEndT (the engine releases 3 s after the last car has cleared)
//   8  the arms go up                    for gateRise seconds from the release; the flashers run until they are up
//   9  normal operation                  the arms are up, the flashers dark
//
// Everything here is derived from S.pre, S.preEndT, S.trains, S.stage and the times of data/timing/railroad.json. It
// holds no state and reads no clock: the same state gives the same phase, flasher and arm position at any playback
// speed, at any frame rate, paused or not, and a restart (which clears S.pre, S.preEndT and S.trains) puts the arms
// up. The site scene of simulation 3.0.x draws exactly this (src/site/live.ts); the engine's gateOn() agrees with it
// (crossing.ts, and KI-44 for the arms going up).
//
// The times are assumptions, each identified as one in the data file. Nothing here has been checked against the
// equipment at this crossing.
//
// A train called while the arms are still going up after the train before: the flashers have not stopped, so the
// arms turn back at once from where they are (closeAt). A train cannot be called while another is being served: the
// engine refuses it (addTrain), which on this single track is right.
import { armsRising, closeAt, CROSSING_TIMING, trainClearAt } from './crossing.ts';
import type { SimState } from '../simulation/types.ts';

export type CrossingPhase =
  /** No train is called and the arms are up. */
  | 'idle'
  /** Preemption has begun; the crossing's own warning has not (the unified signal is called in advance). */
  | 'preempted'
  /** The flashers operate; the arms have not moved. */
  | 'warning'
  /** The arms are coming down. */
  | 'descending'
  /** The arms are down; the train has not arrived. */
  | 'down'
  /** A train is on the crossing. */
  | 'occupied'
  /** The last car has cleared; the arms are still down until preemption is released. */
  | 'clearing'
  /** Preemption is released; the arms are going up, the flashers still operate. */
  | 'rising';

export interface CrossingState {
  phase: CrossingPhase;
  /** Where the arms are: 0 upright, 1 horizontal, in between the fraction of their travel, linear in time. */
  arm: number;
  /** Whether the flashers operate. */
  lights: boolean;
  /** The flasher that is lit (0 or 1, alternating every half second of simulated time), or -1 when both are dark. */
  flasher: number;
  /**
   * Whether the crossing is closed to road vehicles: from the moment the arms start down until they are up again.
   * The engine's gateOn() on a version with KI-44; without it the engine reopens at the release.
   */
  closed: boolean;
}

/** The part of the simulation state the sequence is derived from. */
export type CrossingInput = Pick<SimState, 'pre' | 'preEndT' | 'trains' | 'stage' | 't'>;

const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** Where the arms are at time t on their way up after the last release: 1 at the release, 0 gateRise later. */
function rising(S: Pick<SimState, 'preEndT'>, t: number): number {
  return S.preEndT == null ? 0 : clamp01(1 - (t - S.preEndT) / CROSSING_TIMING.gateRise);
}

/** Where the arms are at time t (default: now), 0 upright to 1 horizontal. */
export function armPosition(S: CrossingInput, t: number = S.t): number {
  if (!S.pre) return rising(S, t);
  const close = closeAt(S);
  // Before they start down they are wherever the last release left them: up, or still going up.
  if (t < close) return S.preEndT != null && S.preEndT <= S.pre.start ? rising(S, t) : 0;
  return clamp01(rising(S, close) + (t - close) / CROSSING_TIMING.gateDescent);
}

/** The crossing's warning devices at time t (default: now, S.t). */
export function crossingSequence(S: CrossingInput, t: number = S.t): CrossingState {
  const arm = armPosition(S, t);
  let phase: CrossingPhase;
  let lights: boolean;
  let closed: boolean;
  if (!S.pre) {
    phase = arm > 0 ? 'rising' : 'idle';
    lights = closed = armsRising(S, t);
  } else {
    const close = closeAt(S);
    const lightsAt = Math.max(S.pre.start, close - CROSSING_TIMING.lightsLead);
    closed = t >= close;
    lights = t >= lightsAt || arm > 0;
    let occupied = false;
    let coming = false;
    for (const tr of S.trains) {
      if (t >= tr.arriveAt && t < trainClearAt(tr)) occupied = true;
      else if (t < tr.arriveAt) coming = true;
    }
    if (occupied) phase = 'occupied';
    else if (t < lightsAt) phase = arm > 0 ? 'rising' : 'preempted';
    else if (t < close) phase = 'warning';
    else if (arm < 1) phase = 'descending';
    else phase = coming ? 'down' : 'clearing';
  }
  return { phase, arm, lights, flasher: lights ? Math.floor(t * 2) % 2 : -1, closed };
}

export interface CrossingTimeline {
  /** Preemption begins. */
  preempted: number;
  /** The flashers start (or were still operating from the train before). */
  lights: number;
  /** The arms start to come down: the crossing closes to road vehicles. */
  descent: number;
  /** The arms are horizontal. */
  down: number;
  /** The first train reaches the crossing, and the last has cleared it. */
  arrive: number;
  clear: number;
}

/**
 * The times of the present sequence up to the last car clearing, or null when no train is called. The release and
 * the arms going up follow at S.preEndT, which the engine sets when it releases preemption.
 */
export function crossingTimeline(S: Pick<SimState, 'pre' | 'preEndT' | 'trains' | 'stage'>): CrossingTimeline | null {
  if (!S.pre || !S.trains.length) return null;
  const pre = S.pre;
  // The trains of this preemption: a train that cleared before it began (a train called while the arms were still
  // going up after the one before) stays in S.trains for a few seconds, and is not this sequence's first arrival.
  const ours = S.trains.filter((tr) => trainClearAt(tr) + 3 > pre.start);
  const trains = ours.length ? ours : S.trains;
  const descent = closeAt(S);
  return {
    preempted: S.pre.start,
    lights: Math.max(S.pre.start, descent - CROSSING_TIMING.lightsLead),
    descent,
    down: descent + (1 - rising(S, descent)) * CROSSING_TIMING.gateDescent,
    arrive: Math.min(...trains.map((tr) => tr.arriveAt)),
    clear: Math.max(...trains.map(trainClearAt)),
  };
}
