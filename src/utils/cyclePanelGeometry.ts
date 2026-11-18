interface AnchorGeometry {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  originX: number;
  anchored: boolean;
}

type TriggerRect = Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width" | "height">;

export function cyclePanelGeometry(
  rect: TriggerRect | null,
  { left: vx, top: vy, width: vw, height: vh }: { left: number; top: number; width: number; height: number },
): AnchorGeometry {
  const margin = 12;
  const width = Math.min(780, Math.max(1, vw - margin * 2));

  if (rect && rect.width && rect.height && rect.bottom > vy && rect.top < vy + vh &&
      rect.right > vx && rect.left < vx + vw && vy + vh - rect.bottom >= 248) {
    const preferredLeft = rect.left - Math.min(48, Math.max(0, (width - rect.width) * 0.12));
    const left = Math.round(Math.min(Math.max(vx + margin, preferredLeft), vx + vw - width - margin));
    const top = Math.round(Math.max(vy + margin, rect.bottom + 8));
    const maxHeight = Math.max(1, vy + vh - top - margin);
    const triggerCenter = rect.left + rect.width / 2;
    const originX = Math.round(Math.min(Math.max(24, triggerCenter - left), width - 24));
    return { left, top, width, maxHeight, originX, anchored: true };
  }

  const left = Math.round(vx + (vw - width) / 2);
  const top = Math.round(vy + Math.min(72, Math.max(margin, vh * 0.1)));
  return {
    left,
    top,
    width,
    maxHeight: Math.max(1, vy + vh - top - margin),
    originX: Math.round(width / 2),
    anchored: false,
  };
}
