// The reference-geometry overlay: a reference dataset (geometry/reference-geometry.ts: curbs, rails, markings, stop
// bars, travel paths, joins, terrain coverage) painted over the 3D view's ground, so it can be looked at against the
// model. Which dataset is drawn is not this module's business: the page gives it one, and can give it another.
//
// It is a read-only layer. It is drawn only when the page is opened with ?overlay=...; it never touches the
// simulation, which reads no reference dataset; and what it draws is the dataset, whatever its provenance, not a
// verified field condition. The only thing it takes from the running page is the stage number, through a getter, to
// draw the model's own paths for the current stage beside the dataset's.
//
// A dataset is drawn in the model's true-layout coordinates (a translation and a mirror of Y, see
// reference-geometry.ts). The 3D view shows the true layout; the flat map straightens the legs, so the overlay is not
// drawn on it: straightened, a dataset would show differences that are not there.
import * as THREE from 'three';
import { warp } from '../geometry/coordinates.ts';
import { geom } from '../geometry/paths.ts';
import {
  localToModel,
  modelAlignment,
  pathGroup,
  pointAt,
  polylineLength,
  type Alignment,
  type PathGroup,
  type ReferenceGeometry,
  type XY,
} from '../geometry/reference-geometry.ts';

export type OverlayLayer = 'curbs' | 'rails' | 'markings' | 'stopBars' | 'paths' | 'joins' | 'terrain' | 'model';

export interface LayerInfo {
  id: OverlayLayer;
  label: string;
  /** Swatch colour (the first colour of the layer). */
  color: string;
  /** Shown checked when the overlay opens. */
  on: boolean;
}

export const PATH_COLORS: Readonly<Record<PathGroup, string>> = Object.freeze({
  through: '#2dd4bf',
  'us78-turn': '#fb923c',
  'local-turn': '#c4b5fd',
  other: '#e2e8f0',
});

/** The layers, in drawing order (first is lowest). */
export const OVERLAY_LAYERS: readonly LayerInfo[] = Object.freeze([
  { id: 'terrain', label: 'Terrain coverage (heights unknown outside)', color: '#e2e8f0', on: true },
  { id: 'model', label: "Simulation's own paths, for comparison", color: '#ffffff', on: false },
  { id: 'curbs', label: 'Curbs', color: '#38bdf8', on: true },
  { id: 'markings', label: 'Pavement markings', color: '#bef264', on: true },
  { id: 'rails', label: 'Rail traces', color: '#f9a8d4', on: true },
  { id: 'stopBars', label: 'Stop bars', color: '#f87171', on: true },
  { id: 'paths', label: 'Movement paths, with arrows', color: PATH_COLORS.through, on: true },
  { id: 'joins', label: 'Join points', color: '#ffffff', on: true },
]);

/** The model's sixteen drawing paths, and how far along each to draw. */
export interface ModelPathExtents {
  /** Length of the US 78 paths (K.W). */
  W: number;
  /** Length of the Sweetwater paths (K.L). */
  L: number;
  /** Length of the Temple Street exit paths (FIXED.templeExit). */
  templeExit: number;
}

const MODEL_PATHS = [
  'SB',
  'NB',
  'EB0',
  'WB0',
  'EL',
  'ER',
  'WL',
  'WR',
  'NL',
  'NR',
  'SR',
  'SL',
  'TL',
  'TR',
  'TE',
  'TW',
] as const;

/**
 * The model's drawing paths in true-layout coordinates: geom() bent by warp(), sampled every half metre. A turning
 * path is drawn to the end of its arc (where its pose stops changing).
 */
