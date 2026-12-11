import type { NewSegmentTask, SegmentTask } from '@/types/tasks';

/** Copy one occurrence as a fresh independent task, never its history or series. */
export function taskDuplicateInput(task: SegmentTask): NewSegmentTask {
  return {
    title: task.title, dateId: task.dateId, segmentId: task.segmentId, segmentName: task.segmentName,
    linkedTemplateId: task.linkedTemplateId, linkedTemplateName: task.linkedTemplateName,
    estimatedMinutes: task.estimatedMinutes, notes: task.notes, categoryId: task.categoryId,
    priority: task.priority, dueDate: task.dueDate, tags: task.tags ? [...task.tags] : undefined,
    goalId: task.goalId, matrixQuadrant: task.matrixQuadrant, scheduledTime: task.scheduledTime,
    reminderEnabled: task.reminderEnabled, reminderMinutesBefore: task.reminderMinutesBefore, alertPolicy: task.alertPolicy,
    subtasks: task.subtasks?.map(item => ({ id: crypto.randomUUID(), title: item.title, completed: false })),
  };
}
