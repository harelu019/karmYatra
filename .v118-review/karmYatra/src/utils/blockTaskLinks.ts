import type { SegmentTask } from '../types/tasks';
import type { TaskPatch } from './taskCommandRules';

export interface BlockTaskLinkChange {
  taskId: string;
  previousBlockId: string;
  linked: boolean;
}

export function blockTaskLinkPatch(
  task: SegmentTask,
  change: BlockTaskLinkChange,
  dateId: string,
  block: { id: string; name: string; sourceTemplateId?: string },
): TaskPatch {
  if (task.dateId !== dateId || task.isInbox || task.deletedAt || task.status === 'dropped') {
    throw new Error('A selected task is no longer on this day. Reopen the block to refresh its tasks.');
  }
  const currentBlockId = task.segmentId ?? '';
  const nextBlockId = change.linked ? block.id : '';
  if (currentBlockId !== change.previousBlockId && currentBlockId !== nextBlockId) {
    throw new Error('A selected task was linked to another block. Reopen this block to refresh its tasks.');
  }
  if (!change.linked && currentBlockId !== block.id) return {};
  return {
    segmentId: nextBlockId,
    segmentName: change.linked ? block.name : '',
    ...(task.segmentTemplateId || (change.linked && block.sourceTemplateId)
      ? { segmentTemplateId: change.linked ? block.sourceTemplateId : undefined } : {}),
    ...(change.linked && currentBlockId !== block.id
      ? { linkedTemplateId: undefined, linkedTemplateName: undefined, resolved: undefined }
      : {}),
  };
}
