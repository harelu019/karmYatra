import type { TimeSegment } from '../types/habits';
import type { SegmentTask } from '../types/tasks';
import { getTaskSeriesId } from './taskRecurrence';

const blockName = (value?: string) => value?.trim().toLowerCase() || '';

export function recurringBlockSuggestions(tasks: readonly SegmentTask[], blocks: readonly TimeSegment[], date: string) {
  const available = blocks.filter(block => !block.isLogged);
  const bySeries = new Map<string, SegmentTask>();
  for (const task of tasks) {
    if (task.deletedAt || task.status === 'dropped' || task.isInbox || !task.segmentId || !task.segmentName || task.dateId >= date) continue;
    const series = getTaskSeriesId(task);
    if ((bySeries.get(series)?.dateId ?? '') < task.dateId) bySeries.set(series, task);
  }
  const groups = new Map<string, { taskIds: string[]; blocks: TimeSegment[] }>();
  const seen = new Set<string>();
  for (const task of tasks) {
    if (seen.has(task.id) || task.dateId !== date || task.deletedAt || task.isInbox || task.segmentId || task.status !== 'pending'
      || !(task.recurrence || task.recurrenceSeriesId || task.recurrenceRules?.length)) continue;
    seen.add(task.id);
    const previous = bySeries.get(getTaskSeriesId(task));
    const identity = previous?.segmentTemplateId || task.linkedTemplateId;
    const name = blockName(previous?.segmentName || task.linkedTemplateName);
    const matches = identity ? available.filter(block => block.sourceTemplateId === identity) : [];
    const choices = matches.length ? matches : name ? available.filter(block => blockName(block.name) === name && (!identity || !block.sourceTemplateId)) : [];
    if (!choices.length) continue;
    const key = JSON.stringify(choices.map(block => block.id));
    const group = groups.get(key);
    if (group) group.taskIds.push(task.id);
    else groups.set(key, { taskIds: [task.id], blocks: choices });
  }
  return [...groups.values()];
}
