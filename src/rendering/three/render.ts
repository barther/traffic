// The 3D view at run time (legacy applyScene, paintGround, resizeGL, place, placeRaw, snapshot and render3d). It owns
// all renderer state: the vehicle and train meshes, the camera, the gate animation and each vehicle's previous pose
// for interpolation, which the legacy page stored on the vehicles themselves (v._p) and is kept here in a WeakMap so
// that rendering never writes to simulation objects. Signal heads and arrow faces are lit from the displayed
// indications, the crossing gates and flashers from gateArmTarget and flasherPhase (all in signals/display.ts).
import * as THREE from 'three';
import { SK, warp } from '../../geometry/coordinates.ts';
import { geom, type Pose } from '../../geometry/paths.ts';
import { fmt } from '../../shared/format.ts';
import { displayedIndications, flasherPhase, gateArmTarget } from '../../signals/display.ts';
import type { Simulation } from '../../simulation/engine.ts';
import type { Train, Vehicle } from '../../simulation/types.ts';
import { createPen, paintStatic } from '../overhead.ts';
import type { Palette } from '../palette.ts';
import { CameraRig, type ViewName } from './camera.ts';
import { lin, PAL } from './materials.ts';
import type { TrainMesh } from './railroad.ts';
import { buildScene, type SceneHost, type SceneParts } from './scene.ts';
import { disposeVehicle, type VehicleMesh } from './vehicles.ts';

/** One daylight scene; the page no longer follows a dark theme (legacy isDark() always returned false). */
const DARK = false;

/** Ground colours the 3D ground texture takes from the scene palette instead of the page tokens. */
const GROUND_KEYS = [
  'land',
  'land2',
  'land3',
  'road',
  'shoulder',
  'lot',
  'mark',
  'ctr',
  'ballast',
  'row',
  'tie',
  'rail',
] as const;

/** Where a vehicle is drawn: its path pose, bent to the true leg angles (legacy pose). */
function pose(v: Vehicle, stage: number): Pose {
  const g = geom(v.path, v.x - v.len / 2, stage);
  return warp(g.x, g.y, g.a);
}

export interface ThreeViewOptions {
  /** The page's palette (zone overlay colours and the ground texture's non-ground colours). */
  C: Palette;
  reduceMotion: boolean;
  /** Marks the camera-view buttons (aria-pressed). */
  showPressedView: (view: ViewName | '') => void;
}

export class ThreeView {
  readonly parts: SceneParts;
  readonly camera: CameraRig;
  private readonly sim: Simulation;
  private readonly box: HTMLElement;
  private readonly C: Palette;
  private readonly reduceMotion: boolean;
  private readonly TMP = new THREE.Vector3();
  private readonly vmap = new Map<Vehicle, VehicleMesh>();
  private readonly tmap = new Map<Train, TrainMesh>();
  /** Each vehicle's pose before the last simulation step of the frame (legacy v._p). */
  private readonly prevPose = new WeakMap<Vehicle, Pose>();
  private w = 1;
  private h = 1;
  private stage = 0;
  private dark: boolean | null = null;
  private ov: boolean | null = null;
  /** Gate arm position for the animation, 0 up to 1 down. */
  private gateG = 0;

  constructor(parts: SceneParts, sim: Simulation, box: HTMLElement, o: ThreeViewOptions) {
    this.parts = parts;
    this.sim = sim;
    this.box = box;
    this.C = o.C;
    this.reduceMotion = o.reduceMotion;
    this.camera = new CameraRig(o.reduceMotion, o.showPressedView);
  }

