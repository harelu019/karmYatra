import { sanitizeAlertPolicies } from '@/lib/alerts/policy';
import { safeJsonParse } from '@/lib/safeJson';
import type { ActiveChill, ChillAlertOptions, ChillOptions, ChillSession } from '../types/chill';

export const MAX_CHILL_SECONDS = 24 * 60 * 60;

export function chillDeadline(session: ActiveChill): number | null {
  return session.mode === 'countdown' && session.durationSeconds
    ? session.startedAt + session.durationSeconds * 1000 : null;
}

export function chillAlertTime(session: ActiveChill): number | null {
  const contextualAlert = session.alertPolicy && Object.keys(session.alertPolicy).length > 0 && session.alertPolicy.enabled !== false;
  if (!session.chime && !session.notification && !contextualAlert) return null;
  return chillDeadline(session) ?? session.reminderAt ??
    (session.reminderSeconds ? session.startedAt + session.reminderSeconds * 1000 : null);
}

export function chillAlertId(uid: string, session: ActiveChill | null): string | null {
  if (!session || chillAlertTime(session) === null) return null;
  return `${uid}:chill:${session.id}${session.mode === 'count-up' && session.reminderAt ? `:${session.reminderAt}` : ''}`;
}

export function readChillPreferences(raw: string | null): ChillOptions {
  const defaults: ChillOptions = { mode: 'count-up', durationSeconds: 600, chime: true, notification: false };
  const saved = safeJsonParse<Record<string, unknown> | null>(raw, { fallback: null, scope: 'chill.readPreferences' });
  if (!saved || typeof saved !== 'object') return defaults;
  return {
    mode: saved.mode === 'countdown' ? 'countdown' : 'count-up',
    durationSeconds: validChillDuration(saved.durationSeconds as number) ? (saved.durationSeconds as number) : defaults.durationSeconds,
    ...(validChillDuration(saved.reminderSeconds as number) ? { reminderSeconds: saved.reminderSeconds as number } : {}),
    chime: typeof saved.chime === 'boolean' ? saved.chime : defaults.chime,
    notification: saved.notification === true,
    ...(sanitizeAlertPolicies({ breakCountdown: saved.alertPolicy as any }).breakCountdown ? { alertPolicy: sanitizeAlertPolicies({ breakCountdown: saved.alertPolicy as any }).breakCountdown } : {}),
  };
}

export function configureChillAlert(session: ActiveChill, options: Partial<ChillAlertOptions>, now: number): ActiveChill {
  const next = { ...session, ...options };
  if (session.mode !== 'count-up' || !('reminderSeconds' in options)) return next;
  if (validChillDuration(options.reminderSeconds)) {
    return { ...next, reminderAt: now + options.reminderSeconds * 1000 };
  }
  const { reminderAt, reminderSeconds, ...cleared } = next;
  return cleared;
}

export function chillOvertimeSeconds(deadline: number, now: number): number {
  return Math.max(0, Math.floor((now - deadline) / 1000));
}

export function chillClockDisplay(session: ActiveChill, now: number) {
  const deadline = chillDeadline(session);
  if (deadline === null) return {
    label: 'Break time elapsed',
    text: formatChillClock(chillOvertimeSeconds(session.startedAt, now)),
  };
  return now < deadline
    ? { label: 'Break time remaining', text: formatChillClock(Math.ceil((deadline - now) / 1000)) }
    : { label: 'Break overtime', text: formatChillOvertime(deadline, now, session.durationSeconds) };
}

export function formatBreakOvertime(plannedSeconds: number, overtimeSeconds: number): string {
  return `${formatChillClock(plannedSeconds)} + ${formatChillClock(overtimeSeconds)}`;
}

export function formatChillOvertime(deadline: number, now: number, plannedSeconds?: number): string {
  const overtime = chillOvertimeSeconds(deadline, now);
  return plannedSeconds === undefined ? '+' + formatChillClock(overtime) : formatBreakOvertime(plannedSeconds, overtime);
}

