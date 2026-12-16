// Camera of the 3D scene (legacy VIEWS, setView, markView, zoom, the orbit drag and ctrl-wheel zoom, and the camera
// easing at the top of render3d). The camera orbits a target point on the ground; the current pose eases toward the
// goal pose every frame.
import type * as THREE from 'three';

export interface CameraPose {
  /** Azimuth, radians. */
  az: number;
  /** Polar angle from straight down, radians. */
  pol: number;
  /** Distance from the target, m. */
  dist: number;
  /** Target, scene x and z. */
  tx: number;
  tz: number;
}

export type ViewName = 'overview' | 'crossing' | 'top';

export const VIEW_NAMES: readonly ViewName[] = ['overview', 'crossing', 'top'];

/** Rotation that puts north up on the screen. */
const NUP = -0.367;

export const VIEWS: Record<ViewName, CameraPose> = {
  overview: { az: NUP, pol: 0.6, dist: 150, tx: 14, tz: -10 },
  crossing: { az: NUP + 0.75, pol: 1.02, dist: 66, tx: 1, tz: -10 },
  top: { az: NUP, pol: 0.03, dist: 205, tx: 10, tz: -8 },
};

const KEYS: readonly (keyof CameraPose)[] = ['az', 'pol', 'dist', 'tx', 'tz'];

export class CameraRig {
  readonly cur: CameraPose;
  readonly goal: CameraPose;
  /** The named view the camera is in, or '' after the user has orbited. */
  view: ViewName | '' = 'overview';
  private readonly reduceMotion: boolean;
  private readonly showPressed: (view: ViewName | '') => void;

  /**
   * @param showPressed marks the camera-view buttons for the current view (aria-pressed)
   */
  constructor(reduceMotion: boolean, showPressed: (view: ViewName | '') => void) {
    const v = VIEWS.overview;
    this.cur = { az: v.az, pol: v.pol, dist: v.dist, tx: v.tx, tz: v.tz };
    this.goal = { az: v.az, pol: v.pol, dist: v.dist, tx: v.tx, tz: v.tz };
    this.reduceMotion = reduceMotion;
    this.showPressed = showPressed;
  }

  markView(name: ViewName | ''): void {
    this.view = name;
    this.showPressed(name);
  }

  /** Moves toward a named view; snap jumps there at once (always when reduced motion is requested). */
  setView(name: ViewName, snap?: boolean): void {
    const v = VIEWS[name];
    const g = this.goal;
    g.az = v.az;
    g.pol = v.pol;
    g.dist = v.dist;
    g.tx = v.tx;
    g.tz = v.tz;
    if (snap || this.reduceMotion) {
      for (const k of KEYS) this.cur[k] = g[k];
    } else {
      const d = this.cur.az - g.az;
      this.cur.az -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    }
    this.markView(name);
  }

  zoom(f: number): void {
    this.goal.dist = Math.max(40, Math.min(420, this.goal.dist * f));
  }

  /** Eases the current pose toward the goal and points the camera (once per frame). */
  update(cam: THREE.PerspectiveCamera): void {
    const cu = this.cur;
    const go = this.goal;
    const kf = this.reduceMotion ? 1 : 0.08;
    for (const key of KEYS) cu[key] += (go[key] - cu[key]) * kf;
    const d = cu.dist * Math.max(1, 1.12 / cam.aspect);
    const sp = Math.sin(cu.pol);
    cam.position.set(cu.tx + d * sp * Math.sin(cu.az), d * Math.cos(cu.pol), cu.tz + d * sp * Math.cos(cu.az));
    cam.lookAt(cu.tx, 0, cu.tz);
  }

  /**
   * Drag to orbit (mouse also tilts), ctrl- or cmd-wheel to zoom. One pointer drags, with the primary button: a
   * second finger, or a right click (which opens the context menu and may never send its pointerup), does not.
   */
  attach(el: HTMLElement): void {
    let drag: { id: number; x: number; y: number; touch: boolean } | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (drag || e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Pointer capture is best effort.
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const g = this.goal;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      g.az -= dx * 0.005;
      if (!drag.touch) g.pol = Math.max(0.03, Math.min(1.3, g.pol - dy * 0.004));
      this.cur.az = g.az;
      this.cur.pol = g.pol;
      this.markView('');
    });
    const end = (e: PointerEvent): void => {
      if (drag && e.pointerId === drag.id) drag = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        this.zoom(e.deltaY > 0 ? 1.12 : 0.89);
      },
      { passive: false },
    );
  }
}
