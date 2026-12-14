// Which behaviour version corrects which known issue (src/simulation/version.ts), for the unit, safety and browser
// tests alike. Free of test-runner imports so Playwright can use it too.
import {
  behaviorOf,
  IN_DEVELOPMENT,
  SIMULATION_VERSIONS,
  type SimulationVersion,
} from '../../src/simulation/version.ts';

/** Every behaviour version the engine can run, oldest first. */
export const VERSIONS = Object.keys(SIMULATION_VERSIONS) as SimulationVersion[];

/**
 * The versions whose page runs the simulation: every version that is not in development. The page of a version in
 * development (3.0.0, the geographic reconstruction) shows the reconstructed site and starts no simulation
 * (src/main.ts), so the criteria on the page's controls and scorecard have nothing to judge there. They apply to it
 * again, with no change here, the moment it leaves IN_DEVELOPMENT.
 */
export const PAGE_VERSIONS = VERSIONS.filter((v) => !IN_DEVELOPMENT.includes(v));

/** Whether a version corrects a known issue. */
export function corrects(version: SimulationVersion, issue: string): boolean {
  return (behaviorOf(version).corrections as readonly string[]).includes(issue);
}
