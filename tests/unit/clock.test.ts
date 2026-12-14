// The fixed-step driver: real time decides how many fixed steps run, never how long a step is.
import { describe, expect, it } from 'vitest';
import { FixedStepDriver, MAX_STEPS_PER_FRAME } from '../../src/simulation/clock.ts';

function driver(): { d: FixedStepDriver; steps: () => number } {
  let n = 0;
  const d = new FixedStepDriver(
    () => n++,
    () => 0.05,
  );
  return { d, steps: () => n };
}

describe('FixedStepDriver', () => {
  it('runs floor(elapsed * speed / dt) steps and carries the remainder', () => {
    const { d, steps } = driver();
    d.start(0);
    expect(d.tick(16).steps).toBe(0);
    expect(d.tick(50).steps).toBe(1); // 50 ms in all: one 50 ms step
    expect(steps()).toBe(1);
    expect(d.alpha).toBeCloseTo(0, 10);
  });

  it('caps a frame at 0.1 s of real time', () => {
    const { d } = driver();
    d.start(0);
    expect(d.tick(5000).steps).toBe(2);
  });

  it('runs at most 60 steps a frame and drops the backlog', () => {
    const { d } = driver();
    d.speed = 1000;
    d.start(0);
    expect(d.tick(100).steps).toBe(MAX_STEPS_PER_FRAME);
    expect(d.alpha).toBe(0);
  });

  it('runs nothing while paused', () => {
    const { d, steps } = driver();
    d.paused = true;
    d.start(0);
    d.tick(100);
    expect(steps()).toBe(0);
  });

  it('calls beforeLastStep once, before the last step of the frame', () => {
    const order: string[] = [];
    let i = 0;
    const d = new FixedStepDriver(
      () => order.push(`step${i++}`),
      () => 0.05,
    );
    d.start(0);
    d.tick(100, () => order.push('snapshot'));
    expect(order).toEqual(['step0', 'snapshot', 'step1']);
  });

  it('gives the same number of steps whatever the frame rate', () => {
    const a = driver();
    const b = driver();
    a.d.start(0);
    b.d.start(0);
    for (let t = 1; t <= 600; t++) a.d.tick(t * (1000 / 60));
    for (let t = 1; t <= 300; t++) b.d.tick(t * (1000 / 30));
    expect(a.steps()).toBe(b.steps());
  });
});
