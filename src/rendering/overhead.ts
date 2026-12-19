// The overhead map: a 2D canvas drawing of the intersection in straight model coordinates (legacy page paintStatic,
// draw and their drawing helpers). The page shows it when WebGL is not available; the 3D scene also uses
// paintStatic() to paint its ground texture (rendering/three/render.ts, paintGround).
//
// Drawing order, constants and arithmetic are the legacy page's, unchanged. Signal lamps read the displayed
// indications, and the crossing gates and flashers read gateArmTarget and flasherPhase, all from signals/display.ts;
// nothing here computes signal logic. Drawing never changes the simulation.
import { geom } from '../geometry/paths.ts';
import { SK } from '../geometry/coordinates.ts';
import { fmt } from '../shared/format.ts';
import { displayedIndications, flasherPhase, gateArmTarget } from '../signals/display.ts';
import type { Simulation } from '../simulation/engine.ts';
import type { Palette } from './palette.ts';

/** Drawing helpers bound to one 2D context and palette (legacy rr, line, text, hatch, turnArrow, lamp, zone). */
export interface Pen {
  readonly ctx: CanvasRenderingContext2D;
  readonly C: Palette;
  rr(x: number, y: number, w: number, h: number, r: number): void;
  line(x1: number, y1: number, x2: number, y2: number, col: string, w: number, dash?: number[]): void;
  text(s: string, x: number, y: number, col: string, size?: number, weight?: number, align?: CanvasTextAlign): void;
  hatch(x0: number, y0: number, x1: number, y1: number, col: string): void;
  turnArrow(x: number, y: number, ang: number, side: number): void;
  lamp(x: number, y: number, s: string, r?: number): void;
  zone(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    lx: number,
    ly: number,
    on: boolean | undefined,
    col: string,
    dead: boolean,
  ): void;
}

export function createPen(ctx: CanvasRenderingContext2D, C: Palette): Pen {
  function rr(x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }
  function line(x1: number, y1: number, x2: number, y2: number, col: string, w: number, dash?: number[]): void {
    ctx.beginPath();
    ctx.setLineDash(dash || []);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  function text(
    s: string,
    x: number,
    y: number,
    col: string,
    size?: number,
    weight?: number,
    align?: CanvasTextAlign,
  ): void {
    ctx.font = (weight || 600) + ' ' + (size || 4) + 'px Overpass, "Segoe UI", sans-serif';
    ctx.fillStyle = col;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }
  function hatch(x0: number, y0: number, x1: number, y1: number, col: string): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.clip();
    ctx.globalAlpha = 0.55;
    for (let hx = x0 - (y1 - y0); hx < x1; hx += 2.6) line(hx, y1, hx + (y1 - y0), y0, col, 0.25);
    ctx.restore();
  }
  function turnArrow(x: number, y: number, ang: number, side: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(0.78, 0.78);
    ctx.beginPath();
    ctx.moveTo(-2.4, 0.5 * side);
    ctx.lineTo(0.4, 0.5 * side);
    ctx.lineTo(0.4, -0.5 * side);
    ctx.strokeStyle = C.mark;
    ctx.lineWidth = 0.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0.4, -1.7 * side);
    ctx.lineTo(-0.5, -0.5 * side);
    ctx.lineTo(1.3, -0.5 * side);
    ctx.closePath();
    ctx.fillStyle = C.mark;
    ctx.fill();
    ctx.restore();
  }
  function lamp(x: number, y: number, s: string, r?: number): void {
    r = r || 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r + 0.7, 0, 7);
    ctx.fillStyle = C['lamp-off'];
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = s === 'G' ? C['sig-g'] : s === 'Y' ? C['sig-y'] : C['sig-r'];
    ctx.fill();
  }
  function zone(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    lx: number,
    ly: number,
    on: boolean | undefined,
    col: string,
    dead: boolean,
  ): void {
    rr(x, y, w, h, 0.6);
    ctx.globalAlpha = dead ? 0.35 : 1;
    if (on) {
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.75;
      ctx.fill();
      ctx.globalAlpha = dead ? 0.35 : 1;
    }
    ctx.setLineDash(on ? [] : [1.2, 0.9]);
    ctx.strokeStyle = col;
    ctx.lineWidth = 0.45;
    ctx.stroke();
    ctx.setLineDash([]);
    rr(lx - 2.6, ly - 2.6, 5.2, 5.2, 0.8);
    ctx.fillStyle = col;
    ctx.fill();
    text(label, lx, ly + 0.2, C['accent-ink'], 3.6, 700, 'center');
    if (dead) {
      line(lx - 2.6, ly - 2.6, lx + 2.6, ly + 2.6, C.bad, 0.6);
    }
    ctx.globalAlpha = 1;
  }
  return { ctx, C, rr, line, text, hatch, turnArrow, lamp, zone };
}

