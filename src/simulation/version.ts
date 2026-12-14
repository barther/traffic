// Versions of the simulation engine's behaviour (not of the page or the package). A version changes only when a change
// can alter a simulated result; the regression baselines, the study manifests and the published datasets record it.
//
//   1.0.0  Behaviour-preserving TypeScript migration of the legacy engine (legacy core SHA-256 bf0256c6...), defects
//          included. Kept selectable for good: it reproduces the legacy engine and every result published under it.
//   2.0.0  The correctness release, the default: 1.0.0 plus the corrections below, each tied to its known issue
//          (docs/engineering/known-issues.md).
//   3.0.0  In development: the geographic reconstruction (docs/engineering/site-reconstruction.md). It is here so that
//          the page can be opened on it and work on it can be told apart from released results. So far it changes
//          what the page draws, not what the engine computes: the engine runs 2.0.0's rules on the model geometry
//          until the site geometry is connected to it, each step as its own switch. Nothing run on it is published.
//
// Every correction is a separate switch, so its effect can be measured on its own; a version is a fixed set of them.

/** The corrections of the correctness release, by known issue. */
export const CORRECTIONS = {
  'KI-19':
    'Every seed of a replicated study set gets its own copy of the scripted events; the legacy set applied them to the first seed only.',
  'KI-27':
    'The tracks are checked at every step from 0.4 s before a train arrives until it has cleared the crossing. A vehicle on them once the train has arrived stops the run; one there only in the 0.4 s before arrival is counted (trackMargin) and the run goes on.',
  'KI-28':
    'With the upstream detection failed, the unified signal releases Sweetwater after US 78 only through the timed clearance (K.faultClear), counted as unverified, never straight from US 78.',
  'KI-29':
    'The unified signal looks for a northbound vehicle standing in the clear zone at every step and raises the alarm for it, not only in the clearance state when Temple Street is next; southbound vehicles reach the alarm as before.',
  'KI-30':
    "The scorecard's stalled-vehicle test passes only once both vehicles that waited behind the stall, the southbound vehicle and the Temple Street left turn, have been served.",
  'KI-31':
    "The study reports each train's recovery separately: one cut short by the next train's call is a censored observation (it took at least the time until that call), and trains whose recoveries overlap are also reported as one congestion episode.",
  'KI-32':
    "Moving the page's recall slider re-runs only the stage 2 column of the scorecard; the other stages' queued tests and the test in progress are kept.",
  'KI-33':
    'A scorecard test judges the vehicle it sent, not the most recently tracked one, and the page disables the controls that change a test scenario while a test runs on the map.',
} as const satisfies Record<string, string>;

export type CorrectionId = keyof typeof CORRECTIONS;

/** The behaviour versions the engine can run, each with the corrections it applies. */
export const SIMULATION_VERSIONS = {
  '1.0.0': [] as CorrectionId[],
  '2.0.0': ['KI-19', 'KI-27', 'KI-28', 'KI-29', 'KI-30', 'KI-31', 'KI-32', 'KI-33'] as CorrectionId[],
  '3.0.0': ['KI-19', 'KI-27', 'KI-28', 'KI-29', 'KI-30', 'KI-31', 'KI-32', 'KI-33'] as CorrectionId[],
} as const;

export type SimulationVersion = keyof typeof SIMULATION_VERSIONS;

/** The version an engine runs when none is named: the page, the study runner and the API's default. */
export const SIMULATION_VERSION: SimulationVersion = '2.0.0';

/**
 * Versions still in development: their set of corrections can still change, so nothing run on them is published
 * (study/runner/publish.ts refuses it). A version leaves this list in the change that releases it.
 */
export const IN_DEVELOPMENT: readonly SimulationVersion[] = ['3.0.0'];

/** The version that reproduces the legacy engine and the results published before the correctness release. */
export const LEGACY_SIMULATION_VERSION: SimulationVersion = '1.0.0';

/** SHA-256 of the legacy engine text that version 1.0.0 reproduces. */
export const LEGACY_CORE_SHA256 = 'bf0256c6f6c14cebd80fbbe71c5ae06596a5b2092a202eacbadc6c08fa82775d';

export function isSimulationVersion(v: unknown): v is SimulationVersion {
  return typeof v === 'string' && Object.hasOwn(SIMULATION_VERSIONS, v);
}

/** How an engine behaves: its version and the corrections that version applies. */
export interface Behavior {
  readonly version: SimulationVersion;
  readonly corrections: readonly CorrectionId[];
  has(id: CorrectionId): boolean;
}

/** The behaviour of a version (the default when none is given). Throws on a version the engine does not know. */
export function behaviorOf(version: SimulationVersion = SIMULATION_VERSION): Behavior {
  if (!isSimulationVersion(version))
    throw new Error(
      `Unknown simulation version '${String(version)}'. Known: ${Object.keys(SIMULATION_VERSIONS).join(', ')}`,
    );
  const corrections = SIMULATION_VERSIONS[version];
  const set = new Set<CorrectionId>(corrections);
  return { version, corrections, has: (id) => set.has(id) };
}
