import { pathAEquipment, type PlanSource } from '../path-a-drawing.ts';
import { bodiesWithin, trainOffsets } from '../actors/fleet.ts';
import type { SiteView, VehicleView, VehicleBodyView } from '../actors/types.ts';
import type { Site2D } from '../data2d.ts';
import type { SitePaths } from '../paths.ts';
import { stageArrangement } from '../stage.ts';
import { registrationOf } from '../data2d.ts';
import { base, ink, white, yellow, paper } from './base.ts';

const angle = (21.6 * Math.PI) / 180,
  cos = Math.cos(angle),
  sin = Math.sin(angle);
const colors: Record<string, string> = { R: '#B63931', Y: yellow, G: '#08745B', FY: yellow, S: '#B63931' };
type Point = { x: number; y: number };
type Target = { body: VehicleBodyView; vehicle: VehicleView };

/** One sheet per viewport. Its owner supplies the simulation snapshot and schedules every paint. */
export class SurveySheet {
  private readonly canvas: HTMLCanvasElement;
  private readonly cache: HTMLCanvasElement;
  private readonly site: Site2D;
  private readonly paths: SitePaths;
  private readonly geometry: PlanSource;
  private offset = { x: 0, y: 0 };
  private zoom = 1;
  private w = 0;
  private h = 0;
  private scale = 1;
  private dpr = 1;
  private cachedStage = 0;
  private targets: Target[] = [];
  private selected?: number;
  private lastTime = -1;
  private readonly proposed: Site2D['placements'];
  private signalCount = 0;
  private gateCount = 0;
  constructor(canvas: HTMLCanvasElement, site: Site2D, paths: SitePaths, geometry: PlanSource) {
    this.canvas = canvas;
    this.cache = canvas.ownerDocument.createElement('canvas');
    this.site = site;
    this.paths = paths;
    this.geometry = geometry;
    this.proposed = geometry.behavior.has('KI-84')
      ? pathAEquipment(site.placements, undefined, geometry.behavior.has('KI-88'))
      : site.placements;
  }

  private detection = true;
  private zone = true;
  private aerial = false;
  private photo?: HTMLImageElement;
  private extent?: { x: number; y: number; width: number; height: number };
  overlays(detection: boolean, zone: boolean, aerial: boolean) {
    if (this.detection === detection && this.zone === zone && this.aerial === aerial) return;
    this.detection = detection;
    this.zone = zone;
    this.aerial = aerial;
    this.cachedStage = 0;
    if (aerial && !this.photo) {
      this.photo = new Image();
      this.photo.onload = () => {
        this.cachedStage = 0;
      };
      const image = this.photo;
      void import('../../../data/site/ortho.json').then(({ default: ortho }) => {
        const { dx, dy } = registrationOf('usda-naip-' + ortho.acquired.slice(0, 4));
        const { x0, y0, x1, y1 } = ortho.extent;
        this.extent = { x: x0 + dx, y: -y1 - dy, width: x1 - x0, height: y1 - y0 };
        image.src = '/site/' + ortho.file;
      });
    }
  }
  fit() {
    this.zoom = 1;
    this.offset = { x: 0, y: 0 };
    this.cachedStage = 0;
  }
  pan(x: number, y: number) {
    this.offset.x += x;
    this.offset.y += y;
    this.cachedStage = 0;
  }
  magnify(factor: number, x = this.w / 2, y = this.h / 2) {
    const next = Math.min(4, Math.max(0.35, this.zoom * factor));
    this.pan(
      (x - this.w / 2 - this.offset.x) * (1 - next / this.zoom),
      (y - this.h / 2 - this.offset.y) * (1 - next / this.zoom),
    );
    this.zoom = next;
  }
  project({ x, y }: Point) {
    return {
      x: this.w / 2 + this.offset.x + this.scale * (cos * x + sin * y),
      y: this.h / 2 + this.offset.y + this.scale * (sin * x - cos * y),
    };
  }
  private world(c: CanvasRenderingContext2D) {
    const o = this.project({ x: 0, y: 0 });
    const k = this.scale * this.dpr;
    c.setTransform(k * cos, k * sin, k * sin, -k * cos, o.x * this.dpr, o.y * this.dpr);
  }
  private screen(c: CanvasRenderingContext2D) {
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }
  private rebuild(stage: number) {
    const c = this.cache.getContext('2d')!;
    this.screen(c);
    c.fillStyle = paper;
    c.fillRect(0, 0, this.w, this.h);
    this.world(c);
    base(c, this.site, this.paths, this.geometry, stage, this.scale, this.detection, this.zone);
    if (this.aerial && this.photo?.naturalWidth && this.extent) {
      const { x, y, width, height } = this.extent;
      c.save();
      c.globalAlpha = 0.46;
      c.scale(1, -1);
      c.drawImage(this.photo, x, y, width, height);
      c.restore();
    }
    this.screen(c);
    c.fillStyle = ink;
    c.font = '600 12px "Overpass Mono", monospace';
    c.textAlign = 'center';
    // Annotation anchors in metres relative to the rotated sheet origin.
    const origin = this.project({ x: 0, y: 0 });
    const label = (text: string, u: number, v: number, rotation = 0) => {
      const x = origin.x + u * this.scale,
        y = origin.y + v * this.scale;
      const half = c.measureText(text).width / 2;
      if (x < half + 6 || x > this.w - half - 6 || y < 20 || y > this.h - 20) return;
      c.save();
      c.translate(x, y);
      c.rotate(rotation);
      c.lineWidth = 3.5;
      c.strokeStyle = paper;
      c.strokeText(text, 0, 0);
      c.fillStyle = '#555650';
      c.fillText(text, 0, 0);
      c.restore();
    };
    if (this.scale >= 4) {
      label('SWEETWATER RD', -13, -29, -Math.PI / 2);
      label('TEMPLE ST', 23, -14, -0.13);
      label('US 78', -28, 10, 0.05);
      label('NORFOLK SOUTHERN', -21, -6, 0.04);
    }
    c.save();
    c.translate(31, 35);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(0, -11);
    c.lineTo(-6, 10);
    c.lineTo(0, 6);
    c.lineTo(6, 10);
    c.closePath();
    c.fill();
    c.fillText('N', 0, -14);
    c.restore();
    const len = 20 * this.scale;
    c.save();
    c.translate(16, this.h - 18);
    c.fillStyle = paper;
    c.fillRect(-5, -23, len + 10, 31);
    c.fillStyle = ink;
    c.fillText('20 m', len / 2, -7);
    c.fillRect(0, 0, len, 2);
    for (const x of [0, len / 2, len]) c.fillRect(x - 1, -3, 2, 7);
    c.restore();
    this.cachedStage = stage;
  }

