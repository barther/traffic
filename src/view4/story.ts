import { Vector4, type Camera } from 'three';
import type { SiteCamera, SiteView } from '../site/camera.ts';

export type Framing = readonly [x: number, y: number, range: number, bearing: number, elevation: number];
export const shots = {
  hero: [-2, 4, 105, 222, 25],
  ch1Temple: [-5, 23, 34, 300, 15],
  ch2Pinch: [-1, -7, 36, 170, 22],
  ch3Train: [-2, -6, 30, 205, 18],
  beforeAfter: [-2, 4, 105, 222, 25],
} as const satisfies Record<string, Framing>;
export type Shot = keyof typeof shots;

function clamp(value: number) {
  return Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
}
function ease(value: number) {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}
function mix(a: Framing, b: Framing, t: number): Framing {
  const lerp = (x: number, y: number) => x + (y - x) * t;
  const turn = ((((b[3] - a[3]) % 360) + 540) % 360) - 180;
  return [lerp(a[0], b[0]), lerp(a[1], b[1]), lerp(a[2], b[2]), a[3] + turn * t, lerp(a[4], b[4])];
}

/** Absolute segment progress, so reversing scroll never depends on a previous frame. */
export function waypoint(from: Shot, to: Shot, progress: number, reduced = false, seconds = 0): Framing {
  const t = clamp(progress);
  if (reduced) return shots[t < 0.5 ? from : to];
  const drift = (shot: Shot): Framing => {
    const [x, y, d, b, e] = shots[shot];
    return shot === 'hero' ? [x, y, d, b + 1.3 * Math.sin(seconds * 0.12), e] : shots[shot];
  };
  return mix(drift(from), drift(to), ease(t));
}

/** East, north, height above the scene base, in metres. Coordinates are viewport CSS pixels. */
export function projectToScreen(
  camera: Camera,
  box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  x: number,
  y: number,
  z: number,
) {
  const v = new Vector4(x, z, -y, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  if (v.w <= 0 || !box.width || !box.height) return { x: 0, y: 0, visible: false };
  return {
    x: box.left + ((1 + v.x / v.w) * box.width) / 2,
    y: box.top + ((1 - v.y / v.w) * box.height) / 2,
    visible: Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) <= v.w,
  };
}

/** Sole camera writer in story mode. The site viewer owns input and the animation clock. */
export function storyCamera(
  cam: SiteCamera,
  canvas: HTMLCanvasElement,
  clearSelection: () => void,
  reduced: () => boolean,
) {
  let from: Shot = 'hero',
    to: Shot = 'hero',
    progress = 0,
    seconds = 0;
  let manual = false;
  let returning: { start: Framing; lift: number; elapsed: number; fov: number; endFov: number } | null = null;
  const input = (on: boolean) => {
    canvas.inert = !on;
    if (!on) canvas.blur();
  };
  input(false);
  function frame(dt: number) {
    if (manual) return;
    seconds += dt;
    const cut = reduced();
    const target = waypoint(from, to, progress, cut, seconds);
    if (returning && !cut) {
      returning.elapsed += dt;
      const t = ease(returning.elapsed / 0.7);
      cam.place(
        ...mix(returning.start, target, t),
        returning.lift * (1 - t),
        returning.fov + (returning.endFov - returning.fov) * t,
      );
      if (t < 1) return;
    } else cam.place(...target);
    returning = null;
  }
  return {
    frame,
    scroll(a: Shot, b: Shot = a, t = 0) {
      from = a;
      to = b;
      progress = t;
    },
    interactive(preset?: SiteView) {
      manual = true;
      returning = null;
      input(true);
      if (preset) cam.setView(preset);
    },
    returnToStory() {
      if (!manual) return;
      manual = false;
      input(false);
      clearSelection();
      const fov = cam.perspective.fov;
      cam.setView('free');
      const { tx, ty, range, bearing, elevation, lift } = cam.orbit();
      returning = { start: [tx, ty, range, bearing, elevation], lift, elapsed: 0, fov, endFov: cam.perspective.fov };
      frame(0);
    },
    projectToScreen(x: number, y: number, z: number) {
      return projectToScreen(cam.active, canvas.getBoundingClientRect(), x, y, z);
    },
  };
}
export type StoryCamera = ReturnType<typeof storyCamera>;