export function modelPathLines(stage: number, e: ModelPathExtents): { path: string; xy: XY[] }[] {
  return MODEL_PATHS.map((path) => {
    const through = path === 'SB' || path === 'NB' ? e.L : path === 'EB0' || path === 'WB0' ? e.W : 0;
    const limit = through || (path === 'TE' || path === 'TW' ? e.templeExit : Math.max(e.W, e.L));
    const xy: XY[] = [];
    let last = '';
    for (let c = 0; c <= limit + 1e-9; c += 0.5) {
      const g = geom(path, c, stage);
      const key = g.x.toFixed(4) + ',' + g.y.toFixed(4);
      // A turn stays at the end of its arc; a southbound turn also stands at its start until it reaches its arc.
      if (key === last) {
        if (xy.length > 1) break;
        continue;
      }
      last = key;
      const w = warp(g.x, g.y, g.a);
      xy.push([w.x, w.y]);
    }
    return { path, xy };
  });
}

/** What a painter needs of a 2D canvas context (so that tests can paint onto a recorder). */
export type OverlayContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'closePath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'rect'
  | 'stroke'
  | 'fill'
  | 'setLineDash'
  | 'strokeStyle'
  | 'fillStyle'
  | 'lineWidth'
  | 'lineJoin'
  | 'lineCap'
  | 'globalAlpha'
>;

export interface PaintOptions {
  layers: ReadonlySet<OverlayLayer>;
  /** The model's own paths, already in true-layout coordinates (modelPathLines). */
  modelPaths: { path: string; xy: XY[] }[];
  /** The model area the canvas covers, for the terrain layer's shading. */
  extent: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Paints the overlay. The context must already map model true-layout metres to the canvas (1 unit = 1 m, x east,
 * y south). Returns how many features of each layer it drew.
 */
/** At most this many arrowheads on one path: a dataset is read from a file, and its lines may be any length. */
export const MAX_ARROWHEADS = 400;

/**
 * Where to draw the arrowheads of a path, in the direction of travel: every 14 m from 7 m, and one just before the
 * end. One walk along the line (a dataset's lines are not bounded in length, so the points are not looked up one by
 * one), and no more than MAX_ARROWHEADS: past that the spacing widens to fit.
 */
export function arrowheads(line: XY[]): { xy: XY; dir: XY }[] {
  const len = polylineLength(line);
  if (!(len > 0) || !Number.isFinite(len)) return [];
  const step = Math.max(14, (len - 11) / (MAX_ARROWHEADS - 1));
  const at: number[] = [];
  for (let s = 7; s < len - 4 && at.length < MAX_ARROWHEADS - 1; s += step) at.push(s);
  at.push(Math.max(len - 1.2, len / 2));
  const out: { xy: XY; dir: XY }[] = [];
  let k = 0;
  let acc = 0;
  for (let i = 1; i < line.length && k < at.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d === 0) continue;
    const dir: XY = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    while (k < at.length && at[k] <= acc + d) {
      const t = Math.max(0, (at[k] - acc) / d);
      out.push({ xy: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir });
      k++;
    }
    acc += d;
  }
  // Rounding can leave the last station a hair past the summed length: it is on the last segment's end.
  for (; k < at.length; k++) out.push(pointAt(line, at[k]));
  return out;
}

