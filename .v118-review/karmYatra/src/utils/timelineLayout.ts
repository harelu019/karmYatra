/** Assign overlapping visual intervals to Google-style cascading layers within each collision group. */
export interface TimelineInterval<T> {
  item: T;
  key: string;
  top: number;
  height: number;
}

export interface TimelinePlacement<T> extends TimelineInterval<T> {
  /** Zero-based cascade layer within the collision group (0 = widest base tile). */
  layer: number;
  /** Maximum layer index present in this collision group. */
  maxLayer: number;
  /** Stacking order within the group; later overlapping tiles draw over earlier ones. */
  zIndex: number;
  /** Horizontal left offset percentage (0..100). */
  leftPct: number;
  /** Horizontal width percentage (0..100). */
  widthPct: number;
}

const OVERLAP_EPSILON = 0.01;
const MAX_NATURAL_LAYER = 4;
const DEFAULT_STEP_PCT = 12;
const MAX_INDENT_PCT = 56;

export function layoutTimeline<T>(intervals: TimelineInterval<T>[]): TimelinePlacement<T>[] {
  const sorted = [...intervals].sort(
    (a, b) => a.top - b.top || b.height - a.height || a.key.localeCompare(b.key),
  );
  const result: TimelinePlacement<T>[] = [];
  let group: TimelinePlacement<T>[] = [];
  let groupEnd = -Infinity;

  const flush = () => {
    if (group.length === 0) return;
    let maxLayer = 0;
    for (const placement of group) {
      if (placement.layer > maxLayer) maxLayer = placement.layer;
    }
    const step = maxLayer === 0 ? 0 : Math.min(DEFAULT_STEP_PCT, MAX_INDENT_PCT / maxLayer);
    for (const placement of group) {
      placement.maxLayer = maxLayer;
      placement.leftPct = placement.layer * step;
      placement.widthPct = 100 - placement.leftPct;
    }
    result.push(...group);
    group = [];
    groupEnd = -Infinity;
  };

  for (const interval of sorted) {
    if (interval.top >= groupEnd - OVERLAP_EPSILON) flush();

    const active = group.filter(
      (placement) => placement.top + placement.height > interval.top + OVERLAP_EPSILON,
    );

    let layer = 0;
    if (active.length > 0) {
      let maxActiveLayer = 0;
      const occupiedLayers = new Set<number>();
      for (const placement of active) {
        if (placement.layer > maxActiveLayer) maxActiveLayer = placement.layer;
        occupiedLayers.add(placement.layer);
      }
      const candidate = maxActiveLayer + 1;
      if (candidate <= MAX_NATURAL_LAYER) {
        layer = candidate;
      } else {
        // Long staircase chains reset to the lowest free layer without covering active base tiles.
        let freeLayer = -1;
        for (let l = 0; l <= MAX_NATURAL_LAYER; l += 1) {
          if (!occupiedLayers.has(l)) {
            freeLayer = l;
            break;
          }
        }
        layer = freeLayer !== -1 ? freeLayer : candidate;
      }
    }

    const zIndex = group.length;
    groupEnd = Math.max(groupEnd, interval.top + interval.height);
    group.push({ ...interval, layer, maxLayer: 0, zIndex, leftPct: 0, widthPct: 100 });
  }

  flush();
  return result;
}

/** Use non-overlapping widths, with room to expand when neighboring columns are empty. */
export function layoutCalendarColumns<T>(
  intervals: TimelineInterval<T>[], isAnchor: (interval: TimelineInterval<T>) => boolean = () => false,
): TimelinePlacement<T>[] {
  const sorted = [...intervals].sort((a, b) => a.top - b.top || b.height - a.height || a.key.localeCompare(b.key));
  const result: TimelinePlacement<T>[] = [];
  let collision: TimelineInterval<T>[] = [];
  let groupEnd = -Infinity;
  const overlaps = (a: TimelineInterval<T>, b: TimelineInterval<T>) =>
    a.top < b.top + b.height && b.top < a.top + a.height;
  const flush = () => {
    const anchors = collision.filter(isAnchor);
    const other = collision.filter(item => !isAnchor(item));
    const lanes: TimelinePlacement<T>[][] = [];
    const pinned: TimelinePlacement<T>[] = [];
    function place(item: TimelineInterval<T>, isPinned: boolean) {
      let layer = 0;
      if (!isPinned) {
        for (const anchor of pinned) if (overlaps(anchor, item)) layer = Math.max(layer, anchor.layer + 1);
      }
      while (lanes[layer]?.some(placed => overlaps(placed, item))) layer++;
      const entry = { ...item, layer, maxLayer: 0, zIndex: layer, leftPct: 0, widthPct: 100 };
      (lanes[layer] ??= []).push(entry);
      if (isPinned) pinned.push(entry);
    }
    for (const item of anchors) place(item, true);
    for (const item of other) place(item, false);
    for (const column of lanes) {
      for (const placement of column) {
        let end = placement.layer + 1;
        while (end < lanes.length && !lanes[end].some(item => overlaps(item, placement))) end++;
        placement.maxLayer = lanes.length - 1;
        placement.leftPct = placement.layer / lanes.length * 100;
        placement.widthPct = (end - placement.layer) / lanes.length * 100;
        result.push(placement);
      }
    }
    collision = [];
    groupEnd = -Infinity;
  };
  for (const item of sorted) {
    if (item.top >= groupEnd) flush();
    collision.push(item);
    groupEnd = Math.max(groupEnd, item.top + item.height);
  }
  flush();
  return result;
}

/** Expand the lane first so overlap columns retain their minimum width without covering one another. */
export function calendarLaneMinimumWidth(
  placements: readonly Pick<TimelinePlacement<unknown>, 'maxLayer'>[],
  itemMinimum: number,
  gutter: number,
): number {
  const lanes = placements.reduce((count, item) => Math.max(count, item.maxLayer + 1), 1);
  return lanes * (itemMinimum + gutter);
}


/** Give short items a readable footprint, without overflowing the end of the day. */
export function timelineTileBounds(start: number, end: number, hourHeight: number, minimum: number) {
  const dayHeight = 24 * hourHeight;
  const actualTop = Math.max(0, start / 60 * hourHeight);
  const actualBottom = Math.min(dayHeight, end / 60 * hourHeight);
  const height = Math.min(dayHeight, Math.max(minimum, actualBottom - actualTop));
  return { top: Math.min(actualTop, dayHeight - height), height };
}

/** Let adjacent columns overlap while preserving a visible strip on every card. */
export function layoutOverlappingCalendar<T>(
  intervals: TimelineInterval<T>[], isAnchor?: (interval: TimelineInterval<T>) => boolean,
): TimelinePlacement<T>[] {
  return layoutCalendarColumns(intervals, isAnchor).map(placement => ({
    ...placement,
    widthPct: Math.min(100 - placement.leftPct, placement.widthPct + 40 / (placement.maxLayer + 1)),
  }));
}
