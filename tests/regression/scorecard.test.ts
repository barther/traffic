// The page's acceptance-test scorecard (every test at every stage, and stage 2 at every recall setting) against the
// legacy engine. This is regression parity: failing scorecard cells must stay failing. Whether a result is acceptable
// in engineering terms is a separate question (tests/safety).
import { describe, expect, it } from 'vitest';
import { runOne as runCell } from '../../src/simulation/matrix.ts';
import { baseline, identical, type Loose } from '../support/legacy.ts';

const m = baseline<{
  recall: number;
  matrix: Record<string, Record<string, Loose>>;
  stage2ByRecall: Record<string, Record<string, Loose>>;
}>('matrix.json');

describe('scorecard matrix', () => {
  for (const stage of Object.keys(m.matrix))
    for (const id of Object.keys(m.matrix[stage]))
      it(`stage ${stage} ${id}`, () => {
        const { diff } = identical(runCell(+stage, id, m.recall), m.matrix[stage][id]);
        expect(diff).toEqual([]);
      });
});

describe('stage 2 scorecard by recall setting', () => {
  for (const recall of Object.keys(m.stage2ByRecall))
    it(`recall ${recall} s`, () => {
      const got: Record<string, Loose> = {};
      for (const id of Object.keys(m.stage2ByRecall[recall])) got[id] = runCell(2, id, +recall);
      expect(identical(got, m.stage2ByRecall[recall]).diff).toEqual([]);
    });
});
