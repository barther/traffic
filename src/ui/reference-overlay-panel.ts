// The reference-geometry overlay on the page: loaded only when the page is opened with ?overlay=<dataset> (app.ts
// imports this module on demand, so the default page downloads no reference dataset and its markup is unchanged).
//
// Which dataset is drawn is a choice, not a fixture:
//   ?overlay=<id>     a dataset shipped with the page (DATASETS below), fetched only when asked for;
//   ?overlay=local    nothing shipped: the panel offers a file chooser, and the chosen file is read in the browser.
// The file chooser is offered in every case, so a dataset kept out of the repository (because its reuse terms are not
// settled, say) can still be looked at against the model. A chosen file is never uploaded: it is read with the File
// API, checked by parseReferenceGeometry() and drawn; nothing of it leaves the page.
//
// The panel shows what the dataset says about itself, layer by layer: sources, basis, confidence and reuse terms. It
// reads the page's stage through a getter and has no other access to the simulation: nothing here can change a
// simulated result.
import { parseReferenceGeometry, type ReferenceGeometry } from '../geometry/reference-geometry.ts';
import type { ThreeView } from '../rendering/three/render.ts';
import {
  OVERLAY_LAYERS,
  PATH_COLORS,
  ReferenceOverlay,
  type ModelPathExtents,
  type ReferenceOverlayState,
} from '../rendering/reference-overlay.ts';
import '../styles/reference-overlay.css';

/** Datasets shipped with the page, each loaded on demand. Only datasets cleared for publication belong here. */
export const DATASETS: Readonly<Record<string, () => Promise<unknown>>> = Object.freeze({
  synthetic: () => import('../../data/reference/synthetic-reference-geometry.json').then((m) => m.default),
});

/** Largest file the chooser will read, bytes. */
const MAX_FILE = 8 * 1024 * 1024;

export interface ReferenceOverlayHost {
  /** The page root (.wrap). */
  root: HTMLElement;
  /** The 3D view, or null when the page runs on the flat map. */
  three: ThreeView | null;
  /** The page's current stage (1 to 4). */
  stage: () => number;
  extents: ModelPathExtents;
  /** What ?overlay= asked for: an id of DATASETS, or 'local'. */
  requested: string;
}

export interface ReferenceOverlayHandle {
  /** Repaints the overlay if the stage changed; called once per frame. */
  sync(): void;
  /** What the overlay currently shows; null while no dataset is drawn (none loaded, or the flat map). */
  state(): ReferenceOverlayState | null;
}

