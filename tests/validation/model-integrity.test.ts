// Model validation that needs no field data: determinism, independent random streams, conservation of vehicles
// (no arrival is ever discarded: each one is counted as it is generated, independently of the engine's vehicle
// numbering), and the documented handling of prohibited movements (KI-05).
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { rgen } from '../../src/simulation/random.ts';
import { canonicalState } from '../regression/support/state-digest.mjs';
import { arrivalLedger, unaccounted, type ArrivalLedger } from '../support/arrivals.ts';

function run(
  seed: number,
  stage: number,
  profile: string,
  steps: number,
  setup?: (sim: ReturnType<typeof createSim>) => void,
): ReturnType<typeof createSim> {
  const sim = createSim();
  sim.S.seed = seed;
  sim.S.profile = profile;
  sim.S.flags.traffic = 3;
  sim.setStage(stage);
  setup?.(sim);
  for (let i = 0; i < steps; i++) sim.step();
  return sim;
}

describe('determinism', () => {
  it('the same seed and configuration give a bit-identical state', () => {
    expect(canonicalState(run(5, 4, '2023PM', 6000).S)).toBe(canonicalState(run(5, 4, '2023PM', 6000).S));
  });
  it('a different seed gives a different run', () => {
    expect(canonicalState(run(5, 4, '2023PM', 6000).S)).not.toBe(canonicalState(run(6, 4, '2023PM', 6000).S));
  });
  it('each arrival stream draws independently of the others', () => {
    const a = createSim();
    const b = createSim();
    const xs = Array.from({ length: 50 }, () => rgen(a.context, 'EB0'));
    const ys = Array.from({ length: 50 }, () => {
      rgen(b.context, 'SB');
      rgen(b.context, 'D');
      return rgen(b.context, 'EB0');
    });
    expect(ys).toEqual(xs);
  });
  it('signal timing does not change the arrivals (the same vehicles arrive under any plan)', () => {
    const ids = (sim: ReturnType<typeof createSim>): string[] => {
      const seen: string[] = [];
      for (let i = 0; i < 12000; i++) {
        sim.step();
        for (const e of sim.S.pend) if (!seen.includes(`${e.path}@${e.t}`)) seen.push(`${e.path}@${e.t}`);
        for (const v of sim.S.veh)
          if (v.t0 != null && !seen.includes(`${v.origin}@${v.t0}`)) seen.push(`${v.origin}@${v.t0}`);
      }
      return seen;
    };
    const a = createSim();
    const b = createSim();
    for (const s of [a, b]) {
      s.S.profile = '2023AM';
      s.S.flags.traffic = 3;
      s.setStage(4);
    }
    b.K.mainMax = 80;
    b.K.entryMax = 16;
    const arrivalsA = ids(a);
    const arrivalsB = ids(b);
    // Compare the arrival schedule generated so far by both (it can only differ if timing leaked into demand).
    const n = Math.min(arrivalsA.length, arrivalsB.length);
    expect(n).toBeGreaterThan(100);
    expect(new Set(arrivalsA.slice(0, n))).toEqual(new Set(arrivalsB.slice(0, n)));
  });
});

interface Demand {
  stage: number;
  /** Profile key for documented demand (traffic 3), or 'heavy' for the synthetic Heavy streams (traffic 2). */
  profile: string;
  load?: number;
}

function label(d: Demand): string {
  const demand = d.profile === 'heavy' ? 'synthetic heavy traffic' : d.profile;
  return `stage ${d.stage}, ${demand}${d.load ? ` at ${d.load * 100}%` : ''}`;
}

/** Runs a configuration with every arrival recorded (tests/support/arrivals.ts). */
function recorded(
  d: Demand,
  seed: number,
  steps: number,
): { sim: ReturnType<typeof createSim>; ledger: ArrivalLedger } {
  const sim = createSim();
  sim.S.seed = seed;
  if (d.profile === 'heavy') sim.S.flags.traffic = 2;
  else {
    sim.S.profile = d.profile;
    sim.S.flags.traffic = 3;
  }
  if (d.load) sim.S.load = d.load;
  sim.setStage(d.stage);
  const ledger = arrivalLedger(sim);
  for (let i = 0; i < steps; i++) ledger.step();
  return { sim, ledger };
}

