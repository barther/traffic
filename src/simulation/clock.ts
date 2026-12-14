// Fixed-step clock. Real time (from requestAnimationFrame or any other source) only decides HOW MANY fixed steps to
// run; each step advances the simulation by exactly K.dt. The same configuration and seed therefore give the same
// result at any playback speed, frame rate or in a headless run. Rendering never advances the simulation itself.
//
// Reproduces the legacy page's frame loop: real time per frame is capped at 0.1 s, at most 60 steps run per frame
// (if that cap is hit the backlog is dropped rather than replayed), and `alpha` is the fraction of a step left over
// for interpolating vehicle positions between the last two states.

export interface DriverTick {
  /** Steps run this frame. */
  steps: number;
  /** Interpolation fraction between the previous and the current state, 0 to 1. */
  alpha: number;
}

export const MAX_STEPS_PER_FRAME = 60;
export const MAX_FRAME_SECONDS = 0.1;

export class FixedStepDriver {
  /** Simulated seconds per real second. */
  speed = 1;
  paused = false;
  private acc = 0;
  private last: number | null = null;
  private alphaI = 0;
  private readonly stepOnce: () => void;
  private readonly dt: () => number;

  /**
   * @param stepOnce advances the simulation by one step
   * @param dt the step length in seconds (read every frame)
   */
  constructor(stepOnce: () => void, dt: () => number) {
    this.stepOnce = stepOnce;
    this.dt = dt;
  }

  /** Starts timing from `now` (milliseconds) without running any steps. */
  start(now: number): void {
    this.last = now;
  }

  /**
   * Called once per animation frame with the frame time in milliseconds. beforeLastStep, if given, runs immediately
   * before the last step of the frame (the renderer uses it to record the previous state for interpolation).
   */
  tick(now: number, beforeLastStep?: () => void): DriverTick {
    const last = this.last ?? now;
    const dt = Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
    this.last = now;
    let n = 0;
    if (!this.paused) {
      const K_dt = this.dt();
      this.acc += dt * this.speed;
      n = Math.min(MAX_STEPS_PER_FRAME, Math.floor(this.acc / K_dt));
      for (let i = 0; i < n; i++) {
        if (beforeLastStep && i === n - 1) beforeLastStep();
        this.stepOnce();
      }
      this.acc -= n * K_dt;
      if (n >= MAX_STEPS_PER_FRAME) this.acc = 0;
      this.alphaI = Math.max(0, Math.min(1, this.acc / K_dt));
    }
    return { steps: n, alpha: this.alphaI };
  }

  /** Interpolation fraction from the last tick. */
  get alpha(): number {
    return this.alphaI;
  }

  /** Drops any accumulated real time (for example after a restart). */
  clear(): void {
    this.acc = 0;
    this.alphaI = 0;
  }
}
