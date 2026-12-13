// Test-side bookkeeping of arrivals, independent of the engine's own vehicle counter (S.nid). Every arrival the
// engine generates is queued with S.pend.push before it can enter, including one that enters in the same step, so
// recording the pushed objects by identity counts every generated arrival. The engine's behaviour is unchanged: the
// recorder forwards each push to the array's own method and only keeps a reference to what was pushed.
import type { Simulation } from '../../src/simulation/engine.ts';
import type { PendingArrival, Vehicle } from '../../src/simulation/types.ts';

/** The arrival stream a vehicle entered from: Temple Street (TP) arrivals enter on the TL or TR path. */
export function streamOf(v: Pick<Vehicle, 'origin'>): string {
  return v.origin === 'TL' || v.origin === 'TR' ? 'TP' : v.origin;
}

/** Identifies an arrival within a run: its stream and arrival time (times strictly increase within a stream). */
export const arrivalKey = (stream: string, t: number): string => `${stream}@${t}`;

export interface ArrivalLedger {
  /** Every arrival queued so far, in the order the engine generated it. */
  readonly generated: PendingArrival[];
  /** Every vehicle seen in the network after any step, by id (a vehicle stays at least one step after entering). */
  readonly vehicles: Map<number, Vehicle>;
  /** Advances the engine one step and records the vehicles it then holds. */
  step(): void;
}

/**
 * Starts recording arrivals and vehicles. Call it after setStage() and any other reset, which replace S.pend; step()
 * fails if S.pend is replaced afterwards, since later arrivals could no longer be seen.
 */
export function arrivalLedger(sim: Simulation): ArrivalLedger {
  const S = sim.S;
  const pend = S.pend;
  const generated: PendingArrival[] = [];
  const vehicles = new Map<number, Vehicle>();
  const push = pend.push;
  Object.defineProperty(pend, 'push', {
    configurable: true,
    enumerable: false,
    writable: true,
    value(this: PendingArrival[], ...items: PendingArrival[]): number {
      generated.push(...items);
      return push.apply(this, items);
    },
  });
  for (const v of S.veh) vehicles.set(v.id, v);
  return {
    generated,
    vehicles,
    step() {
      sim.step();
      if (S.pend !== pend) throw new Error('S.pend was replaced: arrivals queued after this are not recorded');
      for (const v of S.veh) if (!vehicles.has(v.id)) vehicles.set(v.id, v);
    },
  };
}

/**
 * Accounts for every recorded arrival. Returns the arrivals that are neither still waiting (in S.pend, by identity)
 * nor matched one to one with a vehicle that entered from their stream at their arrival time, and the vehicles that
 * match no recorded arrival. Both lists are empty when no arrival was discarded or duplicated.
 */
export function unaccounted(sim: Simulation, ledger: ArrivalLedger): { arrivals: string[]; vehicles: string[] } {
  const waiting = new Set(sim.S.pend);
  const entered = new Map<string, number>();
  for (const v of ledger.vehicles.values()) {
    const k = arrivalKey(streamOf(v), v.t0 as number);
    entered.set(k, (entered.get(k) ?? 0) + 1);
  }
  const arrivals: string[] = [];
  for (const e of ledger.generated) {
    if (waiting.has(e)) continue;
    const k = arrivalKey(e.path, e.t);
    const n = entered.get(k) ?? 0;
    if (n > 0) entered.set(k, n - 1);
    else arrivals.push(k);
  }
  const vehicles = [...entered].flatMap(([k, n]) => Array.from({ length: n }, () => k));
  const queued = new Set(ledger.generated);
  for (const e of sim.S.pend) if (!queued.has(e)) arrivals.push(`${arrivalKey(e.path, e.t)} (waiting, never queued)`);
  return { arrivals, vehicles };
}
