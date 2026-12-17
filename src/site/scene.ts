// Builds the 3D scene of the reconstructed site from its data (data.ts): the lidar ground surface with the public
// orthoimage on it, the roadway surface painted from the vector roadway geometry and laid on the same ground, the
// railroad track, buildings and vegetation. Everything is placed in the site frame at true scale: X east, Y up
// (metres NAVD88 less the scene's base height), Z south. What moves or stands at the roadside (vehicles, trains,
// signals, gates) is drawn by actors/ on the same surface.
//
// Nothing here is simulation: this module draws the place. It has no engine imports.
import * as THREE from 'three';
import { Ground, insideRing, RAIL_TOP } from './actors/ground.ts';
import type { SiteData, Polygon, Polyline } from './data.ts';
import { locate, stationOf, type PavementSymbol } from './roadway.ts';
import { templeLane, type TempleLane } from './temple-lane.ts';
import { stageArrangement } from './stage.ts';
import { gradientAt, heightAt, type TerrainGrid } from './terrain.ts';

/** Scene Y of a site height: the scene is lowered so that the crossing is near Y = 0 (keeps depth precision). */
export interface SiteScene {
  scene: THREE.Scene;
  /** The haze of the perspective views; the overhead view is drawn without it. */
  fog: THREE.Fog;
  /** Site height (m NAVD88) that scene Y = 0 stands for. */
  baseZ: number;
  /** Scene position of a site point at a height above ground. */
  place(x: number, y: number, above?: number): THREE.Vector3;
  sun: THREE.DirectionalLight;
  /** Layers that can be shown or hidden. */
  layers: Record<SiteLayer, THREE.Object3D>;
  stats: Record<string, number>;
  proposedLane: TempleLane | null;
  /**
   * Paints the roadway as it is at a plan stage (src/site/stage.ts): under the unified signal the stop bars inside
   * the unified intersection are not there. Returns the stage and the number of stop bars now painted when that
   * changed what is painted, otherwise null. No stage: the existing arrangement.
   */
  setStage(stage: number | null | undefined): { stage: number; stopBars: number } | null;
}

export type SiteLayer = 'ortho' | 'roadway' | 'rail' | 'buildings' | 'vegetation';

const SKY = 0xc8d3dc;

function srgb(hex: number | string): THREE.Color {
  return new THREE.Color(hex).convertSRGBToLinear();
}

/** A terrain-following sheet over part of the terrain grid, with UVs spanning [x0, x1] x [y0, y1]. */
function groundSheet(
  t: TerrainGrid,
  baseZ: number,
  box: { x0: number; y0: number; x1: number; y1: number },
  step: number,
  lift: number,
  o: {
    /** Which cells (column, row from the south-west) to make; all when absent. */
    keep?: (i: number, j: number) => boolean;
    /** The height to use in place of the terrain's at a point, or undefined for the terrain's. */
    height?: (x: number, y: number) => number | undefined;
  } = {},
): THREE.BufferGeometry {
  const nx = Math.round((box.x1 - box.x0) / step) + 1;
  const ny = Math.round((box.y1 - box.y0) / step) + 1;
  const pos = new Float32Array(nx * ny * 3);
  const nor = new Float32Array(nx * ny * 3);
  const uv = new Float32Array(nx * ny * 2);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = box.x0 + i * step;
      const y = box.y0 + j * step;
      const k = j * nx + i;
      pos[k * 3] = x;
      pos[k * 3 + 1] = (o.height?.(x, y) ?? heightAt(t, x, y)) - baseZ + lift;
      pos[k * 3 + 2] = -y;
      const [gx, gy] = gradientAt(t, x, y);
      const len = Math.hypot(gx, gy, 1);
      nor[k * 3] = -gx / len;
      nor[k * 3 + 1] = 1 / len;
      nor[k * 3 + 2] = gy / len;
      uv[k * 2] = i / (nx - 1);
      uv[k * 2 + 1] = j / (ny - 1);
    }
  let idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let q = 0;
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      if (o.keep && !o.keep(i, j)) continue;
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      // Counter-clockwise seen from above (+Y), with Z running south.
      idx[q++] = a;
      idx[q++] = b;
      idx[q++] = d;
      idx[q++] = a;
      idx[q++] = d;
      idx[q++] = c;
    }
  if (q < idx.length) idx = idx.slice(0, q);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Deterministic noise in [0, 1) from two integers (for pavement variation; no Math.random, so builds repeat). */
