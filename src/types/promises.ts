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
  /** Allowance captured at creation. Legacy promises default to two. */
  healLimit?: number;
  /** Lifetime healing use. Never reset by editing, completing, or archiving. */
  healCount?: number;
  breakCount?: number;
  healedAt?: string[];
  archivedStatus?: 'active' | 'completed' | 'broken';
  completedAt?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type NewPromise = Omit<Promise, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'order' | 'healCount' | 'healLimit' | 'breakCount' | 'healedAt' | 'archivedStatus'>;