export interface StaticOptions {
  /** true: the flat map (straight legs, labels); false: the 3D ground texture (sheared legs, ground detail). */
  flat: boolean;
  stage: number;
  /** Detection overlays switched on (the clear-zone edges; always drawn on the flat map). */
  showOverlays: boolean;
  /** Noise canvas for the ground grain; required when flat is false. */
  noise: HTMLCanvasElement | null;
}

/** Paints the roads, track, markings and ground (legacy paintStatic). */
export function paintStatic(pen: Pen, o: StaticOptions): void {
  const { ctx, C, line, text, hatch, turnArrow } = pen;
  const flat = o.flat;
  const st = o.stage;
  let p = 0;
  const tN = st === 4 ? 63.6 : 66.8;
  const k = flat ? 0 : 1;
  const ov = flat || o.showOverlays;
  const rich = !flat;
  const X0 = -60;
  const X1 = 222.5;
  const Y0 = -20;
  const Y1 = 220;
  function sh(b: number, c: number, ox: number, oy: number, fn: () => void): void {
    ctx.save();
    ctx.transform(1, b * k, c * k, 1, -c * k * oy, -b * k * ox);
    fn();
    ctx.restore();
  }
  function pave(x: number, y: number, w: number, h: number): void {
    if (p === 0) {
      if (rich) {
        ctx.fillStyle = C.shoulder;
        ctx.fillRect(x - 0.8, y - 0.8, w + 1.6, h + 1.6);
      }
    } else {
      ctx.fillStyle = C.road;
      ctx.fillRect(x, y, w, h);
    }
  }
  function fillet(x: number, y: number, r: number, sx: number, sy: number): void {
    if (p !== 1) return;
    ctx.fillStyle = C.road;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + sx * r, y);
    ctx.quadraticCurveTo(x, y, x, y + sy * r);
    ctx.closePath();
    ctx.fill();
  }
  function track(x0: number, x1: number): void {
    if (rich) {
      ctx.fillStyle = C.row;
      ctx.fillRect(x0, 80, x1 - x0, 16.5);
    }
    ctx.fillStyle = C.ballast;
    ctx.fillRect(x0, 85.3, x1 - x0, 5.6);
    for (let q = Math.ceil(x0 / 0.7) * 0.7; q < x1; q += 0.7) line(q, 86.75, q, 89.45, C.tie, 0.24);
    [87.38, 88.82].forEach((y) => {
      line(x0, y, x1, y, C.rail, 0.14);
    });
  }
  function core(): void {
    if (p < 2) {
      pave(56.75, Y0, 6.5, 118.6 - Y0);
      pave(X0, 102.6, 56.75 - X0, 14.1);
      pave(56.75, 101.2, 10.15, 17.4);
      fillet(56.75, 102.6, 5, -1, -1);
      fillet(63.25, 101.2, 5, 1, -1);
      fillet(56.75, 116.7, 4, -1, 1);
      return;
    }
    [87.38, 88.82].forEach((y) => {
      line(56.75, y, 63.25, y, C.rail, 0.16);
    });
    [
      [Y0, st === 4 ? 61.5 : tN - 2],
      [75, 84.8],
      [91.4, 101],
    ].forEach((s) => {
      line(60, s[0], 60, s[1], C.ctr, 0.2);
    });
    line(X0, 106.2, 56.75, 106.2, C.ctr, 0.22);
    line(X0, 109.3, 24, 109.3, C.ctr, 0.22);
    hatch(X0, 106.2, 24, 109.3, C.ctr);
    line(24, 109.3, 54, 109.3, C.mark, 0.18);
    line(X0, 112.9, 54, 112.9, C.mark, 0.15, [3, 9]);
    turnArrow(47, 107.75, 0, 1);
    turnArrow(33, 107.75, 0, 1);
    turnArrow(47, 114.8, 0, -1);
    turnArrow(24, 114.8, 0, -1);
    line(54, 106.2, 54, 116.7, C.mark, 0.5);
    // The two stop bars at the railroad belong to the existing layout. A unified intersection has stop bars only on its perimeter.
    if (st < 4) {
      line(56.75, 82.8, 60, 82.8, C.mark, 0.5);
      line(60, 93.4, 63.25, 93.4, C.mark, 0.5);
    }
    if (st === 4) {
      line(56.75, 61.5, 60, 61.5, C.mark, 0.5);
      if (ov) {
        // side edges only: nothing drawn across the lanes
        line(56.2, 62.6, 56.2, 100.8, C.accent, 0.35, [1.4, 1]);
        line(63.8, 62.6, 63.8, 100.8, C.accent, 0.35, [1.4, 1]);
      }
      if (flat) {
        text('Clear zone', 50, 70, C.accent, 3.2, 700, 'right');
        text('no standing', 50, 73.8, C.accent, 2.8, 600, 'right');
      }
    }
  }
  function temple(): void {
    if (p < 2) {
      if (p === 0 && rich) {
        ctx.fillStyle = C.lot;
        ctx.fillRect(69, tN - 30, 62, 28.6);
      }
      pave(63.25, tN, X1 - 63.25, 73.2 - tN);
      fillet(63.25, tN, 4, 1, -1);
      fillet(63.25, 73.2, 4, 1, 1);
      return;
    }
    line(66, 70, X1, 70, C.ctr, 0.2);
    if (st === 4) {
      line(65, 63.6, 65, 70, C.mark, 0.5);
      line(66, 66.8, X1, 66.8, C.mark, 0.15, [3, 9]);
      text('RIGHT ONLY', 112, 65.3, C.mark, 1.7, 700);
      text('LEFT ONLY', 112, 68.5, C.mark, 1.7, 700);
    } else if (flat) {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const an = Math.PI / 8 + (i * Math.PI) / 4;
        ctx[i ? 'lineTo' : 'moveTo'](65.2 + 1.5 * Math.cos(an), 64.4 + 1.5 * Math.sin(an));
      }
      ctx.closePath();
      ctx.fillStyle = C['sig-r'];
      ctx.fill();
      text('Stop control', 68, 64.4, C.muted, 2.8, 600);
    }
  }
  function east(): void {
    if (p < 2) {
      if (p === 0) {
        if (rich) {
          ctx.fillStyle = C.shoulder;
          ctx.fillRect(66.9, 100.4, X1 - 66.9, 19);
        }
        return;
      }
      ctx.fillStyle = C.road;
      ctx.beginPath();
      ctx.moveTo(66.9, 101.2);
      ctx.lineTo(96, 101.2);
      ctx.lineTo(104, 104.3);
      ctx.lineTo(X1, 104.3);
      ctx.lineTo(X1, 118.6);
      ctx.lineTo(66.9, 118.6);
      ctx.closePath();
      ctx.fill();
      return;
    }
    line(66.9, 111.4, X1, 111.4, C.ctr, 0.22);
    line(100, 107.9, X1, 107.9, C.ctr, 0.22);
    hatch(100, 107.9, X1, 111.4, C.ctr);
    line(68.5, 107.9, 100, 107.9, C.mark, 0.18);
    line(68.5, 104.3, 96, 104.3, C.mark, 0.15, [3, 9]);
    line(68.5, 114.9, X1, 114.9, C.mark, 0.18);
    hatch(68.5, 114.9, X1, 118.6, C.mark);
    turnArrow(76, 109.65, Math.PI, 1);
    turnArrow(90, 109.65, Math.PI, 1);
    turnArrow(76, 102.75, Math.PI, -1);
    turnArrow(88, 102.75, Math.PI, -1);
    line(68.5, 101.2, 68.5, 111.4, C.mark, 0.5);
  }
  function south(): void {
    if (p < 2) {
      if (p === 0 && rich) {
        ctx.fillStyle = C.lot;
        ctx.fillRect(69, 121.5, 34, 32);
        ctx.fillRect(24, 119.5, 31, 30);
      }
      pave(56.75, 118.6, 10.15, Y1 - 118.6);
      fillet(66.9, 118.6, 4, 1, 1);
      return;
    }
    line(60, 119.6, 60, Y1, C.ctr, 0.2);
    line(63.4, 120.1, 63.4, Y1, C.mark, 0.15, [3, 9]);
    turnArrow(61.7, 128, -Math.PI / 2, 1);
    turnArrow(61.7, 146, -Math.PI / 2, 1);
    line(60, 120.1, 66.9, 120.1, C.mark, 0.5);
  }
  ctx.fillStyle = C.land;
  ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
  if (rich) {
    let sd = 11;
    for (let i = 0; i < 230; i++) {
      sd = (sd * 16807) % 2147483647;
      const bx = X0 + (sd % 2825) / 10;
      sd = (sd * 16807) % 2147483647;
      const by = Y0 + (sd % 2400) / 10;
      sd = (sd * 16807) % 2147483647;
      const br = 4 + (sd % 120) / 10;
      const gr = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      gr.addColorStop(0, i % 2 ? C.land2 : C.land3);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = gr;
      ctx.fillRect(bx - br, by - br, 2 * br, 2 * br);
    }
    ctx.globalAlpha = 1;
  }
  sh(SK.w, 0, 56.75, 0, () => {
    track(X0, 56.75);
  });
  track(56.75, X1);
  for (p = 0; p < 3; p++) {
    if (p === 2 && rich) ctx.globalAlpha = 0.86;
    core();
    sh(-SK.t, 0, 63.25, 0, temple);
    sh(-SK.e, 0, 66.9, 0, east);
    sh(0, SK.s, 0, 118.6, south);
  }
  ctx.globalAlpha = 1;
  if (rich) {
    // repairs, grain and mottling
    const noise = o.noise;
    if (!noise) throw new Error('paintStatic: the 3D ground texture needs the noise canvas');
    let sd2 = 5;
    ctx.fillStyle = '#000';
    for (let i = 0; i < 26; i++) {
      sd2 = (sd2 * 16807) % 2147483647;
      const px = sd2 % 2 ? 58 + (sd2 % 40) / 10 : (sd2 % 1600) / 10;
      sd2 = (sd2 * 16807) % 2147483647;
      const py = px < 63 ? (sd2 % 2000) / 10 : 104 + (sd2 % 120) / 10;
      ctx.globalAlpha = 0.05 + (i % 3) * 0.03;
      ctx.fillRect(px, py, 1.2 + (i % 4), 0.8 + (i % 3) * 0.7);
    }
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.4;
    const grain = ctx.createPattern(noise, 'repeat');
    if (grain) ctx.fillStyle = grain;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.globalAlpha = 0.4;
    ctx.drawImage(noise, 0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }
  const nc = flat ? C.muted : C.mark;
  ctx.save();
  ctx.translate(flat ? 150 : 146, flat ? 16 : 24);
  ctx.rotate(0.367);
  line(0, 7, 0, -1, nc, 0.5);
  ctx.beginPath();
  ctx.moveTo(0, -2.4);
  ctx.lineTo(-1.6, 0.6);
  ctx.lineTo(1.6, 0.6);
  ctx.closePath();
  ctx.fillStyle = nc;
  ctx.fill();
  text('N', 0, -5.4, nc, 4, 700, 'center');
  ctx.restore();
}

