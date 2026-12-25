import type { NewSegmentTask, SegmentTask } from '@/types/tasks';

export interface TaskDuplicateOptions {
  preserveParentTaskId?: boolean;
}

/** Copy one occurrence as a fresh independent task, never its history or series. */
export function taskDuplicateInput(task: SegmentTask, options?: TaskDuplicateOptions): NewSegmentTask {
  return {
    title: task.title, dateId: task.dateId, segmentId: task.segmentId, segmentName: task.segmentName,
    ...(task.isInbox ? { isInbox: true } : {}),
    ...(options?.preserveParentTaskId && task.parentTaskId ? { parentTaskId: task.parentTaskId } : {}),
    linkedTemplateId: task.linkedTemplateId, linkedTemplateName: task.linkedTemplateName,
    estimatedMinutes: task.estimatedMinutes, notes: task.notes, categoryId: task.categoryId,
    priority: task.priority, dueDate: task.dueDate, tags: task.tags ? [...task.tags] : undefined,
    goalId: task.goalId, matrixQuadrant: task.matrixQuadrant, scheduledTime: task.scheduledTime,
    reminderEnabled: task.reminderEnabled, reminderMinutesBefore: task.reminderMinutesBefore, alertPolicy: task.alertPolicy,
    subtasks: task.subtasks?.map(item => ({ id: crypto.randomUUID(), title: item.title, completed: false })),
  };
}

/** Copy a parent task and its active linked subtasks in order without history or series metadata. */
export function taskDuplicateWithSubtasksInput(
  parent: SegmentTask,
  linkedChildren: readonly SegmentTask[],
): { parent: NewSegmentTask; subtasks: NewSegmentTask[] } {
  return {
    parent: taskDuplicateInput(parent),
    subtasks: linkedChildren.map((child) => taskDuplicateInput(child)),
  };
}
