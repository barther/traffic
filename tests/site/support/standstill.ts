// The longest time any vehicle stood still in a run (KI-103), measured on any version. The rows of 3.1.9 and later
// report it themselves; this is the same measurement (study/runner/standstill.ts) put around an engine that does not.
import type { CorrectionId } from '../../../src/simulation/version.ts';
import { migratedEngine, runOne, type EngineFactory } from '../../../study/runner/run.ts';
import { watchStandstill, type Standstill } from '../../../study/runner/standstill.ts';
import type { RunOptions, RunResult } from '../../../study/runner/types.ts';
import { engineWith } from './behavior.ts';

/** Runs `o`, with some of its version's corrections taken out, and measures the longest standstill. */
export function longestStandstill(
  o: RunOptions,
  remove: readonly CorrectionId[] = [],
): { standstill: Standstill; result: RunResult } {
  let longest!: () => Standstill;
  const factory: EngineFactory = {
    createSim(options) {
      const sim = remove.length ? engineWith(options!.version!, { remove }) : migratedEngine.createSim(options);
      const watch = watchStandstill(sim.S);
      const step = sim.step.bind(sim);
      sim.step = () => {
        step();
        watch.look();
      };
      longest = watch.longest;
      return sim;
    },
  };
  const result = runOne(o, factory);
  return { standstill: longest(), result };
}