function hash(i: number, j: number): number {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Size of a cell of the pavement's mottling, metres. */
export const MOTTLE_CELL = 0.5;

/**
 * The mottling of the pavement of one tile as an image, a pixel a cell, rows from the north: cell (i, j) starts
 * i cells east of box.x0 and j cells north of box.y0. A light cell is white and a dark one black, each with the faint
 * alpha it is painted with (unpremultiplied, as ImageData holds it). The cells depend on their position on the site
 * only, so a tile painted again comes out the same.
 */
export function mottleImage(box: Box, cell = MOTTLE_CELL): { nx: number; ny: number; data: Uint8ClampedArray } {
  const nx = Math.ceil((box.x1 - box.x0) / cell);
  const ny = Math.ceil((box.y1 - box.y0) / cell);
  const data = new Uint8ClampedArray(nx * ny * 4);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const n = hash(Math.round(box.x0 / cell) + i, Math.round(box.y0 / cell) + j);
      const k = ((ny - 1 - j) * nx + i) * 4;
      const v = n > 0.5 ? 255 : 0;
      data[k] = data[k + 1] = data[k + 2] = v;
      data[k + 3] = Math.round((n > 0.5 ? (n - 0.5) * 0.045 : (0.5 - n) * 0.06) * 255);
    }
  return { nx, ny, data };
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Paints one tile of the roadway layer: asphalt inside the roadway polygons, with wear and patching, then the
 * markings. Everything outside the polygons is left transparent, so the orthoimage shows there. The stop bars of the
 * lanes in `hidden` are left out. With `again`, a tile already painted is painted once more inside a part of it only
 * (whole pixels, cleared first): the same painting, so the part comes out as if the whole tile had been repainted.
 */
function paintRoadway(
  data: SiteData,
  box: Box,
  pxPerM: number,
  hidden: readonly string[],
  union: boolean,
  lane: TempleLane | null,
  again?: { canvas: HTMLCanvasElement; part: Box },
): HTMLCanvasElement {
  const cv = again?.canvas ?? document.createElement('canvas');
  if (!again) {
    cv.width = Math.round((box.x1 - box.x0) * pxPerM);
    cv.height = Math.round((box.y1 - box.y0) * pxPerM);
  }
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.save();
  // Painting again: only the part asked for, grown to whole pixels, is cleared and painted (the clip below).
  if (again) {
    const px0 = Math.max(0, Math.floor((again.part.x0 - box.x0) * pxPerM));
    const px1 = Math.min(cv.width, Math.ceil((again.part.x1 - box.x0) * pxPerM));
    const py0 = Math.max(0, Math.floor((box.y1 - again.part.y1) * pxPerM));
    const py1 = Math.min(cv.height, Math.ceil((box.y1 - again.part.y0) * pxPerM));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(px0, py0, px1 - px0, py1 - py0);
    ctx.clip();
    ctx.clearRect(px0, py0, px1 - px0, py1 - py0);
  }
  // Site metres to canvas pixels: x east to the right, y north up.
  ctx.setTransform(pxPerM, 0, 0, -pxPerM, -box.x0 * pxPerM, box.y1 * pxPerM);
  const trace = (ring: Polyline, close: boolean): void => {
    ring.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    if (close) ctx.closePath();
  };
  const fillAll = (polys: Polygon[], style: string): void => {
    ctx.beginPath();
    for (const poly of polys) for (const ring of poly) trace(ring, true);
    ctx.fillStyle = style;
    ctx.fill(union ? 'nonzero' : 'evenodd');
  };
  const R = data.roadway;
  fillAll(R.shoulders, '#8f8c85');
  fillAll(R.pavement, '#6a6b6c');
  fillAll(R.concrete, '#a9a59b');
  const proposed = lane && hidden.length > 0;
  if (proposed) fillAll([[lane.ring]], '#6a6b6c');
  // Wear: lighter wheel paths and darker centres are not drawn (they would be invented); only a fine mottling and
  // sparse patches, clipped to the pavement.
  ctx.save();
  ctx.beginPath();
  for (const poly of R.pavement) for (const ring of poly) trace(ring, true);
  if (proposed) trace(lane.ring, true);
  ctx.clip(union ? 'nonzero' : 'evenodd');
  // One cell of mottling every half metre, the same cells and the same shades whatever part of the tile is painted.
  // They are made as one small image, a pixel a cell, and drawn once, scaled up without smoothing. Drawing each cell
  // as a rectangle of its own (about 100,000 a tile, each inside the pavement clip) is fast in Chromium but not in
  // WebKit, which keeps the drawing commands and replays them when the canvas is first read: Safari then spent
  // minutes on the first frame, and mobile Safari ran out of memory.
  const cell = MOTTLE_CELL;
  const { nx, ny, data: cells } = mottleImage(box, cell);
  const mottle = document.createElement('canvas');
  mottle.width = nx;
  mottle.height = ny;
  const mctx = mottle.getContext('2d');
  if (mctx) {
    const img = mctx.createImageData(nx, ny);
    img.data.set(cells);
    mctx.putImageData(img, 0, 0);
    // In canvas pixels: the image's top edge is the north edge of the top row of cells, which may lie above the tile.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const size = cell * pxPerM;
    ctx.drawImage(mottle, 0, (box.y1 - box.y0 - ny * cell) * pxPerM, nx * size, ny * size);
    mottle.width = mottle.height = 0;
  }
  ctx.restore();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  for (const m of R.markings) {
    ctx.beginPath();
    trace(m.line, false);
    ctx.strokeStyle = m.color === 'yellow' ? '#c9a227' : '#e8e6df';
    ctx.lineWidth = m.width;
    ctx.setLineDash(m.dash ?? []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  fillAll(
    R.stopBars.filter((b) => !hidden.includes(b.lane)).map((b) => [b.ring]),
    '#e8e6df',
  );
  if (proposed) {
    ctx.beginPath();
    trace(lane.line, false);
    ctx.lineWidth = 0.15;
    ctx.strokeStyle = '#e8e6df';
    ctx.stroke();
    fillAll([[lane.bar]], '#e8e6df');
  }
  // Pavement symbols, drawn in their own frame: +y along the direction of travel, x to the driver's right.
  for (const sym of proposed ? [...R.symbols, lane.arrow] : R.symbols) {
    ctx.save();
    ctx.translate(sym.xy[0], sym.xy[1]);
    ctx.rotate((-sym.headingDegrees * Math.PI) / 180);
    ctx.fillStyle = '#e8e6df';
    ctx.strokeStyle = '#e8e6df';
    ctx.lineWidth = 0.18;
    ctx.lineCap = 'butt';
    const shaft = (): void => ctx.fillRect(-0.09, -1.5, 0.18, 2.2);
    const head = (x: number, y: number, ang: number): void => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0.9);
      ctx.lineTo(-0.42, 0);
      ctx.lineTo(0.42, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    const turn = (side: number): void => {
      // A shaft that bends to one side: side -1 is the driver's left.
      ctx.beginPath();
      ctx.moveTo(0, -1.5);
      ctx.lineTo(0, 0.1);
      ctx.quadraticCurveTo(0, 0.7, side * 0.6, 0.7);
      ctx.stroke();
      head(side * 0.6, 0.7, side < 0 ? Math.PI / 2 : -Math.PI / 2);
    };
    if (sym.type === 'rxr') {
      // The railroad crossing symbol: an X with an R either side of it, elongated along the lane so that it reads
      // from a driver's eye, and a transverse line before and after. The X's length and the two lines are the ones
      // measured on the image where the data gives them; the letters, which the image does not resolve, and anything
      // not measured are at the standard size and place.
      const half = (sym.xLengthM ?? 6.1) / 2;
      ctx.lineWidth = 0.4;
      ctx.beginPath();
      ctx.moveTo(-1.2, -half);
      ctx.lineTo(1.2, half);
      ctx.moveTo(1.2, -half);
      ctx.lineTo(-1.2, half);
      ctx.stroke();
      ctx.lineWidth = 0.16;
      ctx.lineJoin = 'round';
      for (const x0 of [-1.22, 0.74]) {
        // An R 0.48 m wide and 1.8 m long: stem, bowl, leg. +y is away from the driver, the top of the letter.
        ctx.beginPath();
        ctx.moveTo(x0, -0.9);
        ctx.lineTo(x0, 0.9);
        ctx.lineTo(x0 + 0.34, 0.9);
        ctx.quadraticCurveTo(x0 + 0.5, 0.9, x0 + 0.5, 0.5);
        ctx.quadraticCurveTo(x0 + 0.5, 0.1, x0 + 0.34, 0.1);
        ctx.lineTo(x0, 0.1);
        ctx.moveTo(x0 + 0.26, 0.1);
        ctx.lineTo(x0 + 0.5, -0.9);
        ctx.stroke();
      }
      const lines = transverseLines(R, sym) ?? [
        [-half - 1.55, -half - 0.95],
        [half + 0.95, half + 1.55],
      ];
      for (const [y0, y1] of lines) ctx.fillRect(-1.3, Math.min(y0, y1), 2.6, Math.abs(y1 - y0));
    } else if (sym.type.startsWith('arrow')) {
      if (sym.type.includes('through')) {
        shaft();
        head(0, 0.7, 0);
      }
      if (sym.type.includes('left')) turn(-1);
      if (sym.type.includes('right')) turn(1);
    }
    ctx.restore();
  }
  ctx.restore();
  return cv;
}

/**
 * The transverse lines of a railroad crossing symbol in the symbol's own frame (distance along the direction of
 * travel from its centre, metres), from the stations the data records for them; null when it records none.
 */
function transverseLines(R: SiteData['roadway'], sym: PavementSymbol): number[][] | null {
  if (!sym.transverseLineStations?.length) return null;
  // The alignment the symbol lies on is the one it is nearest to.
  let best: { s: number; offset: number; id: string } | null = null;
  for (const [id, al] of Object.entries(R.alignments)) {
    const at = stationOf(al, sym.xy);
    if (!best || Math.abs(at.offset) < Math.abs(best.offset)) best = { ...at, id };
  }
  if (!best) return null;
  const dir = locate(R.alignments[best.id], best.s).dir;
  const b = (sym.headingDegrees * Math.PI) / 180;
  // +1 when the symbol's direction of travel is that of increasing station.
  const sign = dir[0] * Math.sin(b) + dir[1] * Math.cos(b) >= 0 ? 1 : -1;
  const centre = best.s;
  return sym.transverseLineStations.map(([s0, s1]) => [sign * (s0 - centre), sign * (s1 - centre)]);
}

/** A painted tile of the roadway layer, kept so that a part of it can be painted again. */
interface RoadwayTile {
  box: Box;
  pxPerM: number;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
}

/**
 * Detail of the painted roadway around the intersection, pixels a metre: 20 (5 cm) where a fine pointer is available,
 * 10 on a touch-only device. The four core tiles are each 3,200 pixels square at 20 and are kept to be painted again
 * when the plan stage changes (about 160 MB of canvas between them); mobile Safari caps the canvas memory of a page
 * well below what a desktop browser allows, so a phone or tablet gets a quarter of that. The outer tiles stay at 7.
 */
const CORE_PX_PER_M =
  typeof matchMedia === 'function' &&
  matchMedia('(pointer: coarse)').matches &&
  !matchMedia('(any-pointer: fine)').matches
    ? 10
    : 20;

function roadwayLayer(
  lane: TempleLane | null,
  data: SiteData,
  baseZ: number,
  maxAnisotropy: number,
  hidden: readonly string[],
  union: boolean,
): { group: THREE.Group; tiles: RoadwayTile[] } {
  const group = new THREE.Group();
  const tiles: RoadwayTile[] = [];
  const R = data.roadway;
  const TILE = 160;
  // Bounds of everything paved, so that tiles with no roadway in them are not made at all.
  const boxes = [...R.pavement, ...R.shoulders, ...R.concrete, ...(lane ? [[lane.ring]] : [])].map((poly) => {
    const xs = poly[0].map((p) => p[0]);
    const ys = poly[0].map((p) => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  for (let y0 = R.extent.y0; y0 < R.extent.y1; y0 += TILE)
    for (let x0 = R.extent.x0; x0 < R.extent.x1; x0 += TILE) {
      const box = { x0, y0, x1: Math.min(x0 + TILE, R.extent.x1), y1: Math.min(y0 + TILE, R.extent.y1) };
      if (!boxes.some((b) => b.x1 > box.x0 && b.x0 < box.x1 && b.y1 > box.y0 && b.y0 < box.y1)) continue;
      // Full detail (5 cm a pixel) around the intersection, a third of it further out.
      const core = Math.max(Math.abs(box.x0), Math.abs(box.x1), Math.abs(box.y0), Math.abs(box.y1)) <= 160;
      const fine = data.terrainFine;
      const pxPerM = core ? CORE_PX_PER_M : 7;
      const canvas = paintRoadway(data, box, pxPerM, hidden, union, lane);
      const tex = new THREE.CanvasTexture(canvas);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = maxAnisotropy;
      tiles.push({ box, pxPerM, canvas, texture: tex });
      // The sheet is made only where there is something painted on it: a mask of the paved polygons, one pixel a
      // cell, and every cell that has pavement in it or in a cell beside it.
      const step = core ? 0.5 : 1;
      const mw = Math.round((box.x1 - box.x0) / step);
      const mh = Math.round((box.y1 - box.y0) / step);
      const mask = document.createElement('canvas');
      mask.width = mw;
      mask.height = mh;
      const mctx = mask.getContext('2d');
      let paved: Uint8ClampedArray | null = null;
      if (mctx) {
        mctx.setTransform(1 / step, 0, 0, -1 / step, -box.x0 / step, box.y1 / step);
        mctx.beginPath();
        for (const poly of [...R.pavement, ...R.shoulders, ...R.concrete])
          for (const ring of poly) {
            ring.forEach((p, i) => (i ? mctx.lineTo(p[0], p[1]) : mctx.moveTo(p[0], p[1])));
            mctx.closePath();
          }
        mctx.fill('nonzero');
        // Composite the taper independently, just as in paintRoadway. Its winding
        // can otherwise cancel the base pavement at driveways and the junction.
        if (lane) {
          mctx.beginPath();
          lane.ring.forEach((p, i) => (i ? mctx.lineTo(p[0], p[1]) : mctx.moveTo(p[0], p[1])));
          mctx.closePath();
          mctx.fill();
        }
        paved = mctx.getImageData(0, 0, mw, mh).data;
      }
      mask.width = mask.height = 0;
      const keep = (i: number, j: number): boolean => {
        if (!paved) return true;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const x = i + di;
            const y = mh - 1 - (j + dj);
            if (x >= 0 && y >= 0 && x < mw && y < mh && paved[(y * mw + x) * 4 + 3] > 0) return true;
          }
        return false;
      };
      const mesh = new THREE.Mesh(
        groundSheet(core && fine ? fine : data.terrain, baseZ, box, step, 0.02, { keep }),
        new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.93, metalness: 0, alphaTest: 0.02 }),
      );
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      group.add(mesh);
    }
  return { group, tiles };
}

/** A point of a track's centreline resampled for drawing: site position, terrain height, tangent and rail top. */
export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  top: number;
}

/**
 * One rail of a track (side -1 right of travel, 1 left), as a box section swept along the centreline points, in scene
 * coordinates (site y is -z). Every face is wound counter-clockwise seen from outside the rail, so its front faces
 * (the only ones the rail material draws) are the outside of the rail.
 */
export function railGeometry(
  pts: readonly TrackPoint[],
  side: -1 | 1,
  gauge: number,
  baseZ: number,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const W = 0.07;
  const H = RAIL_TOP - 0.02;
  pts.forEach((p, i) => {
    // Left of travel is (-ty, tx).
    const cx = p.x + (-p.ty * side * gauge) / 2;
    const cy = p.y + (p.tx * side * gauge) / 2;
    const base = p.z - baseZ + p.top - H;
    // The section's corners: right of travel at the foot, left at the foot, left at the top, right at the top.
    for (const [o, h] of [
      [-W / 2, 0],
      [W / 2, 0],
      [W / 2, H],
      [-W / 2, H],
    ])
      pos.push(cx + -p.ty * o, base + h, -(cy + p.tx * o));
    if (i) {
      const a = (i - 1) * 4;
      const b = i * 4;
      for (let s = 0; s < 4; s++) {
        const s2 = (s + 1) % 4;
        idx.push(a + s, a + s2, b + s2, a + s, b + s2, b + s);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The two rails and the ties of a track, along its centreline, standing on the terrain. Where the track lies in
 * pavement (the crossing) the rails are let into the road surface, flush with it, as at a real crossing.
 */
function trackLayer(data: SiteData, ground: Ground, baseZ: number): THREE.Group {
  const group = new THREE.Group();
  const GAUGE = 1.435;
  const railMat = new THREE.MeshStandardMaterial({ color: srgb('#6b6660'), roughness: 0.45, metalness: 0.7 });
  const tieMat = new THREE.MeshStandardMaterial({ color: srgb('#4a4037'), roughness: 1 });
  for (const track of data.tracks) {
    const line = track.centreline;
    // Resample every metre with heights and tangents.
    const pts: TrackPoint[] = [];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(len));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const x = a[0] + ((b[0] - a[0]) * k) / n;
        const y = a[1] + ((b[1] - a[1]) * k) / n;
        const tx = (b[0] - a[0]) / len;
        const ty = (b[1] - a[1]) / len;
        pts.push({ x, y, z: ground.terrain(x, y), tx, ty, top: ground.railTop(x, y, tx, ty) });
      }
    }
    for (const side of [-1, 1] as const) {
      const m = new THREE.Mesh(railGeometry(pts, side, GAUGE, baseZ), railMat);
      m.castShadow = true;
      group.add(m);
    }
    // Ties every 0.5 m, as one instanced mesh.
    const total = pts.length;
    const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.12, 0.22), tieMat, (total - 1) * 2);
    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    const UP = new THREE.Vector3(0, 1, 0);
    let n = 0;
    for (let i = 1; i < total; i++)
      for (let k = 0; k < 2; k++) {
        const a = pts[i - 1];
        const b = pts[i];
        const f = k / 2;
        const x = a.x + (b.x - a.x) * f;
        const y = a.y + (b.y - a.y) * f;
        // Where the road crosses, the ties are under the crossing surface.
        if (ground.inPavement(x, y)) continue;
        // The tie's long axis (local X) lies across the track.
        // Rotating about Y by q takes local X to (cos q, 0, -sin q); across the track is (-ty, tx) in the site
        // frame, which is (-ty, 0, -tx) in the scene.
        Q.setFromAxisAngle(UP, Math.atan2(a.tx, -a.ty));
        M.compose(
          new THREE.Vector3(x, ground.terrain(x, y) - baseZ + a.top + (b.top - a.top) * f - RAIL_TOP, -y),
          Q,
          new THREE.Vector3(1, 1, 1),
        );
        ties.setMatrixAt(n++, M);
      }
    ties.count = n;
    ties.receiveShadow = true;
    // Instances lie all along the track: the mesh's own bounds (one tie at the origin) say nothing about them.
    ties.frustumCulled = false;
    group.add(ties);
  }
  return group;
}

/** What data/site/buildings.json gives for a building beyond what data.ts types. */
interface BuildingRecord {
  footprint: Polyline;
  groundZ: number;
  height: number;
  eaveHeight?: number;
  ridgeHeight?: number;
  centre?: number[];
  rectangle?: { length: number; width: number; bearingDegrees: number; fillRatio: number };
}

export function isGable(b: BuildingRecord) {
  const r = b.rectangle;
  const eave = b.eaveHeight ?? b.height;
  const ridge = b.ridgeHeight ?? b.height;
  const pitch = r ? (ridge - eave) / (r.width / 2) : 0;
  return !!r && !!b.centre && ridge - eave >= 1.5 && r.width <= 24 && r.fillRatio >= 0.6 && pitch >= 0.14 && pitch <= 1;
}

/** Wall colours: common ones, muted. Which building takes which is arbitrary (walls are not seen from above). */
const WALLS = ['#b9b2a3', '#a79a8a', '#8f7566', '#c5c2ba', '#9a9d9c', '#cfc8b7', '#7e6a5c', '#aaa093'];

/** The part of a polygon on one side of a line through p with normal n (Sutherland-Hodgman against a half-plane). */
function clipHalf(ring: Polyline, p: number[], n: number[], keepPositive: boolean): Polyline {
  const side = (q: number[]): number => ((q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1]) * (keepPositive ? 1 : -1);
  const out: Polyline = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const da = side(a);
    const db = side(b);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * Buildings as masses on their lidar footprints. A roof is flat at the building's median roof height unless the
 * lidar shows relief that a simple pitched roof explains: at least 1.5 m between its eave (5th percentile) and its
 * ridge (98th), on a footprint that fills most of a rectangle no wider than 24 m, at a pitch between 1 in 7 and 1 in
 * 1. Such a building is given a gable roof with its ridge along the middle of the rectangle's long side, from the
 * eave height to the ridge height. That form is an assumption: the lidar heights are measured, the shape is not.
 */
export function buildingLayer(
  data: SiteData,
  baseZ: number,
  roofColor: (x: number, y: number) => THREE.Color | null,
): { group: THREE.Group; pitched: number } {
  const group = new THREE.Group();
  let pitched = 0;
  // One geometry for all walls and one for all roofs, coloured by vertex: two draw calls for every building.
  const wallPos: number[] = [];
  const wallCol: number[] = [];
  const roofPos: number[] = [];
  const roofCol: number[] = [];
  const quad = (out: number[], col: number[], c: THREE.Color, p: number[][]): void => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      out.push(p[k][0], p[k][2], -p[k][1]);
      col.push(c.r, c.g, c.b);
    }
  };
  (data.buildings as BuildingRecord[]).forEach((b, index) => {
    const ring = b.footprint;
    if (ring.length < 3) return;
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const roof = roofColor(cx, cy) ?? srgb('#8f8d88');
    const wall = srgb(WALLS[Math.floor(hash(index, 77) * WALLS.length)]).lerp(roof, 0.15);
    const z0 = b.groundZ - baseZ - 0.3;
    const flat = b.groundZ - baseZ + Math.max(2.4, b.height);
    const r = b.rectangle;
    const eave = b.eaveHeight ?? b.height;
    const ridge = b.ridgeHeight ?? b.height;
    const gable = isGable(b);
    // Height of the roof at a point: flat, or falling from the ridge line to the eaves either side of it.
    let top = (_p: number[]): number => flat;
    let halves: Polyline[] = [ring];
    if (gable && r && b.centre) {
      pitched++;
      // The ridge runs along the footprint's longer direction: taken from the footprint itself.
      let ax = 0;
      let ay = 0;
      let longest = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const c = ring[(i + 1) % ring.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len > longest) {
          longest = len;
          ax = (c[0] - a[0]) / len;
          ay = (c[1] - a[1]) / len;
        }
      }
      const n = [-ay, ax];
      const centre = b.centre;
      const half = Math.max(...ring.map((p) => Math.abs((p[0] - centre[0]) * n[0] + (p[1] - centre[1]) * n[1])));
      const e = b.groundZ - baseZ + Math.max(2.2, eave);
      const rise = Math.max(ridge, eave + 1) - Math.max(2.2, eave);
      top = (p) => e + rise * (1 - Math.abs((p[0] - centre[0]) * n[0] + (p[1] - centre[1]) * n[1]) / half);
      halves = [clipHalf(ring, centre, n, true), clipHalf(ring, centre, n, false)].filter((h) => h.length >= 3);
    }
    // Each wall once: the footprint's own edges, or under a gable roof split along its ridge the outline edges of the
    // two halves, which are the same walls with the gable ends cut at the ridge so that they rise to it.
    const split = gable && halves.length === 2;
    if (!split)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const c = ring[(i + 1) % ring.length];
        // Footprints run counter-clockwise: this winding faces outward.
        quad(wallPos, wallCol, wall, [
          [a[0], a[1], z0],
          [c[0], c[1], z0],
          [c[0], c[1], top(c)],
          [a[0], a[1], top(a)],
        ]);
      }
    else {
      // Where the ridge line leaves the footprint, the wall rises to the ridge (the two gable triangles).
      for (const h of halves)
        for (let i = 0; i < h.length; i++) {
          const a = h[i];
          const c = h[(i + 1) % h.length];
          const m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
          // An edge of the half that the footprint does not have is the cut along the ridge: no wall there.
          const onOutline = ring.some((p, k) => {
            const q = ring[(k + 1) % ring.length];
            const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
            const d = Math.abs((m[0] - p[0]) * (q[1] - p[1]) - (m[1] - p[1]) * (q[0] - p[0])) / len;
            const t = ((m[0] - p[0]) * (q[0] - p[0]) + (m[1] - p[1]) * (q[1] - p[1])) / (len * len);
            return d < 0.01 && t > -0.001 && t < 1.001;
          });
          if (!onOutline) continue;
          quad(wallPos, wallCol, wall, [
            [a[0], a[1], z0],
            [c[0], c[1], z0],
            [c[0], c[1], top(c)],
            [a[0], a[1], top(a)],
          ]);
        }
    }
    for (const h of halves) {
      const pts = h.map((p) => new THREE.Vector2(p[0], p[1]));
      for (const tri of THREE.ShapeUtils.triangulateShape(pts, [])) {
        // Counter-clockwise seen from above.
        const [i0, i1, i2] = THREE.ShapeUtils.isClockWise(pts) ? [tri[0], tri[2], tri[1]] : tri;
        for (const k of [i0, i1, i2]) {
          roofPos.push(h[k][0], top(h[k]), -h[k][1]);
          roofCol.push(roof.r, roof.g, roof.b);
        }
      }
    }
  });
  for (const [pos, col, roughness] of [
    [wallPos, wallCol, 0.95],
    [roofPos, roofCol, 0.9],
  ] as const) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(
      g,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness, side: THREE.DoubleSide }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, pitched };
}

