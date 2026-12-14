// Engineering criteria run on every behaviour version of the engine (src/simulation/version.ts). A criterion is an
// ordinary test on a version that corrects its known issue and `it.fails` on a version that does not: version 1.0.0
// keeps demonstrating the legacy defect, and a correction makes the criterion an ordinary test only if the corrected
// engine meets it as written. The switch is the version's list of corrections, never the test.
import { it } from 'vitest';
import type { SimulationVersion } from '../../src/simulation/version.ts';
import { corrects, VERSIONS } from './corrections.ts';

export { corrects, VERSIONS };

/**
 * Defines the criterion once per version, named `[version] name (issue)`: an ordinary test where the version corrects
 * the issue, `it.fails` where it does not.
 */
export function criterion(
  issue: string,
  name: string,
  fn: (version: SimulationVersion) => void | Promise<void>,
  timeout?: number,
): void {
  for (const v of VERSIONS) (corrects(v, issue) ? it : it.fails)(`[${v}] ${name} (${issue})`, () => fn(v), timeout);
}
