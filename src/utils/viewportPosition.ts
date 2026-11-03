export type ViewportPosition = { x: number; y: number };

/** Clamp a bottom-right anchored floating control so its handle stays reachable. */
export function clampFloatingPosition(
  position: ViewportPosition,
  viewportWidth: number,
  viewportHeight: number,
  visibleWidth = 96,
  visibleHeight = 72,
): ViewportPosition {
  if (![position.x, position.y, viewportWidth, viewportHeight, visibleWidth, visibleHeight].every(Number.isFinite)) {
    return { x: 0, y: 0 };
  }
  const x = Math.max(-Math.max(0, viewportWidth - visibleWidth), Math.min(0, position.x));
  return {
    x: x === 0 ? 0 : x,
    y: Math.max(0, Math.min(Math.max(0, viewportHeight - visibleHeight), position.y)),
  };
}
