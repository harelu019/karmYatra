import type { CommitmentImage } from '@/utils/commitmentImages';

export interface Promise {
  id: string;
  userId: string;
  title: string;
  description?: string;
  images?: CommitmentImage[];
  type: 'committed' | 'stretch';
  status: 'active' | 'completed' | 'archived' | 'broken';
  health: 'on-track' | 'medium' | 'at-risk' | 'off-track' | 'completed';
  deadline?: string;
  wallColumn?: number;
  order: number;
  completedAt?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type NewPromise = Omit<Promise, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'order'>;
