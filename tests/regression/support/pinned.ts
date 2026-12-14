// The regression suite proves that behaviour version 1.0.0 reproduces the legacy engine exactly, defects included.
// Every migrated engine it builds is pinned to that version, so the suite keeps proving it whatever the default version
// is (src/simulation/version.ts). Later versions are judged by the engineering criteria (tests/safety,
// tests/validation), not by parity.
import { createSim, type Simulation } from '../../../src/simulation/engine.ts';
import { runOne as runTest, type TestResult } from '../../../src/simulation/matrix.ts';
import { LEGACY_SIMULATION_VERSION } from '../../../src/simulation/version.ts';
import type { RunOptions } from '../../../study/runner/types.ts';

/** The version the regression suite runs: the one that reproduces the legacy engine. */
export const PINNED = LEGACY_SIMULATION_VERSION;

/** A migrated engine of the pinned version. */
export function createPinnedSim(): Simulation {
  return createSim({ version: PINNED });
}

/** Run or set options pinned to the legacy version (the field adds nothing to a run's or a set's result). */
export function pinned(o: RunOptions): RunOptions {
  return { ...o, simulation: PINNED };
}

/** One scorecard cell (src/simulation/matrix.ts runOne) on the pinned version. */
export function runMatrixCell(stage: number, id: string, recall: number): TestResult {
  return runTest(stage, id, recall, PINNED);
}
