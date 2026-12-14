// The 3.0.0 page: the simulation on the reconstructed site.
//
// The engine is the same engine as on the earlier page, at version 3.0.0 (the site geometry set), with the same
// controls, dashboard, event log and performance table. What differs is the view: the site scene (viewer.ts) drawing
// the engine's state through live.ts, in place of the schematic 3D scene. Nothing here decides a signal, moves a
// vehicle or keeps a result: the fixed-step driver advances the engine, the view reads it.
//
// Not on this page yet, and the page says so: the acceptance tests. Their scripts are timed for the approach lengths
// of the earlier model geometry (docs/engineering/site-reconstruction.md), so their verdicts on this geometry would
// not mean what the table says they mean.
import { FixedStepDriver } from '../simulation/clock.ts';
import { createSim, type Simulation } from '../simulation/engine.ts';
import type { SimulationVersion } from '../simulation/version.ts';
import { createControls, type ViewOptions } from '../ui/controls.ts';
import { Dashboard } from '../ui/dashboard.ts';
import { lookup } from '../ui/dom.ts';
import { createLiveView, sitePaths, type LiveView } from './live.ts';
import { mountSiteViewer, type SiteViewer } from './viewer.ts';

/** Simulated seconds run before the page shows anything, so that the approaches are not empty (340 m at 11 m/s). */
export const SITE_WARM_UP = 120;

export interface SiteApp {
  readonly sim: Simulation;
  readonly driver: FixedStepDriver;
  readonly renderer: 'webgl';
  readonly viewer: SiteViewer;
  /** The engine's state as the scene draws it, once the site has loaded (null before). */
  live(): LiveView | null;
  setPaused(paused: boolean): void;
}

const NO_TESTS =
  'The acceptance tests are not run on simulation 3.0.0 yet: their scripts are timed for the approach lengths of the earlier model geometry.';

/** Wires the 3.0.0 page inside root (the element holding the page markup) and starts it. */
export function createSiteApp(root: HTMLElement, version: SimulationVersion): SiteApp {
  const doc = root.ownerDocument;
  const $ = lookup(root);
  const sim = createSim({ version });
  const S = sim.S;
  const driver = new FixedStepDriver(
    () => sim.step(),
    () => sim.K.dt,
  );
  const view: ViewOptions = { showOverlays: false };
  // No scorecard on this page: the controls get one that holds no test and runs none.
  const scorecard = { watch: null, clearWatch: () => undefined, render: () => undefined, schedule: () => undefined };
  // The controls are wired before the viewer replaces the earlier page's map, whose view buttons they also look up.
  const controls = createControls({ $, sim, driver, scorecard, view, three: () => null });
  const dashboard = new Dashboard($, sim);
  $('note').textContent = NO_TESTS;
  doc.body.classList.add('site-live');
  const viewer = mountSiteViewer(root, { live: true });

  let live: LiveView | null = null;
  let alpha = 1;
  let domT = 0;
  void viewer.loaded.then(({ data, crossing }) => {
    live = createLiveView(sim, sitePaths(data.roadway), crossing);
    viewer.connect(() => live!.view(alpha));
  });

  function frame(now: number): void {
    const wasPaused = driver.paused;
    const tick = driver.tick(now);
    if (!wasPaused) alpha = tick.alpha;
    if (now - domT > 180) {
      domT = now;
      dashboard.render();
    }
    requestAnimationFrame(frame);
  }

  // Start-up, as on the earlier page: the 2023 PM design hour, the tracked southbound car, a warm-up.
  controls.loneStart();
  S.flags.traffic = 3;
  S.profile = '2023PM';
  sim.advance(SITE_WARM_UP);
  controls.syncControls();
  dashboard.render();
  driver.start(performance.now());
  requestAnimationFrame(frame);

  return { sim, driver, renderer: 'webgl', viewer, live: () => live, setPaused: controls.setPaused };
}
