const MAX_CLICK_DISTANCE = 16;
export const TASK_REORDER_DOUBLE_PRESS_MS = 330;
export const TASK_REORDER_DRAG_DISTANCE = 5;

export function canStartTaskRowDrag(pointerType: string, secondPress: boolean, distance: number): boolean {
  return distance >= TASK_REORDER_DRAG_DISTANCE && (secondPress || pointerType === 'mouse');
}

export interface TaskRowPress {
  id: string;
  pointerType: string;
  x: number;
  y: number;
  time: number;
}

export function isTaskRowDoublePress(first: TaskRowPress, second: TaskRowPress): boolean {
  const elapsed = second.time - first.time;
  return first.id === second.id && first.pointerType === second.pointerType
    && elapsed >= 0 && elapsed <= TASK_REORDER_DOUBLE_PRESS_MS
    && Math.hypot(second.x - first.x, second.y - first.y) <= MAX_CLICK_DISTANCE;
}

/** Pixels per second, accelerated near the top or bottom of the visible scroll area. */
export function taskReorderEdgeSpeed(y: number, top: number, bottom: number): number {
  const margin = Math.min(72, (bottom - top) / 3);
  if (margin <= 0) return 0;
  const topPressure = (top + margin - y) / margin;
  const bottomPressure = (y - bottom + margin) / margin;
  const pressure = Math.max(topPressure, bottomPressure);
  if (pressure <= 0) return 0;
  return (topPressure > bottomPressure ? -1 : 1) * 900 * Math.min(1, pressure) ** 2;
}

/** Find the dragged row's insertion slot using the centers of the other rows. */
export function taskReorderTargetIndex(length: number, from: number, center: number, centerAt: (index: number) => number): number {
  let low = 0;
  let high = length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const rowIndex = middle < from ? middle : middle + 1;
    if (center <= centerAt(rowIndex)) high = middle;
    else low = middle + 1;
  }
  return low;
}
