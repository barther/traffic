// The `all` command: the study commands in order, under one run and time budget for the whole invocation.
import { budgetLeft, makeBudget, type Budget } from './batch.ts';

/** Runs (or, in a dry run, lists) one batch of `all` under the shared budget and returns its status. */
export type AllStep = (command: string, budget: Budget) => Promise<'complete' | 'incomplete'>;

export interface AllOutcome {
  /** complete: every batch completed (or was listed); incomplete: one was left incomplete or not started. */
  status: 'complete' | 'incomplete';
  /** The batch left incomplete by the budget, if any: resume it, then run the commands not started. */
  stoppedAt?: string;
  /** Commands not started, because a batch was left incomplete or the budget was used up. */
  notStarted: string[];
}

/**
 * Runs `commands` in order with ONE budget made here for the whole invocation, passed to every batch: --max-runs
 * counts simulation runs across all the batches and --time-limit is one deadline from the start of the invocation (a
 * budget per batch would let `all --max-runs n` run n runs in each batch). Stops at the first batch left incomplete and
 * starts no batch once the budget is used up. A dry run lists every batch whatever the budget.
 */
export async function runAll(
  commands: readonly string[],
  limits: { maxRuns?: number; timeLimit?: number },
  step: AllStep,
  opt: { dryRun?: boolean; log?: (msg: string) => void } = {},
): Promise<AllOutcome> {
  const log = opt.log || ((m: string) => console.error(m));
  const budget = makeBudget(limits.maxRuns, limits.timeLimit);
  for (const [i, c] of commands.entries()) {
    if (!opt.dryRun && !budgetLeft(budget)) {
      const notStarted = commands.slice(i);
      log(`all: the run or time limit is used up; not started: ${notStarted.join(', ')}.`);
      return { status: 'incomplete', notStarted };
    }
    if ((await step(c, budget)) !== 'complete') {
      log(`all: stopped at ${c} (incomplete). Resume it, then run the remaining commands.`);
      return { status: 'incomplete', stoppedAt: c, notStarted: commands.slice(i + 1) };
    }
  }
  return { status: 'complete', notStarted: [] };
}