export function makeChillRecord(
  id: string, startedAt: number, endedAt: number, source: ChillSession['source'], notes = '', mode?: ChillSession['mode'], rating?: number, ratingNote?: string, plannedDurationSeconds?: number,
): ChillSession | null {
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt) || endedAt - startedAt < 1000) return null;
  const start = new Date(startedAt);
  const end = new Date(endedAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return null;
  return {
    id, startedAt: start.toISOString(), endedAt: end.toISOString(),
    durationSeconds: Math.floor((endedAt - startedAt) / 1000), source, notes,
    ...(typeof plannedDurationSeconds === 'number' && Number.isFinite(plannedDurationSeconds) && plannedDurationSeconds >= 0 ? { plannedDurationSeconds: Math.round(plannedDurationSeconds) } : {}),
    ...(mode ? { mode } : {}),
    ...(typeof rating === 'number' && Number.isFinite(rating) && rating >= 1 && rating <= 5 ? { rating } : {}),
    ...(typeof ratingNote === 'string' && ratingNote.trim() ? { ratingNote: ratingNote.trim() } : {}),
  };
}

export function finishChillRecord(session: ActiveChill, now: number): ChillSession | null {
  return makeChillRecord(
    session.id, session.startedAt, now, 'timer', session.notes, session.mode, session.rating, session.ratingNote,
    session.mode === 'countdown' && validChillDuration(session.durationSeconds) ? session.durationSeconds : undefined,
  );
}

/** Commit the stable-ID history record before removing the authoritative timer. */
export function finishStoredChill(
  storage: Pick<Storage, 'getItem' | 'removeItem'>, key: string, now: number,
  save: (record: ChillSession) => void, expectedId?: string,
): ChillSession | null | undefined {
  const session = readActiveChill(storage.getItem(key));
  if (!session || (expectedId && session.id !== expectedId)) return undefined;
  const record = finishChillRecord(session, now);
  if (record) save(record);
  storage.removeItem(key);
  return record;
}

export function readActiveChill(raw: string | null): ActiveChill | null {
  if (!raw) return null;
  const data = safeJsonParse<ActiveChill | null>(raw, { fallback: null, scope: 'chill.readActiveChill' });
  if (!data || typeof data.id !== 'string' || typeof data.startedAt !== 'number' || !Number.isFinite(new Date(data.startedAt).getTime()) || data.startedAt <= 0 ||
      (data.mode !== 'count-up' && data.mode !== 'countdown') ||
      (data.mode === 'countdown' && !validChillDuration(data.durationSeconds))) return null;
  const { reminderSeconds, reminderAt, alertPolicy, ...saved } = data;
  return {
    ...saved, ...(sanitizeAlertPolicies({ breakCountdown: alertPolicy }).breakCountdown ? { alertPolicy: sanitizeAlertPolicies({ breakCountdown: alertPolicy }).breakCountdown } : {}), notes: typeof data.notes === 'string' ? data.notes : '',
    chime: data.chime === true, notification: data.notification === true,
    ...(validChillDuration(reminderSeconds) ? { reminderSeconds } : {}),
    ...(typeof reminderAt === 'number' && Number.isFinite(reminderAt) && reminderAt >= data.startedAt ? { reminderAt } : {}),
    ...(typeof data.rating === 'number' && data.rating >= 1 && data.rating <= 5 ? { rating: data.rating } : {}),
    ...(typeof data.ratingNote === 'string' ? { ratingNote: data.ratingNote } : {}),
  };
}

export function validChillDuration(seconds: number | undefined): seconds is number {
  return typeof seconds === 'number' && Number.isInteger(seconds) && seconds > 0 && seconds <= MAX_CHILL_SECONDS;
}

export function chillSecondsWithin(session: ChillSession, start: number, end: number): number {
  const overlap = Math.min(end, Date.parse(session.endedAt)) - Math.max(start, Date.parse(session.startedAt));
  return Number.isFinite(overlap) ? Math.max(0, overlap / 1000) : 0;
}

export function totalChillSeconds(sessions: ChillSession[], start: number, end: number): number {
  const ranges = sessions.map(session => [Math.max(start, Date.parse(session.startedAt)), Math.min(end, Date.parse(session.endedAt))])
    .filter(([from, to]) => Number.isFinite(from) && Number.isFinite(to) && to > from)
    .sort(([a], [b]) => a - b);
  let total = 0;
  let accountedThrough = start;
  for (const [from, to] of ranges) {
    total += Math.max(0, to - Math.max(from, accountedThrough));
    accountedThrough = Math.max(accountedThrough, to);
  }
  return Math.floor(total / 1000);
}

export function formatChillClock(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${pad(minutes)}:${pad(seconds % 60)}`;
}
