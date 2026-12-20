import { PAGE_SIMULATION_VERSION } from '../simulation/version.ts';
import { GRP } from '../simulation/routing.ts';
import { createSim } from '../simulation/engine.ts';
import { FixedStepDriver } from '../simulation/clock.ts';
import { PROFILE_KEYS } from '../simulation/demand.ts';
import { TRAIN_OBSERVATIONS } from '../simulation/train-observations.ts';
import { displayedIndications } from '../signals/display.ts';
import { callObservedTrain } from '../signals/preemption.ts';
import { menuPlan, PLAN_LIST } from '../ui/controls.ts';
import type { mountStory } from '../view4/embed.ts';
import { applyWorkspacePlan, proposedId, proposedPlan, connectMap, clock, mapPanel, warm } from './model.ts';
import { safetyRows } from './safety.ts';
import { map, studyMark } from './shell.ts';

const root = document.querySelector<HTMLElement>('.workspace')!;
const query = new URLSearchParams(location.search);
const get = (id: string) => document.getElementById(id)!;
const control = (id: string) => get(id) as HTMLInputElement;
const value = (id: string) => control(id).value;
const on = (id: string) => control(id).checked;
const group = (attr: string, choices: string[]) =>
  choices.map((label, i) => `<button data-${attr}="${i}">${label}</button>`).join('');
const option = (id: string, label: string) => `<option value="${id}">${label}</option>`;
const check = (id: string, label: string, checked = false) =>
  `<label><input id="${id}" type="checkbox" ${checked ? 'checked' : ''}>${label}</label>`;
