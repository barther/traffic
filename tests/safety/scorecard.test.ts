// Engineering acceptance, not regression: the page's acceptance tests for the proposed unified signal (stage 4),
// run live on the current engine. A test that fails in engineering terms is written as `it.fails` with the known
// issue it belongs to. Never turn one into a pass by changing the criterion; if the engine starts passing it, the
// `it.fails` fails, and the change has to be reviewed and documented (docs/engineering/known-issues.md).
// A known failure covers only its own criterion: the other safety criteria of the same scenario are asserted in
// ordinary tests, so a new failure cannot hide behind a known one.
// Stages 1 to 3 model the existing signal and the detection pilot; their failures are findings about the existing
// intersection, recorded by the regression scorecard, not acceptance criteria for the design.
import { describe, expect, it } from 'vitest';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { runOne as runCell, TEST_STEP_LIMIT } from '../../src/simulation/matrix.ts';
import { TESTS, testApplies } from '../../src/simulation/scorecard.ts';

/** The page's recall setting for the scorecard (as the regression scorecard runs it). */
const RECALL_MIN = 5;
/** The lead-vehicle criterion, s: no first vehicle in line waits longer for a green. */
const LEAD_VEHICLE_LIMIT_S = 90;

/** Scenarios whose only known engineering failure is the 90 s lead-vehicle criterion (KI-10). */
const LEAD_VEHICLE_FAILURES: Record<string, string> = {
  heavy: 'KI-10: the first vehicle in line waits more than the 90 s criterion',
  'heavy-trains': 'KI-10: the first vehicle in line waits more than the 90 s criterion',
};

/**
 * Runs a scorecard test on the unified signal exactly as the scorecard does (src/simulation/matrix.ts runOne) and
 * keeps the engine, so each criterion can be checked from its own counter. Cached: both tests of a scenario read one
 * run.
 */
const runs = new Map<string, Simulation>();
function scenario(id: string): Simulation {
  let sim = runs.get(id);
  if (!sim) {
    sim = createSim();
    sim.S.recallMin = RECALL_MIN;
    sim.setStage(4);
    sim.startTest(id);
    for (let n = 0; !sim.S.test!.done && n < TEST_STEP_LIMIT; n++) sim.step();
    runs.set(id, sim);
  }
  return sim;
}

describe('unified signal (stage 4): page acceptance tests', () => {
  it(`the scorecard judges the first vehicle in line against ${LEAD_VEHICLE_LIMIT_S} s`, () =>
    expect(createSim().K.maxWait).toBe(LEAD_VEHICLE_LIMIT_S));

  for (const t of TESTS) {
    if (!testApplies(4, t.id)) continue;
    const known = LEAD_VEHICLE_FAILURES[t.id];
    if (!known) {
      it(t.name, () => {
        const r = runCell(4, t.id, RECALL_MIN);
        expect(r.status, r.note).toBe('pass');
      });
      continue;
    }
    it(`${t.name}: no conflicting green, no vehicle on the tracks at a train, none stopped in the zone, on the tracks or in the intersection`, () => {
      const sim = scenario(t.id);
      const S = sim.S;
      const C = S.counters;
      // The run is the scorecard's own: same verdict and note as the scorecard cell.
      expect({ status: S.test!.status, note: S.test!.note }).toEqual(runCell(4, t.id, RECALL_MIN));
      expect({
        finished: S.test!.done,
        conflictingGreen: S.conflict,
        vehicleOnTracksAtTrain: S.halt,
        zoneStops: C.stood,
        trackStops: C.blockages,
        intersectionStops: C.boxStood,
      }).toEqual({
        finished: true,
        conflictingGreen: false,
        vehicleOnTracksAtTrain: null,
        zoneStops: 0,
        trackStops: 0,
        intersectionStops: 0,
      });
    });
    it.fails(
      `${t.name}: no first vehicle in line waits more than ${LEAD_VEHICLE_LIMIT_S} s (known failure, ${known})`,
      () => {
        const lead = scenario(t.id).headMax();
        expect(lead.s, `the first vehicle in line on ${lead.g} waited ${Math.round(lead.s)} s`).toBeLessThanOrEqual(
          LEAD_VEHICLE_LIMIT_S,
        );
      },
    );
  }
});
