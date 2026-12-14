// Cameras of the site scene. One rig, several ways of driving it:
//
//   overhead   orthographic, straight down, north up: the engineering inspection view;
//   oblique    perspective from the south-east at about 35 degrees: the aerial view;
//   crossing   perspective, low, looking along Sweetwater at the railroad crossing;
//   free       whatever the user has orbited, panned and zoomed to.
//
// Driver-level and vehicle-follow views belong to the vehicles and are added with them.
//
// Scene axes: X east, Y up, Z south (so north is -Z). The rig orbits a target on the ground.
import * as THREE from 'three';

export type SiteView = 'overhead' | 'oblique' | 'crossing' | 'free';
export const SITE_VIEWS: readonly SiteView[] = ['overhead', 'oblique', 'crossing', 'free'];

interface Pose {
  /** Target on the ground, site x (east) and y (north), and its height. */
  tx: number;
  ty: number;
  tz: number;
  /** Compass bearing the camera looks toward, degrees. */
  bearing: number;
  /** Angle above the horizon the camera sits at, degrees (90: straight down). */
  elevation: number;
  /** Distance from the target, metres (perspective), or half the height of the view, metres (orthographic). */
  range: number;
}

const PRESETS: Record<Exclude<SiteView, 'free'>, Pose> = {
  overhead: { tx: 0, ty: -10, tz: 0, bearing: 0, elevation: 90, range: 120 },
  oblique: { tx: 0, ty: -8, tz: 0, bearing: 325, elevation: 34, range: 230 },
  crossing: { tx: -5, ty: 2, tz: 0, bearing: 163, elevation: 16, range: 75 },
};

export class SiteCamera {
  readonly perspective = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 4000);
  readonly orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  view: SiteView = 'oblique';
  private pose: Pose = { ...PRESETS.oblique };
  private aspect = 16 / 9;
  /** Height of the ground at a site point, so that the target sits on it. */
  private readonly ground: (x: number, y: number) => number;
  private readonly onChange: (view: SiteView) => void;

  constructor(ground: (x: number, y: number) => number, onChange: (view: SiteView) => void) {
    this.ground = ground;
    this.onChange = onChange;
    this.setView('oblique');
  }

  get active(): THREE.Camera {
    return this.view === 'overhead' ? this.orthographic : this.perspective;
  }

  setView(view: SiteView): void {
    if (view !== 'free') this.pose = { ...PRESETS[view] };
    this.pose.tz = this.ground(this.pose.tx, this.pose.ty);
    this.view = view;
    this.apply();
    this.onChange(view);
  }

  resize(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
    this.apply();
  }

  /** Mouse, wheel and keyboard control. Dragging or zooming a preset view other than overhead makes it the free view. */
  attach(el: HTMLElement): void {
    let drag: { x: number; y: number; pan: boolean } | null = null;
    const free = (): void => {
      if (this.view !== 'overhead' && this.view !== 'free') {
        this.view = 'free';
        this.onChange('free');
      }
    };
    el.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, pan: e.button !== 0 || e.shiftKey || this.view === 'overhead' };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.pan) this.pan(dx, dy, el.clientHeight);
      else {
        free();
        this.pose.bearing = (this.pose.bearing - dx * 0.3 + 360) % 360;
        this.pose.elevation = Math.min(89, Math.max(2, this.pose.elevation + dy * 0.25));
      }
      this.apply();
    });
    const end = (): void => {
      drag = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
  }

  zoom(factor: number): void {
    this.pose.range = Math.min(1500, Math.max(6, this.pose.range * factor));
    this.apply();
  }

  /** Moves the target across the ground by a drag of (dx, dy) pixels. */
  private pan(dx: number, dy: number, viewHeight: number): void {
    const p = this.pose;
    const metresPerPixel =
      this.view === 'overhead'
        ? (2 * p.range) / Math.max(1, viewHeight)
        : (2 * p.range * Math.tan((this.perspective.fov * Math.PI) / 360)) / Math.max(1, viewHeight);
    const b = (p.bearing * Math.PI) / 180;
    // Screen right is 90 degrees clockwise of the bearing; screen up is along the bearing.
    const right = [Math.cos(b), -Math.sin(b)];
    const ahead = [Math.sin(b), Math.cos(b)];
    const scale = this.view === 'overhead' ? 1 : 1 / Math.max(0.25, Math.sin((p.elevation * Math.PI) / 180));
    p.tx += (-dx * right[0] + dy * ahead[0] * scale) * metresPerPixel;
    p.ty += (-dx * right[1] + dy * ahead[1] * scale) * metresPerPixel;
    p.tz = this.ground(p.tx, p.ty);
  }

  private apply(): void {
    const p = this.pose;
    const b = (p.bearing * Math.PI) / 180;
    const e = (p.elevation * Math.PI) / 180;
    // Site (x east, y north, z up) to scene (X east, Y up, Z south).
    const target = new THREE.Vector3(p.tx, p.tz, -p.ty);
    if (this.view === 'overhead') {
      const o = this.orthographic;
      o.left = -p.range * this.aspect;
      o.right = p.range * this.aspect;
      o.top = p.range;
      o.bottom = -p.range;
      o.position.set(p.tx, p.tz + 1500, -p.ty);
      o.up.set(0, 0, -1);
      o.lookAt(target);
      o.updateProjectionMatrix();
      return;
    }
    const c = this.perspective;
    c.aspect = this.aspect;
    const back = Math.cos(e) * p.range;
    c.position.set(p.tx - Math.sin(b) * back, p.tz + Math.sin(e) * p.range, -(p.ty - Math.cos(b) * back));
    c.up.set(0, 1, 0);
    c.lookAt(target);
    c.updateProjectionMatrix();
  }
}