describe('conservation of vehicles: no arrival is discarded', () => {
  // Configurations where demand backs up to the edge of the model, so arrivals wait there (S.pend).
  const BACKED_UP: Demand[] = [
    { stage: 3, profile: '2053AM' },
    { stage: 4, profile: '2053PM' },
    { stage: 4, profile: '2023AM', load: 1.5 },
    { stage: 1, profile: 'heavy' },
    { stage: 4, profile: 'heavy' },
  ];
  for (const d of [{ stage: 1, profile: '2023PM' }, ...BACKED_UP])
    it(`${label(d)}: every arrival generated entered the network or is still waiting, and every vehicle is accounted for`, () => {
      const { sim, ledger } = recorded(d, 71, 24000);
      const S = sim.S;
      // Counted independently of S.nid: every arrival queued, matched one to one with the vehicle it became, or still
      // waiting. A dropped or capped arrival is in neither list; a duplicated one matches no arrival.
      expect(unaccounted(sim, ledger)).toEqual({ arrivals: [], vehicles: [] });
      expect(ledger.generated.length).toBe(ledger.vehicles.size + S.pend.length);
      // Every vehicle the engine numbered was seen, and each one finished its trip or is still in the network.
      expect(ledger.vehicles.size).toBe(S.nid);
      const finished = Object.values(S.perf.trip as Record<string, { n: number }>).reduce((a, x) => a + x.n, 0);
      expect(S.nid).toBe(finished + S.veh.length);
      // Arrivals that could not enter yet are kept, in order.
      for (let i = 1; i < S.pend.length; i++)
        if (S.pend[i].path === S.pend[i - 1].path) expect(S.pend[i].t).toBeGreaterThanOrEqual(S.pend[i - 1].t);
      // The configuration exercises what it is meant to: demand backed up, with many arrivals still waiting.
      if (BACKED_UP.includes(d)) expect(S.pend.length, 'arrivals waiting at the end of the run').toBeGreaterThan(50);
    });
});

describe('KI-05: prohibited movements are removed from demand, not rerouted', () => {
  /** Arrivals generated in 30 minutes of stage-4 demand on one seed, by stream, in order (every field of each). */
  const arrivals = (profile: string, noSBL: boolean): Record<string, string[]> => {
    const sim = createSim();
    sim.S.seed = 71;
    sim.S.profile = profile;
    sim.S.flags.traffic = 3;
    sim.setStage(4);
    sim.K.noSBL = noSBL;
    const ledger = arrivalLedger(sim);
    for (let i = 0; i < 36000; i++) ledger.step();
    expect(unaccounted(sim, ledger)).toEqual({ arrivals: [], vehicles: [] });
    const by: Record<string, string[]> = {};
    for (const e of ledger.generated) (by[e.path] ??= []).push(JSON.stringify(e));
    return by;
  };
  /** A southbound left: into Temple Street (TW) or onto US 78 (SL), from Sweetwater southbound or from a Temple left. */
  const southboundLeft = (json: string): boolean => {
    const e = JSON.parse(json) as { turn?: string; us?: string };
    return e.turn === 'TW' || e.us === 'SL';
  };

  for (const profile of ['2023AM', '2053PM'])
    it(`${profile}: with southbound lefts prohibited, exactly the southbound-left arrivals are missing and every other arrival is unchanged`, () => {
      const all = arrivals(profile, false);
      const prohibited = arrivals(profile, true);
      const count = (by: Record<string, string[]>): number => Object.values(by).reduce((a, xs) => a + xs.length, 0);
      expect(Object.keys(prohibited).sort()).toEqual(Object.keys(all).sort());
      let removed = 0;
      for (const [stream, xs] of Object.entries(all)) {
        // Same arrivals, times, order and attributes on every stream, less the drivers who would have turned left
        // southbound: none of them appears on another stream (not rerouted) or later on their own (not delayed).
        expect(prohibited[stream], stream).toEqual(xs.filter((x) => !southboundLeft(x)));
        removed += xs.filter(southboundLeft).length;
        if (!['SB', 'TP'].includes(stream)) expect(xs.some(southboundLeft), stream).toBe(false);
      }
      expect(all.SB.some(southboundLeft)).toBe(true);
      expect(count(all) - count(prohibited)).toBe(removed);
      // The drivers who would have turned left are not sent another way: they never arrive.
      expect(prohibited.SB.length).toBeLessThan(all.SB.length);
    });
});