export function paintReferenceOverlay(
  ctx: OverlayContext,
  g: ReferenceGeometry,
  o: PaintOptions,
): Record<OverlayLayer, number> {
  const a: Alignment = modelAlignment(g);
  const M = (p: XY): XY => localToModel(p, a);
  const drawn: Record<OverlayLayer, number> = {
    curbs: 0,
    rails: 0,
    markings: 0,
    stopBars: 0,
    paths: 0,
    joins: 0,
    terrain: 0,
    model: 0,
  };
  const trace = (pts: XY[], close = false): void => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i) ctx.lineTo(p[0], p[1]);
      else ctx.moveTo(p[0], p[1]);
    });
    if (close) ctx.closePath();
  };
  const stroke = (pts: XY[], col: string, width: number, dash: number[] = []): void => {
    trace(pts);
    ctx.setLineDash(dash);
    ctx.strokeStyle = col;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.setLineDash([]);
  };
  /** A line with a dark casing, so it reads on pavement, grass and markings alike. */
  const cased = (pts: XY[], col: string, width: number): void => {
    stroke(pts, 'rgba(15,23,42,0.75)', width + 0.24);
    stroke(pts, col, width);
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const layer of OVERLAY_LAYERS) {
    if (!o.layers.has(layer.id)) continue;
    switch (layer.id) {
      case 'terrain': {
        // Shade everything outside the terrain, and outline it. A dataset without terrain has nothing to draw here.
        if (!g.terrain) break;
        const c = g.terrain.coverage;
        const p0 = M([c.xMin, c.yMax]);
        const p1 = M([c.xMax, c.yMin]);
        const e = o.extent;
        ctx.beginPath();
        ctx.rect(e.x0, e.y0, e.x1 - e.x0, e.y1 - e.y0);
        // The inner square wound the other way, so the fill leaves it clear.
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p0[0], p1[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p1[0], p0[1]);
        ctx.closePath();
        ctx.globalAlpha = 0.32;
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.globalAlpha = 1;
        stroke([p0, [p1[0], p0[1]], p1, [p0[0], p1[1]], p0], layer.color, 0.35, [2.4, 1.6]);
        drawn.terrain = 1;
        break;
      }
      case 'model':
        for (const m of o.modelPaths) {
          stroke(m.xy, 'rgba(15,23,42,0.7)', 0.42);
          stroke(m.xy, layer.color, 0.2, [1.2, 0.9]);
          drawn.model++;
        }
        break;
      case 'curbs':
        for (const f of g.layers.curbs.features) {
          cased(f.xy.map(M), layer.color, 0.3);
          drawn.curbs++;
        }
        break;
      case 'markings':
        for (const f of g.layers.markings.features) {
          cased(f.xy.map(M), layer.color, 0.16);
          drawn.markings++;
        }
        break;
      case 'rails':
        for (const f of g.layers.rails.features) {
          cased(f.xy.map(M), layer.color, 0.2);
          drawn.rails++;
        }
        break;
      case 'stopBars':
        for (const f of g.layers.stopBars.features) {
          trace(f.ring.map(M), true);
          ctx.fillStyle = layer.color;
          ctx.fill();
          ctx.strokeStyle = 'rgba(15,23,42,0.85)';
          ctx.lineWidth = 0.12;
          ctx.stroke();
          drawn.stopBars++;
        }
        break;
      case 'paths':
        for (const f of g.layers.paths.features) {
          const col = PATH_COLORS[pathGroup(f)];
          cased(f.xy.map(M), col, 0.34);
          for (const q of arrowheads(f.xy)) {
            const tip = M([q.xy[0] + q.dir[0] * 1.3, q.xy[1] + q.dir[1] * 1.3]);
            const l = M([q.xy[0] - q.dir[0] * 1.1 - q.dir[1] * 0.95, q.xy[1] - q.dir[1] * 1.1 + q.dir[0] * 0.95]);
            const r = M([q.xy[0] - q.dir[0] * 1.1 + q.dir[1] * 0.95, q.xy[1] - q.dir[1] * 1.1 - q.dir[0] * 0.95]);
            trace([tip, l, r], true);
            ctx.fillStyle = col;
            ctx.fill();
            ctx.strokeStyle = 'rgba(15,23,42,0.85)';
            ctx.lineWidth = 0.12;
            ctx.stroke();
          }
          drawn.paths++;
        }
        break;
      case 'joins':
        for (const j of g.joins) {
          const p = M(j.xy);
          ctx.beginPath();
          ctx.arc(p[0], p[1], 0.62, 0, 2 * Math.PI);
          ctx.fillStyle = layer.color;
          ctx.fill();
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 0.22;
          ctx.stroke();
          drawn.joins++;
        }
        break;
    }
  }
  ctx.restore();
  return drawn;
}

