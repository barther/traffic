import { PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { SiteCamera } from '../../src/site/camera.ts';
import { projectToScreen, shots, storyCamera, waypoint } from '../../src/view4/story.ts';

it('clamps scroll and reverses a segment without carrying easing history', () => {
  expect(waypoint('hero', 'ch1Temple', -1)).toEqual(shots.hero);
  expect(waypoint('hero', 'ch1Temple', 1.5)).toEqual(shots.ch1Temple);
  expect(waypoint('ch2Pinch', 'ch3Train', 0.25)).toEqual(waypoint('ch3Train', 'ch2Pinch', 0.75));
  expect(waypoint('ch1Temple', 'ch2Pinch', 0.5)).toEqual([-3, 8, 35, 235, 18.5]);
});

it('cuts at the midpoint and disables hero drift under reduced motion', () => {
  expect(waypoint('hero', 'ch1Temple', 0.49, true, 10)).toEqual(shots.hero);
  expect(waypoint('hero', 'ch1Temple', 0.5, true, 10)).toEqual(shots.ch1Temple);
  expect(waypoint('hero', 'hero', 0, false, 10)).not.toEqual(shots.hero);
  expect(waypoint('beforeAfter', 'beforeAfter', 0, false, 10)).toEqual(shots.hero);
});

it('projects east, north and height into CSS pixels, rejecting clipped and behind-camera anchors', () => {
  const camera = new PerspectiveCamera(90, 2, 1, 100);
  camera.position.set(2, 1, 0);
  camera.updateMatrixWorld();
  const point = (x: number, y: number, z: number) =>
    projectToScreen(camera, { left: 10, top: 20, width: 800, height: 400 }, x, y, z);
  expect(point(2, 10, 1)).toEqual({ x: 410, y: 220, visible: true });
  expect(point(7, 10, 6).x).toBeCloseTo(510);
  expect(point(7, 10, 6).y).toBeCloseTo(120);
  for (const depth of [-1, 0, 0.5, 101]) expect(point(2, depth, 1).visible).toBe(false);
  expect(point(23, 10, 1).visible).toBe(false);
});

it('gives the camera to the driver, cancels an interrupted return and follows the latest scroll target', () => {
  const camera = new SiteCamera(
    () => 0,
    () => {},
  );
  const canvas = { inert: false, blur() {} } as HTMLCanvasElement;
  let reduced = false;
  const story = storyCamera(
    camera,
    canvas,
    () => {},
    () => reduced,
  );
  story.interactive('driver');
  story.scroll('ch3Train');
  story.frame(0.1);
  expect(camera.view).toBe('driver');
  expect(canvas.inert).toBe(false);
  const driverFov = camera.perspective.fov;
  story.returnToStory();
  expect(camera.perspective.fov).toBe(driverFov);
  story.frame(0.1);
  expect(camera.perspective.fov).toBeLessThan(driverFov);
  story.interactive('crossing');
  story.frame(1);
  expect(camera.view).toBe('crossing');
  story.returnToStory();
  story.scroll('ch1Temple');
  story.frame(1);
  expect(camera.orbit()).toMatchObject({ tx: -5, ty: 23, bearing: 300 });
  expect(canvas.inert).toBe(true);
  story.interactive('oblique');
  reduced = true;
  story.returnToStory();
  expect(camera.orbit().range).toBe(34);
});
