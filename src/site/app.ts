// The 3.0.x page: the simulation on the reconstructed site.
//
// The engine is the same engine as on the earlier page, at version 3.0.0 or 3.0.1 (the site geometry set), with the
// same controls, dashboard, event log and performance table, and from 3.0.1 the movement diagnostics
// (movement-panel.ts). What differs is the view: the site scene (viewer.ts) drawing
// the engine's state through live.ts, in place of the schematic 3D scene. Nothing here decides a signal, moves a
// vehicle or keeps a result: the fixed-step driver advances the engine, the view reads it.
//
// Not on this page yet, and the page says so: the acceptance tests. Their scripts are timed for the approach lengths
// of the earlier model geometry (docs/engineering/site-reconstruction.md), so their verdicts on this geometry would
// not mean what the table says they mean.
import type { FixedStepDriver } from '../simulation/clock.ts';
import type { Simulation } from '../simulation/engine.ts';
import type { SimulationVersion } from '../simulation/version.ts';
import type { MovementPanel } from './movement-panel.ts';
import { createSession } from './session.ts';
import { createLiveView, sitePaths, type LiveView } from './live.ts';
import { mountSiteViewer, type SiteViewer, type SiteViewerOptions } from './viewer.ts';

export interface SiteApp {
  readonly sim: Simulation;
  readonly driver: FixedStepDriver;
  readonly renderer: 'webgl';
  readonly viewer: SiteViewer;
  /** The engine's state as the scene draws it, once the site has loaded (null before). */
  live(): LiveView | null;
  /** The movement diagnostics, on a version that keeps the account of demand by movement (null otherwise). */
  readonly movements: MovementPanel | null;
  setPaused(paused: boolean): void;
}

/** Wires the 3.0.0 page inside root (the element holding the page markup) and starts it. */
export function createSiteApp(
  root: HTMLElement,
  version: SimulationVersion,
  renderer?: SiteViewerOptions['renderer'],
): SiteApp {
  const { sim, driver, movements, setPaused, start } = createSession(root, version);
  const viewer = mountSiteViewer(root, { live: true, version, renderer, planSource: sim });

  let live: LiveView | null = null;
  let alpha = 1;

  viewer.loaded.then(
    ({ data, crossing }) => {
      live = createLiveView(sim, sitePaths(data.roadway), crossing, data.roadway);
      viewer.connect(() => live!.view(alpha));
    },
    // The viewer says on the page why the site did not load (no WebGL, a file that failed); nothing to connect.
    () => undefined,
  );

  start((a) => {
    alpha = a;
  });
  return { sim, driver, renderer: 'webgl', viewer, live: () => live, movements, setPaused };
}
