// One scorecard request answered: the test run to completion on a fresh engine (runOne). Shared by the scorecard's
// Web Worker and the page's fallback when no worker can be started, so that both answer every request.
import { runOne } from '../simulation/matrix.ts';
import type { ScoreRequest, ScoreResponse } from './protocol.ts';

/**
 * The reply to a request. A run that throws is answered too, as a test that gave no verdict (shown as a failure, as a
 * test that does not finish is), so that the queue goes on: unanswered, the scorecard would wait for it for ever.
 */
export function scoreReply(d: ScoreRequest): ScoreResponse {
  try {
    return { g: d.g, stage: d.stage, id: d.id, res: runOne(d.stage, d.id, d.recall, d.version) };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return {
      g: d.g,
      stage: d.stage,
      id: d.id,
      res: { status: 'fail', note: `The test stopped with an error: ${why}` },
    };
  }
}
