import { siteVersionLabel } from '../../ui/versions.ts';
import '../../styles/site.css';
import './sheet.css';
import type { SimulationVersion } from '../../simulation/version.ts';
import { loadSite2D } from '../data2d.ts';
import { createLiveView, sitePaths } from '../live.ts';
import { createSession } from '../session.ts';
import { SurveySheet } from './sheet.ts';

export function createSheetApp(root: HTMLElement, version: SimulationVersion) {
  const { sim, driver, movements, setPaused, start } = createSession(root, version);
  const site = loadSite2D(),
    paths = sitePaths(site.roadway);
  const live = createLiveView(sim, paths, site.tracks[0].crossing, site.roadway);
  const canvas = root.querySelector<HTMLCanvasElement>('#map')!;
  const sheet = new SurveySheet(canvas, site, paths, sim);
  const box = canvas.parentElement!;
  box.classList.add('survey');
  const notice = document.createElement('p');
  notice.className = notice.id = 'site-notice';
  notice.textContent = `Simulation ${siteVersionLabel(version)}. Traffic, trains, signals and gates are simulated on reconstructed geometry. Equipment positions are approximate. Select a vehicle or use the arrow keys to inspect it.`;
  if (sim.behavior.has('KI-84'))
    notice.textContent +=
      ' Proposed redesign (Stage 4). Widening, mast arms and equipment relocations are design assumptions.';
  box.before(notice);
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'group');
  canvas.setAttribute(
    'aria-label',
    'Sweetwater crossing. Arrow keys select vehicles. Use plus and minus to zoom, Home to fit, Escape to clear.',
  );
  const tools = document.createElement('div');
  tools.className = 'sheet-tools';
  for (const [label, text, run] of [
    ['Zoom in', '+', () => sheet.magnify(1.25)],
    ['Zoom out', '−', () => sheet.magnify(0.8)],
    ['Fit to crossing', 'Fit', () => sheet.fit()],
  ] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.setAttribute('aria-label', label);
    button.onclick = run;
    tools.append(button);
  }
  box.append(tools);
  const info = document.createElement('div');
  info.className = 'sheet-info';
  info.innerHTML =
    '<strong>Sweetwater Road</strong><span>Temple St · Norfolk Southern · US 78</span><span class="sheet-key">Stopped</span><span class="sheet-loop">Detection</span>';
  const inspector = document.createElement('section');
  inspector.className = 'sheet-inspector';
  inspector.setAttribute('aria-label', 'Vehicle inspector');
  inspector.hidden = true;
  const reading = document.createElement('span');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close vehicle inspector');
  close.onclick = () => {
    sheet.clear();
    canvas.focus({ preventScroll: true });
  };
  inspector.append(reading, close);
  box.after(info, inspector);
  let drag: { x: number; y: number; moved: boolean } | undefined;
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, moved: false };
  };
  canvas.onpointermove = (e) => {
    if (!drag || !e.isPrimary) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    sheet.pan(dx, dy);
    drag = { x: e.clientX, y: e.clientY, moved: true };
  };
  canvas.onpointerup = (e) => {
    if (!e.isPrimary) return;
    if (drag && !drag.moved) sheet.pick(e.offsetX, e.offsetY);
    drag = undefined;
  };
  canvas.onlostpointercapture = () => {
    drag = undefined;
  };
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      sheet.magnify(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.offsetX, e.offsetY);
    },
    { passive: false },
  );
  canvas.onkeydown = (e) => {
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
      case 'Enter':
        sheet.cycle(1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        sheet.cycle(-1);
        break;
      case '+':
      case '=':
        sheet.magnify(1.25);
        break;
      case '-':
        sheet.magnify(0.8);
        break;
      case 'Home':
        sheet.fit();
        break;
      case 'Escape':
        sheet.clear();
        break;
      default:
        return;
    }
    e.preventDefault();
  };
  // Cap paint work on software-rendered desktops. The session still ticks
  // on every animation frame, including frames this renderer skips.
  let lastPaint = -Infinity;
  start((alpha) => {
    const now = performance.now();
    if (now - lastPaint < 1000 / 30 - 1) return;
    lastPaint = now;
    const v = sheet.draw(live.view(alpha));
    inspector.hidden = !v;
    if (v) {
      const text = `Vehicle #${v.id} · ${v.type} · Movement ${v.path} → ${v.turn} · Speed ${v.speed.toFixed(2)} m/s · Stop timer ${v.st?.toFixed(2)} s · Total wait ${v.w?.toFixed(2)} s`;
      if (reading.textContent !== text) reading.textContent = text;
    }
  });
  return { sim, driver, movements, setPaused, sheet, live: () => live, renderer: 'canvas' as const };
}