/** The flat map on the page's own canvas (legacy draw and resize). */
export class OverheadMap {
  readonly canvas: HTMLCanvasElement;
  private readonly pen: Pen;
  private readonly reduceMotion: boolean;
  private scale = 1;
  /** Gate arm position for the animation, 0 up to 1 down (renderer state, not simulation state). */
  private gateG = 0;

  constructor(canvas: HTMLCanvasElement, C: Palette, reduceMotion: boolean) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.canvas = canvas;
    this.pen = createPen(ctx, C);
    this.reduceMotion = reduceMotion;
  }

  /** Sizes the backing store to the element (legacy resize). */
  resize(): void {
    const cv = this.canvas;
    const w = cv.clientWidth || 520;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(((w * 640) / 520) * dpr);
    this.scale = cv.width / 162.5;
  }

  /** Draws one frame (legacy draw). */
  draw(sim: Simulation, showOverlays: boolean): void {
    const S = sim.S;
    const K = sim.K;
    const { ctx, C, rr, line, text, lamp, zone } = this.pen;
    const t = S.t;
    const D = displayedIndications(S);
    const st = S.stage;
    const c = S.calls || {};
    let g;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    paintStatic(this.pen, { flat: true, stage: st, showOverlays, noise: null });
    // detection zones
    zone(56.95, 92.5, 2.9, 8.5, 'C', 51.5, 96.7, c.c, C.loop, false);
    if (st >= 3) zone(56.95, 76.3, 2.9, 7, 'B', 51.5, 79.8, c.b, C.accent, S.flags.fault);
    if (st === 4) {
      zone(56.95, 47, 2.9, 15, 'A', 51.5, 54.5, c.a, C.accent, S.flags.fault);
      zone(65.2, 67, 14, 2.8, 'D', 83, 76.6, c.d, C.accent, false);
      zone(65.2, 63.8, 14, 2.8, 'E', 83, 60.2, c.e, C.accent, false);
    }
    // blocked exit queue
    if (S.flags.blocked) {
      ctx.fillStyle = C.muted;
      [153.8, 160.6, 167.4, 174.2].forEach((y) => {
        rr(57.4, y, 2, 4.6, 0.5);
        ctx.fill();
      });
      text('Exit blocked', 53.5, 165, C.bad, 3.6, 700, 'right');
    }
    // labels
    text('Southbound', 53.5, 8, C.ink, 3.8, 700, 'right');
    text('Sweetwater', 53.5, 12.6, C.ink, 3.8, 700, 'right');
    text('Temple Street', 118, (st === 4 ? 63.6 : 66.8) - 3, C.ink, 3.8, 700);
    text('Railroad', 118, 82.5, C.ink, 3.8, 700);
    text('US 78  Veterans Memorial', 84, 123, C.ink, 3.8, 700);
    text('Scaled from the map / Angles straightened', 160, 196, C.muted, 3.2, 600, 'right');
    // vehicles
    for (let i = 0; i < S.veh.length; i++) {
      const v = S.veh[i];
      g = geom(v.path, v.x - v.len / 2, st);
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.a);
      const cross = v.path.length === 3;
      ctx.fillStyle = v.tracked ? C.accent : v.type === 'bus' ? C.ctr : cross ? C['veh-2'] : v.hue ? C.veh : C['veh-2'];
      rr(-v.len / 2, -v.T.w / 2, v.len, v.T.w, v.type === 'moto' ? 0.4 : 0.6);
      ctx.fill();
      ctx.strokeStyle = C['lamp-off'];
      ctx.lineWidth = 0.18;
      ctx.stroke();
      ctx.restore();
      if (v.tracked && !v.done) {
        ctx.beginPath();
        ctx.arc(g.x, g.y, Math.max(v.len / 2, 2.4) + 1.6, 0, 7);
        ctx.strokeStyle = C.accent;
        ctx.lineWidth = 0.4;
        ctx.stroke();
      }
    }
    const tv = S.tracked;
    if (tv && !tv.done && (tv.path === 'SB' || tv.path === 'TL')) {
      g = geom(tv.path, tv.x - tv.len / 2, st);
      const lbl = tv.v < 0.05 && tv.stopped > 0.5 ? 'Waiting ' + fmt(tv.stopped) : 'Test vehicle';
      const lx = tv.path === 'SB' ? 44 : g.x + 3;
      const ly = tv.path === 'SB' ? g.y : g.y + 7;
      const al: CanvasTextAlign = tv.path === 'SB' ? 'right' : 'left';
      ctx.font = '700 3.6px Overpass, sans-serif';
      const tw = ctx.measureText(lbl).width;
      rr(al === 'right' ? lx - tw - 2.4 : lx - 1.2, ly - 3, tw + 3.6, 6, 1);
      ctx.fillStyle = C.surface;
      ctx.fill();
      ctx.strokeStyle = C.accent;
      ctx.lineWidth = 0.3;
      ctx.stroke();
      text(lbl, al === 'right' ? lx - 0.6 : lx + 0.6, ly + 0.2, C.accent, 3.6, 700, al);
    }
    // gates (the arms' visual timing, not the engine's gate-down rule: KI-22, see signals/display.ts)
    const target = gateArmTarget(S);
    this.gateG += (target - this.gateG) * 0.12;
    if (this.reduceMotion) this.gateG = target;
    const gateG = this.gateG;
    if (S.pre || gateG > 0.02) {
      const fl = flasherPhase(S) === 0;
      [
        [55.6, 84, 1],
        [64.4, 92.2, -1],
      ].forEach((q) => {
        ctx.beginPath();
        ctx.arc(q[0], q[1], 0.8, 0, 7);
        ctx.fillStyle = fl ? C['sig-r'] : C['lamp-off'];
        ctx.fill();
        if (gateG > 0.02) {
          line(q[0], q[1], q[0] + q[2] * 4.4 * gateG, q[1], C['sig-r'], 0.7);
          line(q[0], q[1], q[0] + q[2] * 4.4 * gateG, q[1], C.mark, 0.7, [0.9, 0.9]);
        }
      });
    }
    // trains
    S.trains.forEach((tr) => {
      const hx = tr.dir > 0 ? 56.75 + (t - tr.arriveAt) * tr.speed : 63.25 - (t - tr.arriveAt) * tr.speed;
      const y = 88.1;
      let off = 0;
      let n = 0;
      while (off < tr.len) {
        const L = n < K.train.locos ? K.train.loco : K.train.car;
        const x0 = tr.dir > 0 ? hx - off - L : hx + off;
        if (x0 < 165 && x0 + L > -3) {
          rr(x0, y - 1.5, L, 3, 0.5);
          ctx.fillStyle = n < K.train.locos ? C.ink : n % 3 === 1 ? C.loop : C.muted;
          ctx.fill();
          ctx.strokeStyle = C['lamp-off'];
          ctx.lineWidth = 0.15;
          ctx.stroke();
        }
        off += L + K.train.gap;
        n++;
      }
    });
    // signal heads (displayed indications)
    lamp(52.5, 119, D.EBT, 1.2);
    lamp(69.5, 99.4, D.WBT, 1.2);
    lamp(68.6, 121.8, D.XN, 1.2);
    if (st === 4) {
      lamp(54.8, 80.4, D.SB, 1.2);
      lamp(54.6, 68.4, D.TL, 0.9);
      lamp(54.6, 65.2, D.TR, 0.9);
    } else lamp(54.8, 81, D.SB, 1.2);
  }
}
