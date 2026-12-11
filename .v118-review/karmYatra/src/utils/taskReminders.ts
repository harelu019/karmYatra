import type { SegmentTask } from '@/types/tasks';
import type { LuminaSettings } from '@/types/settings';

export const taskReminderEnabled = (task: Pick<SegmentTask, 'reminderEnabled'>) => task.reminderEnabled !== false;

/** Local calendar time, rather than interpreting the task's date as UTC. */
export function localNotificationTimestamp(dateId: string, time: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateId) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const [year, month, day] = dateId.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date.getTime();
}

export type TaskReminderSnooze = { id: string; status: string; snoozedUntil?: number };

export function planTaskReminders(tasks: SegmentTask[], settings: Pick<LuminaSettings, 'taskRemindersEnabled' | 'taskReminderMinutesBefore'>, now: number, snoozes: TaskReminderSnooze[] = []) {
  if (!settings.taskRemindersEnabled) return [];
  const saved = new Map(snoozes.map(entry => [entry.id, entry]));
  return tasks.flatMap(task => {
    if (task.status !== 'pending' || task.deletedAt || task.isInbox || !taskReminderEnabled(task) || !task.scheduledTime || !task.dateId) return [];
    const eventAt = localNotificationTimestamp(task.dateId, task.scheduledTime);
    if (eventAt === null) return [];
    const leadTime = task.reminderMinutesBefore ?? settings.taskReminderMinutesBefore;
    const id = `task:${task.id}:${eventAt}:${leadTime}`;
    const entry = saved.get(id);
    const snoozedUntil = entry && entry.status !== 'delivered' && entry.status !== 'cancelled'
      && Number.isFinite(entry.snoozedUntil) && now - entry.snoozedUntil! < 60_000 ? entry.snoozedUntil : undefined;
    // Recover a delayed alarm at the start boundary. An explicit snooze may
    // legitimately land after the task starts, and must retain its own deadline.
    if (eventAt <= now - 60_000 && snoozedUntil === undefined) return [];
    return [{ id, kind: 'task' as const,
      title: `Coming up: ${task.title}`, body: `Scheduled to start at ${task.scheduledTime}.`,
      ...(snoozedUntil !== undefined ? { snoozedUntil } : {}),
      fireAt: snoozedUntil ?? eventAt - leadTime * 60_000, eventAt, alertPolicy: task.alertPolicy, route: '/tasks' as const, taskId: task.id }];
  });
}

export function quietHoursEnd(now: number, start: string, end: string): number | null {
  if (![start, end].every(value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value))) return null;
  const minutes = (value: string) => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };
  const a = minutes(start), b = minutes(end);
  if (a === b) return null;
  const date = new Date(now), current = date.getHours() * 60 + date.getMinutes();
  if (!(a < b ? current >= a && current < b : current >= a || current < b)) return null;
  date.setHours(Math.floor(b / 60), b % 60, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  return date.getTime();
}

export type AppNotificationPermission = 'granted' | 'default' | 'denied' | 'unsupported';
export function taskAlertNotice(settings: Pick<LuminaSettings, 'taskRemindersEnabled' | 'notificationsPaused' | 'notificationsEnabled' | 'quietHoursEnabled' | 'quietHoursStart' | 'quietHoursEnd'>, permission: AppNotificationPermission | null, now: number): { message: string; action: 'settings' | 'permission' | null } | null {
  if (!settings.taskRemindersEnabled) return { message: 'Scheduled task reminders are off.', action: 'settings' };
  if (settings.notificationsPaused) return { message: 'Task reminders are paused.', action: 'settings' };
  if (settings.quietHoursEnabled && quietHoursEnd(now, settings.quietHoursStart, settings.quietHoursEnd)) return { message: 'Quiet hours are active; task reminders may be held or skipped.', action: 'settings' };
  if (!settings.notificationsEnabled) return { message: 'Background notifications are off. In-app task reminders remain enabled.', action: 'settings' };
  if (permission === 'default') return { message: 'Allow notifications to receive task reminders in the background.', action: 'permission' };
  if (permission === 'denied') return { message: 'Background alerts are blocked. Allow notifications in your browser or system settings. In-app reminders remain enabled.', action: null };
  if (permission === 'unsupported') return { message: 'Background notifications are unavailable here. In-app reminders remain enabled.', action: null };
  return null;
}
