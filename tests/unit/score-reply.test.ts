// The scorecard's answer to a request (src/workers/score.ts), shared by its Web Worker and the page's fallback: the
// same result as runOne, and an answer even when the run throws, so that the queue of tests goes on.
import { describe, expect, it } from 'vitest';
import { runOne } from '../../src/simulation/matrix.ts';
import type { SimulationVersion } from '../../src/simulation/version.ts';
import { scoreReply } from '../../src/workers/score.ts';

describe('scoreReply', () => {
  it("is runOne's result, with the request's generation, stage and test", () => {
    const d = { g: 7, stage: 1, id: 'lone-car', recall: 10, version: '2.0.0' as const };
    expect(scoreReply(d)).toEqual({ g: 7, stage: 1, id: 'lone-car', res: runOne(1, 'lone-car', 10, '2.0.0') });
  });

  it('answers a run that throws as a test that gave no verdict, instead of throwing', () => {
    const d = { g: 1, stage: 1, id: 'lone-car', recall: 10, version: 'not-a-version' as SimulationVersion };
    expect(() => runOne(1, 'lone-car', 10, d.version)).toThrow();
    const r = scoreReply(d);
    expect(r).toMatchObject({ g: 1, stage: 1, id: 'lone-car', res: { status: 'fail' } });
    expect(r.res.note).toMatch(/^The test stopped with an error: /);
  });
});
