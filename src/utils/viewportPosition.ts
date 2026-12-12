export type ViewportPosition = { x: number; y: number };

export type ClampFloatingOptions = {
  /** Minimum margin in px kept inside the viewport edges. */
  edgePadding?: number;
  /** CSS bottom/right anchor offset in px (e.g., 20 for `bottom-5 right-5`). */
  anchorOffset?: number;
};

/**
 * Clamp a bottom-right anchored floating control (`fixed bottom-5 right-5`)
 * across both X and Y axes so its whole box stays reachable inside the viewport.
 * Moving left or up yields negative `x` / `y` offsets from `(0, 0)`.
 */
export function clampFloatingPosition(
  position: ViewportPosition,
  viewportWidth: number,
  viewportHeight: number,
  elementWidth = 96,
  elementHeight = 72,
  options: ClampFloatingOptions = {},
): ViewportPosition {
  const { edgePadding = 0, anchorOffset = 0 } = options;
  if (
    ![
      position.x,
      position.y,
      viewportWidth,
      viewportHeight,
      elementWidth,
      elementHeight,
      edgePadding,
      anchorOffset,
    ].every(Number.isFinite)
  ) {
    return { x: 0, y: 0 };
  }

  const minX = -Math.max(0, viewportWidth - elementWidth - anchorOffset - edgePadding);
  const minY = -Math.max(0, viewportHeight - elementHeight - anchorOffset - edgePadding);
  const maxX = Math.max(0, anchorOffset - edgePadding);
  const maxY = Math.max(0, anchorOffset - edgePadding);

  const clampedX = Math.max(minX, Math.min(maxX, position.x));
  const clampedY = Math.max(minY, Math.min(maxY, position.y));

  return {
    x: clampedX === 0 ? 0 : clampedX,
    y: clampedY === 0 ? 0 : clampedY,
  };
}

