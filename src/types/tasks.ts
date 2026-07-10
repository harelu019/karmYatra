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
}

export type NewSegmentTask = Pick<SegmentTask, 'segmentId' | 'segmentName' | 'dateId' | 'title'>;
