// The page for simulation 3.0.0 while it is in development: the reconstructed site, drawn from public data, in place
// of the schematic scene. It is loaded only when the page is opened with ?simulation=3.0.0 (main.ts), so the default
// page downloads none of it.
//
// What it shows is the place: ground, roadway, track, buildings, vegetation. Traffic does not run on this geometry
// yet, and the page says so; nothing here is a simulated result.
import * as THREE from 'three';
import { SITE_VIEWS, SiteCamera, type SiteView } from './camera.ts';
import { loadSiteData, type SiteData } from './data.ts';
import { buildSiteScene, type SiteLayer, type SiteScene } from './scene.ts';
import { heightAt } from './terrain.ts';
import '../styles/site.css';

export interface SiteViewerState {
  ready: boolean;
  error?: string;
  view: SiteView;
  layers: Record<SiteLayer, boolean>;
  stats: Record<string, number>;
  frames: number;
  /** What the data says about itself: sources and versions shown in the panel. */
  dataset: string;
}

const LAYER_LABELS: Record<SiteLayer, string> = {
  ortho: 'Orthoimage on the ground',
  roadway: 'Reconstructed roadway and markings',
  rail: 'Railroad track',
  buildings: 'Buildings',
  vegetation: 'Trees',
};

const VIEW_LABELS: Record<SiteView, string> = {
  overhead: 'Overhead',
  oblique: 'Oblique',
  crossing: 'Crossing',
  free: 'Free',
};

export function mountSiteViewer(root: HTMLElement): { state(): SiteViewerState } {
  const doc = root.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  doc.body.classList.add('site-mode');
  const box = root.querySelector<HTMLElement>('#mapbox');
  if (!box) throw new Error('Page markup missing (#mapbox)');
  box.replaceChildren();
  box.classList.add('site');
  const notice = el('p', 'site-notice');
  notice.id = 'site-notice';
  notice.textContent =
    'Simulation 3.0.0, in development. This is the reconstructed site, built from public lidar, public orthoimagery and agency drawings. Traffic and signals do not run on this geometry yet; nothing shown here is a simulated result.';
  const bar = el('div', 'site-bar');
  const status = el('p', 'hint');
  status.id = 'site-status';
  status.textContent = 'Loading the site…';
  const viewport = root.querySelector('.viewport');
  if (!viewport) throw new Error('Page markup missing (.viewport)');
  viewport.before(notice);
  box.after(bar, status);

  const state: SiteViewerState = {
    ready: false,
    view: 'oblique',
    layers: { ortho: true, roadway: true, rail: true, buildings: true, vegetation: true },
    stats: {},
    frames: 0,
    dataset: '',
  };

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    state.error = 'WebGL is not available';
    status.textContent = 'The reconstructed site needs WebGL, which this browser does not provide.';
    return { state: () => state };
  }
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.id = 'site-gl';
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute(
    'aria-label',
    'Three-dimensional reconstruction of Sweetwater Road, Temple Street, the railroad crossing and US 78',
  );
  box.append(renderer.domElement);

  let site: SiteScene | null = null;
  let camera: SiteCamera | null = null;
  const viewButtons = new Map<SiteView, HTMLButtonElement>();

  function start(data: SiteData): void {
    site = buildSiteScene(data, renderer);
    const cam = new SiteCamera(
      (x, y) => heightAt(data.terrain, x, y) - site!.baseZ,
      (view) => {
        state.view = view;
        // Looking straight down from far above, haze would only wash the plan out.
        site!.scene.fog = view === 'overhead' ? null : site!.fog;
        for (const [v, b] of viewButtons) b.setAttribute('aria-pressed', v === view ? 'true' : 'false');
      },
    );
    camera = cam;
    const views = el('div', 'seg');
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'Camera view');
    for (const v of SITE_VIEWS) {
      const b = el('button', '', VIEW_LABELS[v]);
      b.id = 'site-view-' + v;
      b.setAttribute('aria-pressed', v === cam.view ? 'true' : 'false');
      b.addEventListener('click', () => cam.setView(v));
      viewButtons.set(v, b);
      views.append(b);
    }
    const zoom = el('div', 'seg');
    zoom.setAttribute('role', 'group');
    zoom.setAttribute('aria-label', 'Zoom');
    const zin = el('button', '', '+');
    zin.setAttribute('aria-label', 'Zoom in');
    zin.addEventListener('click', () => cam.zoom(0.8));
    const zout = el('button', '', '−');
    zout.setAttribute('aria-label', 'Zoom out');
    zout.addEventListener('click', () => cam.zoom(1.25));
    zoom.append(zin, zout);
    bar.append(views, zoom);
    for (const id of Object.keys(LAYER_LABELS) as SiteLayer[]) {
      const label = el('label', 'check');
      const input = el('input');
      input.type = 'checkbox';
      input.id = 'site-layer-' + id;
      input.checked = true;
      input.addEventListener('change', () => {
        state.layers[id] = input.checked;
        site!.layers[id].visible = input.checked;
      });
      label.append(input, el('span', '', LAYER_LABELS[id]));
      bar.append(label);
    }
    cam.attach(renderer.domElement);
    state.stats = site.stats;
    state.dataset = data.label;
    status.textContent = data.credits;
    const resize = (): void => {
      const w = box!.clientWidth || 800;
      const h = box!.clientHeight || 450;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      cam.resize(w, h);
    };
    resize();
    window.addEventListener('resize', resize);
    const frame = (): void => {
      if (box!.clientWidth !== renderer.domElement.clientWidth) resize();
      renderer.render(site!.scene, cam.active);
      state.frames++;
      state.ready = true;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  loadSiteData().then(start, (e: unknown) => {
    state.error = e instanceof Error ? e.message : String(e);
    status.textContent = `The site could not be loaded: ${state.error}`;
  });
  return { state: () => ({ ...state, view: camera?.view ?? state.view }) };
}
