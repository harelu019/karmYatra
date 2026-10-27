import type { Timestamp } from 'firebase/firestore';

export type TaskStatus = 'pending' | 'finished';

/** A one-time task tied to a specific day's time segment. Not recurring, unlike habits. */
export interface SegmentTask {
  id: string;
  segmentId: string;
  segmentName: string;
  /** "yyyy-MM-dd" id of the day this task's segment belongs to. */
  dateId: string;
  title: string;
  status: TaskStatus;
  createdAt: Timestamp | string;
  updatedAt?: Timestamp | string;
  completedAt?: Timestamp | string | null;
  /**
   * Set when this task was created for a future date and linked to a saved segment
   * template, so it can auto-attach to that day's matching segment once it arrives.
   * Cleared (left undefined) once resolved — either attached or given up as unlinked.
   */
  linkedTemplateId?: string;
  linkedTemplateName?: string;
  /** True once a future task's segment link has been resolved (attached or left general) for its day. */
  resolved?: boolean;
  /** NEW: how many minutes this task is expected to take. Optional — undefined means
   *  no estimate was given, and this task contributes 0 to any capacity calculation
   *  and shows no duration badge anywhere. */
  estimatedMinutes?: number;
  /** Optional task notes (supporting task-level notes in addition to session notes). */
  notes?: string;
}

export type NewSegmentTask = Pick<SegmentTask, 'segmentId' | 'segmentName' | 'dateId' | 'title'> &
  Partial<Pick<SegmentTask, 'linkedTemplateId' | 'linkedTemplateName' | 'estimatedMinutes' | 'notes'>>;
