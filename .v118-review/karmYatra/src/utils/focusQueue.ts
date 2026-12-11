import type { SegmentTask } from '@/types/tasks';
import type { ActiveFocusSession, FocusTaskTarget, FocusTaskWork } from '@/types/focus';

export const FOCUS_QUEUE_LIMIT = 50;

export function focusTaskTarget(task: SegmentTask): FocusTaskTarget {
  const minutes = task.estimatedMinutes;
  return { taskId: task.id, taskTitle: task.title, segmentId: task.segmentId ?? null, segmentName: task.segmentName ?? null,
    categoryId: task.categoryId ?? null, ...(typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0
      ? { targetSeconds: Math.round(minutes * 60) } : {}) };
}

export function orderFocusQueue(queue: FocusTaskTarget[], ids: string[]): FocusTaskTarget[] {
  const remaining = new Map(queue.map(target => [target.taskId, target]));
  const ordered: FocusTaskTarget[] = [];
  for (const id of ids) {
    const target = remaining.get(id);
    if (target) ordered.push(target);
    remaining.delete(id);
  }
  return [...ordered, ...remaining.values()];
}

/** Rebase local membership, order, and time-limit edits over concurrent queue updates. */
export function mergeFocusQueueDraft(base: FocusTaskTarget[], draft: FocusTaskTarget[], latest: FocusTaskTarget[]): FocusTaskTarget[] {
  const baseline = new Map(base.map(target => [target.taskId, target]));
  const edited = new Map(draft.map(target => [target.taskId, target]));
  const surviving = latest.flatMap(target => {
    const previous = baseline.get(target.taskId);
    const local = edited.get(target.taskId);
    if (previous && !local) return [];
    if (local && local.targetSeconds !== previous?.targetSeconds) return [{ ...target, targetSeconds: local.targetSeconds }];
    return [target];
  });
  const existing = new Set(surviving.map(target => target.taskId));
  const added = draft.filter(target => !baseline.has(target.taskId) && !existing.has(target.taskId));
  const draftIds = draft.map(target => target.taskId);
  const priorOrder = base.filter(target => edited.has(target.taskId)).map(target => target.taskId);
  const localOrder = draftIds.filter(id => baseline.has(id));
  const reordered = localOrder.some((id, index) => id !== priorOrder[index]);
  const merged = [...surviving, ...added];
  return normalizeFocusQueue(reordered ? orderFocusQueue(merged, draftIds) : merged);
}

export function normalizeFocusQueue(value: unknown): FocusTaskTarget[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(task => {
    if (!task || typeof task.taskId !== 'string' || !task.taskId || typeof task.taskTitle !== 'string' || seen.has(task.taskId)) return [];
    seen.add(task.taskId);
    return [{ taskId: task.taskId, taskTitle: task.taskTitle, ...(Number.isFinite(task.targetSeconds) && task.targetSeconds > 0 ? { targetSeconds: Math.round(task.targetSeconds) } : {}), segmentId: typeof task.segmentId === 'string' ? task.segmentId : null, segmentName: typeof task.segmentName === 'string' ? task.segmentName : null, categoryId: typeof task.categoryId === 'string' ? task.categoryId : null }];
  }).slice(0, FOCUS_QUEUE_LIMIT);
}
export function nextFocusTarget(queue: FocusTaskTarget[], currentId?: string | null, eligible = (_task: FocusTaskTarget) => true): FocusTaskTarget | undefined {
  return queue.slice(queue.findIndex(task => task.taskId === currentId) + 1).find(eligible);
}

export function previousFocusTarget(queue: FocusTaskTarget[], currentId?: string | null, atEnd = false,
  eligible = (_task: FocusTaskTarget) => true): FocusTaskTarget | undefined {
  const position = atEnd ? queue.length : Math.max(0, queue.findIndex(task => task.taskId === currentId));
  return queue.slice(0, position).reverse().find(eligible);
}

export function completeFocusQueueTarget(
  queue: FocusTaskTarget[], completedId: string, eligible: (target: FocusTaskTarget) => boolean,
) {
  const position = queue.findIndex(target => target.taskId === completedId);
  const next = queue.slice(position + 1).find(eligible);
  return { queue: queue.filter(target => target.taskId !== completedId), next };
}