const names = ['Existing signal', 'Minimum recall', 'Detection pilot', 'Unified signal'];
const vehicles = [
  ['Car', 'SB', 'car'],
  ['Bus', 'SB', 'bus'],
  ['Motorcycle', 'SB', 'moto'],
  ['Temple left', 'TL', 'car'],
  ['Temple right', 'TR', 'car'],
  ['WB-67', 'TR', 'semi'],
] as const;
const filters = ['All', 'Signals', 'Rail', 'Detectors', 'Safety'];
const engine = () => createSim({ version: PAGE_SIMULATION_VERSION });
let sim = engine();
let baseCounters = { ...sim.S.counters };
root.insertAdjacentHTML(
  'beforeend',
  `<div class="desk"><details id="setup"><summary>Scenario setup</summary>
<h2>Presets</h2>
<div class="presets" role="group" aria-label="Presets">
<button data-preset="am">Proposed · AM</button>
<button data-preset="train">Proposed · PM + T3</button>
<button data-preset="existing">Existing · AM</button>
<button data-preset="fault">Proposed · Detector fault</button>
</div>
<h2>Signal arrangement</h2><div class="stages">${names.map((label, i) => `<button data-stage="${i + 1}">0${i + 1} · ${label}</button>`).join('')}</div>
<label>Traffic demand<select id="profile">${PROFILE_KEYS.map((p) => option(p, p + ' · GDOT design hour')).join('')}${option('light', 'Light · synthetic')}${option('heavy', 'Heavy · synthetic')}${option('none', 'None')}</select></label>
<label>Timing plan · max green, s<select id="plan">${PLAN_LIST.map((p) => option(p.id, menuPlan(p, sim.behavior).name)).join('')}${['2023AM', '2023PM'].map((p) => option(proposedId(p), proposedPlan(p))).join('')}</select></label>
<div class="seed"><label>Seed<input type="number" min="0" max="4294967295" id="seed"></label><label>Warm-up (s)<input id="t" type="number" min="0" max="3600"></label></div>
<label>Train scenario<select id="train">${TRAIN_OBSERVATIONS.map((t) => option(t.id, `${t.id} · ${t.direction} · ${t.speedMph} mph`)).join('')}</select></label>
<div class="inject"><button id="send">Send this train</button><button id="next">Next from seed</button></div>
<h2>Faults and behaviour</h2>${check('fault', 'Fail upstream detection (3–4)')}${check('block', 'Block exit past US 78')}${check('abreast', 'Two abreast at the flare')}${check('preemptPermissive', 'Permissive turns during preemption')}
<h2>Send a vehicle</h2><div class="inject">${group(
    'vehicle',
    vehicles.map((v) => v[0]),
  )}</div></details>
<section class="center"><div class="tools"><button data-view="4">3D · View 4.0</button><button data-view="2d">2D overhead</button><div id="layers">${check('detection', 'Detection', true)}${check('zone', 'Clear zone', true)}${check('aerial', 'Aerial photo')}</div></div>
<div class="tools"><button id="pause">Pause</button><button id="restart">Restart stage</button>${[1, 4, 12].map((s) => `<button data-speed="${s}">${s}×</button>`).join('')}<time id="clock">0:00</time></div>
<div class="viewport">${map('Workspace')}<div id="world" hidden></div><div id="message" role="status"></div></div>
<div id="faces"></div><p id="controller"></p></section>
<aside><h2>Stopped right now ${studyMark('Simulated')}</h2><div id="counts"></div><small><span id="active-count"></span>Stopped below 0.05 m/s. Standstill is continuous. Total wait includes earlier stops.</small>
<h2>Safety counters · since warm-up</h2><div id="checks"></div>
<p class="bad" id="halt" role="alert"></p>
<small>“Vehicles served” counts southbound traffic only. The study reports all approaches.</small>
<a href="/study/findings">Read ${sim.version} findings &amp; archived audits →</a>
<h2>Scenario link</h2><input aria-label="Scenario URL" id="url" readonly><button id="copy">Copy scenario link</button><small>Restores setup and warm-up. Live vehicle injections and elapsed playback are excluded.</small></aside></div>
<section class="events"><div class="tools"><h2>Event log · this run</h2>${group('category', filters)}</div><ol id="events"></ol></section>`,
);
(get('setup') as HTMLDetailsElement).open = innerWidth >= 850;
const field = (id: string, initial: string) => {
  control(id).value = query.get(id) ?? initial;
  if (!value(id)) control(id).value = initial;
};
let stage = Number(query.get('stage'));
if (![1, 2, 3, 4].includes(stage)) stage = 4;
field('profile', '2023AM');
field('plan', 'placeholder');
field('seed', '20261212');
field('t', '300');
field('train', 'T3');
const flags = ['fault', 'block', 'abreast', 'preemptPermissive'],
  layers = ['detection', 'zone', 'aerial'];
for (const key of [...flags, ...layers])
  if (query.has(key)) control(key).checked = ['true', '1'].includes(query.get(key)!);
let view = query.get('view') === '4' ? '4' : '2d';
let category = Number(query.get('category')) || 0;
if (!filters[category]) category = 0;
const initialTrain = query.get('train');
let dispatch = query.get('dispatch') ?? (initialTrain === value('train') ? 'selected' : 'none');
let run = connectMap(sim),
  alpha = 1,
  loading = true,
  generation = 0;
const panel = mapPanel(root.querySelector<HTMLElement>('.map')!);
const world = get('world');
// Keep display-only changes out of the simulation log and sample at each fixed step.
const samples: { t: number; text: string; category: number }[] = [];
let faces = '',
  calls = '';
function note(category: number, text: string) {
  samples.push({ category, text, t: sim.S.t });
  if (samples.length > 100) samples.shift();
}
const driver = new FixedStepDriver(
  () => {
    sim.step();
    const shown = Object.entries(displayedIndications(sim.S))
      .filter(([k, v]) => k !== 'ML' && v && (sim.behavior.has('KI-94') || (k !== 'EBT' && k !== 'WBT')))
      .map(([k, v]) => k + ' ' + (v === 'F' ? 'FY' : v))
      .join(' · ');
    if (shown !== faces) {
      faces = shown;
      note(1, shown);
    }
    const active =
      Object.entries(sim.S.calls)
        .filter(([, value]) => value)
        .map(([k]) => k.toUpperCase())
        .join(', ') || 'none';
    if (active !== calls) {
      calls = active;
      note(3, 'Active calls · ' + calls);
    }
  },
  () => sim.K.dt,
);
driver.paused = query.get('pause') === '1';
const speed = Number(query.get('speed'));
driver.speed = [1, 4, 12].includes(speed) ? speed : 1;
const buttons = (attr: string) => root.querySelectorAll<HTMLButtonElement>(`button[data-${attr}]`);
const pressed = (attr: string, val: string | number) =>
  buttons(attr).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === String(val))));
