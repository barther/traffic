// The two camera controllers' pointer handling (src/rendering/three/camera.ts for the 3D view of the model,
// src/site/camera.ts for the site view), driven with synthetic pointer events on a stand-in element. One pointer
// drags at a time; a second finger's moves are not mixed into the first's; the 3D view's orbit takes the primary
// button only, so a right click (whose pointerup the context menu can swallow) leaves no drag behind; a drag ends when
// the pointer capture is lost.
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../../src/rendering/three/camera.ts';
import { SiteCamera } from '../../src/site/camera.ts';

class Stage extends EventTarget {
  tabIndex = -1;
  clientHeight = 600;
  setPointerCapture(): void {}
  focus(): void {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 800, height: 600 };
  }
}

let stamp = 0;
function pointer(
  el: EventTarget,
  type: string,
  o: { id?: number; x: number; y: number; button?: number; kind?: string },
): void {
  const e = new Event(type, { cancelable: true });
  Object.defineProperties(e, {
    pointerId: { value: o.id ?? 1 },
    clientX: { value: o.x },
    clientY: { value: o.y },
    button: { value: o.button ?? 0 },
    pointerType: { value: o.kind ?? 'mouse' },
    shiftKey: { value: false },
    timeStamp: { value: (stamp += 16) },
  });
  el.dispatchEvent(e);
}

describe('the 3D view of the model: orbit drag', () => {
  const rig = (): { cam: CameraRig; el: Stage } => {
    const cam = new CameraRig(true, () => {});
    const el = new Stage();
    cam.attach(el as unknown as HTMLElement);
    return { cam, el };
  };

  it('a primary-button drag orbits, and stops at pointerup', () => {
    const { cam, el } = rig();
    const az = cam.goal.az;
    pointer(el, 'pointerdown', { x: 100, y: 100 });
    pointer(el, 'pointermove', { x: 140, y: 100 });
    expect(cam.goal.az).toBeCloseTo(az - 40 * 0.005, 9);
    pointer(el, 'pointerup', { x: 140, y: 100 });
    pointer(el, 'pointermove', { x: 300, y: 100 });
    expect(cam.goal.az).toBeCloseTo(az - 40 * 0.005, 9);
  });

  it('a right click starts no drag, so a lost pointerup leaves nothing stuck', () => {
    const { cam, el } = rig();
    const az = cam.goal.az;
    pointer(el, 'pointerdown', { x: 100, y: 100, button: 2 });
    pointer(el, 'pointermove', { x: 200, y: 100 });
    expect(cam.goal.az).toBe(az);
  });

  it('a drag ends when the pointer capture is lost', () => {
    const { cam, el } = rig();
    pointer(el, 'pointerdown', { x: 100, y: 100 });
    pointer(el, 'lostpointercapture', { x: 100, y: 100 });
    const az = cam.goal.az;
    pointer(el, 'pointermove', { x: 200, y: 100 });
    expect(cam.goal.az).toBe(az);
  });

  it('a second finger neither takes over the drag nor is mixed into it', () => {
    const { cam, el } = rig();
    const az = cam.goal.az;
    pointer(el, 'pointerdown', { id: 1, x: 100, y: 100, kind: 'touch' });
    pointer(el, 'pointerdown', { id: 2, x: 500, y: 300, kind: 'touch' });
    pointer(el, 'pointermove', { id: 2, x: 520, y: 300, kind: 'touch' });
    pointer(el, 'pointermove', { id: 1, x: 110, y: 100, kind: 'touch' });
    // Only the first finger's 10 px; interleaved, the two would have moved it by hundreds.
    expect(cam.goal.az).toBeCloseTo(az - 10 * 0.005, 9);
    pointer(el, 'pointerup', { id: 2, x: 520, y: 300, kind: 'touch' });
    pointer(el, 'pointermove', { id: 1, x: 120, y: 100, kind: 'touch' });
    expect(cam.goal.az).toBeCloseTo(az - 20 * 0.005, 9);
  });
});

describe('the site view: drag and click', () => {
  const site = (): { cam: SiteCamera; el: Stage; bearing: () => number; clicks: number[][] } => {
    const cam = new SiteCamera(
      () => 0,
      () => {},
    );
    const el = new Stage();
    const clicks: number[][] = [];
    cam.onClick = (x, y) => clicks.push([x, y]);
    cam.attach(el as unknown as HTMLElement);
    return { cam, el, bearing: () => (cam as unknown as { pose: { bearing: number } }).pose.bearing, clicks };
  };

  it('a second finger is not mixed into the first finger’s drag, and its lift is not a click', () => {
    const { el, bearing, clicks } = site();
    const b0 = bearing();
    pointer(el, 'pointerdown', { id: 1, x: 100, y: 100, kind: 'touch' });
    pointer(el, 'pointerdown', { id: 2, x: 500, y: 300, kind: 'touch' });
    pointer(el, 'pointermove', { id: 2, x: 700, y: 300, kind: 'touch' });
    pointer(el, 'pointerup', { id: 2, x: 700, y: 300, kind: 'touch' });
    expect(bearing()).toBe(b0);
    expect(clicks).toEqual([]);
    pointer(el, 'pointermove', { id: 1, x: 110, y: 100, kind: 'touch' });
    expect(bearing()).toBeCloseTo((b0 - 10 * 0.3 + 360) % 360, 9);
  });

  it('a click is still a click, and a drag ends when the pointer capture is lost', () => {
    const { el, bearing, clicks } = site();
    pointer(el, 'pointerdown', { x: 400, y: 300 });
    pointer(el, 'pointerup', { x: 400, y: 300 });
    expect(clicks).toEqual([[0, 0]]);
    pointer(el, 'pointerdown', { x: 100, y: 100 });
    pointer(el, 'lostpointercapture', { x: 100, y: 100 });
    const b = bearing();
    pointer(el, 'pointermove', { x: 200, y: 100 });
    expect(bearing()).toBe(b);
  });
});
