export interface Promise {
  id: string;
  userId: string;
  title: string;
  description?: string;
  type: 'committed' | 'stretch';
  status: 'active' | 'completed' | 'archived';
  health: 'on-track' | 'medium' | 'at-risk' | 'off-track' | 'completed';
  deadline?: string;
  order: number;
  completedAt?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type NewPromise = Omit<Promise, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'order'>;
