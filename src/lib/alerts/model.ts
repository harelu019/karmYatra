import type { AlertCategory } from './policy';

export type AlertStatus = 'armed' | 'active' | 'acknowledged' | 'snoozed' | 'cancelled' | 'expired' | 'quiet-hours' | 'paused';
export type ChannelResult = 'not-requested' | 'queued' | 'accepted' | 'running' | 'blocked' | 'failed' | 'unknown';
export interface TimerAlertContext {
  focusCycles?: number;
  breakCycles?: number;
  taskTitle?: string;
  breakDeadline?: number;
  breakDurationSeconds?: number;
}

export interface AlertInput {
  id: string;
  category: AlertCategory;
  title: string;
  body: string;
  route: string;
  taskId?: string;
  timerContext?: TimerAlertContext;
  remoteTimer?: boolean;
  fireAt: number;
  expiresAt: number;
  soundMode: 'silent' | 'chime' | 'alarm';
  soundVolume: number;
  chimePreset: string;
  rampSeconds: number;
  systemNotification: boolean;
  attention: boolean;
  fullscreen: boolean;
  privateBanner: boolean;
  quietHours?: { start: string; end: string };
  paused?: boolean;
}
export interface AlertRow extends AlertInput {
  status: AlertStatus;
  updatedAt: number;
  audio: ChannelResult;
  banner: ChannelResult;
  parentId?: string;
}
export interface AlertExecutor {
  reconcile(alarms: AlertInput[]): Promise<void>;
  read(): Promise<AlertRow[]>;
  acknowledge(id: string): Promise<void>;
  snooze(id: string, minutes: number): Promise<void>;
  dispose(): void;
  revoke(): Promise<void>;
}