export function focusTaskFields(target?: FocusTaskTarget) {
  return {
    taskId: target?.taskId ?? null,
    taskTitle: target?.taskTitle ?? null,
    segmentId: target?.segmentId ?? null,
    segmentName: target?.segmentName ?? null,
    categoryId: target?.categoryId ?? null,
  };
}
export function recordTaskSwitch(session: ActiveFocusSession, elapsed: number): Pick<ActiveFocusSession, 'taskWork' | 'taskElapsedAtLink'> {
  if (session.phase !== 'focus') return { taskWork: [], taskElapsedAtLink: 0 };
  const duration = Math.max(0, elapsed - (session.taskElapsedAtLink ?? 0));
  const work = [...(session.taskWork ?? [])];
  if (duration > 0) work.push({ taskId: session.taskId ?? null, taskTitle: session.taskTitle ?? null, segmentId: session.segmentId ?? null, segmentName: session.segmentName ?? null, categoryId: session.categoryId ?? null, durationSeconds: duration });
  return { taskWork: work, taskElapsedAtLink: elapsed };
}
/** Rebase the clock when switching so future task deadlines use the switch instant. */
export function rebaseTaskSwitch(session: ActiveFocusSession, elapsed: number, now: number) {
  return { ...recordTaskSwitch(session, elapsed), elapsedSeconds: elapsed, lastTickAt: now };
}
/** Preserve one focus block, one rating, and its exact total while attributing each task's time. */
export function finalizeTaskWork(session: ActiveFocusSession, total: number): FocusTaskWork[] | undefined {
  if (!session.taskWork?.length) return undefined;
  const completed = [...session.taskWork, { taskId: session.taskId ?? null, taskTitle: session.taskTitle ?? null, segmentId: session.segmentId ?? null, segmentName: session.segmentName ?? null, categoryId: session.categoryId ?? null, durationSeconds: Math.max(0, total - (session.taskElapsedAtLink ?? 0)) }];
  const groups = new Map<string | null, FocusTaskWork>();
  let remaining = Math.max(0, Math.floor(total));
  completed.forEach((part, index) => {
    const seconds = index === completed.length - 1 ? remaining : Math.min(remaining, Math.max(0, Math.floor(part.durationSeconds)));
    remaining -= seconds;
    if (!seconds) return;
    const existing = groups.get(part.taskId);
    groups.set(part.taskId, { ...part, durationSeconds: seconds + (existing?.durationSeconds ?? 0) });
  });
  return [...groups.values()];
}

export function normalizeTaskWork(value: unknown): FocusTaskWork[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(part => {
    if (!part || !Number.isFinite(part.durationSeconds) || part.durationSeconds < 0 ||
        !(part.taskId == null || typeof part.taskId === 'string') || !(part.taskTitle == null || typeof part.taskTitle === 'string')) return [];
    return [{ taskId: part.taskId ?? null, taskTitle: part.taskTitle ?? null, durationSeconds: part.durationSeconds, segmentId: typeof part.segmentId === 'string' ? part.segmentId : null, segmentName: typeof part.segmentName === 'string' ? part.segmentName : null, categoryId: typeof part.categoryId === 'string' ? part.categoryId : null }];
  });
}

export function scaleTaskWork(parts: FocusTaskWork[], total: number): FocusTaskWork[] {
  const sourceTotal = parts.reduce((sum, part) => sum + part.durationSeconds, 0);
  if (sourceTotal <= 0 || !Number.isFinite(total) || total < 0) return [];
  let remaining = Math.floor(total);
  return parts.map((part, index) => {
    const seconds = index === parts.length - 1 ? remaining : Math.min(remaining, Math.floor(total * part.durationSeconds / sourceTotal));
    remaining -= seconds;
    return { ...part, durationSeconds: seconds };
  }).filter(part => part.durationSeconds > 0);
}

/**
 * Adds a Shift+Click range `[anchorId..targetId]` from `visibleTasks` into `draft`
 * sequentially in display order, skipping duplicates and stopping at `limit`.
 */
export function appendFocusQueueRange(
  draft: readonly FocusTaskTarget[],
  visibleTasks: readonly SegmentTask[],
  anchorId: string,
  targetId: string,
  limit = FOCUS_QUEUE_LIMIT,
): { next: FocusTaskTarget[]; addedCount: number; reachedLimit: boolean } {
  const anchorIndex = visibleTasks.findIndex(task => task.id === anchorId);
  const targetIndex = visibleTasks.findIndex(task => task.id === targetId);
  if (anchorIndex === -1 || targetIndex === -1) {
    return { next: [...draft], addedCount: 0, reachedLimit: false };
  }
  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  const next = [...draft];
  const existing = new Set(next.map(item => item.taskId));
  let addedCount = 0;
  let reachedLimit = false;
  for (const item of visibleTasks.slice(start, end + 1)) {
    if (existing.has(item.id)) continue;
    if (next.length < limit) {
      next.push(focusTaskTarget(item));
      existing.add(item.id);
      addedCount++;
    } else {
      reachedLimit = true;
    }
  }
  return { next, addedCount, reachedLimit };
}

/**
 * Toggles selection for all `visibleTasks`: adds missing visible tasks up to `limit`,
 * or if every visible task is already queued, removes only the visible tasks while
 * preserving tasks from other buckets/goals.
 */
export function toggleSelectAllFocusTargets(
  draft: readonly FocusTaskTarget[],
  visibleTasks: readonly SegmentTask[],
  limit = FOCUS_QUEUE_LIMIT,
): { next: FocusTaskTarget[]; addedCount: number; removedCount: number; reachedLimit: boolean } {
  const existing = new Set(draft.map(item => item.taskId));
  const unselected = visibleTasks.filter(task => !existing.has(task.id));
  if (unselected.length === 0) {
    const visibleIds = new Set(visibleTasks.map(task => task.id));
    const next = draft.filter(item => !visibleIds.has(item.taskId));
    return { next, addedCount: 0, removedCount: draft.length - next.length, reachedLimit: false };
  }
  const next = [...draft];
  let addedCount = 0;
  let reachedLimit = false;
  for (const item of unselected) {
    if (next.length < limit) {
      next.push(focusTaskTarget(item));
      addedCount++;
    } else {
      reachedLimit = true;
    }
  }
  return { next, addedCount, removedCount: 0, reachedLimit };
}