function sync() {
  pressed('stage', stage);
  pressed('view', view);
  pressed('speed', driver.speed);
  pressed('category', category);
  get('pause').textContent = driver.paused ? 'Resume' : 'Pause';
  get('scenario').textContent =
    `Stage ${stage} · ${names[stage - 1]} · ${value('profile')} · plan ${value('plan')} · seed ${value('seed')}`;
  const u = new URL('/simulation', location.origin);
  const q = u.searchParams;
  for (const [key, v] of Object.entries({
    simulation: sim.version,
    view,
    stage,
    speed: driver.speed,
    pause: Number(driver.paused),
    category,
    dispatch,
  }))
    q.set(key, String(v));
  for (const key of ['profile', 'plan', 'seed', 't', 'train']) q.set(key, value(key));
  for (const key of [...flags, ...layers]) q.set(key, on(key) ? '1' : '0');
  control('url').value = u.href;
  history.replaceState(null, '', u);
  for (const b of buttons('vehicle')) b.disabled = loading;
  control('send').disabled = control('next').disabled = loading || !!sim.S.pre;
  control('train').disabled = !!sim.S.pre;
  control('fault').disabled = stage < 3;
}
function applyOptions() {
  sim.S.flags.fault = stage >= 3 && on('fault');
  sim.S.flags.blocked = on('block');
  sim.K.abreast = on('abreast');
  sim.K.preemptPermissive = on('preemptPermissive');
}
let story: ReturnType<typeof mountStory> | undefined;
let mounting = false;
async function renderView() {
  world.hidden = view !== '4' || loading;
  root.querySelector<HTMLElement>('.map')!.hidden = !world.hidden;
  get('layers').hidden = !world.hidden;
  sync();
  if (view !== '4' || mounting || loading) return;
  mounting = true;
  try {
    if (!story) {
      get('message').textContent = 'Preparing the reconstructed site…';
      const { mountStory } = await import('../view4/embed.ts');
      if (world.hidden) return;
      story = mountStory(world, sim, () => alpha);
      const camera = await story.ready;
      camera.scroll('hero');
      camera.frame(0);
      camera.interactive();
    }
    await story.bind(sim);
    if (!loading)
      get('message').textContent = sim.S.pre ? 'Train ' + sim.S.trains.at(-1)?.obs + ' · preemption active' : '';
  } catch {
    view = '2d';
    world.hidden = true;
    root.querySelector<HTMLElement>('.map')!.hidden = false;
    get('layers').hidden = false;
    get('message').textContent = '3D unavailable. Showing this run in 2D.';
    buttons('view')[0].disabled = true;
    sync();
  } finally {
    mounting = false;
  }
}
function dispatchTrain(random: boolean) {
  const accepted = random ? sim.addTrain() : callObservedTrain(sim.context, value('train'));
  if (accepted) {
    dispatch = random ? 'random' : 'selected';
    get('message').textContent = 'Train ' + sim.S.trains.at(-1)?.obs + ' · preemption started';
    sync();
  }
}
function draw() {
  if (world.hidden) panel(run, alpha).overlays(on('detection'), on('zone'), on('aerial'));
  get('clock').textContent = clock(sim.S.t);
}
async function restart() {
  const id = ++generation;
  if (story) world.hidden = true;
  loading = true;
  for (const key of ['seed', 't'])
    if (!control(key).validity.valid || !value(key)) control(key).value = key === 'seed' ? '20261212' : '300';
  sim = engine();
  sim.S.seed = Number(value('seed'));
  const profile = value('profile');
  const synthetic = ['none', 'light', 'heavy'].indexOf(profile);
  if (synthetic < 0) sim.S.profile = profile;
  sim.setStage(stage);
  // The dual-ring controller loads its own maxima and protected movements at stage entry.
  const plan = get('plan') as HTMLSelectElement;
  for (const option of plan.options) option.hidden = option.value.startsWith('path') !== (stage === 4);
  plan.disabled = stage === 4;
  if (stage === 4) plan.value = proposedId(sim.S.profile);
  else {
    if (plan.value.startsWith('path')) plan.value = 'placeholder';
    applyWorkspacePlan(sim, plan.value);
  }
  // The legacy traffic level 0 retains US 78 through traffic. None is manual only.
  sim.S.flags.external = profile === 'none';
  sim.S.flags.traffic = synthetic < 0 ? 3 : synthetic;
  if (synthetic < 0) {
    // Reproduce the campaign and survey sheet's documented design-hour start.
    sim.add('SB', 'car', { cautious: true, tracked: true });
  }
  applyOptions();
  run = connectMap(sim);
  alpha = 1;
  driver.clear();
  get('message').textContent = 'Preparing the selected scenario…';
  samples.length = 0;
  faces = '';
  calls = '';
  get('checks').textContent = 'Warming up…';
  get('halt').textContent = '';
  get('active-count').textContent = '';
  get('counts').textContent = get('events').textContent = get('faces').textContent = get('controller').textContent = '';
  void renderView();
  draw();
  if (!(await warm([run], () => generation !== id, draw, Number(value('t')))) || id !== generation) return;
  // Sample only this generation, before a preset train or the first playback step.
  baseCounters = { ...sim.S.counters };
  loading = false;
  last = -Infinity;
  lastStats = -Infinity;
  get('message').textContent = '';
  if (dispatch === 'selected' || dispatch === 'random') dispatchTrain(dispatch === 'random');
  void renderView();
  draw();
  stats();
}
function safety() {
  const { counters, halt } = sim.S;
  get('checks').innerHTML = safetyRows(stage, counters, baseCounters)
    .map(({ label, value, warning }) => `<div${warning ? ' class="bad"' : ''}>${label}<b>${value}</b></div>`)
    .join('');
  get('halt').textContent = halt ? 'Run halted · ' + halt : '';
}
function stats() {
  if (loading) return;
  safety();
  const S = sim.S;
  const stopped = S.veh.filter((v) => v.v < 0.05);
  const groups = [
    'Southbound',
    'Northbound',
    'Northbound left',
    'US 78 through',
    'US 78 left',
    'US 78 right',
    'Temple',
  ];
  const rows = [
    ['All approaches', stopped.length],
    ...groups.map((group) => [group, stopped.filter((v) => GRP[v.path] === group).length]),
    ['Longest standstill', stopped.reduce((a, v) => Math.max(a, v.st), 0).toFixed(1) + ' s'],
    ['Longest total wait', S.veh.reduce((a, v) => Math.max(a, v.w), 0).toFixed(1) + ' s'],
    ['Pending arrivals', S.pend.length],
  ];
  get('active-count').textContent = `Vehicles in model · ${S.veh.length}. `;
  get('counts').innerHTML = rows.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('');
  get('faces').innerHTML = Object.entries(displayedIndications(S))
    .filter(([key, state]) => key !== 'ML' && state && (sim.behavior.has('KI-94') || (key !== 'EBT' && key !== 'WBT')))
    .map(
      ([k, state]) =>
        `<div><b data-face="${state}">${state === 'F' ? 'FY' : state}</b>${k === 'M' ? (sim.behavior.has('KI-94') ? 'EBR' : 'US 78') : k}</div>`,
    )
    .join('');
  get('controller').textContent = 'Controller · ' + (S.halt ?? sim.reason().text);
  const events = [
    ...samples,
    ...S.log.map((l) => ({
      ...l,
      category:
        l.kind === 'bad' || /alarm|zone|stall|block/i.test(l.text)
          ? 4
          : /rail|train|crossing|gate/i.test(l.text)
            ? 2
            : /detect|recall|loop|fault/i.test(l.text)
              ? 3
              : 1,
    })),
  ].sort((a, b) => b.t - a.t);
  get('events').replaceChildren(
    ...events
      .filter((l) => !category || category === l.category)
      .slice(0, 60)
      .map((l) => {
        const li = document.createElement('li');
        li.textContent = clock(l.t) + '  ·  ' + filters[l.category] + '  ·  ' + l.text;
        return li;
      }),
  );
  if (!get('events').childElementCount) get('events').textContent = 'No matching events yet.';
  if (!S.pre && !loading && control('send').disabled) {
    dispatch = 'none';
    get('message').textContent = '';
    sync();
  }
}
root.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.preset) {
    stage = d.preset === 'existing' ? 1 : 4;
    const train = d.preset === 'train';
    control('profile').value = train ? '2023PM' : '2023AM';
    control('plan').value = 'placeholder';
    control('seed').value = '20261212';
    control('t').value = '300';
    control('train').value = 'T3';
    dispatch = train ? 'selected' : 'none';
    for (const key of flags) control(key).checked = key === 'fault' && d.preset === 'fault';
    void restart();
    return;
  }
  if (d.stage) {
    stage = Number(d.stage);
    dispatch = 'none';
    void restart();
    return;
  }
  if (d.view) {
    view = d.view;
    if (!loading) get('message').textContent = '';
    void renderView();
    return;
  }
  if (d.speed) driver.speed = Number(d.speed);
  if (d.category) {
    category = Number(d.category);
    stats();
  }
  if (d.vehicle) {
    const [name, path, type] = vehicles[Number(d.vehicle)];
    const added = sim.add(path, type, path === 'SB' ? { tracked: true, cautious: true } : undefined);
    const msg = added ? name + ' added' : 'No room to add ' + name + ' yet.';
    note(4, msg);
    get('message').textContent = msg;
  }
  switch (b.id) {
    case 'restart':
      void restart();
      return;
    case 'pause':
      driver.paused = !driver.paused;
      break;
    case 'send':
    case 'next':
      dispatchTrain(b.id === 'next');
      break;
    case 'copy':
      try {
        await navigator.clipboard.writeText(control('url').value);
        b.textContent = 'Link copied';
        setTimeout(() => (b.textContent = 'Copy scenario link'), 1800);
      } catch {
        control('url').select();
        b.textContent = 'Select and copy URL';
      }
      break;
    case 'full':
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (root.requestFullscreen) await root.requestFullscreen();
      else root.classList.toggle('expanded');
      break;
  }
  sync();
});
document.onfullscreenchange = () =>
  (get('full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen');
for (const key of ['profile', 'seed', 'plan', 't'])
  control(key).onchange = () => {
    dispatch = 'none';
    void restart();
  };
for (const key of flags)
  control(key).onchange = () => {
    applyOptions();
    note(key === 'fault' ? 3 : 4, key + (on(key) ? ' enabled' : ' disabled'));
    sync();
  };
for (const key of [...layers, 'train']) control(key).onchange = sync;
let last = -Infinity,
  lastStats = -Infinity;
function frame(now: number) {
  requestAnimationFrame(frame);
  if (loading) return;
  if (last === -Infinity) driver.start(now);
  const tick = driver.tick(now);
  if (!driver.paused) alpha = tick.alpha;
  if (now - last > 32) {
    last = now;
    draw();
  }
  if (now - lastStats > 200) {
    lastStats = now;
    stats();
  }
}
void restart();
requestAnimationFrame(frame);
