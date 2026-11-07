import type { ActiveFocusSession, FocusTaskTarget, FocusTaskWork } from '@/types/focus';

export function normalizeFocusQueue(value: unknown): FocusTaskTarget[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(task => {
    if (!task || typeof task.taskId !== 'string' || !task.taskId || typeof task.taskTitle !== 'string' || seen.has(task.taskId)) return [];
    seen.add(task.taskId);
    return [{ taskId: task.taskId, taskTitle: task.taskTitle, ...(Number.isFinite(task.targetSeconds) && task.targetSeconds > 0 ? { targetSeconds: Math.round(task.targetSeconds) } : {}), segmentId: typeof task.segmentId === 'string' ? task.segmentId : null, segmentName: typeof task.segmentName === 'string' ? task.segmentName : null, categoryId: typeof task.categoryId === 'string' ? task.categoryId : null }];
  }).slice(0, 50);
}
export function nextFocusTarget(queue: FocusTaskTarget[], currentId?: string | null): FocusTaskTarget | undefined {
  return queue[queue.findIndex(task => task.taskId === currentId) + 1];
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
