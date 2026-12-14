// The interactive page: creates the engine, the renderers, the dashboard, the scorecard and the controls, runs the
// legacy start-up sequence and the frame loop (legacy page script, top level and frame).
//
// Only the FixedStepDriver advances the simulation, plus the user actions the legacy page performed (stage changes,
// added vehicles and trains, tests started from the scorecard) and the start-up warm-up below. Rendering reads the
// simulation and never writes to it.
import { createThreeView, type ThreeView } from './rendering/three/render.ts';
import { VIEW_NAMES } from './rendering/three/camera.ts';
import { OverheadMap } from './rendering/overhead.ts';
import { createPalette, readTokens } from './rendering/palette.ts';
import { FixedStepDriver } from './simulation/clock.ts';
import { createSim, type Simulation } from './simulation/engine.ts';
import { FIXED } from './simulation/parameters.ts';
import type { SimulationVersion } from './simulation/version.ts';
import { createControls, scenarioLocked, type ViewOptions } from './ui/controls.ts';
import { Dashboard } from './ui/dashboard.ts';
import { lookup } from './ui/dom.ts';
import { Scorecard } from './ui/scorecard.ts';
import { wireCsvCopy } from './ui/study/study.ts';
import type { ReferenceOverlayHandle } from './ui/reference-overlay-panel.ts';
import type { ReferenceOverlayState } from './rendering/reference-overlay.ts';

export interface App {
  /** The engine the page renders and controls. */
  readonly sim: Simulation;
  /** The fixed-step clock (speed, pause). */
  readonly driver: FixedStepDriver;
  /** 'webgl' while the 3D scene runs, 'canvas' when the page fell back to the flat map. */
  readonly renderer: 'webgl' | 'canvas';
  readonly scorecard: Scorecard;
  /** Pauses or resumes, as the Pause/Play button does. */
  setPaused(paused: boolean): void;
  /**
   * What the reference-geometry overlay shows: undefined when the page was not asked for it or its module has not
   * loaded yet, null while no dataset is drawn (none loaded yet, or the flat map, where it is never drawn).
   */
  referenceOverlay(): ReferenceOverlayState | null | undefined;
}

export interface AppOptions {
  /** Behaviour version of the page's engine and of its scorecard runs (default SIMULATION_VERSION). */
  version?: SimulationVersion;
  /**
   * Draw a reference dataset over the 3D view, with its layer controls under the map (ui/reference-overlay-panel.ts):
   * the id of a dataset shipped with the page, or 'local' to choose a file. A read-only view; the engine reads no
   * reference dataset and does not know one is drawn.
   */
  overlay?: string;
}

/** Wires the page inside root (the element holding the page markup) and starts it. */
export function createApp(root: HTMLElement, opts: AppOptions = {}): App {
  const doc = root.ownerDocument;
  const $ = lookup(root);
  const sim = createSim({ version: opts.version });
  const S = sim.S;
  const driver = new FixedStepDriver(
    () => sim.step(),
    () => sim.K.dt,
  );
  const view: ViewOptions = { showOverlays: true };
  const mapCanvas = $<HTMLCanvasElement>('map');
  const box = $('mapbox');
  const C = createPalette();
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const overhead = new OverheadMap(mapCanvas, C, reduce);
  let three: ThreeView | null = null;
  /** The reference-geometry overlay, once its module has loaded (only with opts.overlay). */
  let reference: ReferenceOverlayHandle | null = null;
  /** Interpolation fraction for the 3D view; 1 until the first unpaused frame (legacy alphaI). */
  let alphaI = 1;
  let domT = 0;

  const scorecard = new Scorecard({
    $,
    sim,
    mapBox: box,
    reduceMotion: reduce,
    hooks: {
      watchStarted() {
        controls.setPaused(false);
        controls.setSpeed(12);
        controls.syncControls();
      },
      watchFinished() {
        controls.setSpeed(1);
        controls.syncControls();
      },
    },
  });
  const controls = createControls({ $, sim, driver, scorecard, view, three: () => three });
  wireCsvCopy(root);
  const dashboard = new Dashboard($, sim, () => scenarioLocked(sim, scorecard));

  function renderDom(): void {
    dashboard.render();
    scorecard.checkWatch();
  }
  function draw(): void {
    if (reference) reference.sync();
    if (three) three.render(alphaI, view.showOverlays);
    else overhead.draw(sim, view.showOverlays);
  }
  function frame(now: number): void {
    const gl = three;
    const wasPaused = driver.paused;
    const tick = driver.tick(
      now,
      gl
        ? () => {
            gl.snapshot();
          }
        : undefined,
    );
    if (!wasPaused) alphaI = tick.alpha;
    draw();
    if (now - domT > 180) {
      domT = now;
      renderDom();
    }
    requestAnimationFrame(frame);
  }
  /** Re-reads the design tokens and repaints the scene (after the web fonts load, for the canvas-drawn text). */
  function retheme(): void {
    readTokens(C, doc);
    if (three) three.applyScene(view.showOverlays);
  }

  // Start-up, in the legacy order.
  readTokens(C, doc);
  let glOk = false;
  try {
    three = createThreeView(
      { box, mapCanvas, views: $('views'), cap: $('cap'), labelLayer: $('labels'), K: sim.K },
      sim,
      view.showOverlays,
      {
        C,
        reduceMotion: reduce,
        showPressedView: (name) => {
          VIEW_NAMES.forEach((k) => {
            $('view-' + k).setAttribute('aria-pressed', k === name ? 'true' : 'false');
          });
        },
      },
    );
    glOk = !!three;
  } catch (e) {
    three = null;
    console.warn('WebGL scene unavailable, using the flat map.', e);
  }
  if (!glOk) {
    mapCanvas.hidden = false;
    root.querySelector('#gl')?.remove();
    $('views').hidden = true;
    $('cap').hidden = true;
    box.classList.add('flat');
  }
  if (opts.overlay) {
    // Loaded on demand: the default page downloads no reference dataset and gains no markup. The overlay is given
    // the stage through a getter and the lengths of the model's paths; it cannot reach the engine.
    const gl = three;
    const requested = opts.overlay;
    void import('./ui/reference-overlay-panel.ts').then((m) => {
      reference = m.mountReferenceOverlay({
        root,
        three: gl,
        stage: () => S.stage,
        extents: { W: sim.K.W, L: sim.K.L, templeExit: FIXED.templeExit },
        requested,
      });
    });
  }
  overhead.resize();
  window.addEventListener('resize', () => {
    overhead.resize();
    if (three) three.resize();
  });
  if (doc.fonts && doc.fonts.ready) void doc.fonts.ready.then(retheme);
  scorecard.start();
  controls.loneStart();
  S.flags.traffic = 3;
  S.profile = '2023PM';
  sim.advance(40);
  controls.syncControls();
  scorecard.render();
  renderDom();
  draw();
  scorecard.schedule([1, 2, 3, 4]);
  driver.start(performance.now());
  requestAnimationFrame(frame);

  return {
    sim,
    driver,
    renderer: glOk ? 'webgl' : 'canvas',
    scorecard,
    setPaused: controls.setPaused,
    referenceOverlay: () => (reference ? reference.state() : undefined),
  };
}
