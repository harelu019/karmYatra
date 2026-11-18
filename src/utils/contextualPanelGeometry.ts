type Rect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

export function contextualPanelGeometry(
  anchor: Rect | null,
  viewport: Pick<Rect, 'left' | 'top' | 'width' | 'height'>,
  panel: { width: number; height: number },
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

  const below = bottomEdge - anchor.bottom - gap;
  const above = anchor.top - gap - topEdge;
  const side = below >= panel.height ? 'bottom' : above >= panel.height ? 'top' : below >= above ? 'bottom' : 'top';
  const maxHeight = side === 'bottom' ? below : above;
  if (maxHeight < Math.min(220, panel.height)) return fallback;

  const center = (anchor.left + anchor.right) / 2;
  const left = clamp(center - width / 2, leftEdge, rightEdge - width);
  const cornerInset = Math.min(24, width / 2);
  return {
    side,
    left,
    top: side === 'bottom' ? anchor.bottom + gap : anchor.top - gap - Math.min(panel.height, maxHeight),
    maxHeight,
    marker: clamp(center - left, cornerInset, width - cornerInset),
  };
}
