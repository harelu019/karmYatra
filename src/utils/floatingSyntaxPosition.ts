/**
 * Pure viewport-clamped anchor math for portaled FloatingSyntaxGuide panels.
 *
 * Flipping above the trigger when bottom space is tight and clamping inside an
 * 8px safety margin keeps syntax cheat sheets readable inside short dialogs
 * and near viewport edges without relaxing dialog overflow clipping.
 */

export interface RectLike {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface FloatingSyntaxPositionInput {
  anchorRect: RectLike;
  triggerRect?: RectLike | null;
  panelWidth: number;
  panelHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  align?: 'left' | 'right';
  gap?: number;
  margin?: number;
}

export interface FloatingSyntaxPositionResult {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

const DEFAULT_GAP = 8;
const DEFAULT_MARGIN = 8;
const MIN_PANEL_WIDTH = 220;
const MIN_PANEL_HEIGHT = 160;

export function computeFloatingSyntaxPosition({
  anchorRect,
  triggerRect,
  panelWidth,
  panelHeight,
  viewportWidth,
  viewportHeight,
  align = 'right',
  gap = DEFAULT_GAP,
  margin = DEFAULT_MARGIN,
}: FloatingSyntaxPositionInput): FloatingSyntaxPositionResult {
  const safeViewportW = Math.max(MIN_PANEL_WIDTH + margin * 2, viewportWidth);
  const safeViewportH = Math.max(MIN_PANEL_HEIGHT + margin * 2, viewportHeight);

  const width = Math.max(
    MIN_PANEL_WIDTH,
    Math.min(panelWidth, safeViewportW - margin * 2),
  );

  // Align relative to the input wrapper, then clamp cleanly inside the viewport.
  const rawLeft = align === 'right' ? anchorRect.right - width : anchorRect.left;
  const maxLeft = Math.max(margin, safeViewportW - width - margin);
  const left = Math.min(Math.max(margin, rawLeft), maxLeft);

  const bottomEdge = anchorRect.bottom;
  // Clear the floating trigger badge when flipping upward so the card never hides its toggle.
  const topObstacle = triggerRect ? Math.min(anchorRect.top, triggerRect.top) : anchorRect.top;

  const spaceBelow = Math.max(0, safeViewportH - bottomEdge - gap - margin);
  const spaceAbove = Math.max(0, topObstacle - gap - margin);

  const preferBottom = spaceBelow >= panelHeight || spaceBelow >= spaceAbove;
  const placement: 'bottom' | 'top' = preferBottom ? 'bottom' : 'top';
  const availableSpace = placement === 'bottom' ? spaceBelow : spaceAbove;
  const maxHeight = Math.max(MIN_PANEL_HEIGHT, Math.min(panelHeight, availableSpace));
  const effectiveHeight = Math.min(panelHeight, maxHeight);

  const rawTop = placement === 'bottom'
    ? bottomEdge + gap
    : topObstacle - gap - effectiveHeight;

  const maxTop = Math.max(margin, safeViewportH - effectiveHeight - margin);
  const top = Math.min(Math.max(margin, rawTop), maxTop);

  return {
    top: Math.round(top),
    left: Math.round(left),
    width: Math.round(width),
    maxHeight: Math.round(maxHeight),
    placement,
  };
}
