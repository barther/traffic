// Short runs of the redesign study on the frozen versions its published results came from. A frozen version never
// changes: what it computes is on record (tests/regression/frozen/path-a.json), and a change to it fails here. The
// published datasets hold means over five one-hour runs, which take too long to repeat on every change; these are the
// study's own options, first seed, for the warm-up and ten minutes.
import config from '../../../study/configs/path-a.json' with { type: 'json' };
import type { SimulationVersion } from '../../../src/simulation/version.ts';
import { SEEDS } from '../../../study/runner/plans.ts';
import type { RunOptions } from '../../../study/runner/types.ts';

/** The frozen versions and the stages recorded for each: the existing signal is the same in all of them. */
const FROZEN: readonly [SimulationVersion, readonly number[]][] = [
  ['3.1.5', [4]],
  ['3.1.7', [4]],
  ['3.1.8', [1, 4]],
];

export interface FrozenCase {
  id: string;
  options: RunOptions;
}

export function frozenCases(): FrozenCase[] {
  return FROZEN.flatMap(([simulation, stages]) =>
    config.groups.flatMap(({ profiles: [profile], alternatives }) =>
      alternatives
        .filter((a) => stages.includes(a.stage))
        .map(({ stage, plan }) => ({
          id: `${simulation} ${profile} stage ${stage}`,
          options: { simulation, profile, stage, seed: SEEDS[0], load: 1, plan, warm: config.defaults.warm, dur: 600 },
        })),
    ),
  );
}
