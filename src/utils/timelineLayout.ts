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
}

export function layoutTimeline<T>(intervals: TimelineInterval<T>[]): TimelinePlacement<T>[] {
  const sorted = [...intervals].sort((a, b) => a.top - b.top || b.height - a.height || a.key.localeCompare(b.key));
  const result: TimelinePlacement<T>[] = [];
  let group: TimelinePlacement<T>[] = [];
  let ends: number[] = [];
  let groupEnd = -Infinity;
  const flush = () => {
    for (const placement of group) placement.columns = ends.length;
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
    group.push({ ...interval, column, columns: 1 });
  }
  flush();
  return result;
}
