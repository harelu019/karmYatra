import type { TimeSegment } from '@/types/habits';
import type { SegmentTask } from '@/types/tasks';
import { blockMinutes, blockSlot } from './dailyBlockTime';
import { SCHEDULE_TASK_FALLBACK_MINUTES } from './blockTrackingTasks';
import { getTaskSeriesId } from './taskRecurrence';

export interface RecurringBlockSuggestion {
  taskIds: string[];
  blocks: TimeSegment[];
}

function isRecurringTask(task: SegmentTask): boolean {
  return Boolean(task.recurrence || task.recurrenceSeriesId || task.recurrenceRules?.length);
}

export function recurringBlockSuggestions(
  storedTasks: readonly SegmentTask[],
  segments: readonly TimeSegment[],
  dateId: string,
): RecurringBlockSuggestion[] {
  const candidateBlocks = segments.filter(segment => !segment.isLogged && !segment.isDefaultSleep);
  if (!candidateBlocks.length) return [];

  const templateMap = new Map<string, { templateIds: Set<string>; names: Set<string> }>();
  for (const task of storedTasks) {
    if (task.deletedAt || task.isInbox || !isRecurringTask(task)) continue;
    if (!task.segmentId && !task.segmentName && !task.segmentTemplateId && !task.linkedTemplateId) continue;
    const seriesId = getTaskSeriesId(task);
    let entry = templateMap.get(seriesId);
    if (!entry) {
      entry = { templateIds: new Set(), names: new Set() };
      templateMap.set(seriesId, entry);
    }
    if (task.segmentTemplateId) entry.templateIds.add(task.segmentTemplateId);
    if (task.linkedTemplateId) entry.templateIds.add(task.linkedTemplateId);
    const normalizedName = (task.segmentName || task.linkedTemplateName || '').trim().toLocaleLowerCase();
    if (normalizedName) entry.names.add(normalizedName);
  }

  const grouped = new Map<string, { taskIds: string[]; blocks: TimeSegment[] }>();

  for (const task of storedTasks) {
    if (
      task.dateId !== dateId
      || task.deletedAt
      || task.isInbox
      || task.segmentId
      || task.status !== 'pending'
      || !isRecurringTask(task)
    ) {
      continue;
    }

    const seriesHints = templateMap.get(getTaskSeriesId(task));
    const taskMinute = task.scheduledTime ? blockMinutes(task.scheduledTime) : NaN;
    const taskDuration = Math.max(1, task.estimatedMinutes ?? SCHEDULE_TASK_FALLBACK_MINUTES);

    const matchedByTemplate = candidateBlocks.filter(block => {
      if (task.segmentTemplateId && block.sourceTemplateId === task.segmentTemplateId) return true;
      if (task.linkedTemplateId && block.sourceTemplateId === task.linkedTemplateId) return true;
      if (seriesHints && block.sourceTemplateId && seriesHints.templateIds.has(block.sourceTemplateId)) return true;
      return false;
    });

    const matchedBlocks = matchedByTemplate.length > 0
      ? matchedByTemplate
      : candidateBlocks.filter(block => {
          if (seriesHints && seriesHints.names.has(block.name.trim().toLocaleLowerCase())) return true;
          if (Number.isFinite(taskMinute)) {
            const slot = blockSlot(block, dateId);
            if (Number.isFinite(slot.start) && Number.isFinite(slot.end)) {
              const overlap = Math.min(slot.end, taskMinute + taskDuration) - Math.max(slot.start, taskMinute);
              if (overlap > 0) return true;
            }
          }
          return false;
        });

    if (!matchedBlocks.length) continue;
    const signature = matchedBlocks.map(block => block.id).join('|');
    const existing = grouped.get(signature);
    if (existing) {
      if (!existing.taskIds.includes(task.id)) existing.taskIds.push(task.id);
    } else {
      grouped.set(signature, { taskIds: [task.id], blocks: matchedBlocks });
    }
  }

  return Array.from(grouped.values());
}
