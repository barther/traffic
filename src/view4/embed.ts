import { callObservedTrain } from '../signals/preemption.ts';
import type { Simulation } from '../simulation/engine.ts';
import type { SimulationVersion } from '../simulation/version.ts';
import { createLiveView, sitePaths } from '../site/live.ts';
import { createSession } from '../site/session.ts';
import { mountSiteViewer } from '../site/viewer.ts';
import { createRenderer, type RendererOptions } from './renderer.ts';
import type { StoryCamera } from './story.ts';

/** The host owns layout, simulation time and HTML overlays. This viewer persists across chapters. */
export function mountStory(
  host: HTMLElement,
  sim: Simulation,
  alpha: () => number = () => 1,
  onFrame?: (camera: StoryCamera) => void,
  fixedResolution = false,
  look?: RendererOptions['look'],
) {
  let camera: StoryCamera | undefined;
  host.classList.add('story-host');
  const viewer = mountSiteViewer(host, {
    live: true,
    version: sim.version,
    planSource: sim,
    embed: true,
    renderer: () =>
      createRenderer({
        embed: true,
        onFrame,
        fixedResolution,
        look,
        onReady: (controller) => {
          camera = controller;
        },
      }),
  });
  function connect(sim: Simulation, { data, crossing }: Awaited<typeof viewer.loaded>) {
    const live = createLiveView(sim, sitePaths(data.roadway), crossing, data.roadway);
    viewer.connect(() => live.view(alpha()));
  }
  const ready = viewer.loaded.then((site) => {
    connect(sim, site);
    return camera!;
  });
  return {
    viewer,
    ready,
    async bind(next: Simulation) {
      connect(next, await viewer.loaded);
    },
  };
}

/** Full-viewport entry for inspection and deterministic poster capture. */
export function embedPage(root: HTMLElement, version: SimulationVersion, look?: RendererOptions['look']) {
  const { sim, driver, setPaused, start } = createSession(root, version);
  root.hidden = true;
  const host = document.createElement('div');
  host.className = 'story-full';
  root.after(host);
  let alpha = 1;
  if (new URLSearchParams(location.search).get('paused') === '1') setPaused(true);
  const { viewer, ready } = mountStory(host, sim, () => alpha, undefined, driver.paused, look);
  start((a) => {
    alpha = a;
  });
  const app = {
    viewer,
    driver,
    setPaused,
    renderer: 'webgl',
    callTrain: (id: string) => callObservedTrain(sim.context, id),
  };
  Object.assign(globalThis, { sweetwater: { sim, app }, sweetwaterSite: viewer });
  ready.then(
    (camera) => Object.assign(globalThis, { sweetwaterStory: camera }),
    () => {
      host.textContent = viewer.state().error || '3D unavailable';
    },
  );
}
