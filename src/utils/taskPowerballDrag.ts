// Pure layout geometry, gap-splitting, and drop-target resolution for unified Powerball task drags.

export const POWERBALL_GAP_EDGE_RATIO = 0.28;
export const POWERBALL_GAP_SHIFT_RATIO = 0.3;
export const POWERBALL_LIST_HORIZONTAL_SLOP = 56;
export const POWERBALL_END_VERTICAL_SLOP = 26;

export interface PowerballRowBox {
  id: string;
  index: number;
  top: number;
  bottom: number;
  height: number;
  nestAllowed?: boolean;
}

export type PowerballActionIslandZone =
  | { zone: 'drop' }
  | { zone: 'tomorrow' }
  | { zone: 'priority'; level?: 1 | 2 | 3 | 'clear' }
  | { zone: 'focus' }
  | { zone: 'category'; categoryId?: string | null; createNew?: boolean };

export type PowerballDropResolution =
  | { kind: 'cancel' }
  | { kind: 'agenda'; y: number }
  | { kind: 'island'; action: PowerballActionIslandZone }
  | { kind: 'gap'; gapIndex: number }
  | { kind: 'nest'; parentId: string };

export interface PowerballHoverState {
  resolution: PowerballDropResolution;
  gapIndex: number | null;
  nestParentId: string | null;
}

export interface ComputePowerballHoverInput {
  x: number;
  y: number;
  listLeft: number;
  listRight: number;
  rows: readonly PowerballRowBox[];
  draggedId: string;
  draggedIndex: number;
  isSubtaskDrag: boolean;
  draggedParentId?: string;
  allowGapReorder: boolean;
  allowNesting: boolean;
  agendaTargetActive: boolean;
  islandZone: PowerballActionIslandZone | null;
}

/**
 * Computes how much each row slides along Y (`±30%` of row height) so an open
 * void of ~60% appears at interior boundaries and ~30% appears at the very ends.
 */
export function computeGapOffsets(
  rows: readonly Pick<PowerballRowBox, 'height'>[],
  gapIndex: number | null,
): number[] {
  if (gapIndex === null || !rows.length) return rows.map(() => 0);
  const clamped = Math.max(0, Math.min(rows.length, gapIndex));
  const referenceHeight =
    rows[Math.min(clamped, rows.length - 1)]?.height ||
    rows[Math.max(0, clamped - 1)]?.height ||
    64;
  const shift = Math.round(referenceHeight * POWERBALL_GAP_SHIFT_RATIO);
  return rows.map((_, index) => (index < clamped ? -shift : shift));
}

/**
 * Builds the new ordered root ID list after placing `draggedId` at `gapIndex`.
 * Handles both root reordering (`draggedIndex >= 0`) and subtask un-nesting (`draggedIndex === -1`).
 */
export function buildOrderedIdsForGap(
  rootIds: readonly string[],
  draggedId: string,
  draggedIndex: number,
  gapIndex: number,
): string[] {
  const without = rootIds.filter((id) => id !== draggedId);
  const insertAt =
    draggedIndex >= 0 && gapIndex > draggedIndex ? gapIndex - 1 : gapIndex;
  const bounded = Math.max(0, Math.min(without.length, insertAt));
  without.splice(bounded, 0, draggedId);
  return without;
}

/**
 * Resolves pointer coordinates against Today Agenda, the bottom Action Island,
 * split gap bands, and row center subtask drop targets without layout feedback jitter.
 */