  /** Applies the palette, the stage-dependent hardware and repaints the ground (legacy applyScene). */
  applyScene(showOv: boolean): void {
    const G = this.parts;
    const S = this.sim.S;
    const C = this.C;
    const dark = DARK;
    const p = PAL[dark ? 'night' : 'day'];
    const m = G.m;
    this.dark = dark;
    this.stage = S.stage;
    this.ov = showOv;
    G.scene.background = new THREE.Color(p.sky);
    G.fog.color.copy(lin(p.sky));
    G.hemi.color.copy(lin(p.hemiSky));
    G.hemi.groundColor.copy(lin(p.hemiGround));
    G.hemi.intensity = p.hemi;
    G.sun.color.copy(lin(p.sun));
    G.sun.intensity = p.sunI;
    G.lamps.forEach((l) => {
      l.intensity = p.lamp;
    });
    G.R.toneMappingExposure = p.expo;
    G.big.material.color.copy(lin(p.land));
    m.road.color.copy(lin(p.road));
    m.ballast.color.copy(lin(p.ballast));
    m.rail.color.copy(lin(p.rail3));
    m.bld.color.copy(lin(p.bld));
    m.roof.color.copy(lin(p.roof));
    m.blob.opacity = p.blob;
    for (let i = 0; i < G.crown.count; i++) G.crown.setColorAt(i, lin(p.tree[i % 3]));
    if (G.crown.instanceColor) G.crown.instanceColor.needsUpdate = true;
    G.zones.forEach((z) => {
      z.mat.color.copy(lin(z.z.loop ? C.loop : C.accent));
    });
    G.heads.forEach((h) => {
      h.glow.material.opacity = p.glow;
      h.s = '';
    });
    G.fyas.forEach((f) => {
      f.glow.material.opacity = p.glow;
    });
    G.signs.forEach((t) => {
      t.draw();
    });
    const st = S.stage;
    G.masts.forEach((ms) => {
      ms.g.visible = ms.stages.indexOf(st) >= 0;
    });
    G.stopSign.visible = st < 4;
    const tw = st === 4 ? 9.6 : 6.4;
    const tc = st === 4 ? 68.4 : 70;
    G.templeExt.scale.z = tw;
    G.templeExt.position.set(222.5 + Math.cos(G.aT) * 450 - 60, -0.03, tc - SK.t * 159.25 + Math.sin(G.aT) * 450 - 100);
    this.paintGround(showOv);
  }

  /** Paints the ground texture with the overhead painter in scene colours (legacy paintGround). */
  private paintGround(showOv: boolean): void {
    const G = this.parts;
    const p = PAL[this.dark ? 'night' : 'day'];
    const C: Palette = { ...this.C };
    GROUND_KEYS.forEach((q) => {
      C[q] = p[q];
    });
    const ctx = G.gctx;
    ctx.setTransform(8, 0, 0, 8, 480, 160);
    paintStatic(createPen(ctx, C), { flat: false, stage: this.sim.S.stage, showOverlays: showOv, noise: G.noise });
    G.gtex.needsUpdate = true;
  }

  /** Sizes the drawing buffer and camera to the map box (legacy resizeGL). */
  resize(): void {
    const G = this.parts;
    const w = this.box.clientWidth || 800;
    const h = this.box.clientHeight || 450;
    this.w = w;
    this.h = h;
    G.R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    G.R.setSize(w, h, false);
    G.cam.aspect = w / h;
    G.cam.updateProjectionMatrix();
  }

  /** Records every vehicle's pose; called just before the last simulation step of a frame (legacy snapshot). */
  snapshot(): void {
    const S = this.sim.S;
    for (let i = 0; i < S.veh.length; i++) this.prevPose.set(S.veh[i], pose(S.veh[i], S.stage));
  }

  /** Positions an HTML label over model point (x, y) at height h, or hides it (legacy place). */
  private place(el: HTMLElement, x: number, y: number, h: number, show: boolean): void {
    if (!show) {
      if (!el.hidden) el.hidden = true;
      return;
    }
    const w = warp(x, y, 0);
    this.TMP.set(w.x - 60, h || 0, w.y - 100).project(this.parts.cam);
    this.setLabel(el);
  }

  /** As place, for a point already in true-layout coordinates (legacy placeRaw). */
  private placeRaw(el: HTMLElement, x: number, y: number, h: number): void {
    this.TMP.set(x - 60, h || 0, y - 100).project(this.parts.cam);
    this.setLabel(el);
  }

