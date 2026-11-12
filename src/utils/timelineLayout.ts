/** Assign non-overlapping visual intervals to stable columns within each collision group. */
export interface TimelineInterval<T> {
  item: T;
  key: string;
  top: number;
  height: number;
}

export interface TimelinePlacement<T> extends TimelineInterval<T> {
  column: number;
  columns: number;
  span: number;
}

export function layoutTimeline<T>(intervals: TimelineInterval<T>[]): TimelinePlacement<T>[] {
  const sorted = [...intervals].sort((a, b) => a.top - b.top || b.height - a.height || a.key.localeCompare(b.key));
  const result: TimelinePlacement<T>[] = [];
  let group: TimelinePlacement<T>[] = [];
  let ends: number[] = [];
  let groupEnd = -Infinity;
  const flush = () => {
    const byColumn: TimelinePlacement<T>[][] = Array.from({ length: ends.length }, () => []);
    for (const placement of group) byColumn[placement.column].push(placement);
    for (const placement of group) {
      placement.columns = ends.length;
      // Expand into consecutive columns only when they are free for the whole tile.
      for (let column = placement.column + 1; column < ends.length; column++) {
        const entries = byColumn[column];
        let low = 0, high = entries.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (entries[middle].top + entries[middle].height <= placement.top) low = middle + 1;
          else high = middle;
        }
        if (low < entries.length && entries[low].top < placement.top + placement.height) break;
        placement.span++;
      }
    }
    result.push(...group);
    group = [];
    ends = [];
    groupEnd = -Infinity;
  };
  for (const interval of sorted) {
    if (interval.top >= groupEnd) flush();
    let column = ends.findIndex(end => end <= interval.top);
    if (column === -1) column = ends.length;
    ends[column] = interval.top + interval.height;
    groupEnd = Math.max(groupEnd, ends[column]);
    group.push({ ...interval, column, columns: 1, span: 1 });
  }
  flush();
  return result;
}
