import type { NewSegmentTask, SegmentTask } from '@/types/tasks';

export interface TaskDuplicateOptions {
  preserveParentTaskId?: boolean;
}

/** Copy one occurrence as a fresh independent task, never its history or series. */
export function taskDuplicateInput(task: SegmentTask, options?: TaskDuplicateOptions): NewSegmentTask {
  const isSubtask = Boolean(options?.preserveParentTaskId && task.parentTaskId);
  return {
    title: task.title, dateId: task.dateId, segmentId: task.segmentId, segmentName: task.segmentName,
    ...(task.isInbox ? { isInbox: true } : {}),
    ...(isSubtask ? { parentTaskId: task.parentTaskId } : {}),
    linkedTemplateId: task.linkedTemplateId, linkedTemplateName: task.linkedTemplateName,
    estimatedMinutes: task.estimatedMinutes,
    ...(!isSubtask && task.estimateMode ? { estimateMode: task.estimateMode } : {}),
    notes: task.notes,
    ...(!isSubtask ? { categoryId: task.categoryId, priority: task.priority } : {}),
    dueDate: task.dueDate, tags: task.tags ? [...task.tags] : undefined,
    goalId: task.goalId, matrixQuadrant: task.matrixQuadrant, scheduledTime: task.scheduledTime,
    reminderEnabled: task.reminderEnabled, reminderMinutesBefore: task.reminderMinutesBefore, alertPolicy: task.alertPolicy,
  };
}

/** Copy a parent task and its active linked subtasks in order without history or series metadata. */
export function taskDuplicateWithSubtasksInput(
  parent: SegmentTask,
  linkedChildren: readonly SegmentTask[],
): { parent: NewSegmentTask; subtasks: NewSegmentTask[] } {
  // Include any unmigrated legacy inline checklist items as linked 1-level child tasks.
  const legacyChecklistChildren: NewSegmentTask[] = (parent.subtasks ?? [])
    .map((item) => item.title.trim())
    .filter(Boolean)
    .map((title) => ({
      title,
      dateId: parent.dateId,
      ...(parent.isInbox ? { isInbox: true } : {}),
      segmentId: parent.segmentId,
      segmentName: parent.segmentName,
    }));
  return {
    parent: taskDuplicateInput(parent),
    subtasks: [
      ...linkedChildren.map((child) => taskDuplicateInput(child, { preserveParentTaskId: false })),
      ...legacyChecklistChildren,
    ],
  };
}
