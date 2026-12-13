// Engineering acceptance, not regression: the page's acceptance tests for the proposed unified signal (stage 4),
// run live on the current engine. A test that fails in engineering terms is written as `it.fails` with the known
// issue it belongs to. Never turn one into a pass by changing the criterion; if the engine starts passing it, the
// `it.fails` fails, and the change has to be reviewed and documented (docs/engineering/known-issues.md).
// Stages 1 to 3 model the existing signal and the detection pilot; their failures are findings about the existing
// intersection, recorded by the regression scorecard, not acceptance criteria for the design.
import { describe, expect, it } from 'vitest';
import { runOne as runCell } from '../../src/simulation/matrix.ts';
import { TESTS, testApplies } from '../../src/simulation/scorecard.ts';

/** Known engineering failures of the unified signal on the page's scorecard. */
const KNOWN_FAILURES: Record<string, string> = {
  heavy: 'KI-10: the first vehicle in line waits more than the 90 s criterion',
  'heavy-trains': 'KI-10: the first vehicle in line waits more than the 90 s criterion',
};

describe('unified signal (stage 4): page acceptance tests', () => {
  for (const t of TESTS) {
    if (!testApplies(4, t.id)) continue;
    const check = (): void => {
      const r = runCell(4, t.id, 5);
      expect(r.status, r.note).toBe('pass');
    };
    if (KNOWN_FAILURES[t.id]) it.fails(`${t.name} (known failure, ${KNOWN_FAILURES[t.id]})`, check);
    else it(t.name, check);
  }
});
