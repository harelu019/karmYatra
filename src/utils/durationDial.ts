/** Preserve fractional travel across pointer events and normalize the zero crossing. */
export function advanceDialMinutes(raw: number, previousAngle: number, angle: number, maximum = 720): number {
  let delta = angle - previousAngle;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return Math.max(1, Math.min(maximum, raw + delta / 3)); // One turn = 120 minutes.
}
export function snapDialMinutes(raw: number, maximum = 720): number {
  return Math.max(1, Math.min(maximum, Math.round(raw / 5) * 5));
}
