export type SnoozeDirection = 'right' | 'left' | 'bottom' | 'top';

export interface SnoozeRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SnoozeViewport {
  width: number;
  height: number;
  padding?: number;
  gap?: number;
}

export interface SnoozeSize {
  width: number;
  height: number;
}

export interface SnoozePlacement {
  direction: SnoozeDirection;
  left: number;
  top: number;
  maxWidth: number;
  transformOrigin: string;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Resolves viewport-aware placement for the expanding snooze capsule.
 * Prefers expanding right from the trigger, auto-flipping left near right edges,
 * and falling back vertically when neither horizontal side has sufficient space.
 */
export function resolveSnoozePlacement(
  triggerRect: SnoozeRect,
  viewport: SnoozeViewport,
  panelSize: SnoozeSize,
  hostOffset: { left: number; top: number } = { left: 0, top: 0 },
): SnoozePlacement {
  const padding = viewport.padding ?? 10;
  const gap = viewport.gap ?? 8;
  const maxWidth = Math.max(180, viewport.width - padding * 2);
  const effectiveWidth = Math.min(panelSize.width, maxWidth);
  const effectiveHeight = Math.min(panelSize.height, Math.max(40, viewport.height - padding * 2));

  const rightSpace = viewport.width - padding - (triggerRect.right + gap);
  const leftSpace = (triggerRect.left - gap) - padding;
  const bottomSpace = viewport.height - padding - (triggerRect.bottom + gap);
  const topSpace = (triggerRect.top - gap) - padding;

  const fitsHorizontalFull = rightSpace >= effectiveWidth || leftSpace >= effectiveWidth;
  const canFitVerticalWidth = viewport.width - padding * 2 >= effectiveWidth;

  let direction: SnoozeDirection;
  if (rightSpace >= effectiveWidth) {
    direction = 'right';
  } else if (leftSpace >= effectiveWidth) {
    direction = 'left';
  } else if (!fitsHorizontalFull && canFitVerticalWidth && bottomSpace >= effectiveHeight) {
    direction = 'bottom';
  } else if (!fitsHorizontalFull && canFitVerticalWidth && topSpace >= effectiveHeight) {
    direction = 'top';
  } else if (Math.max(rightSpace, leftSpace) >= 140) {
    direction = rightSpace >= leftSpace ? 'right' : 'left';
  } else {
    direction = bottomSpace >= topSpace ? 'bottom' : 'top';
  }

  let viewportLeft: number;
  let viewportTop: number;
  let transformOrigin: string;

  if (direction === 'right') {
    viewportLeft = clamp(
      triggerRect.right + gap,
      padding,
      viewport.width - padding - Math.min(effectiveWidth, Math.max(160, rightSpace)),
    );
    viewportTop = clamp(
      triggerRect.top + (triggerRect.height - effectiveHeight) / 2,
      padding,
      viewport.height - padding - effectiveHeight,
    );
    transformOrigin = 'left center';
  } else if (direction === 'left') {
    viewportLeft = clamp(
      triggerRect.left - gap - effectiveWidth,
      padding,
      viewport.width - padding - effectiveWidth,
    );
    viewportTop = clamp(
      triggerRect.top + (triggerRect.height - effectiveHeight) / 2,
      padding,
      viewport.height - padding - effectiveHeight,
    );
    transformOrigin = 'right center';
  } else if (direction === 'bottom') {
    viewportLeft = clamp(
      triggerRect.left + (triggerRect.width - effectiveWidth) / 2,
      padding,
      viewport.width - padding - effectiveWidth,
    );
    viewportTop = clamp(
      triggerRect.bottom + gap,
      padding,
      viewport.height - padding - effectiveHeight,
    );
    const triggerCenterX = triggerRect.left + triggerRect.width / 2;
    const originX = clamp(Math.round(triggerCenterX - viewportLeft), 16, Math.max(16, effectiveWidth - 16));
    transformOrigin = `${originX}px top`;
  } else {
    viewportLeft = clamp(
      triggerRect.left + (triggerRect.width - effectiveWidth) / 2,
      padding,
      viewport.width - padding - effectiveWidth,
    );
    viewportTop = clamp(
      triggerRect.top - gap - effectiveHeight,
      padding,
      viewport.height - padding - effectiveHeight,
    );
    const triggerCenterX = triggerRect.left + triggerRect.width / 2;
    const originX = clamp(Math.round(triggerCenterX - viewportLeft), 16, Math.max(16, effectiveWidth - 16));
    transformOrigin = `${originX}px bottom`;
  }

  return {
    direction,
    left: Math.round(viewportLeft - hostOffset.left),
    top: Math.round(viewportTop - hostOffset.top),
    maxWidth: Math.round(
      direction === 'right'
        ? Math.min(maxWidth, Math.max(180, viewport.width - padding - viewportLeft))
        : direction === 'left'
          ? Math.min(maxWidth, Math.max(180, triggerRect.left - gap - padding))
          : maxWidth,
    ),
    transformOrigin,
  };
}
