import type { AlertPolicyOverride } from '@/lib/alerts/policy';
export type ChillMode = 'count-up' | 'countdown';

export interface ChillAlertOptions {
  alertPolicy?: AlertPolicyOverride;
  reminderSeconds?: number;
  chime: boolean;
  notification: boolean;
}

export interface ChillOptions extends ChillAlertOptions {
  mode: ChillMode;
  durationSeconds?: number;
}

export interface ActiveChill extends ChillOptions {
  reminderAt?: number;
  id: string;
  startedAt: number;
  notes: string;
  rating?: number;
  ratingNote?: string;
}

export interface ChillSession {
  id: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  plannedDurationSeconds?: number;
  source: 'timer' | 'untracked';
  mode?: ChillMode;
  notes: string;
  rating?: number;
  ratingNote?: string;
}
