// Entry point of the interactive page: self-hosted fonts, the page stylesheet, then the app.
import '@fontsource/overpass/400.css';
import '@fontsource/overpass/600.css';
import '@fontsource/overpass/700.css';
import '@fontsource/overpass/800.css';
import '@fontsource/overpass-mono/400.css';
import '@fontsource/overpass-mono/600.css';
import './styles/app.css';
import { createApp, type App } from './app.ts';
import type { Simulation } from './simulation/engine.ts';
import { isSimulationVersion, SIMULATION_VERSION } from './simulation/version.ts';

declare global {
  /**
   * Test and debug hook: the engine the page renders (`sim`, the same object, so its state can be read) and the app
   * (`app.setPaused(true)` pauses exactly as the Pause button does; `app.driver.speed` is the playback speed). Used by
   * the Playwright browser tests. Reading it changes nothing; writing to the simulation through it bypasses the page.
   */
  var sweetwater: { sim: Simulation; app: App } | undefined;
}

const root = document.querySelector<HTMLElement>('.wrap');
if (!root) throw new Error('Page markup missing (.wrap)');
// ?simulation=<version> runs the page on another behaviour version of the engine (1.0.0 reproduces the legacy engine,
// defects included). An unknown version is ignored: the page runs the default.
const asked = new URLSearchParams(location.search).get('simulation');
if (asked !== null && !isSimulationVersion(asked))
  console.warn(`Unknown simulation version '${asked}': running the default, ${SIMULATION_VERSION}.`);
// ?overlay=traced draws the traced reference geometry over the 3D view (docs/engineering/traced-geometry.md). It is a
// review aid: a tracing over imagery, not a survey, and the simulation does not use it.
const overlay = new URLSearchParams(location.search).get('overlay');
if (overlay !== null && overlay !== 'traced') console.warn(`Unknown overlay '${overlay}': none is drawn.`);
const app = createApp(root, {
  version: isSimulationVersion(asked) ? asked : undefined,
  overlay: overlay === 'traced' ? 'traced' : undefined,
});
globalThis.sweetwater = { sim: app.sim, app };