  private setLabel(el: HTMLElement): void {
    const TMP = this.TMP;
    if (TMP.z > 1 || Math.abs(TMP.x) > 1.1 || Math.abs(TMP.y) > 1.1) {
      if (!el.hidden) el.hidden = true;
      return;
    }
    if (el.hidden) el.hidden = false;
    el.style.transform =
      'translate(' +
      ((TMP.x * 0.5 + 0.5) * this.w).toFixed(1) +
      'px,' +
      ((-TMP.y * 0.5 + 0.5) * this.h).toFixed(1) +
      'px) translate(-50%,-50%)';
  }

  /**
   * Draws one frame (legacy render3d). alphaI is the fraction of a step since the last one, used to interpolate
   * vehicles from their previous pose and trains in time.
   */
  render(alphaI: number, showOv: boolean): void {
    const G = this.parts;
    const S = this.sim.S;
    const K = this.sim.K;
    const reduce = this.reduceMotion;
    const st = S.stage;
    const c = S.calls || {};
    const dark = DARK;
    const a = alphaI;
    const t = S.t - (1 - a) * K.dt;
    if (this.stage !== st || this.dark !== dark || this.ov !== showOv) this.applyScene(showOv);
    if (this.box.clientWidth !== this.w || this.box.clientHeight !== this.h) this.resize();
    this.camera.update(G.cam);
    // vehicles, interpolated between simulation steps
    const alive = new Set(S.veh);
    const tv = S.tracked;
    let tg: Pose | null = null;
    for (let i = 0; i < S.veh.length; i++) {
      const v = S.veh[i];
      let o = this.vmap.get(v);
      if (!o || o.tracked !== !!v.tracked) {
        if (o) {
          G.vehG.remove(o.g);
          disposeVehicle(o);
        }
        o = G.mkVehicle(v);
        this.vmap.set(v, o);
        G.vehG.add(o.g);
      }
      let g = pose(v, st);
      const q = this.prevPose.get(v);
      if (q && a < 1) {
        let da = g.a - q.a;
        da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
        g = { x: q.x + (g.x - q.x) * a, y: q.y + (g.y - q.y) * a, a: q.a + da * a };
      }
      o.g.position.set(g.x - 60, 0, g.y - 100);
      o.g.rotation.y = -g.a;
      const acc2 = v.v - o.pv;
      o.pv = v.v;
      o.pitch += (Math.max(-1, Math.min(1, acc2 * 4)) * 0.02 - o.pitch) * 0.12;
      o.inner.rotation.z = reduce ? 0 : o.pitch;
      const tm = v.v < 0.05 ? G.m.tlOn : G.m.tl;
      if (o.tl.material !== tm) o.tl.material = tm;
      o.pool.visible = dark;
      if (v === tv) tg = g;
    }
    this.vmap.forEach((ob, key) => {
      if (!alive.has(key)) {
        G.vehG.remove(ob.g);
        disposeVehicle(ob);
        this.vmap.delete(key);
      }
    });
    const showT = !!(tv && !tv.done && tg);
    G.ring.visible = showT;
    if (tv && !tv.done && tg) {
      const rs = Math.max(tv.len / 2, 2.2) + 1.4 + (reduce ? 0 : 0.2 * Math.sin(performance.now() / 300));
      G.ring.position.set(tg.x - 60, 0.08, tg.y - 100);
      G.ring.scale.set(rs, rs, rs);
    }
    // overlays
    G.zones.forEach((z) => {
      const show = showOv && st >= z.z.min;
      const dead = z.z.f && S.flags.fault && st >= 3;
      const on = !!c[z.z.k] && !dead;
      z.mesh.visible = show;
      z.mat.opacity = dead ? 0.08 : on ? 0.7 : 0.2;
      z.el.classList.toggle('dead', !!dead);
      this.place(z.el, z.z.lx, z.z.ly, 0, show);
    });
    // signal heads and arrow faces, from the displayed indications
    const D = displayedIndications(S);
    G.heads.forEach((h) => {
      const s = D[h.face];
      if (h.s === s) return;
      h.s = s;
      const idx = s === 'R' ? 0 : s === 'Y' ? 1 : 2;
      h.ls.forEach((l, j) => {
        l.material.color.copy(j === idx ? G.COL[j] : G.OFF);
      });
      h.glow.position.y = [0.38, 0, -0.38][idx];
      h.glow.material.color.copy(G.COL[idx]);
    });
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    G.fyas.forEach((F) => {
      const ns = D[F.face];
      const ni = ns === 'R' ? 0 : ns === 'Y' ? 1 : ns === 'F' ? 2 : 3;
      const non = ns !== 'F' || blink;
      F.arrow.visible = F.glow.visible = non;
      F.arrow.position.y = F.glow.position.y = F.ys[ni];
      F.arrow.material.color.copy(G.COL[ni === 0 ? 0 : ni === 3 ? 2 : 1]);
      F.glow.material.color.copy(F.arrow.material.color);
    });
    // gates (the arms' visual timing, not the engine's gate-down rule: KI-22, see signals/display.ts)
    const target = gateArmTarget(S);
    this.gateG += (target - this.gateG) * 0.06;
    if (reduce) this.gateG = target;
    const gateG = this.gateG;
    const flash = flasherPhase(S);
    G.gates.forEach((gt) => {
      gt.piv.rotation.z = gt.dir * (1 - gateG) * 1.45;
      gt.fl.forEach((l, j) => {
        l.material.color.copy(flash === j ? G.COL[0] : G.OFF);
      });
    });
    // train: each car follows the track through its slight bend at the crossing
    const live = new Set(S.trains);
    S.trains.forEach((tr) => {
      let ob = this.tmap.get(tr);
      if (!ob) {
        ob = G.mkTrain(tr);
        this.tmap.set(tr, ob);
      }
      const hx = tr.dir > 0 ? 56.75 + (t - tr.arriveAt) * tr.speed : 63.25 - (t - tr.arriveAt) * tr.speed;
      ob.cars.forEach((cr) => {
        const x = tr.dir > 0 ? hx - cr.mid : hx + cr.mid;
        const w = warp(x, 88.1, tr.dir > 0 ? 0 : Math.PI);
        cr.g.visible = x > -320 && x < 480;
        cr.g.position.set(w.x - 60, 0, w.y - 100);
        cr.g.rotation.y = -w.a;
      });
    });
    this.tmap.forEach((ob, key) => {
      if (!live.has(key)) {
        ob.cars.forEach((cr) => {
          G.scene.remove(cr.g);
        });
        this.tmap.delete(key);
      }
    });
    G.queue.visible = S.flags.blocked;
    G.R.render(G.scene, G.cam);
    const Lb = G.labels;
    const narrow = this.w < 520;
    this.place(Lb.sw, 51, 36, 0, true);
    this.place(Lb.ss, 52, 150, 0, !narrow);
    this.place(Lb.tp, narrow ? 92 : 108, st === 4 ? 59.5 : 62.5, 0, true);
    this.place(Lb.rr, narrow ? 100 : 122, 84, 0, true);
    this.place(Lb.us, narrow ? 100 : 118, 123.5, 0, true);
    this.place(Lb.cz, 45, 72, 0, showOv && st === 4 && !narrow);
    this.place(Lb.stop, 71, 63, 0, st < 4 && !narrow);
    this.place(Lb.blk, 49, 165, 0, S.flags.blocked);
    if (tv && !tv.done && tg && (tv.path === 'SB' || tv.path === 'TL')) {
      const txt = tv.v < 0.05 && tv.stopped > 0.5 ? 'Waiting ' + fmt(tv.stopped) : 'Test vehicle';
      if (Lb.tv.textContent !== txt) Lb.tv.textContent = txt;
      this.placeRaw(Lb.tv, tg.x, tg.y, 6);
    } else this.place(Lb.tv, 0, 0, 0, false);
  }
}

/**
 * Builds the 3D view, or returns null when WebGL is not available (legacy initGL, from building the scene to
 * snapping to the overview, sizing, applying the scene and attaching the orbit controls). May throw.
 */
export function createThreeView(
  host: SceneHost,
  sim: Simulation,
  showOv: boolean,
  o: ThreeViewOptions,
): ThreeView | null {
  const parts = buildScene(host);
  if (!parts) return null;
  const view = new ThreeView(parts, sim, host.box, o);
  view.camera.setView('overview', true);
  view.resize();
  view.applyScene(showOv);
  view.camera.attach(parts.R.domElement);
  return view;
}
