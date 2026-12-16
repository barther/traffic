// KI-63: the clearing time of a congestion episode that a later train joins (study/runner/run.ts, KI-31's records).
// The rail study's "two trains, 5 min apart" at the existing signal on 2.0.0 (the model geometry, fast): the first
// train is called at 605 s and its gates rise at 740 s; the queue has not recovered when the second is called at 905 s,
// so the two form one episode, whose gates rise at 1110 s. The run is ended at 1000 s, during the second train.
import { describe, expect, it } from 'vitest';
import { behaviorOf } from '../../src/simulation/version.ts';
import { expandConfig } from '../../study/runner/config.ts';
import { shortHash } from '../../study/runner/output.ts';
import { migratedEngine, runOne, type EngineFactory } from '../../study/runner/run.ts';
import type { RunOptions } from '../../study/runner/types.ts';
import rail from '../../study/configs/rail.json' with { type: 'json' };

/** 2.0.0 with KI-63 added, or as it is. */
const engine = (fixed: boolean): EngineFactory => ({
  createSim(opts) {
    const sim = migratedEngine.createSim(opts);
    if (!fixed) return sim;
    const own = sim.behavior!;
    const behavior = { ...own, has: (id: string) => id === 'KI-63' || own.has(id as never) };
    return new Proxy(sim, { get: (t, k) => (k === 'behavior' ? behavior : Reflect.get(t, k)) }) as never;
  },
});

function episodes(dur: number, fixed: boolean) {
  const job = expandConfig(rail as never, shortHash).find(
    (j) => j.kind === 'rail' && j.scenario === 'two trains, 5 min apart' && j.stage === 1,
  )!;
  const o: RunOptions = { ...structuredClone(job.units[0].options), simulation: '2.0.0', dur };
  const r = runOne(o, engine(fixed));
  return { trains: r.trains!, episodes: r.episodes! };
}

describe('KI-63 is a switch of 3.0.1', () => {
  it('3.0.1 applies it and no earlier version does', () => {
    expect(behaviorOf('3.0.1').has('KI-63')).toBe(true);
    for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) expect(behaviorOf(v).has('KI-63')).toBe(false);
  });
});

describe('KI-63: the clearing time of an episode that a later train joins', () => {
  it('the two trains form one episode, and a run to 1500 s sees the second train clear', () => {
    const r = episodes(1500, false);
    expect(r.trains.map((t) => t.called)).toEqual([605, 905]);
    expect(r.episodes).toHaveLength(1);
    expect(r.episodes[0].cleared).toBe(r.trains[1].cleared);
  });

  it("without KI-63: a run ending during the second train reports the first train's clearing time", () => {
    const r = episodes(1000, false);
    expect(r.episodes).toHaveLength(1);
    expect(r.episodes[0].censored).toBe('end');
    expect(r.episodes[0].cleared).toBe(r.trains[0].cleared);
    expect(r.episodes[0].cleared!).toBeLessThan(r.trains[1].called);
  });

  it('with KI-63: it reports none, as for a train that had not cleared', () => {
    const r = episodes(1000, true);
    expect(r.episodes[0].censored).toBe('end');
    expect(r.episodes[0].cleared).toBeNull();
    expect(r.trains[1].cleared).toBeNull();
    // A run that sees the second train clear is the same with and without it.
    expect(episodes(1500, true)).toEqual(episodes(1500, false));
  });
});
