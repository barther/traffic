// Cameras of the site scene. One rig, several ways of driving it:
//
//   overhead   orthographic, straight down, north up: the engineering inspection view;
//   oblique    perspective from the south-east at about 35 degrees: the aerial view;
//   crossing   perspective, low, looking along Sweetwater at the railroad crossing;
//   free       a free camera: orbit, pan and zoom with the mouse, move with the keyboard, at any height;
//   driver     from the driver's seat of a subject (a selected vehicle, or a ride along a lane), eye about 1.2 m up;
//   follow     a chase camera behind a subject, through its whole movement.
//
// The camera knows nothing about vehicles: driver and follow take a Subject (a position and three unit vectors) the
// viewer supplies each frame.
//
// Scene axes: X east, Y up, Z south (so north is -Z). The rig orbits a target.
import * as THREE from 'three';

export type SiteView = 'overhead' | 'oblique' | 'crossing' | 'free' | 'driver' | 'follow';
export const SITE_VIEWS: readonly SiteView[] = ['overhead', 'oblique', 'crossing', 'free', 'driver', 'follow'];

/** What the driver and follow cameras attach to. */
export interface Subject {
  /** Middle of the footprint on the road, scene coordinates. */
  position: THREE.Vector3;
  forward: THREE.Vector3;
  up: THREE.Vector3;
  left: THREE.Vector3;
  length: number;
  height: number;
}

interface Pose {
  /** Target, site x (east) and y (north), and its height (scene Y). */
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

type Preset = 'overhead' | 'oblique' | 'crossing';

const PRESETS: Record<Preset, Pose> = {
  overhead: { tx: 0, ty: -10, tz: 0, bearing: 0, elevation: 90, range: 120 },
  oblique: { tx: 0, ty: -8, tz: 0, bearing: 325, elevation: 34, range: 230 },
  crossing: { tx: -5, ty: 2, tz: 0, bearing: 163, elevation: 16, range: 75 },
};

/** Field of view of the aerial views and of the views from a vehicle, degrees. */
const FOV = 38;
const FOV_DRIVER = 62;
const FOV_FOLLOW = 46;
/** Height of the driver's eye above the road, metres. */
export const EYE_HEIGHT = 1.2;
/**
 * How far behind a vehicle's front the driver's eye is, metres, at most: a bus or a truck is driven from its front,
 * not from its middle (the subject's position is the middle of the whole vehicle, a tractor and semitrailer
 * included). A car's eye stays where it was, a little ahead of its middle.
 */
export const EYE_BEHIND_FRONT = 2.1;

/** Metres ahead of a subject's middle the driver's eye is. */
export const eyeAhead = (length: number): number => Math.max(length * 0.06, length / 2 - EYE_BEHIND_FRONT);

const MOVE_KEYS: Record<string, [number, number, number, number]> = {
  // forward, right, up, turn
  w: [1, 0, 0, 0],
  s: [-1, 0, 0, 0],
  a: [0, -1, 0, 0],
  d: [0, 1, 0, 0],
  arrowup: [1, 0, 0, 0],
  arrowdown: [-1, 0, 0, 0],
  arrowleft: [0, -1, 0, 0],
  arrowright: [0, 1, 0, 0],
  r: [0, 0, 1, 0],
  f: [0, 0, -1, 0],
  pageup: [0, 0, 1, 0],
  pagedown: [0, 0, -1, 0],
  q: [0, 0, 0, -1],
  e: [0, 0, 0, 1],
};

const _fwd = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _look = new THREE.Vector3();
const _side = new THREE.Vector3();

export class SiteCamera {
  readonly perspective = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.3, 4000);
  readonly orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  view: SiteView = 'oblique';
  /** Called with a click on the scene that was not a drag: normalized device coordinates. */
  onClick: ((x: number, y: number) => void) | null = null;
  private pose: Pose = { ...PRESETS.oblique };
  /** Height of the free camera's target above the ground under it. */
  private lift = 0;
  private aspect = 16 / 9;
  private subject: Subject | null = null;
  /** Look-around of the driver's view and orbit of the follow view, relative to the subject, degrees. */
  private look = { yaw: 0, pitch: 0 };
  private chase = { yaw: 0, elevation: 14, distance: 16 };
  private readonly smoothed = new THREE.Vector3(1, 0, 0);
  /** The subject `smoothed` follows: a new one is taken as it is, not turned to from the last one's heading. */
  private smoothedFor: Subject | null = null;
  private readonly keys = new Set<string>();
  /** Height of the ground at a site point (scene Y), so that the target sits on it. */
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

  /** Whether the view rides with a subject. */
  get attached(): boolean {
    return this.view === 'driver' || this.view === 'follow';
  }

