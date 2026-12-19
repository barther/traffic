// The page's controls (legacy setSpeed, syncControls, loneStart, chooseStage, send, applyPlan, PLAN_LIST and the
// event handlers): stage buttons, pause, speed, restart, the halt box's restart, the send-vehicle and train buttons,
// the traffic, demand and timing-plan menus, the blocked-exit and detector-failure checkboxes, the recall slider, the
// camera-view and zoom buttons and the detection-overlay checkbox.
//
// These handlers are the user actions the legacy page performed on the engine (set the stage, add a vehicle or a
// train, set a flag or a plan parameter); the simulation itself only advances in the frame loop (app.ts).
import { pathATiming } from '../simulation/path-a.ts';
import pathTiming from '../../data/timing/path-a.json' with { type: 'json' };
import defaults from '../../data/timing/controller-defaults.json' with { type: 'json' };
import pagePlans from '../../data/timing/page-plans.json' with { type: 'json' };
import type { FixedStepDriver } from '../simulation/clock.ts';
import type { Simulation } from '../simulation/engine.ts';
import type { AddOptions, VehicleTypeName } from '../simulation/types.ts';
import { VIEW_NAMES } from '../rendering/view-names.ts';
import type { ThreeView } from '../rendering/three/render.ts';
import type { Lookup } from './dom.ts';
import type { Scorecard } from './scorecard.ts';

/** A timing plan of the plan menu (data/timing/page-plans.json). */
export interface PagePlan {
  id: string;
  name: string;
  /** Maximum greens, s: US 78, southbound, northbound left (whole northbound phase when split), Temple, US 78 lefts. */
  max: number[];
  split: boolean;
  noSBL?: boolean;
  noSL?: boolean;
  noTW?: boolean;
  twHold?: boolean;
  nlProt?: boolean;
}

export const PLAN_LIST: readonly PagePlan[] = pagePlans.plans;

// KI-77: the option label and applied cap must agree. Explicit study plans remain unchanged.
export function menuPlan(plan: PagePlan, behavior?: Simulation['behavior']): PagePlan {
  const floor = defaults.parameters.templeMax.value;
  if (!behavior?.has('KI-77') || plan.max[3] >= floor) return plan;
  const max = plan.max.slice();
  max[3] = floor;
  return { ...plan, max, name: plan.name.replace(plan.max.join('/'), max.join('/')) };
}

/**
 * Applies a menu plan to the engine's constants, preserving the legacy Sweetwater rules: K.swMax=Math.max(28,max[1]), and a
 * plan that is not split sets K.nlMax and leaves K.nbMax as a previous split plan left it (legacy inventory items 3, 4).
 */
export function applyPlan(K: Simulation['K'], id: string, behavior?: Simulation['behavior']): void {
  if (behavior?.has('KI-85') && (id === 'A2023AM' || id === 'A2023PM')) {
    Object.assign(K, pathATiming(id.slice(1), behavior.has('KI-86')));
    return;
  }
  let pl = PLAN_LIST[0];
  for (let i = 0; i < PLAN_LIST.length; i++) if (PLAN_LIST[i].id === id) pl = PLAN_LIST[i];
  pl = menuPlan(pl, behavior);
  K.mainMax = pl.max[0];
  K.entryMax = pl.max[1];
  K.swMax = Math.max(28, pl.max[1]);
  if (pl.split) K.nbMax = pl.max[2];
  else K.nlMax = pl.max[2];
  K.templeMax = pl.max[3];
  K.leftMax = pl.max[4];
  K.split = !!pl.split;
  K.noSBL = !!pl.noSBL;
  K.noSL = !!pl.noSL;
  K.noTW = !!pl.noTW;
  K.twHold = !!pl.twHold;
  K.nlProt = !!(pl.noSBL || pl.nlProt);
}

/** Display options shared by the controls and the renderers. */
export interface ViewOptions {
  /** Detection overlays on the map (legacy showOv). */
  showOverlays: boolean;
}

export interface ControlsOptions {
  $: Lookup;
  sim: Simulation;
  driver: FixedStepDriver;
  /** The scorecard, as far as the controls use it (a page that runs no acceptance tests gives one that does nothing). */
  scorecard: Pick<Scorecard, 'watch' | 'clearWatch' | 'render' | 'schedule'>;
  view: ViewOptions;
  /** The 3D view, once built (null while building it or when WebGL is unavailable). */
  three: () => Pick<ThreeView, 'camera'> | null;
}

