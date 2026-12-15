// Reproducible randomness. Every arrival stream and the driver-behaviour draws have their own generator, so no stream
// disturbs another and the same demand arrives whatever the signal does with it. (Legacy rgen, SID, STREAMS.)
import type { Sim } from './types.ts';

/**
 * Stream ids. A stream's generator starts from seed + id * 7919. 'D' is the driver-behaviour stream; 'T' draws which
 * observed train comes (versions with KI-35 only: no other version ever draws from it); 'M' draws the turns the
 * synthetic streams of 3.0.1 add (versions with KI-38 only), so that those leave every other draw as it was.
 */
export const STREAM_IDS = { EB0: 1, WB0: 2, SB: 3, NB: 4, ER: 5, NL: 6, TP: 7, D: 8, T: 9, M: 10 } as const;
export type StreamKey = keyof typeof STREAM_IDS;

/** Arrival streams in the order they are generated each step. TP is Temple Street. */
export const ARRIVAL_STREAMS = ['EB0', 'WB0', 'SB', 'NB', 'ER', 'NL', 'TP'] as const;
export type ArrivalStream = (typeof ARRIVAL_STREAMS)[number];

/** Next uniform draw in [0, 1) from stream k (a mulberry32 step on 32-bit integer state). */
export function rgen(sim: Sim, k: StreamKey): number {
  const RS = sim.rs;
  let s = RS[k];
  if (s == null) s = sim.S.seed + STREAM_IDS[k] * 7919;
  s = (s + 0x6d2b79f5) | 0;
  RS[k] = s;
  let r = Math.imul(s ^ (s >>> 15), 1 | s);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
}