export function resolvePowerballHover(
  input: ComputePowerballHoverInput,
): PowerballHoverState {
  const {
    x,
    y,
    listLeft,
    listRight,
    rows,
    draggedId,
    draggedIndex,
    isSubtaskDrag,
    draggedParentId,
    allowGapReorder,
    allowNesting,
    agendaTargetActive,
    islandZone,
  } = input;

  if (agendaTargetActive) {
    return {
      resolution: { kind: 'agenda', y },
      gapIndex: null,
      nestParentId: null,
    };
  }

  if (islandZone) {
    return {
      resolution: { kind: 'island', action: islandZone },
      gapIndex: null,
      nestParentId: null,
    };
  }

  if (!rows.length) {
    return { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
  }

  const withinHorizontalList =
    x >= listLeft - POWERBALL_LIST_HORIZONTAL_SLOP &&
    x <= listRight + POWERBALL_LIST_HORIZONTAL_SLOP;

  if (!withinHorizontalList) {
    return { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
  }

  const first = rows[0];
  const last = rows[rows.length - 1];
  if (
    y < first.top - POWERBALL_END_VERTICAL_SLOP ||
    y > last.bottom + POWERBALL_END_VERTICAL_SLOP
  ) {
    return { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
  }

  const normalizeGap = (candidate: number): number | null => {
    if (!allowGapReorder && !isSubtaskDrag) return null;
    if (!isSubtaskDrag && draggedIndex >= 0) {
      // Dropping immediately above or below the dragged row's own slot leaves order identical.
      if (candidate === draggedIndex || candidate === draggedIndex + 1) {
        return null;
      }
    }
    return candidate;
  };

  if (y < first.top) {
    const gap = normalizeGap(0);
    return gap !== null
      ? { resolution: { kind: 'gap', gapIndex: gap }, gapIndex: gap, nestParentId: null }
      : { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
  }

  if (y > last.bottom) {
    const gap = normalizeGap(rows.length);
    return gap !== null
      ? { resolution: { kind: 'gap', gapIndex: gap }, gapIndex: gap, nestParentId: null }
      : { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
  }

  // Hit-test the row band covering `y` (or the nearest seam if margin separates rows).
  const hoveredRow = rows.find((row) => y >= row.top && y <= row.bottom);
  if (!hoveredRow) {
    for (let i = 0; i < rows.length - 1; i += 1) {
      if (y > rows[i].bottom && y < rows[i + 1].top) {
        const gap = normalizeGap(i + 1);
        return gap !== null
          ? { resolution: { kind: 'gap', gapIndex: gap }, gapIndex: gap, nestParentId: null }
          : { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
      }
    }
    return { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
  }

  const edgeDepth = Math.min(28, Math.max(12, hoveredRow.height * POWERBALL_GAP_EDGE_RATIO));
  const nearTopEdge = y <= hoveredRow.top + edgeDepth;
  const nearBottomEdge = y >= hoveredRow.bottom - edgeDepth;

  if (nearTopEdge || nearBottomEdge) {
    const rawGap = nearTopEdge ? hoveredRow.index : hoveredRow.index + 1;
    const gap = normalizeGap(rawGap);
    if (gap !== null) {
      return {
        resolution: { kind: 'gap', gapIndex: gap },
        gapIndex: gap,
        nestParentId: null,
      };
    }
    // If edge gap is a self no-op when nesting isn't appropriate on self, return cancel cleanly.
    if (hoveredRow.id === draggedId) {
      return { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
    }
  }

  const canNestInto =
    allowNesting &&
    hoveredRow.nestAllowed !== false &&
    hoveredRow.id !== draggedId &&
    (!isSubtaskDrag || hoveredRow.id !== draggedParentId);

  if (canNestInto) {
    return {
      resolution: { kind: 'nest', parentId: hoveredRow.id },
      gapIndex: null,
      nestParentId: hoveredRow.id,
    };
  }

  return { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null };
}

/**
 * Inserts an un-nested `taskId` placed within `visibleOrderedIds` into `fullRootIds`
 * right next to its immediate visible neighbor so hidden filtered tasks keep their slots.
 */
export function mergeUnnestedOrder(
  fullRootIds: readonly string[],
  visibleOrderedIds: readonly string[],
  taskId: string,
): string[] {
  const result = fullRootIds.filter((id) => id !== taskId);
  const visibleIndex = visibleOrderedIds.indexOf(taskId);
  if (visibleIndex < 0) {
    result.push(taskId);
    return result;
  }
  const prevVisibleId = visibleIndex > 0 ? visibleOrderedIds[visibleIndex - 1] : undefined;
  if (prevVisibleId) {
    const prevIdx = result.indexOf(prevVisibleId);
    if (prevIdx >= 0) {
      result.splice(prevIdx + 1, 0, taskId);
      return result;
    }
  }
  const nextVisibleId = visibleOrderedIds[visibleIndex + 1];
  if (nextVisibleId) {
    const nextIdx = result.indexOf(nextVisibleId);
    if (nextIdx >= 0) {
      result.splice(nextIdx, 0, taskId);
      return result;
    }
  }
  result.push(taskId);
  return result;
}

