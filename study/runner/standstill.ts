// How long a vehicle stood still in a run (KI-103). A vehicle that stops moves again after a red, a gap or a train. One
// that has not moved for STANDSTILL_LIMIT seconds while the signals go on cycling is stuck: the model has no way out of
// the position it is in, and everything queued behind it waits with it. The delays of such a run describe the stuck
// vehicle, not the layout under study. Every run of a version that corrects KI-103 reports its longest standstill, and
// publishing refuses a batch with a run past the limit unless told to record it (publish.ts).
import type { SimState } from '../../src/simulation/types.ts';

/** Longer than any red, any wait for a gap and any train, s: a vehicle that stands longer than this is stuck. */
export const STANDSTILL_LIMIT = 600;

/** A vehicle has moved once it is more than this far from where it stood, m (vehicles creep up behind each other). */
const MOVED = 0.5;

/** The longest standstill of a run. */
export interface Standstill {
  /** Seconds the vehicle stood within 0.5 m of one place, on one path. */
  seconds: number;
  /** When it began to stand, s after the start of the run (the warm-up included). */
  from: number;
  /** Which vehicle, and where: `#112 semi on SB, turning SL, at 337.3 m`; empty when nothing stood. */
  vehicle: string;
}

/** Whether the vehicle of a run's longest standstill was stuck. */
export const isStuck = (s: Standstill | null | undefined): s is Standstill => !!s && s.seconds >= STANDSTILL_LIMIT;

/** One line on a standstill: `#112 semi on SB, turning SL, at 337.3 m stood 1632 s from 310 s`. */
export const describeStandstill = (s: Standstill): string =>
  `${s.vehicle} stood ${Math.round(s.seconds)} s from ${Math.round(s.from)} s`;

/** Watches a running simulation; call `look` after every step. It only reads. */
export function watchStandstill(S: Pick<SimState, 'veh' | 't'>): { look(): void; longest(): Standstill } {
  const since = new Map<number, { x: number; t: number; path: string }>();
  let worst: Standstill = { seconds: 0, from: 0, vehicle: '' };
  return {
    look() {
      for (const v of S.veh) {
        const s = since.get(v.id);
        if (!s || s.path !== v.path || Math.abs(s.x - v.x) > MOVED) since.set(v.id, { x: v.x, t: S.t, path: v.path });
        else if (S.t - s.t > worst.seconds)
          worst = {
            seconds: S.t - s.t,
            from: s.t,
            vehicle: `#${v.id} ${v.type} on ${v.path}${v.turn ? `, turning ${v.turn},` : ''} at ${v.x.toFixed(1)} m`,
          };
      }
    },
    longest: () => ({ seconds: +worst.seconds.toFixed(1), from: +worst.from.toFixed(1), vehicle: worst.vehicle }),
  };
}
