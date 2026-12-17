import { expect, it, vi } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { Scorecard } from '../../src/ui/scorecard.ts';

it('a late background verdict cannot replace a completed watched cell until rescheduled', () => {
  const sim = createSim({ version: '3.0.1' });
  const element = { addEventListener: vi.fn() } as unknown as HTMLElement;
  const score = new Scorecard({
    sim,
    $: () => element as never,
    mapBox: element,
    reduceMotion: true,
    hooks: { watchStarted: vi.fn(), watchFinished: vi.fn() },
  });
  vi.spyOn(score, 'render').mockImplementation(() => {});
  const id = 'lone-car';
  sim.setStage(1);
  sim.startTest(id);
  score.watch = { stage: 1, id };
  Object.assign(sim.S.test!, { done: true, status: 'pass', note: 'watched' });
  score.checkWatch();
  const response = { stage: 1, id, g: 0, res: { status: 'fail', note: 'worker' } } as const;
  score['done'](response);
  expect(score.matrix[1][id].note).toBe('watched');
  score['worker'] = { postMessage: vi.fn() } as unknown as Worker;
  score.schedule([1]);
  score['done']({ ...response, g: 1 });
  expect(score.matrix[1][id].note).toBe('worker');
});