/** Trees within this distance of the crossing have full crowns; farther ones a single plainer crown. */
const NEAR_TREES = 190;

/**
 * Trees as irregular rounded crowns on trunks, instanced; sizes from the lidar canopy. A crown the lidar segmentation
 * centred on the pavement is left out (a canopy over a road has its trunk beside the road, not in it), and a crown
 * that reaches over the pavement starts no lower than 5.2 m, so that it clears a truck.
 */
function vegetationLayer(
  data: SiteData,
  ground: Ground,
  baseZ: number,
  leafColor: (x: number, y: number) => THREE.Color | null,
): { group: THREE.Group; dropped: number } {
  const group = new THREE.Group();
  const paved = [...data.roadway.pavement, ...data.roadway.concrete].map((poly) => poly[0]);
  const onRoad = (x: number, y: number): boolean => paved.some((ring) => insideRing(ring, x, y));
  const trees = data.trees.filter((tr) => !onRoad(tr.x, tr.y));
  const dropped = data.trees.length - trees.length;
  if (!trees.length) return { group, dropped };
  // A crown is a smooth, slightly irregular ellipsoid; a near tree is three of them overlapping, so that a canopy
  // reads as foliage and not as a ball on a stick; a far tree is one, with fewer faces.
  const lumpy = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const s = 0.88 + 0.24 * hash(Math.round(p.getX(i) * 9 + 11), Math.round(p.getY(i) * 13 + p.getZ(i) * 5));
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
    }
    g.computeVertexNormals();
    return g;
  };
  const LOBES = 3;
  const near = trees.filter((tr) => Math.hypot(tr.x, tr.y) <= NEAR_TREES);
  const far = trees.filter((tr) => Math.hypot(tr.x, tr.y) > NEAR_TREES);
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const crowns = new THREE.InstancedMesh(lumpy(new THREE.SphereGeometry(1, 10, 7)), material, near.length * LOBES);
  const plain = new THREE.InstancedMesh(lumpy(new THREE.SphereGeometry(1, 7, 5)), material, Math.max(1, far.length));
  plain.count = far.length;
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.5, 0.7, 1, 6, 1, true),
    new THREE.MeshStandardMaterial({ color: srgb('#4b4034'), roughness: 1 }),
    trees.length,
  );
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  let n = 0;
  const place = (tr: (typeof trees)[number], i: number, full: boolean, at: number): void => {
    const base = ground.terrain(tr.x, tr.y) - baseZ;
    const r = Math.max(1.5, tr.radius);
    // Foliage from about a third of the height (lower for a wide crown) to the top.
    let clear = Math.min(tr.height * 0.42, Math.max(1.2, tr.height - 2.2 * r));
    let over = false;
    for (let k = 0; k < 8 && !over; k++)
      over = onRoad(tr.x + Math.cos((k * Math.PI) / 4) * r * 0.9, tr.y + Math.sin((k * Math.PI) / 4) * r * 0.9);
    if (over) clear = Math.max(clear, Math.min(5.2, tr.height - 2));
    const crownH = tr.height - clear;
    const tone = (leafColor(tr.x, tr.y) ?? srgb('#55613f')).lerp(srgb('#4f5a3c'), 0.55);
    for (let k = 0; k < (full ? LOBES : 1); k++) {
      const a = hash(i, 11 + k) * Math.PI * 2;
      const off = k === 0 ? 0 : r * 0.38;
      const scale = k === 0 ? (full ? 1 : 1.08) : 0.72 + 0.16 * hash(i, 23 + k);
      const cy = base + clear + crownH * (k === 0 ? 0.52 : 0.38 + 0.2 * hash(i, 31 + k));
      Q.setFromAxisAngle(UP, a);
      M.compose(
        new THREE.Vector3(tr.x + Math.cos(a) * off, cy, -(tr.y + Math.sin(a) * off)),
        Q,
        new THREE.Vector3(r * scale, (crownH / 2) * scale, r * scale),
      );
      const mesh = full ? crowns : plain;
      const slot = full ? at * LOBES + k : at;
      mesh.setMatrixAt(slot, M);
      mesh.setColorAt(slot, tone.clone().multiplyScalar(0.8 + 0.3 * hash(i, 3 + k)));
    }
    const trunkH = clear + crownH * 0.35;
    const tw = Math.min(0.55, 0.12 + tr.height * 0.016);
    Q.setFromAxisAngle(UP, 0);
    M.compose(new THREE.Vector3(tr.x, base + trunkH / 2, -tr.y), Q, new THREE.Vector3(tw, trunkH, tw));
    trunks.setMatrixAt(n++, M);
  };
  near.forEach((tr, i) => place(tr, i, true, i));
  far.forEach((tr, i) => place(tr, near.length + i, false, i));
  for (const mesh of [crowns, plain, trunks]) {
    mesh.castShadow = true;
    // Instances are spread over the whole site: the mesh's own bounds (one crown at the origin) say nothing.
    mesh.frustumCulled = false;
  }
  crowns.receiveShadow = true;
  plain.receiveShadow = true;
  // Far trees are beyond the shadow map: they cast nothing into it.
  plain.castShadow = false;
  group.add(crowns, plain, trunks);
  return { group, dropped };
}