  setView(view: SiteView): void {
    if (view === 'overhead' || view === 'oblique' || view === 'crossing') {
      this.pose = { ...PRESETS[view] };
      this.lift = 0;
      this.pose.tz = this.ground(this.pose.tx, this.pose.ty);
    } else if (view === 'free' && this.attached) {
      // Leaving a vehicle: stay where the camera is, looking the way it looks.
      this.adopt();
    }
    if (view === 'driver') this.look = { yaw: 0, pitch: 0 };
    if (view === 'follow') this.chase.yaw = 0;
    this.view = view;
    this.perspective.fov = view === 'driver' ? FOV_DRIVER : view === 'follow' ? FOV_FOLLOW : FOV;
    this.apply();
    this.onChange(view);
  }

  /** Puts the free camera at a distance from a point on the ground, looking toward a bearing from an elevation. */
  place(x: number, y: number, range: number, bearing: number, elevation: number, lift = 0, fov = FOV): void {
    this.pose = { tx: x, ty: y, tz: this.ground(x, y) + lift, bearing, elevation, range };
    this.lift = lift;
    this.view = 'free';
    this.perspective.fov = fov;
    this.apply();
    this.onChange('free');
  }

  /** A copy for a transition out of user control, including the ground-relative target height. */
  orbit() {
    return { ...this.pose, lift: this.lift };
  }

  /** Makes the orbit rig's pose the one the perspective camera has now, about a target 30 m ahead of it. */
  private adopt(): void {
    const c = this.perspective;
    c.getWorldDirection(_fwd);
    const range = 30;
    _look.copy(c.position).addScaledVector(_fwd, range);
    const p = this.pose;
    p.tx = _look.x;
    p.ty = -_look.z;
    p.tz = _look.y;
    this.lift = p.tz - this.ground(p.tx, p.ty);
    p.range = range;
    p.bearing = ((Math.atan2(_fwd.x, -_fwd.z) * 180) / Math.PI + 360) % 360;
    p.elevation = Math.min(89, Math.max(-20, (Math.asin(-_fwd.y) * 180) / Math.PI));
  }

  resize(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
    this.apply();
  }

  private free(): void {
    if (this.view !== 'overhead' && this.view !== 'free' && !this.attached) {
      this.view = 'free';
      this.onChange('free');
    }
  }

