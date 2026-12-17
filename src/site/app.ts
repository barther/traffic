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
import { FixedStepDriver } from '../simulation/clock.ts';
import { createSim, type Simulation } from '../simulation/engine.ts';
import type { SimulationVersion } from '../simulation/version.ts';
import { createControls, type ViewOptions } from '../ui/controls.ts';
import { Dashboard } from '../ui/dashboard.ts';
import { lookup } from '../ui/dom.ts';
import { wireCsvCopy } from '../ui/study/study.ts';
import { createLiveView, sitePaths, type LiveView } from './live.ts';
import { mountMovementPanel, type MovementPanel } from './movement-panel.ts';
import { mountSiteViewer, type SiteViewer, type SiteViewerOptions } from './viewer.ts';

/** Simulated seconds run before the page shows anything, so that the approaches are not empty (340 m at 11 m/s). */
export const SITE_WARM_UP = 120;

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

const noTests = (version: string): string =>
  `The acceptance tests are not run on simulation ${version} yet: their scripts are timed for the approach lengths of the earlier model geometry.`;

/** Wires the 3.0.0 page inside root (the element holding the page markup) and starts it. */
export function createSiteApp(
  root: HTMLElement,
  version: SimulationVersion,
  renderer?: SiteViewerOptions['renderer'],
): SiteApp {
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
  // The published study findings are below the simulator on this page too, with their results table.
  wireCsvCopy(root);
  $('note').textContent = noTests(version);
  scenarios(doc, $('lbl-fault'), sim);
  // The movement selector and the account of demand by movement, after the performance table (3.0.1 on).
  const movements = S.mv ? mountMovementPanel(doc, $('perf').closest('.panel') ?? $('perf'), sim) : null;
  doc.body.classList.add('site-live');
  const viewer = mountSiteViewer(root, { live: true, version, renderer });

  let live: LiveView | null = null;
  let alpha = 1;
  let domT = 0;
  viewer.loaded.then(
    ({ data, crossing }) => {
      live = createLiveView(sim, sitePaths(data.roadway), crossing, data.roadway);
      viewer.connect(() => live!.view(alpha));
    },
    // The viewer says on the page why the site did not load (no WebGL, a file that failed); nothing to connect.
    () => undefined,
  );

  function frame(now: number): void {
    const wasPaused = driver.paused;
    const tick = driver.tick(now);
    if (!wasPaused) alpha = tick.alpha;
    if (now - domT > 180) {
      domT = now;
      dashboard.render();
      movements?.render();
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

  return { sim, driver, renderer: 'webgl', viewer, live: () => live, movements, setPaused: controls.setPaused };
}

/**
 * The behavioural scenarios of 3.0.0, as two check boxes after the earlier page's own: each sets an option the
 * engine reads (K.abreast, K.preemptPermissive). Both are off unless ticked, and each says what it assumes.
 */
function scenarios(doc: Document, after: HTMLElement, sim: Simulation): void {
  const box = (id: string, title: string, hint: string, set: (on: boolean) => void): HTMLElement => {
    const label = doc.createElement('label');
    label.className = 'check';
    label.id = 'lbl-' + id;
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.addEventListener('change', () => set(input.checked));
    const text = doc.createElement('span');
    text.append(title, doc.createElement('br'));
    const small = doc.createElement('span');
    small.className = 'hint';
    small.textContent = hint;
    text.append(small);
    label.append(input, text);
    return label;
  };
  const flare = sim.G.flare;
  const abreast = box(
    'abreast',
    'Scenario: drivers stand two abreast in the southbound flare',
    flare
      ? `Off: one file, as marked. On: a right-turning car or motorcycle keeps to the right of the flare between the track and US 78 (${flare.width.toFixed(1)} m of pavement beside the file, ${(sim.K.xLine - flare.from).toFixed(1)} m long) and is not held by the file beside it. Behaviour, not a lane.`
      : 'This geometry has no flare.',
    (on) => {
      sim.K.abreast = on;
      sim.log(`Scenario ${on ? 'on' : 'off'}: two abreast in the southbound flare.`, 'ok');
    },
  );
  const permissive = box(
    'preempt-permissive',
    'Scenario: turns toward the crossing follow their signal faces during a train',
    'Off: the engine holds the eastbound left and the westbound right for as long as a train is called, whatever the faces show. On (stages 1 to 3): they turn on the flashing yellow arrow or the green ball when there is a gap and room beyond. An observation awaiting controller records.',
    (on) => {
      sim.K.preemptPermissive = on;
      sim.log(`Scenario ${on ? 'on' : 'off'}: turns toward the crossing follow their faces during preemption.`, 'ok');
    },
  );
  after.after(abreast, permissive);
}
