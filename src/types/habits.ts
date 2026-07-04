import type { Timestamp } from 'firebase/firestore';

export interface TimeSegment {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  habits: string[];
  createdAt: Timestamp | string;
}

export interface DailyHabits {
  date: string;
  segments: TimeSegment[];
  wishlistHabits?: string[];
  updatedAt?: Timestamp | string;
}

export type NewTimeSegment = Omit<TimeSegment, 'id' | 'createdAt'>;
