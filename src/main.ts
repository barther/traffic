// Entry point of the interactive page: self-hosted fonts, the page stylesheet, then the app.
import '@fontsource/overpass/400.css';
import '@fontsource/overpass/600.css';
import '@fontsource/overpass/700.css';
import '@fontsource/overpass/800.css';
import '@fontsource/overpass-mono/400.css';
import '@fontsource/overpass-mono/600.css';
import './styles/app.css';
import './styles/versions.css';
import type { createApp, App } from './app.ts';
import type { Simulation } from './simulation/engine.ts';
import {
  isSimulationVersion,
  PAGE_SIMULATION_VERSION,
  SIMULATION_VERSION,
  VERSION_GEOMETRY,
  type SimulationVersion,
} from './simulation/version.ts';
import { mountVersionLinks } from './ui/versions.ts';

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
const params = new URLSearchParams(location.search);
// ?simulation=<version> opens the page on that behaviour version of the engine (1.0.0 reproduces the legacy engine,
// defects included). With none named the page opens PAGE_SIMULATION_VERSION, the simulation on the reconstructed site,
// except for the review aids that exist only on the earlier page (?overlay=, ?models=check), which keep opening it on
// SIMULATION_VERSION as they always did. An unknown version is ignored.
const asked = params.get('simulation');
if (asked !== null && !isSimulationVersion(asked))
  console.warn(`Unknown simulation version '${asked}': running the default, ${PAGE_SIMULATION_VERSION}.`);
const earlierAid = params.has('overlay') || params.get('models') === 'check';
const version: SimulationVersion = isSimulationVersion(asked)
  ? asked
  : earlierAid
    ? SIMULATION_VERSION
    : PAGE_SIMULATION_VERSION;
mountVersionLinks(root, version);
// The geographic versions (3.0.x) run on the reconstructed site, drawn in its own scene (docs/engineering/
// site-reconstruction.md); the page labels simulated traffic and the selected release.
// ?site=only shows the place alone and starts no simulation.
if (VERSION_GEOMETRY[version] === 'site') {
  const site = version;
  const view = params.get('view');
  const sheet = view === '2d';
  const fallback =
    !sheet && (site === '3.0.1' || site.startsWith('3.1.')) && params.get('site') !== 'only' && !webglAvailable();
  if ((sheet || fallback) && params.get('site') !== 'only') {
    if (fallback) {
      const note = document.createElement('p');
      note.id = 'version-fallback';
      note.className = 'version-note';
      note.textContent = '3D is unavailable on this device. The 2D map runs the same simulation ' + site + '.';
      root.querySelector('#versions')?.after(note);
    }
    void import('./site/view2d/app.ts').then((m) => {
      const app = m.createSheetApp(root, site);
      Object.assign(globalThis, { sweetwater: { sim: app.sim, app } });
    });
  } else if ((view === '4' || view === '5' || view === '5.1' || view === '5.2') && params.get('site') !== 'only') {
    const finish =
      view === '5.2'
        ? import('./view5/district.ts')
        : view === '5.1'
          ? import('./view5/piedmont.ts')
          : view === '5'
            ? import('./view5/daylight.ts')
            : undefined;
    if (params.get('embed') === '1') {
      void Promise.all([import('./view4/embed.ts'), finish]).then(([m, look]) => m.embedPage(root, site, look));
    } else {
      void Promise.all([import('./site/app.ts'), import('./view4/renderer.ts'), finish]).then(([m, view, look]) => {
        const app = m.createSiteApp(root, site, () => view.createRenderer({ look }));
        Object.assign(globalThis, { sweetwater: { sim: app.sim, app }, sweetwaterSite: app.viewer });
      });
    }
  } else if (params.get('site') === 'only')
    void import('./site/viewer.ts').then((m) => {
      Object.assign(globalThis, { sweetwaterSite: m.mountSiteViewer(root, { version: site }) });
    });
  else
    void import('./site/app.ts').then((m) => {
      const app = m.createSiteApp(root, site);
      Object.assign(globalThis, { sweetwater: { sim: app.sim, app }, sweetwaterSite: app.viewer });
    });
} else {
  void import('./app.ts').then((m) => startPage(root, version, m.createApp));
}

/** Whether a WebGL context can be made here. The probe context is released at once. */
function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function startPage(root: HTMLElement, version: SimulationVersion, mount: typeof createApp): void {
  // ?overlay=<dataset> draws a reference dataset over the 3D view: the id of one shipped with the page, or "local" to
  // choose a file on this computer (docs/engineering/reference-geometry.md). It is a review aid; the simulation reads no
  // reference dataset.
  const overlay = new URLSearchParams(location.search).get('overlay');
  const app = mount(root, { version, overlay: overlay || undefined });
  globalThis.sweetwater = { sim: app.sim, app };
  // ?models=check loads every converted visualization model, draws a frame of each and releases it again
  // (docs/engineering/model-assets.md). A test and review aid, downloaded only when asked for: the simulation does not
  // use the models and the page's vehicles are still built from boxes.
  if (new URLSearchParams(location.search).get('models') === 'check')
    void import('./ui/model-check.ts').then(async (m) =>
      Object.assign(globalThis.sweetwater!, { modelCheck: await m.runModelCheck(root) }),
    );
}
