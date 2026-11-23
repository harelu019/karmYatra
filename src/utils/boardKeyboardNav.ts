export type BoardArrowDirection = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

export interface BoardCellPosition {
  zoneIndex: number;
  itemIndex: number;
}

/**
 * Resolves 2D keyboard navigation across matrix quadrants or Kanban columns.
 * Empty zones are gracefully skipped in the movement direction while preserving vertical row proximity.
 */
export function stepBoardFocus(
  zoneCounts: number[],
  columnsPerRow: number,
  current: BoardCellPosition,
  direction: BoardArrowDirection,
): BoardCellPosition | null {
  if (!zoneCounts.length || columnsPerRow < 1) return null;
  const { zoneIndex, itemIndex } = current;
  const currentCount = zoneCounts[zoneIndex] ?? 0;

  if (direction === 'ArrowUp') {
    if (itemIndex > 0) {
      return { zoneIndex, itemIndex: itemIndex - 1 };
    }
    for (let targetZone = zoneIndex - columnsPerRow; targetZone >= 0; targetZone -= columnsPerRow) {
      const count = zoneCounts[targetZone] ?? 0;
      if (count > 0) return { zoneIndex: targetZone, itemIndex: count - 1 };
    }
    return null;
  }

  if (direction === 'ArrowDown') {
    if (itemIndex + 1 < currentCount) {
      return { zoneIndex, itemIndex: itemIndex + 1 };
    }
    for (let targetZone = zoneIndex + columnsPerRow; targetZone < zoneCounts.length; targetZone += columnsPerRow) {
      const count = zoneCounts[targetZone] ?? 0;
      if (count > 0) return { zoneIndex: targetZone, itemIndex: 0 };
    }
    return null;
  }

  const col = zoneIndex % columnsPerRow;
  const rowStart = zoneIndex - col;
  const rowEnd = Math.min(zoneCounts.length, rowStart + columnsPerRow);

  if (direction === 'ArrowLeft') {
    for (let z = zoneIndex - 1; z >= rowStart; z--) {
      const count = zoneCounts[z] ?? 0;
      if (count > 0) return { zoneIndex: z, itemIndex: Math.min(itemIndex, count - 1) };
    }
    for (let z = zoneIndex - 1; z >= 0; z--) {
      const count = zoneCounts[z] ?? 0;
      if (count > 0) return { zoneIndex: z, itemIndex: Math.min(itemIndex, count - 1) };
    }
    return null;
  }

  // ArrowRight
  for (let z = zoneIndex + 1; z < rowEnd; z++) {
    const count = zoneCounts[z] ?? 0;
    if (count > 0) return { zoneIndex: z, itemIndex: Math.min(itemIndex, count - 1) };
  }
  for (let z = zoneIndex + 1; z < zoneCounts.length; z++) {
    const count = zoneCounts[z] ?? 0;
    if (count > 0) return { zoneIndex: z, itemIndex: Math.min(itemIndex, count - 1) };
  }
  return null;
}
