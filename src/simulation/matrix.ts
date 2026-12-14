// Runs scorecard tests to completion (legacy runOne, runMatrix). Used by the scorecard's background Web Worker, the
// study runner and the regression suite.
import { createSim } from './engine.ts';
import { TESTS, testApplies } from './scorecard.ts';
import type { SimulationVersion } from './version.ts';

export interface TestResult {
  status: 'pass' | 'fail' | 'na';
  note: string;
}

/** Step limit for one test: 24000 steps = 1200 s of simulated time. */
export const TEST_STEP_LIMIT = 24000;

/** Runs one test on a fresh engine of the given behaviour version (default SIMULATION_VERSION). */
export function runOne(stage: number, id: string, recallMin: number, version?: SimulationVersion): TestResult {
  if (!testApplies(stage, id)) return { status: 'na', note: 'Not applicable at this stage.' };
  const sim = createSim({ version });
  sim.S.recallMin = recallMin;
  sim.setStage(stage);
  sim.startTest(id);
  let n = 0;
  while (!sim.S.test!.done && n < TEST_STEP_LIMIT) {
    sim.step();
    n++;
  }
  return sim.S.test!.done
    ? { status: sim.S.test!.status!, note: sim.S.test!.note }
    : { status: 'fail', note: 'The test did not finish.' };
}

export function runMatrix(recallMin: number, version?: SimulationVersion): Record<number, Record<string, TestResult>> {
  const out: Record<number, Record<string, TestResult>> = {};
  for (let st = 1; st <= 4; st++) {
    out[st] = {};
    for (let i = 0; i < TESTS.length; i++) out[st][TESTS[i].id] = runOne(st, TESTS[i].id, recallMin, version);
  }
  return out;
}
