/** Squared distances avoid a square root on each axle search iteration.
 * Keep the original comparison near a tie, where rounding can select a different half. */
export function beyondWheelbase(dx: number, dy: number, wheelbase: number): boolean {
  const distance2 = dx * dx + dy * dy;
  const limit2 = wheelbase * wheelbase;
  if (Math.abs(distance2 - limit2) <= 16 * Number.EPSILON * limit2) return Math.hypot(dx, dy) > wheelbase;
  return distance2 > limit2;
}