export interface Controls {
  setSpeed(n: number): void;
  setPaused(paused: boolean): void;
  syncControls(): void;
  /** Adds the tracked southbound test car every stage starts with. */
  loneStart(): void;
  chooseStage(n: number): void;
}

const SPEEDS = [1, 4, 12];

/** Whether a scorecard test is running on the map with its scenario controls locked (KI-33, 2.0.0 and later). */
export function scenarioLocked(sim: Simulation, scorecard: Pick<Scorecard, 'watch'>): boolean {
  return sim.behavior.has('KI-33') && scorecard.watch != null;
}

export function createControls(o: ControlsOptions): Controls {
  const { $, sim, driver, scorecard, view } = o;
  const S = sim.S;
  const K = sim.K;

  function setSpeed(n: number): void {
    driver.speed = n;
    SPEEDS.forEach((k) => {
      $('speed-' + k).setAttribute('aria-pressed', k === n ? 'true' : 'false');
    });
  }
  function setPaused(paused: boolean): void {
    driver.paused = paused;
    $('pause').textContent = paused ? 'Play' : 'Pause';
  }
  // KI-33 (versions that correct it): while a scorecard test runs on the map, the controls that would change its
  // scenario are disabled (scenarioLocked), so the verdict written into the cell is about the test the scorecard
  // defines. The view, speed, pause, stage and restart controls stay live; a stage change or restart ends the test.
  // The dashboard keeps the train buttons disabled by the same rule (src/ui/dashboard.ts).
  const SCENARIO = ['send-car', 'send-moto', 'send-bus', 'send-nb', 'send-train', 'send-train-w'];
  const SETTINGS = ['traffic', 'load', 'plan', 'block', 'recall'];
  const automatic = () => sim.behavior.has('KI-85') && S.stage === 4;
  let previousPlan: string | undefined;
  function syncControls(): void {
    const st = S.stage;
    const locked = scenarioLocked(sim, scorecard);
    for (let i = 1; i <= 4; i++) $('stage-' + i).setAttribute('aria-pressed', i === st ? 'true' : 'false');
    $<HTMLButtonElement>('send-tl').disabled = st !== 4 || locked;
    $<HTMLButtonElement>('send-tr').disabled = st !== 4 || locked;
    $<HTMLInputElement>('fault').disabled = st < 3 || locked;
    $('lbl-fault').classList.toggle('off', st < 3);
    for (const id of SCENARIO) $<HTMLButtonElement>(id).disabled = locked;
    for (const id of SETTINGS) $<HTMLInputElement | HTMLSelectElement>(id).disabled = locked;
    if (automatic()) {
      previousPlan ??= plan.value;
      let option = plan.querySelector<HTMLOptionElement>('option[value="path-a"]');
      if (!option) {
        option = new Option('', 'path-a');
        plan.add(option);
      }
      option.text =
        'Proposed ' +
        (S.profile === '2023AM' ? 'AM' : 'PM') +
        ' · ' +
        [K.mainMax, K.entryMax, K.nlMax, K.templeMax, K.leftMax].join('/');
      if (sim.behavior.has('KI-92') && sim.behavior.has('KI-91')) {
        option.text += ' · queue-responsive timing';
      } else if (sim.behavior.has('KI-91')) {
        const caps = pathTiming.ordinary;
        option.text +=
          ' · ' +
          caps.cycle +
          ' s target · ordinary side targets ' +
          [
            caps.entryMax,
            caps.nlMax,
            S.profile === '2023AM' ? caps.templeAM : caps.templeMax,
            S.profile === '2023AM' ? caps.leftAM : caps.leftPM,
          ].join('/');
      }
      plan.value = option.value;
      plan.disabled = true;
    } else if (previousPlan !== undefined) {
      plan.querySelector('option[value="path-a"]')?.remove();
      plan.value = previousPlan;
      previousPlan = undefined;
    }
    $<HTMLSelectElement>('traffic').value = S.flags.traffic === 3 ? 'p:' + S.profile : String(S.flags.traffic);
    $<HTMLSelectElement>('load').value = String(S.load || 1);
  }
  function loneStart(): void {
    sim.add('SB', 'car', { cautious: true, tracked: true });
  }
  function chooseStage(n: number): void {
    scorecard.clearWatch();
    sim.setStage(n);
    loneStart();
    syncControls();
    scorecard.render();
  }

  [1, 2, 3, 4].forEach((n) => {
    $('stage-' + n).addEventListener('click', () => {
      chooseStage(n);
    });
  });
  $('pause').addEventListener('click', () => {
    setPaused(!driver.paused);
  });
  SPEEDS.forEach((n) => {
    $('speed-' + n).addEventListener('click', () => {
      setSpeed(n);
    });
  });
  $('restart').addEventListener('click', () => {
    chooseStage(S.stage);
  });
  $('halt-reset').addEventListener('click', () => {
    chooseStage(S.stage);
  });
  function send(path: string, type: VehicleTypeName, opts?: AddOptions): void {
    if (!sim.add(path, type, opts)) sim.log('No room to add that vehicle yet. Try again in a moment.', 'warn');
  }
  $('send-car').addEventListener('click', () => {
    send('SB', 'car', { cautious: true, tracked: true });
  });
  $('send-moto').addEventListener('click', () => {
    send('SB', 'moto', { cautious: true, tracked: true });
  });
  $('send-bus').addEventListener('click', () => {
    send('SB', 'bus', { cautious: true, tracked: true });
  });
  $('send-nb').addEventListener('click', () => {
    send('NB', 'car');
  });
  $('send-tl').addEventListener('click', () => {
    send('TL', 'car');
  });
  $('send-tr').addEventListener('click', () => {
    send('TR', 'car');
  });
  $('send-train').addEventListener('click', () => {
    sim.addTrain(1);
  });
  $('send-train-w').addEventListener('click', () => {
    sim.addTrain(-1);
  });
  const traffic = $<HTMLSelectElement>('traffic');
  traffic.addEventListener('change', () => {
    if (traffic.value.indexOf('p:') === 0) {
      S.profile = traffic.value.slice(2);
      S.flags.traffic = 3;
      if (automatic()) chooseStage(S.stage);
    } else S.flags.traffic = +traffic.value;
  });
  const load = $<HTMLSelectElement>('load');
  load.addEventListener('change', () => {
    S.load = +load.value;
  });
  // Timing plans: maximum greens in seconds for US 78, southbound, northbound left (the whole northbound phase when
  // split), Temple and US 78 lefts.
  const plan = $<HTMLSelectElement>('plan');
  {
    let h = '';
    for (let i = 0; i < PLAN_LIST.length; i++)
      h += '<option value="' + PLAN_LIST[i].id + '">' + menuPlan(PLAN_LIST[i], sim.behavior).name + '</option>';
    plan.innerHTML = h;
  }
  plan.addEventListener('change', () => {
    applyPlan(K, plan.value, sim.behavior);
    // KI-49 (versions that correct it): the stage restarts under the plan chosen, so that a plan which prohibits a
    // movement applies to every vehicle; the legacy page changed the plan under the vehicles already there.
    if (sim.behavior.has('KI-49')) chooseStage(S.stage);
    sim.log('Timing plan: ' + plan.options[plan.selectedIndex].text + '.', 'ok');
  });
  const block = $<HTMLInputElement>('block');
  block.addEventListener('change', () => {
    S.flags.blocked = block.checked;
    sim.log(
      block.checked ? 'Exit past US 78 is blocked.' : 'Exit past US 78 has cleared.',
      block.checked ? 'warn' : 'ok',
    );
  });
  const fault = $<HTMLInputElement>('fault');
  fault.addEventListener('change', () => {
    S.flags.fault = fault.checked;
    sim.log(
      fault.checked ? 'Upstream detection has failed.' : 'Upstream detection restored.',
      fault.checked ? 'warn' : 'ok',
    );
  });
  // The recall slider re-runs the stage 2 column of the scorecard, 250 ms after the last change.
  let recT: ReturnType<typeof setTimeout> | undefined;
  const recall = $<HTMLInputElement>('recall');
  recall.addEventListener('input', () => {
    S.recallMin = +recall.value;
    $('recall-val').textContent = recall.value + ' s';
    clearTimeout(recT);
    recT = setTimeout(() => {
      scorecard.schedule([2]);
    }, 250);
  });
  VIEW_NAMES.forEach((k) => {
    $('view-' + k).addEventListener('click', () => {
      const three = o.three();
      if (three) three.camera.setView(k);
    });
  });
  const overlays = $<HTMLInputElement>('overlays');
  overlays.addEventListener('change', () => {
    view.showOverlays = overlays.checked;
  });
  $('zoom-in').addEventListener('click', () => {
    o.three()?.camera.zoom(0.8);
  });
  $('zoom-out').addEventListener('click', () => {
    o.three()?.camera.zoom(1.25);
  });

  return { setSpeed, setPaused, syncControls, loneStart, chooseStage };
}
