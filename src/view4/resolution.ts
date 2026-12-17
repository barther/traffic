// Ignore suspended animation frames. A stable 30 Hz display can recover quality,
// with a dead band between recovery and overload to avoid resizing on jitter.
export function resolutionControl() {
  let frames = 0,
    last: number | undefined,
    elapsed = 0,
    scale = 1;
  return (now: number, hidden: boolean) => {
    const delta = now - (last ?? now);
    last = hidden ? undefined : now;
    if (!hidden && delta > 0 && delta <= 2000) {
      elapsed += Math.min(delta, 250);
      if (++frames === 30) {
        const ms = elapsed / frames;
        if (ms > 42) scale = Math.max(0.68, scale - 0.1);
        else if (ms < 36) scale = Math.min(1, scale + 0.1);
        frames = elapsed = 0;
      }
    }
    return scale;
  };
}