/** The ground sheet of the 3D scene (rendering/three/scene.ts): its size in metres and the model area it covers. */
const SHEET = { width: 282.5, depth: 240, x0: -60, y0: -20, centreX: 21.25, centreZ: 0 };
/** Canvas pixels per metre of the overlay texture. */
const PX_PER_M = 10;
/** Height of the overlay above the ground sheet, m: over the road, the markings and the detection zones. */
const LIFT = 0.07;

export interface ReferenceOverlayState {
  /** Id and version of the dataset drawn. */
  dataset: string;
  /** Layers currently shown. */
  layers: OverlayLayer[];
  /** How many times the overlay texture has been painted. */
  paints: number;
  /** Features drawn at the last paint, per layer. */
  drawn: Record<OverlayLayer, number>;
  /** The stage the model paths were last drawn for. */
  stage: number;
}

/** The overlay in the 3D scene: one transparent sheet just above the ground, repainted when a layer or the stage changes. */
export class ReferenceOverlay {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private g: ReferenceGeometry;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tex: THREE.CanvasTexture;
  private readonly stage: () => number;
  private readonly extents: ModelPathExtents;
  private readonly layers = new Set<OverlayLayer>(OVERLAY_LAYERS.filter((l) => l.on).map((l) => l.id));
  private paintedStage = -1;
  private paints = 0;
  private drawn: Record<OverlayLayer, number> | null = null;

  /**
   * @param scene the 3D scene the sheet is added to
   * @param stage reads the page's current stage; the overlay has no other access to the simulation
   */
  constructor(scene: THREE.Scene, g: ReferenceGeometry, stage: () => number, extents: ModelPathExtents) {
    this.g = g;
    this.stage = stage;
    this.extents = extents;
    const cv = document.createElement('canvas');
    cv.width = Math.round(SHEET.width * PX_PER_M);
    cv.height = Math.round(SHEET.depth * PX_PER_M);
    const ctx = cv.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.tex = new THREE.CanvasTexture(cv);
    this.tex.encoding = THREE.sRGBEncoding;
    this.tex.anisotropy = 8;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(SHEET.width, SHEET.depth),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(SHEET.centreX, LIFT, SHEET.centreZ);
    this.mesh.renderOrder = 2;
    this.mesh.name = 'reference-overlay';
    scene.add(this.mesh);
    this.paint();
  }

  /** Draws another dataset in place of the current one. */
  setDataset(g: ReferenceGeometry): void {
    this.g = g;
    this.paint();
  }

  /** Shows or hides one layer. */
  setLayer(id: OverlayLayer, on: boolean): void {
    if (on === this.layers.has(id)) return;
    if (on) this.layers.add(id);
    else this.layers.delete(id);
    this.paint();
  }

  /** Repaints if the stage has changed since the last paint (the model's Temple right-turn lane moves at stage 4). */
  sync(): void {
    if (this.layers.has('model') && this.stage() !== this.paintedStage) this.paint();
  }

  state(): ReferenceOverlayState {
    return {
      dataset: `${this.g.id}@${this.g.version}`,
      layers: OVERLAY_LAYERS.map((l) => l.id).filter((id) => this.layers.has(id)),
      paints: this.paints,
      drawn: { ...(this.drawn as Record<OverlayLayer, number>) },
      stage: this.paintedStage,
    };
  }

  private paint(): void {
    const ctx = this.ctx;
    const stage = this.stage();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(PX_PER_M, 0, 0, PX_PER_M, -SHEET.x0 * PX_PER_M, -SHEET.y0 * PX_PER_M);
    this.drawn = paintReferenceOverlay(ctx, this.g, {
      layers: this.layers,
      modelPaths: this.layers.has('model') ? modelPathLines(stage, this.extents) : [],
      extent: { x0: SHEET.x0, y0: SHEET.y0, x1: SHEET.x0 + SHEET.width, y1: SHEET.y0 + SHEET.depth },
    });
    this.paintedStage = stage;
    this.paints++;
    this.tex.needsUpdate = true;
  }
}
