type Rect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;
export type VerticalPanelSide = 'top' | 'bottom';

export function contextualPanelGeometry(
  anchor: Rect | null,
  viewport: Pick<Rect, 'left' | 'top' | 'width' | 'height'>,
  panel: { width: number; height: number },
  preferredSide: VerticalPanelSide = 'bottom',
) {
  const inset = 12;
  const gap = 8;
  const leftEdge = viewport.left + inset;
  const topEdge = viewport.top + inset;
  const rightEdge = viewport.left + viewport.width - inset;
  const bottomEdge = viewport.top + viewport.height - inset;
  const width = Math.min(panel.width, Math.max(1, rightEdge - leftEdge));
  const availableHeight = Math.max(1, bottomEdge - topEdge);
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(min, max), Math.max(min, value));
  const fallback = {
    side: null,
    left: leftEdge + (rightEdge - leftEdge - width) / 2,
    top: topEdge + Math.max(0, availableHeight - panel.height) / 2,
    maxHeight: availableHeight,
    marker: width / 2,
  };

  if (!anchor || !anchor.width || !anchor.height ||
      anchor.right <= leftEdge || anchor.left >= rightEdge ||
      anchor.bottom <= topEdge || anchor.top >= bottomEdge) return fallback;

  const space = { bottom: bottomEdge - anchor.bottom - gap, top: anchor.top - gap - topEdge };
  const otherSide = preferredSide === 'bottom' ? 'top' : 'bottom';
  const fitsVertically = space[preferredSide] >= panel.height || space[otherSide] >= panel.height;
  const right = rightEdge - anchor.right - gap;
  const left = anchor.left - gap - leftEdge;
  if (!fitsVertically && Math.max(space.top, space.bottom) < Math.min(420, panel.height) &&
      availableHeight >= Math.min(220, panel.height) && Math.max(right, left) >= width) {
    const side = right >= left ? 'right' : 'left';
    const height = Math.min(panel.height, availableHeight);
    const center = (anchor.top + anchor.bottom) / 2;
    const top = clamp(center - height / 2, topEdge, bottomEdge - height);
    const cornerInset = Math.min(24, height / 2);
    return {
      side,
      left: side === 'right' ? anchor.right + gap : anchor.left - gap - width,
      top,
      maxHeight: availableHeight,
      marker: clamp(center - top, cornerInset, height - cornerInset),
    } as const;
  }
  const side = space[preferredSide] >= panel.height ? preferredSide
    : space[otherSide] >= panel.height ? otherSide
    : space[preferredSide] >= space[otherSide] ? preferredSide : otherSide;
  const maxHeight = space[side];
  if (maxHeight < Math.min(220, panel.height)) return fallback;

  const center = (anchor.left + anchor.right) / 2;
  const panelLeft = clamp(center - width / 2, leftEdge, rightEdge - width);
  const cornerInset = Math.min(24, width / 2);
  return {
    side,
    left: panelLeft,
    top: side === 'bottom' ? anchor.bottom + gap : anchor.top - gap - Math.min(panel.height, maxHeight),
    maxHeight,
    marker: clamp(center - panelLeft, cornerInset, width - cornerInset),
  };
}