  /** Mouse, wheel and keyboard control. Dragging or zooming a preset view other than overhead makes it the free view. */
  attach(el: HTMLElement): void {
    // One pointer drags at a time: a second finger's moves are not taken for the first's.
    let drag: { id: number; x: number; y: number; pan: boolean; moved: number; t: number } | null = null;
    el.tabIndex = 0;
    el.addEventListener('pointerdown', (e) => {
      if (drag) return;
      drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        pan: e.button !== 0 || e.shiftKey || this.view === 'overhead',
        moved: 0,
        t: e.timeStamp,
      };
      el.setPointerCapture(e.pointerId);
      el.focus({ preventScroll: true });
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (this.view === 'driver') {
        this.look.yaw = Math.max(-150, Math.min(150, this.look.yaw - dx * 0.25));
        this.look.pitch = Math.max(-40, Math.min(40, this.look.pitch + dy * 0.2));
      } else if (this.view === 'follow') {
        this.chase.yaw = (this.chase.yaw - dx * 0.3) % 360;
        this.chase.elevation = Math.min(85, Math.max(2, this.chase.elevation + dy * 0.25));
      } else if (drag.pan) this.pan(dx, dy, el.clientHeight);
      else {
        this.free();
        this.pose.bearing = (this.pose.bearing - dx * 0.3 + 360) % 360;
        this.pose.elevation = Math.min(89, Math.max(this.view === 'free' ? -20 : 2, this.pose.elevation + dy * 0.25));
      }
      this.apply();
    });
    el.addEventListener('pointerup', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved < 5 && e.timeStamp - drag.t < 600 && this.onClick) {
        const box = el.getBoundingClientRect();
        this.onClick(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1);
      }
      drag = null;
    });
    const end = (e: PointerEvent): void => {
      if (drag && e.pointerId === drag.id) drag = null;
    };
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
    el.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k in MOVE_KEYS) {
        this.keys.add(k);
        e.preventDefault();
      } else if (k === '+' || k === '=') this.zoom(0.85);
      else if (k === '-' || k === '_') this.zoom(1 / 0.85);
    });
    el.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    el.addEventListener('blur', () => this.keys.clear());
  }

  zoom(factor: number): void {
    if (this.view === 'follow') this.chase.distance = Math.min(120, Math.max(5, this.chase.distance * factor));
    else if (this.view === 'driver') {
      this.perspective.fov = Math.min(80, Math.max(25, this.perspective.fov * factor));
    } else {
      if (this.view !== 'overhead') this.free();
      this.pose.range = Math.min(1500, Math.max(this.view === 'free' ? 1.5 : 6, this.pose.range * factor));
    }
    this.apply();
  }

  /**
   * Once per frame: keyboard movement, and the views that ride with a subject. `subject` is what the driver and
   * follow views attach to now, or null when there is nothing to attach to (they then hold still).
   */
  update(dt: number, subject: Subject | null): void {
    this.subject = subject;
    if (this.keys.size && !this.attached) {
      let ahead = 0;
      let right = 0;
      let up = 0;
      let turn = 0;
      for (const k of this.keys) {
        const m = MOVE_KEYS[k];
        ahead += m[0];
        right += m[1];
        up += m[2];
        turn += m[3];
      }
      const p = this.pose;
      if (this.view !== 'overhead') this.free();
      // Faster from far away: about the range per second, and never slower than a walk.
      const speed = Math.max(3, p.range * 0.9) * dt;
      const b = (p.bearing * Math.PI) / 180;
      p.tx += (Math.sin(b) * ahead + Math.cos(b) * right) * speed;
      p.ty += (Math.cos(b) * ahead - Math.sin(b) * right) * speed;
      if (this.view === 'free') {
        this.lift = Math.max(0, this.lift + up * speed * 0.6);
        p.bearing = (p.bearing + turn * 60 * dt + 360) % 360;
      }
      p.tz = this.ground(p.tx, p.ty) + this.lift;
    }
    if (this.attached || this.keys.size) this.apply(dt);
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
    const scale = this.view === 'overhead' ? 1 : 1 / Math.max(0.25, Math.sin((Math.abs(p.elevation) * Math.PI) / 180));
    p.tx += (-dx * right[0] + dy * ahead[0] * scale) * metresPerPixel;
    p.ty += (-dx * right[1] + dy * ahead[1] * scale) * metresPerPixel;
    p.tz = this.ground(p.tx, p.ty) + this.lift;
    if (this.view !== 'overhead') this.free();
  }

  private apply(dt = 0): void {
    const c = this.perspective;
    c.aspect = this.aspect;
    const s = this.subject;
    if (this.attached) {
      if (s) {
        // The direction the camera takes follows the subject's heading a little late, so that it does not twitch.
        // A different subject (another vehicle, which may be heading the other way) is taken as it is: easing toward
        // the opposite heading would pass through no direction at all, or never leave the old one.
        const k = dt > 0 && s === this.smoothedFor ? 1 - Math.exp(-dt * (this.view === 'driver' ? 12 : 4)) : 1;
        this.smoothedFor = s;
        this.smoothed.lerp(s.forward, k).normalize();
        if (this.view === 'driver') {
          _eye
            .copy(s.position)
            .addScaledVector(s.up, EYE_HEIGHT)
            .addScaledVector(s.forward, eyeAhead(s.length))
            .addScaledVector(s.left, Math.min(0.36, s.length * 0.08));
          const yaw = (this.look.yaw * Math.PI) / 180;
          const pitch = (this.look.pitch * Math.PI) / 180;
          _side.crossVectors(s.up, this.smoothed).normalize();
          _fwd
            .copy(this.smoothed)
            .multiplyScalar(Math.cos(yaw))
            .addScaledVector(_side, Math.sin(yaw))
            .multiplyScalar(Math.cos(pitch))
            .addScaledVector(s.up, -Math.sin(pitch));
          c.position.copy(_eye);
          c.up.copy(s.up);
          c.lookAt(_look.copy(_eye).add(_fwd));
        } else {
          const yaw = (this.chase.yaw * Math.PI) / 180;
          const el = (this.chase.elevation * Math.PI) / 180;
          const d = this.chase.distance + s.length * 0.5;
          // Behind the subject, turned about the vertical by the user's orbit.
          _fwd.set(this.smoothed.x, 0, this.smoothed.z).normalize();
          const bx = _fwd.x * Math.cos(yaw) + _fwd.z * Math.sin(yaw);
          const bz = -_fwd.x * Math.sin(yaw) + _fwd.z * Math.cos(yaw);
          _look.copy(s.position).addScaledVector(s.up, Math.max(1, s.height * 0.6));
          c.position.set(_look.x - bx * Math.cos(el) * d, _look.y + Math.sin(el) * d, _look.z - bz * Math.cos(el) * d);
          c.up.set(0, 1, 0);
          c.lookAt(_look);
        }
      }
      c.updateProjectionMatrix();
      return;
    }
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
    const back = Math.cos(e) * p.range;
    c.position.set(p.tx - Math.sin(b) * back, p.tz + Math.sin(e) * p.range, -(p.ty - Math.cos(b) * back));
    // Never under the ground.
    const floor = this.ground(c.position.x, -c.position.z) + 0.4;
    if (c.position.y < floor) c.position.y = floor;
    c.up.set(0, 1, 0);
    c.lookAt(target);
    c.updateProjectionMatrix();
  }
}