export function buildSiteScene(
  data: SiteData,
  renderer: { capabilities: { getMaxAnisotropy(): number }; unionPaint?: boolean },
  proposedTurn = true,
): SiteScene {
  const t = data.terrain;
  const baseZ = Math.round(heightAt(t, 0, 0));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY).convertSRGBToLinear();
  const fog = new THREE.Fog(new THREE.Color(SKY).convertSRGBToLinear().getHex(), 500, 2600);
  scene.fog = fog;
  const hemi = new THREE.HemisphereLight(srgb('#dfe8f0'), srgb('#6f6a5f'), 0.5);
  const sun = new THREE.DirectionalLight(srgb('#fff4e2'), 0.95);
  // Early afternoon: sun in the south-west, 52 degrees up.
  sun.position.set(-220, 380, 190);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  // Shadows are computed for the middle of the site, where the roads are: 180 m either side of the crossing at
  // 0.18 m a texel. Beyond that things are lit but cast no shadow.
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -180;
  sc.right = 180;
  sc.top = 180;
  sc.bottom = -180;
  sc.near = 50;
  sc.far = 1100;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.4;
  scene.add(hemi, sun, sun.target);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const ex = data.orthoExtent;
  const orthoTex = new THREE.Texture(data.ortho);
  orthoTex.encoding = THREE.sRGBEncoding;
  orthoTex.anisotropy = maxAniso;
  orthoTex.needsUpdate = true;
  const groundBox = {
    x0: Math.max(ex.x0, t.x0),
    y0: Math.max(ex.y0, t.y0),
    x1: Math.min(ex.x1, t.x0 + (t.nx - 1) * t.cell),
    y1: Math.min(ex.y1, t.y0 + (t.ny - 1) * t.cell),
  };
  // The ground: the terrain grid at full density (1 m) over the middle of the site, where the roads are, and every
  // fourth node beyond it. The two sheets meet without a gap: the outer one's cells end on the inner one's edge, and
  // the inner one's edge takes the heights the outer one's straight edges have there.
  const COARSE = 4;
  const HALF = 160;
  const cells = (from: number, to: number): number => Math.round((to - from) / COARSE);
  const outer = {
    x0: groundBox.x0,
    y0: groundBox.y0,
    x1: groundBox.x0 + Math.ceil((groundBox.x1 - groundBox.x0) / COARSE) * COARSE,
    y1: groundBox.y0 + Math.ceil((groundBox.y1 - groundBox.y0) / COARSE) * COARSE,
  };
  const inner = {
    x0: outer.x0 + cells(outer.x0, -HALF) * COARSE,
    y0: outer.y0 + cells(outer.y0, -HALF) * COARSE,
    x1: outer.x0 + cells(outer.x0, HALF) * COARSE,
    y1: outer.y0 + cells(outer.y0, HALF) * COARSE,
  };
  const along = (v: number, from: number): [number, number] => {
    const k = Math.floor((v - from) / COARSE + 1e-9);
    return [from + k * COARSE, (v - from) / COARSE - k];
  };
  const surface = new Ground(data, baseZ);
  const lane = proposedTurn ? templeLane(data.roadway) : null;
  // Cut only the visual terrain sheet beneath the recessed track bed. The lidar
  // and the surface queried for rails, wheels, roads and equipment stay intact.
  const recess = new Map<number, number>();
  const stepInner = Math.max(1, t.cell);
  const stride = Math.round((inner.x1 - inner.x0) / stepInner) + 1;
  function key(x: number, y: number) {
    return Math.round((y - inner.y0) / stepInner) * stride + Math.round((x - inner.x0) / stepInner);
  }
  if (renderer.unionPaint)
    for (const { centreline } of data.tracks) {
      for (let i = 1; i < centreline.length; i++) {
        const [x, y] = centreline[i - 1],
          [u, v] = centreline[i];
        const len = Math.hypot(u - x, v - y);
        if (!len) continue;
        const tx = (u - x) / len,
          ty = (v - y) / len;
        for (let d = 0; d < len; d += 0.5) {
          const cx = x + tx * d,
            cy = y + ty * d;
          if (Math.abs(cx) > HALF - 6 || Math.abs(cy) > HALF - 6) continue;
          const cut = RAIL_TOP - surface.railTop(cx, cy, tx, ty);
          if (cut <= 0) continue;
          for (let off = -2; off <= 2; off += 0.5) {
            const k = key(cx - ty * off, cy + tx * off);
            recess.set(k, Math.max(recess.get(k) ?? 0, cut * Math.min(1, 2.5 - Math.abs(off))));
          }
        }
      }
    }
  // The metre grid beneath the new lane can crest above the finer road mesh.
  // Clear just the underlay, including one cell around each edge. Do not move
  // the road, change its sampled elevations or change the original terrain data.
  const shoulder = new Set<number>();
  if (lane)
    for (const [x, y] of lane.line) {
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          shoulder.add(key(x + i, y + j));
          shoulder.add(key(x + lane.shift[0] + i, y + lane.shift[1] + j));
        }
    }
  const edge = (x: number, y: number): number | undefined => {
    const cut = recess.get(key(x, y));
    if (cut) return heightAt(t, x, y) - cut;

    const onX = Math.abs(x - inner.x0) < 1e-6 || Math.abs(x - inner.x1) < 1e-6;
    const onY = Math.abs(y - inner.y0) < 1e-6 || Math.abs(y - inner.y1) < 1e-6;
    if (onX) {
      const [ya, f] = along(y, inner.y0);
      return f < 1e-9 ? undefined : heightAt(t, x, ya) * (1 - f) + heightAt(t, x, ya + COARSE) * f;
    }
    if (onY) {
      const [xa, f] = along(x, inner.x0);
      return f < 1e-9 ? undefined : heightAt(t, xa, y) * (1 - f) + heightAt(t, xa + COARSE, y) * f;
    }
    return undefined;
  };
  const groundMaterial = new THREE.MeshStandardMaterial({ map: orthoTex, roughness: 1, metalness: 0 });
  const ground = new THREE.Group();
  let setShoulder: ((unified: boolean) => void) | undefined;
  for (const [box, step, o] of [
    [inner, stepInner, { height: edge }],
    [
      outer,
      COARSE,
      {
        keep: (i: number, j: number): boolean => {
          const x = outer.x0 + i * COARSE + COARSE / 2;
          const y = outer.y0 + j * COARSE + COARSE / 2;
          return !(x > inner.x0 && x < inner.x1 && y > inner.y0 && y < inner.y1);
        },
      },
    ],
  ] as const) {
    const sheet = new THREE.Mesh(groundSheet(t, baseZ, box, step, 0, o), groundMaterial);
    if (box === inner && shoulder.size) {
      const position = sheet.geometry.attributes.position as THREE.BufferAttribute;
      const edits = [...shoulder].map((index) => {
        const x = position.getX(index);
        const y = -position.getZ(index);
        const original = position.getY(index);
        const lowered = Math.min(original, surface.terrain(x, y) - baseZ) - 0.12;
        return { index, original, lowered };
      });
      setShoulder = (unified) => {
        for (const { index, original, lowered } of edits) position.setY(index, unified ? lowered : original);
        position.needsUpdate = true;
      };
    }
    sheet.receiveShadow = true;
    // The orthoimage's own UVs: the sheet spans its box, the image spans its extent.
    const uv = sheet.geometry.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const x = box.x0 + uv.getX(i) * (box.x1 - box.x0);
      const y = box.y0 + uv.getY(i) * (box.y1 - box.y0);
      uv.setXY(i, (x - ex.x0) / (ex.x1 - ex.x0), (y - ex.y0) / (ex.y1 - ex.y0));
    }
    ground.add(sheet);
  }
  // A plain apron beyond the data, so the horizon is not the edge of a tile.
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(9000, 9000),
    new THREE.MeshStandardMaterial({ color: srgb('#6f7458'), roughness: 1 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -6;
  scene.add(apron);

  // Colours sampled from the orthoimage, for roofs and crowns.
  const sampler = document.createElement('canvas');
  sampler.width = data.ortho.width;
  sampler.height = data.ortho.height;
  const sctx = sampler.getContext('2d');
  let pixels: ImageData | null = null;
  if (sctx) {
    sctx.drawImage(data.ortho, 0, 0);
    pixels = sctx.getImageData(0, 0, sampler.width, sampler.height);
  }
  // Release the copy of the orthoimage now: mobile Safari counts a canvas against the page until it is collected.
  sampler.width = sampler.height = 0;
  const sample = (x: number, y: number, r: number): THREE.Color | null => {
    if (!pixels) return null;
    let R = 0;
    let G = 0;
    let B = 0;
    let n = 0;
    for (let dy = -r; dy <= r; dy += r || 1)
      for (let dx = -r; dx <= r; dx += r || 1) {
        const px = Math.round(((x + dx - ex.x0) / (ex.x1 - ex.x0)) * (pixels.width - 1));
        const py = Math.round((1 - (y + dy - ex.y0) / (ex.y1 - ex.y0)) * (pixels.height - 1));
        if (px < 0 || py < 0 || px >= pixels.width || py >= pixels.height) continue;
        const k = (py * pixels.width + px) * 4;
        R += pixels.data[k];
        G += pixels.data[k + 1];
        B += pixels.data[k + 2];
        n++;
      }
    return n ? new THREE.Color(R / n / 255, G / n / 255, B / n / 255).convertSRGBToLinear() : null;
  };

  const buildings = buildingLayer(data, baseZ, (x, y) => sample(x, y, 2));
  const vegetation = vegetationLayer(data, surface, baseZ, (x, y) => sample(x, y, 1));
  // The roadway is painted as it is at one plan stage and painted again, where it differs, when the stage changes.
  let arrangement = stageArrangement(null);
  // Adjacent lane rings can wind in opposite directions. For union painting
  // orient their outer boundaries alike, preserving holes and source coordinates.
  const union = renderer.unionPaint === true;
  function orient(polys: Polygon[]): Polygon[] {
    return polys.map((poly) =>
      poly.map((ring, i) => {
        const area = ring.reduce((sum, [x, y], j) => {
          const [u, v] = ring[(j + 1) % ring.length];
          return sum + x * v - y * u;
        }, 0);
        return area > 0 === (i === 0) ? ring : ring.slice().reverse();
      }),
    );
  }
  const R = data.roadway;
  const paintedData = union
    ? {
        ...data,
        roadway: { ...R, pavement: orient(R.pavement), shoulders: orient(R.shoulders), concrete: orient(R.concrete) },
      }
    : data;

  const roadway = roadwayLayer(lane, paintedData, baseZ, maxAniso, arrangement.hiddenStopBars, union);
  const painted = (hidden: readonly string[]): number =>
    data.roadway.stopBars.filter((b) => !hidden.includes(b.lane)).length + (lane && hidden.length ? 1 : 0);
  const setStage = (stage: number | null | undefined): { stage: number; stopBars: number } | null => {
    const next = stageArrangement(stage);
    const was = arrangement;
    arrangement = next;
    if (was.unified !== next.unified) setShoulder?.(next.unified);
    const changed = data.roadway.stopBars.filter(
      (b) => was.hiddenStopBars.includes(b.lane) !== next.hiddenStopBars.includes(b.lane),
    );
    if (!changed.length)
      return was.stage === next.stage ? null : { stage: next.stage, stopBars: painted(next.hiddenStopBars) };
    for (const bar of [...changed, ...(lane ? [{ ring: [...lane.ring, ...lane.bar] }] : [])]) {
      // The bar and half a metre round it, in every tile it reaches into.
      const xs = bar.ring.map((p) => p[0]);
      const ys = bar.ring.map((p) => p[1]);
      const part = {
        x0: Math.min(...xs) - 0.5,
        x1: Math.max(...xs) + 0.5,
        y0: Math.min(...ys) - 0.5,
        y1: Math.max(...ys) + 0.5,
      };
      for (const t of roadway.tiles) {
        if (part.x1 <= t.box.x0 || part.x0 >= t.box.x1 || part.y1 <= t.box.y0 || part.y0 >= t.box.y1) continue;
        paintRoadway(paintedData, t.box, t.pxPerM, next.hiddenStopBars, union, lane, { canvas: t.canvas, part });
        t.texture.needsUpdate = true;
      }
    }
    return { stage: next.stage, stopBars: painted(next.hiddenStopBars) };
  };
  const layers: Record<SiteLayer, THREE.Object3D> = {
    ortho: ground,
    roadway: roadway.group,
    rail: trackLayer(data, surface, baseZ),
    buildings: buildings.group,
    vegetation: vegetation.group,
  };
  for (const l of Object.values(layers)) scene.add(l);
  return {
    scene,
    fog,
    baseZ,
    place: (x, y, above = 0) => new THREE.Vector3(x, heightAt(t, x, y) - baseZ + above, -y),
    sun,
    layers,
    proposedLane: lane,
    stats: {
      terrainCells: t.nx * t.ny,
      buildings: data.buildings.length,
      trees: data.trees.length,
      treesOnPavementLeftOut: vegetation.dropped,
      pitchedRoofs: buildings.pitched,
      tracks: data.tracks.length,
      lanes: data.roadway.lanes.length,
      markings: data.roadway.markings.length,
      stopBars: painted(arrangement.hiddenStopBars),
      symbols: data.roadway.symbols.length,
    },
    setStage,
  };
}
