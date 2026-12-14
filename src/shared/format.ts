// Display formatting shared by the dashboard and both renderers.

/** Seconds as m:ss, whole seconds rounded down, never negative (legacy page fmt). */
export function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
}