/** Builds the overlay's controls and, once a dataset is available, the overlay. */
export function mountReferenceOverlay(host: ReferenceOverlayHost): ReferenceOverlayHandle {
  const doc = host.root.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  let overlay: ReferenceOverlay | null = null;
  /** Which layers are switched on; kept when another dataset is loaded. */
  const on = new Map(OVERLAY_LAYERS.map((l) => [l.id, l.on]));

  const box = el('fieldset', 'refgeo');
  box.id = 'reference-overlay';
  box.append(el('legend', '', 'Reference geometry overlay (review only)'));
  const title = el('p', 'title');
  title.id = 'reference-title';
  const status = el('p', 'hint');
  status.id = 'reference-status';
  status.setAttribute('role', 'status');
  const layers = el('div', 'layers');
  const about = el('p', 'hint');
  const provenance = el('details', 'prov');
  provenance.id = 'reference-provenance';
  box.append(title, layers, about, provenance);

  let chosen = 0;
  if (host.three) {
    for (const l of OVERLAY_LAYERS) {
      const label = el('label', 'check');
      const input = el('input');
      input.type = 'checkbox';
      input.id = 'reference-' + l.id;
      input.checked = l.on;
      input.addEventListener('change', () => {
        on.set(l.id, input.checked);
        overlay?.setLayer(l.id, input.checked);
      });
      const colors =
        l.id === 'paths' ? [PATH_COLORS.through, PATH_COLORS['us78-turn'], PATH_COLORS['local-turn']] : [l.color];
      label.append(input);
      for (const c of colors) {
        const sw = el('span', colors.length > 1 ? 'sw group' : 'sw');
        sw.style.background = c;
        label.append(sw);
      }
      label.append(el('span', '', l.label));
      layers.append(label);
    }
    // The file chooser: a dataset from this computer, read here and sent nowhere.
    const pick = el('label', 'pick');
    const file = el('input');
    file.type = 'file';
    file.id = 'reference-file';
    file.accept = '.json,application/json';
    pick.append(el('span', '', 'Load a dataset from this computer (it is read here and not uploaded): '), file);
    // Each choice supersedes the one before: a file still being read when another is chosen is not drawn.
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      if (!f) return;
      const mine = ++chosen;
      if (f.size > MAX_FILE) {
        status.textContent = `${f.name} was not loaded: larger than ${MAX_FILE / 1024 / 1024} MB.`;
        return;
      }
      void f.text().then(
        (text) => {
          if (mine !== chosen) return;
          let value: unknown;
          try {
            value = JSON.parse(text);
          } catch {
            status.textContent = `${f.name} was not loaded: it is not JSON.`;
            return;
          }
          show(value, f.name);
        },
        () => {
          if (mine === chosen) status.textContent = `${f.name} was not loaded: it could not be read.`;
        },
      );
    });
    box.append(pick);
  }
  box.append(status);

  /** Checks a dataset and draws it, or says why not. The dataset drawn before stays if the new one is refused. */
  function show(value: unknown, from: string): void {
    const parsed = parseReferenceGeometry(value);
    if (!parsed.ok) {
      status.textContent = `${from} was not loaded: ${parsed.problems.slice(0, 3).join('; ')}.`;
      return;
    }
    const g: ReferenceGeometry = parsed.dataset;
    const three = host.three;
    if (!three) return;
    if (overlay) overlay.setDataset(g);
    else {
      overlay = new ReferenceOverlay(three.parts.scene, g, host.stage, host.extents);
      for (const [id, v] of on) overlay.setLayer(id, v);
    }
    title.textContent = `${g.title} (${g.id} ${g.version})`;
    about.textContent =
      g.description +
      ' The simulation does not use this dataset. Path colours: through movements, turns from US 78, turns at Sweetwater and Temple Street. ' +
      'It is placed on the model with no rotation or scaling, so differences between the two are visible; the drawn legs of the model were fitted by eye and are not evidence either. ' +
      (g.terrain ? 'Outside the shaded boundary the dataset has no terrain heights.' : 'The dataset has no terrain.');
    provenance.replaceChildren(el('summary', '', 'Provenance of each layer'));
    const list = el('dl');
    const entries: [string, ReferenceGeometry['layers']['curbs']['provenance']][] = [
      ['Curbs', g.layers.curbs.provenance],
      ['Rails', g.layers.rails.provenance],
      ['Pavement markings', g.layers.markings.provenance],
      ['Stop bars', g.layers.stopBars.provenance],
      ['Movement paths', g.layers.paths.provenance],
    ];
    if (g.terrain) entries.push(['Terrain', g.terrain.provenance]);
    for (const [name, v] of entries) {
      list.append(
        el('dt', '', name),
        el(
          'dd',
          '',
          `${v.method} Basis: ${v.basis}; condition: ${v.condition}; confidence: ${v.confidence}. Sources: ${v.sources.join(', ')}. Reuse: ${v.reuse}`,
        ),
      );
    }
    provenance.append(list);
    status.textContent = `Showing ${from}.`;
  }

  const transport = host.root.querySelector('.viewport .transport');
  if (!transport) throw new Error('Page markup missing (.viewport .transport)');
  transport.after(box);

  if (!host.three) {
    title.textContent = 'Not drawn on the flat map';
    status.textContent =
      'Reference geometry is drawn on the 3D view only. This browser is showing the flat map, which straightens every leg; a dataset drawn over it would show differences that are not there.';
  } else if (host.requested === 'local') {
    title.textContent = 'No dataset loaded';
    status.textContent = 'Choose a reference dataset file to draw it over the model.';
  } else if (Object.hasOwn(DATASETS, host.requested)) {
    title.textContent = 'Loading…';
    void DATASETS[host.requested]().then(
      (value) => {
        if (!chosen) show(value, `the dataset "${host.requested}" shipped with the page`);
      },
      () => {
        if (!chosen) status.textContent = `The dataset "${host.requested}" could not be loaded.`;
      },
    );
  } else {
    title.textContent = 'No dataset loaded';
    status.textContent = `There is no dataset "${host.requested.slice(0, 40)}" shipped with this page (available: ${Object.keys(DATASETS).join(', ')}). A file can be chosen instead.`;
  }

  return {
    sync: () => overlay?.sync(),
    state: () => overlay?.state() ?? null,
  };
}