  private vehicle(c: CanvasRenderingContext2D, v: VehicleView) {
    for (const b of v.bodies ?? [v]) {
      const p = this.project(b.position),
        margin = b.length * this.scale;
      if (p.x < -margin || p.y < -margin || p.x > this.w + margin || p.y > this.h + margin) continue;
      this.targets.push({ body: b, vehicle: v });
      c.save();
      c.translate(b.position.x, b.position.y);
      c.rotate(b.heading);
      c.fillStyle = v.speed < 0.05 ? yellow : white;
      c.lineWidth = 1 / this.scale;
      c.strokeStyle = ink;
      c.beginPath();
      c.rect(-b.length / 2, -b.width / 2, b.length, b.width);
      c.fill();
      c.stroke();
      if (this.selected === v.id) {
        c.strokeStyle = '#21D8FF';
        c.lineWidth = 2.5 / this.scale;
        c.strokeRect(-b.length / 2 - 0.25, -b.width / 2 - 0.25, b.length + 0.5, b.width + 0.5);
      }
      c.restore();
    }
  }
  private trains(c: CanvasRenderingContext2D, view: SiteView) {
    for (const train of view.trains) {
      const track = this.site.tracks[train.track ?? 0],
        d = train.direction;
      const a = train.head * d,
        b = a - track.length * d;
      for (const car of bodiesWithin(
        train.units,
        trainOffsets(train.units),
        Math.min(a, b) - 30,
        Math.max(a, b) + 30,
      )) {
        const p = track.at(train.head - d * car.mid);
        c.save();
        c.translate(p.x, p.y);
        c.rotate(Math.atan2(d * p.ty, d * p.tx));
        c.fillStyle = '#26292B';
        c.fillRect(-car.length / 2, -1.5, car.length, 3);
        c.strokeStyle = white;
        c.lineWidth = 1 / this.scale;
        c.strokeRect(-car.length / 2, -1.5, car.length, 3);
        c.beginPath();
        c.moveTo(-0.55, -0.92);
        c.lineTo(0.55, 0);
        c.lineTo(-0.55, 0.92);
        c.lineWidth = Math.max(1.6 / this.scale, 0.25);
        c.stroke();
        c.restore();
      }
    }
  }
  private equipment(c: CanvasRenderingContext2D, view: SiteView) {
    const layout = stageArrangement(view.stage);
    this.signalCount = this.gateCount = 0;
    const radius = Math.min(10, Math.max(6, this.scale * 1.14));
    c.font = 'bold ' + Math.round(radius * 1.22) + 'px monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const p of layout.unified ? this.proposed : this.site.placements) {
      if (p.condition === 'proposed' && !layout.unified) continue;
      if (
        layout.unified &&
        this.geometry.behavior.has('KI-84') &&
        (p.type === 'cabinet' || p.type === 'pole') &&
        p.rule === 'Path A proposed relocation'
      ) {
        const { x, y } = this.project({ x: p.xy[0], y: p.xy[1] });
        c.fillStyle = ink;
        if (p.type === 'cabinet') c.fillRect(x - 4, y - 3, 8, 6);
        else {
          c.beginPath();
          c.arc(x, y, 3, 0, 2 * Math.PI);
          c.fill();
        }
      }
      if (p.type !== 'signal-head' && p.type !== 'gate' && p.type !== 'stop-sign') continue;
      const { x, y } = this.project({ x: p.xy[0], y: p.xy[1] });
      if (p.type === 'gate' && view.gates) {
        this.gateCount++;
        const { arm, flasher } = view.gates;
        c.save();
        c.translate(x, y);
        c.rotate(angle - p.heading - Math.PI / 2);
        const len = p.armLength * this.scale * Math.sin((arm * Math.PI) / 2);
        c.fillStyle = white;
        c.fillRect(0, -2, len, 4);
        c.fillStyle = '#BF382A';
        for (let i = 0; i < len; i += 8) c.fillRect(i, -2, Math.min(4, len - i), 4);
        c.fillStyle = ink;
        c.fillRect(-4, -7, 8, 14);
        for (let i = 0; i < 2; i++) {
          c.fillStyle = flasher === i ? '#FF4E36' : white;
          c.beginPath();
          c.arc(0, i * 6 - 3, 2.4, 0, 2 * Math.PI);
          c.fill();
        }
        c.restore();
      } else {
        const state =
          p.type === 'stop-sign' && layout.stopSign ? 'S' : p.type === 'signal-head' ? view.signals?.[p.face] : null;
        if (!state) continue;
        this.signalCount++;
        const label = state === 'F' ? 'FY' : state;
        c.beginPath();
        c.arc(x, y, radius, 0, Math.PI * 2);
        c.fillStyle = colors[label];
        c.fill();
        c.lineWidth = 1.2;
        c.strokeStyle = white;
        c.stroke();
        c.fillStyle = colors[label] === yellow ? ink : white;
        c.fillText(p.type === 'signal-head' && p.kind === 'protected-left' ? '←' : label, x, y + 0.6);
      }
    }
  }
  draw(view: SiteView) {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight,
      dpr = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    if (w !== this.w || h !== this.h || dpr !== this.dpr) {
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.canvas.width = this.cache.width = Math.round(w * dpr);
      this.canvas.height = this.cache.height = Math.round(h * dpr);
      this.cachedStage = 0;
    }
    this.scale = Math.min(w / 70, h / 88) * this.zoom;
    const stage = view.stage ?? 1;
    if (view.time < this.lastTime || (this.cachedStage && this.cachedStage !== stage)) this.clear();
    this.lastTime = view.time;
    if (this.cachedStage !== stage) this.rebuild(stage);
    const c = this.canvas.getContext('2d')!;
    c.resetTransform();
    c.drawImage(this.cache, 0, 0);
    this.world(c);
    this.targets = [];
    for (const v of view.vehicles) this.vehicle(c, v);
    this.trains(c, view);
    this.screen(c);
    this.equipment(c, view);
    const v = view.vehicles.find((v) => v.id === this.selected);
    if (!v) this.clear();
    return v;
  }
  clear() {
    this.selected = undefined;
  }
  pick(x: number, y: number) {
    let best = 7;
    this.clear();
    for (const { body: b, vehicle: v } of this.targets) {
      const p = this.project(b.position),
        dx = x - p.x,
        dy = y - p.y;
      const a = angle - b.heading;
      const dist = Math.hypot(
        Math.max(0, Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - (b.length * this.scale) / 2),
        Math.max(0, Math.abs(dy * Math.cos(a) - dx * Math.sin(a)) - (b.width * this.scale) / 2),
      );
      if (dist <= best) {
        best = dist;
        this.selected = v.id;
      }
    }
  }
  cycle(direction: number) {
    const ids = [...new Set(this.targets.map((t) => t.vehicle.id))];
    const at = ids.findIndex((id) => id === this.selected);
    if (ids.length)
      this.selected = ids[at < 0 ? (direction > 0 ? 0 : ids.length - 1) : (at + direction + ids.length) % ids.length];
  }
  /** Screen positions in CSS pixels of the last frame, including articulated bodies. */
  snapshot() {
    return {
      signals: this.signalCount,
      gates: this.gateCount,
      vehicles: this.targets.map((t) => ({ ...this.project(t.body.position), id: t.vehicle.id })),
    };
  }
}
