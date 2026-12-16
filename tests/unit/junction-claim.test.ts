// KI-66: a vehicle committed to a junction keeps its way through it after its front has passed onto the next path,
// until its rear has passed the join (committed, src/simulation/ground.ts). The case that needs it: a tractor-trailer
// turning left out of Temple Street at stages 1 to 3 joins the southbound lane short of the bar at US 78, so the
// southbound junction does not count it as committed while its trailer is still across the northbound lane.
import { describe, expect, it } from 'vitest';
import { committed, noteLeg } from '../../src/simulation/ground.ts';
import type { Simulation } from '../../src/simulation/engine.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import { behaviorOf, type CorrectionId } from '../../src/simulation/version.ts';
import { engineWith } from '../site/support/behavior.ts';

/** 3.0.1 at stage 1 with no arrivals, without the corrections named. */
function engine(remove: CorrectionId[] = []): Simulation {
  const sim = engineWith('3.0.1', { remove });
  sim.setStage(1);
  sim.S.flags.external = true;
  return sim;
}

/** A tractor-trailer that turned left out of Temple Street, committed since t = 1, its front at `x` on the southbound path. */
function mergedSemi(sim: Simulation, x: number, wasCommitted = true): Vehicle {
  const v = sim.add('TL', 'semi')!;
  v.turn = '';
  v.path = 'SB';
  v.x = x;
  v.v = 0;
  noteLeg(sim.context, v, 'TL');
  if (wasCommitted) v.cT = 1;
  return v;
}

describe('KI-66 is a switch of 3.0.1', () => {
  it('3.0.1 applies it and no earlier version does', () => {
    expect(behaviorOf('3.0.1').has('KI-66')).toBe(true);
    for (const v of ['1.0.0', '2.0.0', '3.0.0'] as const) expect(behaviorOf(v).has('KI-66')).toBe(false);
  });
});

describe('KI-66: a left out of Temple Street keeps its way until its rear has joined the southbound lane', () => {
  it('stays committed, standing at the track, while its rear is still on the turn', () => {
    const sim = engine();
    const K = sim.K;
    // Where the semi of the deadlock stood: past the join, short of the bar at US 78.
    const v = mergedSemi(sim, 337.25);
    expect(v.x).toBeLessThan(K.xLine);
    expect(v.x - v.len).toBeLessThan(K.tlMerge);
    expect(committed(sim.context, v)).toBeCloseTo(K.tlMerge + v.len - v.x, 6);
  });

  it('is not committed without the correction (the defect)', () => {
    const sim = engine(['KI-66']);
    expect(committed(sim.context, mergedSemi(sim, 337.25))).toBe(0);
  });

  it('is released once its rear has passed the join', () => {
    const sim = engine();
    const v = mergedSemi(sim, sim.K.tlMerge + 22.4 + 0.1);
    expect(v.len).toBeLessThanOrEqual(22.4);
    expect(committed(sim.context, v)).toBe(0);
  });

  it('does not commit a vehicle that was not committed when it joined', () => {
    const sim = engine();
    expect(committed(sim.context, mergedSemi(sim, 337.25, false))).toBe(0);
  });
});
