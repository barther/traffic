// One correction at a time: an engine of a version with some of its corrections taken out, or with corrections of a
// later version put in. Every correction is a switch (src/simulation/version.ts), so its effect can be measured on
// the same engine and geometry with it on and off.
import { createSim, type Simulation } from '../../../src/simulation/engine.ts';
import {
  behaviorOf,
  type Behavior,
  type CorrectionId,
  type SimulationVersion,
} from '../../../src/simulation/version.ts';

/** The behaviour of a version with corrections added and removed. */
export function behaviorWith(
  version: SimulationVersion,
  change: { add?: readonly CorrectionId[]; remove?: readonly CorrectionId[] },
): Behavior {
  const B = behaviorOf(version);
  const set = new Set<CorrectionId>(B.corrections);
  for (const id of change.add ?? []) set.add(id);
  for (const id of change.remove ?? []) set.delete(id);
  return { ...B, corrections: [...set], has: (id) => set.has(id) };
}

/** An engine of a version with corrections added and removed. The geometry set is the version's. */
export function engineWith(
  version: SimulationVersion,
  change: { add?: readonly CorrectionId[]; remove?: readonly CorrectionId[] },
): Simulation {
  const sim = createSim({ version });
  sim.context.B = behaviorWith(version, change);
  // The counters a correction adds are made at reset.
  sim.reset();
  return sim;
}
