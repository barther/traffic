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
import { IN_DEVELOPMENT, isSimulationVersion, SIMULATION_VERSION } from './simulation/version.ts';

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
// ?simulation=3.0.0 opens the version in development: the simulation on the geographic reconstruction of the site
// (docs/engineering/site-reconstruction.md), drawn in the reconstructed scene. The page says that the version is in
// development and that what moves on it is simulated. ?site=only shows the place alone and starts no simulation.
if (isSimulationVersion(asked) && IN_DEVELOPMENT.includes(asked)) {
  const version = asked;
  if (new URLSearchParams(location.search).get('site') === 'only')
    void import('./site/viewer.ts').then((m) => {
      Object.assign(globalThis, { sweetwaterSite: m.mountSiteViewer(root) });
    });
  else
    void import('./site/app.ts').then((m) => {
      const app = m.createSiteApp(root, version);
      Object.assign(globalThis, { sweetwater: { sim: app.sim, app }, sweetwaterSite: app.viewer });
    });
} else {
  startPage(root);
}

function startPage(root: HTMLElement): void {
  // ?overlay=<dataset> draws a reference dataset over the 3D view: the id of one shipped with the page, or "local" to
  // choose a file on this computer (docs/engineering/reference-geometry.md). It is a review aid; the simulation reads no
  // reference dataset.
  const overlay = new URLSearchParams(location.search).get('overlay');
  const app = createApp(root, {
    version: isSimulationVersion(asked) ? asked : undefined,
    overlay: overlay || undefined,
  });
  globalThis.sweetwater = { sim: app.sim, app };
  // ?models=check loads every converted visualization model, draws a frame of each and releases it again
  // (docs/engineering/model-assets.md). A test and review aid, downloaded only when asked for: the simulation does not
  // use the models and the page's vehicles are still built from boxes.
  if (new URLSearchParams(location.search).get('models') === 'check')
    void import('./ui/model-check.ts').then(async (m) =>
      Object.assign(globalThis.sweetwater!, { modelCheck: await m.runModelCheck(root) }),
    );
}
