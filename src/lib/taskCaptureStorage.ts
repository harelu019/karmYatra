// Only reusable recurrence rules belong in defaults, never series identities or
// occurrence counters from a previously created task.
export interface CaptureRecurrence {
  type: 'daily' | 'weekdays' | 'specific_days' | 'interval';
  daysOfWeek?: number[];
  intervalDays?: number;
  endsOnDate?: string | null;
  endsAfterOccurrences?: number | null;
}

export interface CaptureFields {
  dateId?: string;
  scheduledTime?: string;
  estimatedMinutes?: number;
  categoryId?: string;
  segmentId?: string;
  segmentName?: string;
  priority?: 1 | 2 | 3 | null;
  recurrence?: CaptureRecurrence | null;
  notes?: string;
}

export interface CaptureDraft {
  rawText: string;
  fields: CaptureFields;
  showDetails: boolean;
  savedAt: number;
}

const DATE_ID_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^(?:([01]\d|2[0-3]):[0-5]\d)?$/;
const RECURRENCE_TYPES = new Set<CaptureRecurrence['type']>(['daily', 'weekdays', 'specific_days', 'interval']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function parseRecurrence(value: unknown): CaptureRecurrence | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  if (typeof value.type !== 'string' || !RECURRENCE_TYPES.has(value.type as CaptureRecurrence['type'])) {
    return undefined;
  }

  const parsed: CaptureRecurrence = { type: value.type as CaptureRecurrence['type'] };
  if (value.daysOfWeek !== undefined) {
    if (!Array.isArray(value.daysOfWeek) || value.daysOfWeek.some(day => !Number.isInteger(day) || (day as number) < 0 || (day as number) > 6)) {
      return undefined;
    }
    parsed.daysOfWeek = value.daysOfWeek as number[];
  }
  if (value.intervalDays !== undefined) {
    if (!isPositiveInt(value.intervalDays)) return undefined;
    parsed.intervalDays = value.intervalDays;
  }
  if (value.endsOnDate !== undefined) {
    if (value.endsOnDate !== null && (typeof value.endsOnDate !== 'string' || !DATE_ID_RE.test(value.endsOnDate))) {
      return undefined;
    }
    parsed.endsOnDate = value.endsOnDate;
  }
  if (value.endsAfterOccurrences !== undefined) {
    if (value.endsAfterOccurrences !== null && !isPositiveInt(value.endsAfterOccurrences)) {
      return undefined;
    }
    parsed.endsAfterOccurrences = value.endsAfterOccurrences;
  }
  return parsed;
}

function parseCaptureFields(value: unknown): CaptureFields | null {
  if (!isRecord(value)) return null;
  const parsed: CaptureFields = {};

  if (value.dateId !== undefined) {
    if (typeof value.dateId !== 'string' || (value.dateId !== 'inbox' && !DATE_ID_RE.test(value.dateId))) return null;
    parsed.dateId = value.dateId;
  }
  if (value.scheduledTime !== undefined) {
    if (typeof value.scheduledTime !== 'string' || !TIME_RE.test(value.scheduledTime)) return null;
    parsed.scheduledTime = value.scheduledTime;
  }
  if (value.estimatedMinutes !== undefined) {
    if (typeof value.estimatedMinutes !== 'number' || !Number.isFinite(value.estimatedMinutes) || value.estimatedMinutes < 0) return null;
    parsed.estimatedMinutes = value.estimatedMinutes;
  }
  if (value.categoryId !== undefined) {
    if (typeof value.categoryId !== 'string') return null;
    parsed.categoryId = value.categoryId;
  }
  if (value.segmentId !== undefined) {
    if (typeof value.segmentId !== 'string') return null;
    parsed.segmentId = value.segmentId;
  }
  if (value.segmentName !== undefined) {
    if (typeof value.segmentName !== 'string') return null;
    parsed.segmentName = value.segmentName;
  }
  if (value.priority !== undefined) {
    if (value.priority !== null && value.priority !== 1 && value.priority !== 2 && value.priority !== 3) return null;
    parsed.priority = value.priority;
  }
  if (value.recurrence !== undefined) {
    const recurrence = parseRecurrence(value.recurrence);
    if (recurrence === undefined) return null;
    parsed.recurrence = recurrence;
  }
  if (value.notes !== undefined) {
    if (typeof value.notes !== 'string') return null;
    parsed.notes = value.notes;
  }
  return parsed;
}

function parseCaptureDraft(value: unknown): CaptureDraft | null {
  if (!isRecord(value)) return null;
  if (typeof value.rawText !== 'string' || typeof value.showDetails !== 'boolean') return null;
  if (typeof value.savedAt !== 'number' || !Number.isFinite(value.savedAt)) return null;
  const fields = parseCaptureFields(value.fields);
  if (!fields) return null;
  return { rawText: value.rawText, fields, showDetails: value.showDetails, savedAt: value.savedAt };
}

export function captureDraftSignature(rawText: string, value: CaptureFields): string {
  const fields = parseCaptureFields(value);
  if (!fields) throw new Error('Invalid task capture fields');
  return JSON.stringify({ rawText, fields });
}

export const captureDraftKey = (uid: string, scope: string) => `karmyatra:task-capture:draft:${uid}:${scope}`;
export const captureDefaultsKey = (uid: string) => `karmyatra:task-capture:defaults:${uid}`;

export function readCaptureDraft(key: string): CaptureDraft | null {
  try {
    const parsed = parseCaptureDraft(JSON.parse(localStorage.getItem(key) || 'null'));
    if (!parsed || Date.now() - parsed.savedAt > 7 * 86400000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readCaptureDefaults(uid: string): CaptureFields {
  try {
    const parsed = parseCaptureFields(JSON.parse(localStorage.getItem(captureDefaultsKey(uid)) || '{}'));
    if (!parsed) return {};
    // Scrub any previously persisted recurrence default so new tasks never silently start as repeating.
    const { recurrence: _recurrence, ...defaults } = parsed;
    return defaults;
  } catch {
    return {};
  }
}

export function reusableCaptureFields(value: unknown): CaptureFields {
  const input = isRecord(value) ? value : {};
  const result = parseCaptureFields({
    ...input,
    dateId: typeof input.dateId === 'string' && DATE_ID_RE.test(input.dateId) ? input.dateId : undefined,
  });
  if (!result) return {};
  // Notes and recurrence belong only to the current task and must never bleed into future task defaults.
  const { notes: _notes, recurrence: _recurrence, ...defaults } = result;
  return defaults;
}
