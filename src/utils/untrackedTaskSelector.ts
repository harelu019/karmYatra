import type { SegmentTask } from '@/types/tasks';
import { compareTaskManualOrder, overdueTaskReason } from './taskLists';

export type UntrackedTaskTab = 'today' | 'overdue' | 'tomorrow';

export interface UntrackedTaskBuckets {
  today: SegmentTask[];
  overdue: SegmentTask[];
  tomorrow: SegmentTask[];
}

export function buildUntrackedTaskBuckets({
  todayTasks,
  overdueTasks,
  tomorrowTasks,
  todayId,
}: {
  todayTasks: readonly SegmentTask[];
  overdueTasks: readonly SegmentTask[];
  tomorrowTasks: readonly SegmentTask[];
  todayId: string;
}): UntrackedTaskBuckets {
  const today = todayTasks
    .filter((task) => task.status === 'pending')
    .slice()
    .sort(compareTaskManualOrder);

  const overdueReferenceDate = (task: SegmentTask) =>
    task.dueDate && task.dueDate < todayId ? task.dueDate : task.dateId;

  const overdue = overdueTasks
    .filter((task) => overdueTaskReason(task, todayId) !== null)
    .slice()
    .sort((a, b) =>
      overdueReferenceDate(a).localeCompare(overdueReferenceDate(b)) ||
      a.dateId.localeCompare(b.dateId) ||
      compareTaskManualOrder(a, b)
    );

  const tomorrow = tomorrowTasks
    .filter((task) => task.status === 'pending')
    .slice()
    .sort(compareTaskManualOrder);

  return { today, overdue, tomorrow };
}

export function filterUntrackedTasks(
  tasks: readonly SegmentTask[],
  query: string,
  getCategoryName?: (categoryId?: string) => string | undefined,
): SegmentTask[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [...tasks];
  return tasks.filter((task) => {
    const categoryName = getCategoryName?.(task.categoryId);
    const haystack = [
      task.title,
      task.segmentName,
      task.notes,
      categoryName,
      ...(task.tags ?? []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function pickInitialUntrackedTab(buckets: UntrackedTaskBuckets): UntrackedTaskTab {
  if (buckets.today.length > 0) return 'today';
  if (buckets.overdue.length > 0) return 'overdue';
  if (buckets.tomorrow.length > 0) return 'tomorrow';
  return 'today';
}
