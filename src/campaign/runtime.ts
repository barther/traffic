import { PAGE_SIMULATION_VERSION } from '../simulation/version.ts';
import { callObservedTrain } from '../signals/preemption.ts';
import { FixedStepDriver } from '../simulation/clock.ts';
import type { mountStory } from '../view4/embed.ts';
import type { StoryCamera } from '../view4/story.ts';
import { clock, counts, mapPanel, proposedId, scenario, warm, type Profile, type Layout, type Run } from './model.ts';
import { narrative, proposal } from './narrative.ts';

function capability() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'none';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software|basic render|virtualbox/i.test(name) || navigator.hardwareConcurrency <= 2
    ? 'low'
    : 'gpu';
}
type Mode = '2d' | '3d' | 'poster';
export function start(root: HTMLElement, page: 'home' | 'demo') {
  const home = page === 'home';
  const get = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const all = (selector: string) => root.querySelectorAll<HTMLButtonElement>(selector);
  const host = get('.scene'),
    status = get('.status');
  const boxes = [...root.querySelectorAll<HTMLElement>('.map')];
  const panels = boxes.map(mapPanel);
  const capabilityLevel = capability();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const low = innerWidth < 768 || reduced.matches || capabilityLevel === 'low';
  let available = capabilityLevel !== 'none';
  let mode: Mode = home ? (available ? (low ? 'poster' : '3d') : '2d') : '2d';
  let layout: Layout = 1,
    profile: Profile = '2023AM';
  let runs: Run[] = [],
    chapter = 0,
    manual = false,
    loading = false,
    generation = 0,
    trainSent = false;
  let camera: StoryCamera | undefined, story: ReturnType<typeof mountStory> | undefined;
  let attaching = false,
    alpha = 1,
    showDriver = false,
    lastPaint = -Infinity;
  const driver = new FixedStepDriver(
    () => {
      for (const r of runs) r.sim.step();
    },
    () => runs[0].sim.K.dt,
  );
  const active = () => runs.find((r) => r.stage === layout)!;
  const narrativeView = home
    ? narrative(root, (n) => {
        chapter = n;
        if (!manual && n === 3 && !trainSent && runs.length && !loading) sendTrain();
      })
    : null;
  const signal = (message: string) => {
    if (status.textContent !== message) status.textContent = message;
  };
  const notice = () => (!available ? '3D is not available on this device. This is the same run in 2D.' : '');
  function controls() {
    root.classList.toggle('three', mode === '3d');
    host.hidden = mode !== '3d';
    if (!home) {
      get('.demo').classList.toggle('proposed', layout === 4);
      get('.only3d').hidden = mode !== '3d';
      get('#proposal-workspace').setAttribute(
        'href',
        `/simulation?stage=4&profile=${profile}&plan=${proposedId(profile)}`,
      );
      get('#period').textContent = profile === '2023AM' ? 'morning' : 'evening';
    } else {
      get('.launch').hidden = mode !== 'poster';
      get('#chapters h2').textContent =
        mode === 'poster' ? 'What you are looking at is simulated.' : 'What you are looking at is running.';
      if (mode !== '2d') boxes[0].classList.remove('ready');
      const desc = layout === 1 ? 'Today (existing)' : 'Proposed · protected left turns and extended US 78 turn bays';
      get('#console-caption').textContent =
        `Simulated · ${PAGE_SIMULATION_VERSION} · ${desc}${showDriver ? ' · Driver’s view' : ''}`;
    }
    for (const b of all('button[data-layout],button[data-mode],button[data-profile],button[data-speed]')) {
      const d = b.dataset;
      b.setAttribute(
        'aria-pressed',
        String(
          d.layout === String(layout) || d.mode === mode || d.profile === profile || d.speed === String(driver.speed),
        ),
      );
    }
    for (const b of all('[data-action=driver]')) b.setAttribute('aria-pressed', String(showDriver));
    for (const b of all('[data-action=pause]')) {
      b.setAttribute('aria-label', driver.paused ? 'Resume simulation' : 'Pause simulation');
      b.firstElementChild!.textContent = driver.paused ? '▶' : '❚❚';
      b.lastElementChild!.textContent = driver.paused ? 'Resume' : 'Pause';
      b.hidden = mode === 'poster';
    }
    for (const b of all('[data-mode="3d"],[data-action=driver]')) {
      b.disabled = !available;
      b.title = notice();
    }
    for (const b of all('[data-action=train]')) b.disabled = loading || !!runs.some((r) => r.sim.S.pre);
    for (const b of all('[data-action=restart]')) b.disabled = loading;
  }
  function sendTrain() {
    if (loading || !runs.length || runs.some((r) => r.sim.S.pre)) return;
    for (const { sim } of runs) callObservedTrain(sim.context, 'T3');
    trainSent = true;
    signal('T3 · Eastbound · 93 cars · 28 mph');
    controls();
  }
  function setCamera() {
    if (!camera) return;
    if (manual || !home) camera.interactive(showDriver ? 'driver' : 'free');
    else {
      narrativeView!.update(camera);
      camera.returnToStory();
    }
  }
  async function attach() {
    if (attaching || loading || mode !== '3d') return;
    if (story && camera) {
      await story.bind(active().sim);
      setCamera();
      return;
    }
    attaching = true;
    signal('Loading the live scene…');
    try {
      const { mountStory } = await import('../view4/embed.ts');
      if (mode !== '3d' || loading) return;
      story = mountStory(
        host,
        active().sim,
        () => alpha,
        (c) => {
          if (loading || mode !== '3d') return;
          if (!host.classList.contains('ready')) {
            host.classList.add('ready');
            if (status.textContent === 'Loading the live scene…') signal('');
          }
          narrativeView?.annotate(c);
        },
      );
      camera = await story.ready;
      if (!loading && mode === '3d') {
        await story.bind(active().sim);
        setCamera();
      }
    } catch {
      available = false;
      mode = '2d';
      controls();
      signal(notice());
      if (!home) void restart();
    } finally {
      attaching = false;
    }
  }
  async function restart() {
    const token = ++generation;
    loading = true;
    trainSent = false;
    showDriver = false;
    alpha = 1;
    host.classList.remove('ready');
    controls();
    signal('Preparing five minutes of simulated traffic…');
    const stages: Layout[] = home || mode === '3d' ? [layout] : [1, 4];
    const next = stages.map((stage) => scenario(stage, profile));
    if (!home) {
      get('#plan-name').textContent = 'plan ' + next.at(-1)!.plan;
      get('output').textContent = '0:00';
      for (const stat of all('[data-stat]')) stat.textContent = '—';
    }
    const preview = () => {
      if (mode !== '2d' || home) return;
      panels.forEach((panel, i) => {
        if (boxes[i].clientWidth) panel(next[i], 1);
      });
    };
    if (!(await warm(next, () => token !== generation, preview)) || token !== generation) return;
    runs = next;
    loading = false;
    driver.clear();
    lastPaint = -Infinity;
    signal(notice());
    controls();
    if (chapter === 3 && !manual) sendTrain();
    if (mode === '3d') void attach();
  }
  function setMode(next: Mode) {
    if (next === '3d' && !available) return;
    const change = next !== mode;
    mode = next;
    showDriver = false;
    controls();
    if ((!home && change) || (!runs.length && !loading)) void restart();
    else if (mode === '3d') void attach();
    else if (!loading) signal(notice());
  }
  function take() {
    // A keyboard or programmatic click can precede the last scroll event.
    narrativeView!.update(camera);
    manual = true;
    narrativeView!.manual(true);
    if (mode === 'poster') setMode('2d');
    setCamera();
    get('[data-action=back]').focus({ preventScroll: true });
  }
  root.addEventListener('click', (e) => {
    const button = (e.target as Element).closest('button');
    if (!button || button.disabled) return;
    const d = button.dataset;
    if (d.mode) {
      setMode(d.mode as Mode);
      if (home && !manual) get('#chapter-1').scrollIntoView();
    }
    if (d.layout && layout !== Number(d.layout)) {
      layout = Number(d.layout) as Layout;
      if (home || mode === '3d') void restart();
      controls();
    }
    if (d.profile && d.profile !== profile) {
      profile = d.profile as Profile;
      void restart();
    }
    if (d.speed) {
      driver.speed = Number(d.speed);
      if (mode === 'poster') setMode('2d');
      controls();
    }
    switch (d.action) {
      case 'take':
        take();
        break;
      case 'back':
        manual = false;
        showDriver = false;
        narrativeView!.manual(false);
        if (layout !== 1 || profile !== '2023AM') {
          layout = 1;
          profile = '2023AM';
          void restart();
        }
        controls();
        get('#chapter-4').scrollIntoView({ block: 'center' });
        narrativeView!.update(camera);
        camera?.returnToStory();
        get('[data-action=take]').focus({ preventScroll: true });
        break;
      case 'driver':
        if (mode !== '3d') setMode('3d');
        showDriver = true;
        camera?.interactive('driver');
        controls();
        break;
      case 'pause':
        driver.paused = !driver.paused;
        controls();
        break;
      case 'restart':
        void restart();
        break;
      case 'train':
        sendTrain();
        break;
    }
  });
  let lastStats = -Infinity;
  function frame(now: number) {
    requestAnimationFrame(frame);
    if (loading || !runs.length) return;
    if (lastPaint === -Infinity) driver.start(now);
    const tick = driver.tick(now);
    if (!driver.paused) alpha = tick.alpha;
    if (now - lastPaint < 32) return;
    lastPaint = now;
    if (mode === '2d') {
      for (const [i, panel] of panels.entries()) {
        if (!boxes[i].clientWidth) continue;
        const sheet = panel(runs[i], alpha);
        if (home) {
          boxes[i].classList.add('ready');
          narrativeView!.annotate(undefined, sheet);
        }
      }
    }
    if (now - lastStats < 200) return;
    lastStats = now;
    const halt = runs.find((r) => r.sim.S.halt);
    if (halt) signal('Simulation stopped. ' + halt.sim.S.halt);
    else if (trainSent && !runs.some((r) => r.sim.S.pre)) {
      signal(notice());
      trainSent = false;
    }
    for (const b of all('[data-action=train]')) b.disabled = runs.some((r) => !!r.sim.S.pre);
    if (!home) {
      get('output').textContent = clock(active().sim.S.t);
      for (const stage of [1, 4]) {
        const run = runs.find((r) => r.stage === stage);
        const data = run ? counts(run.sim) : ['—', '—', '—', '—'];
        data.forEach((value, i) => (get(`[data-stat="${stage}-${i}"]`).textContent = String(value)));
      }
    }
  }
  if (home) {
    proposal(root);
    const scroll = () => narrativeView!.update(camera);
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('resize', scroll);
    scroll();
  }
  controls();
  if (mode !== 'poster') void restart();
  requestAnimationFrame(frame);
}
