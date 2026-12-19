// Which behaviour version corrects which known issue (src/simulation/version.ts), for the unit, safety and browser
// tests alike. Free of test-runner imports so Playwright can use it too.
import { behaviorOf, SIMULATION_VERSIONS, type SimulationVersion } from '../../src/simulation/version.ts';

/** Every behaviour version the engine can run, oldest first. */
export const VERSIONS = Object.keys(SIMULATION_VERSIONS) as SimulationVersion[];

// Only the schematic pages mount the legacy scorecard and watch controls.
// Reconstructed pages use the site session, independent of release status.
export const PAGE_VERSIONS = VERSIONS.filter((v) => behaviorOf(v).geometry === 'model');

/** Whether a version corrects a known issue. */
export function corrects(version: SimulationVersion, issue: string): boolean {
  return (behaviorOf(version).corrections as readonly string[]).includes(issue);
}
