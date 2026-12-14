// Version of the simulation engine's behaviour (not of the page or the package). It changes only when a change can
// alter a simulated result; the regression baselines and the study manifests record it.
//   1.0.0  Behaviour-preserving TypeScript migration of the legacy engine (legacy core SHA-256 bf0256c6...).
export const SIMULATION_VERSION = '1.0.0';

/** SHA-256 of the legacy engine text this version reproduces. */
export const LEGACY_CORE_SHA256 = 'bf0256c6f6c14cebd80fbbe71c5ae06596a5b2092a202eacbadc6c08fa82775d';
