import { createSim, type Simulation } from '../simulation/engine.ts';
import { PAGE_SIMULATION_VERSION } from '../simulation/version.ts';
import { pathATiming } from '../simulation/path-a.ts';
import { applyPlan } from '../ui/controls.ts';
import { loadSite2D } from '../site/data2d.ts';
import { sitePaths, createLiveView } from '../site/live.ts';
import { SurveySheet } from '../site/view2d/sheet.ts';

export type Layout = 1 | 4;
export type Profile = '2023AM' | '2023PM';
const site = loadSite2D(),
  paths = sitePaths(site.roadway);

// Preserve the old concurrent preset for the explicit 3.0.1 comparison in path-a-audit.
const campaignPM = 'campaign2023PM';
export function proposedId(profile: string) {
  return profile === '2023AM' ? 'pathAM' : 'pathPM';
}

export function applyWorkspacePlan(sim: Simulation, id: string) {
  applyPlan(sim.K, id === campaignPM ? 'P2023PM' : id, sim.behavior);
  if (id === campaignPM) {
    sim.K.noSBL = false;
    sim.K.noSL = false;
    sim.K.noTW = false;
    sim.K.twHold = true;
    sim.K.nlProt = true;
  }
}

export function proposedPlan(profile: string) {
  const { mainMax, entryMax, nlMax, templeMax, leftMax } = pathATiming(profile, true);
  return 'Proposed · ' + [mainMax, entryMax, nlMax, templeMax, leftMax].join('/');
}

export function connectMap(sim: ReturnType<typeof createSim>) {
  return { sim, live: createLiveView(sim, paths, site.tracks[0].crossing, site.roadway) };
}
export function scenario(stage: Layout, profile: Profile) {
  const sim = createSim({ version: PAGE_SIMULATION_VERSION });
  sim.S.seed = 20261212;
  sim.S.profile = profile;
  sim.setStage(stage);
  sim.add('SB', 'car', { cautious: true, tracked: true });
  sim.S.flags.traffic = 3;
  return { ...connectMap(sim), stage, plan: proposedPlan(profile) };
}
export type Run = ReturnType<typeof scenario>;
type MapRun = ReturnType<typeof connectMap>;

/** Yield between batches so the masthead, chapter links and controls stay responsive. */
export async function warm(runs: MapRun[], cancelled: () => boolean, paint?: () => void, seconds = 300) {
  const steps = Math.round(seconds / runs[0].sim.K.dt);
  let last = -Infinity;
  let next = performance.now() + 22;
  for (let i = 0; i < steps; i++) {
    for (const { sim } of runs) sim.step();
    if (i % 10 === 0 && performance.now() > next) {
      if (paint && performance.now() - last > 500) {
        paint();
        last = performance.now();
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (cancelled()) return false;
      next = performance.now() + 22;
    }
  }
  return true;
}
export function clock(seconds: number) {
  const s = Math.floor(seconds + 0.00001);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
export function counts(sim: Simulation) {
  const stopped = sim.S.veh.filter((v) => v.v < 0.05);
  const longest = stopped.reduce((duration, v) => Math.max(duration, v.st), 0);
  return [
    stopped.length,
    clock(longest),
    stopped.filter((v) => v.path === 'SB').length,
    stopped.filter((v) => v.path === 'TL' || v.path === 'TR').length,
  ];
}

export function sheetFor(canvas: HTMLCanvasElement, run: MapRun) {
  return new SurveySheet(canvas, site, paths, run.sim);
}

export function mapPanel(box: HTMLElement) {
  const canvas = box.querySelector('canvas')!;
  const panel = box.querySelector<HTMLElement>('.inspector')!;
  const reading = panel.querySelector('div')!;
  let sheet: SurveySheet | undefined;
  let current: MapRun | undefined;
  const clear = () => {
    sheet?.clear();
    panel.hidden = true;
  };
  panel.querySelector('button')!.onclick = () => {
    clear();
    canvas.focus({ preventScroll: true });
  };
  canvas.onclick = (e) => sheet?.pick(e.offsetX, e.offsetY);
  canvas.onkeydown = (e) => {
    if (e.key === 'Escape') clear();
    else if (e.key === 'Enter' || e.key.startsWith('Arrow')) {
      e.preventDefault();
      sheet?.cycle(['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1);
    }
  };
  return (run: MapRun, alpha: number) => {
    if (!sheet || current !== run) {
      clear();
      current = run;
      sheet = sheetFor(canvas, run);
    }
    const v = sheet.draw(run.live.view(alpha));
    panel.hidden = !v;
    if (v) {
      const text = `Vehicle #${v.id} · ${v.type}\nMovement ${v.path} → ${v.turn} · Speed ${(v.speed / 0.44704).toFixed(1)} mph\nStopped for ${v.st!.toFixed(2)} s\nTotal wait ${v.w!.toFixed(2)} s`;
      if (text !== reading.textContent) reading.textContent = text;
    }
    return sheet;
  };
}
