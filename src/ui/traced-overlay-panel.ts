// The traced-geometry overlay on the page: loaded only when the page is opened with ?overlay=traced (app.ts imports
// this module on demand, so the default page neither downloads the traced dataset nor changes its markup).
//
// It adds the overlay sheet to the 3D scene and a group of checkboxes, one per layer, under the map. It reads the
// page's stage through a getter and has no other access to the simulation: nothing here can change a simulated result.
import traced from '../../data/reference/traced-geometry.json' with { type: 'json' };
import type { TracedGeometry } from '../geometry/traced.ts';
import type { ThreeView } from '../rendering/three/render.ts';
import {
  OVERLAY_LAYERS,
  PATH_COLORS,
  TracedOverlay,
  type ModelPathExtents,
  type TracedOverlayState,
} from '../rendering/traced-overlay.ts';
import '../styles/traced-overlay.css';

export interface TracedOverlayHost {
  /** The page root (.wrap). */
  root: HTMLElement;
  /** The 3D view, or null when the page runs on the flat map. */
  three: ThreeView | null;
  /** The page's current stage (1 to 4). */
  stage: () => number;
  extents: ModelPathExtents;
}

export interface TracedOverlayHandle {
  /** Repaints the overlay if the stage changed; called once per frame. */
  sync(): void;
  /** What the overlay currently shows; null on the flat map, where it is not drawn. */
  state(): TracedOverlayState | null;
}

const GEOMETRY = traced as unknown as TracedGeometry;

/** Builds the overlay and its controls. */
export function mountTracedOverlay(host: TracedOverlayHost): TracedOverlayHandle {
  const doc = host.root.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const overlay = host.three ? new TracedOverlay(host.three.parts.scene, GEOMETRY, host.stage, host.extents) : null;

  const box = el('fieldset', 'traced');
  box.id = 'traced-overlay';
  box.append(el('legend', '', 'Traced geometry overlay (review only)'));
  if (overlay) {
    const layers = el('div', 'layers');
    for (const l of OVERLAY_LAYERS) {
      const label = el('label', 'check');
      const input = el('input');
      input.type = 'checkbox';
      input.id = 'traced-' + l.id;
      input.checked = l.on;
      input.addEventListener('change', () => {
        overlay.setLayer(l.id, input.checked);
      });
      const colors = l.id === 'paths' ? Object.values(PATH_COLORS) : [l.color];
      label.append(input);
      for (const c of colors) {
        const sw = el('span', colors.length > 1 ? 'sw group' : 'sw');
        sw.style.background = c;
        label.append(sw);
      }
      label.append(el('span', '', l.label));
      layers.append(label);
    }
    box.append(layers);
  }
  box.append(
    el(
      'p',
      'hint',
      overlay
        ? `Lines digitized over aerial imagery by the requester (dataset ${GEOMETRY.id} ${GEOMETRY.version}). ` +
            'They are a tracing, not a survey: nothing here has been measured or checked in the field, and the simulation does not use them. ' +
            'Path colours: through movements, turns from US 78, turns at Sweetwater and Temple Street. ' +
            'The tracing is placed on the model at the railroad crossing with no rotation or scaling, so every other difference between the two is visible; the drawn legs of the model were fitted by eye and are not evidence either. ' +
            'Outside the shaded boundary the package has no terrain heights.'
        : 'The traced geometry is drawn on the 3D view only. This browser is showing the flat map, which straightens every leg; traces drawn over it would show differences that are not there.',
    ),
  );
  const transport = host.root.querySelector('.viewport .transport');
  if (!transport) throw new Error('Page markup missing (.viewport .transport)');
  transport.after(box);

  return {
    sync: () => overlay?.sync(),
    state: () => overlay?.state() ?? null,
  };
}
