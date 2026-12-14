// Messages between the page's scorecard (src/ui/scorecard.ts) and the scorecard Web Worker
// (src/workers/simulation.worker.ts). The same protocol as the legacy page's Blob worker: one request per test, one
// reply with its result. g is the scorecard's schedule generation, echoed back so stale results can be dropped.
import type { TestResult } from '../simulation/matrix.ts';
import type { SimulationVersion } from '../simulation/version.ts';

export interface ScoreRequest {
  g: number;
  stage: number;
  id: string;
  /** Recall minimum green for stage 2, s. */
  recall: number;
  /** Behaviour version of the page's engine: the test runs on the same version. */
  version: SimulationVersion;
}

export interface ScoreResponse {
  g: number;
  stage: number;
  id: string;
  res: TestResult;
}
