import { z } from 'zod';

// Only reusable recurrence rules belong in defaults, never series identities or
// occurrence counters from a previously created task.
const recurrence = z.object({
  type: z.enum(['daily', 'weekdays', 'specific_days', 'interval']),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
  intervalDays: z.number().int().positive().optional(),
  endsOnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  endsAfterOccurrences: z.number().int().positive().nullable().optional(),
});
const fields = z.object({
  dateId: z.union([z.literal('inbox'), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  scheduledTime: z.string().regex(/^(?:([01]\d|2[0-3]):[0-5]\d)?$/).optional(),
  estimatedMinutes: z.number().finite().nonnegative().optional(),
  categoryId: z.string().optional(), segmentId: z.string().optional(), segmentName: z.string().optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable().optional(),
  recurrence: recurrence.nullable().optional(), notes: z.string().optional(),
});
export type CaptureFields = z.infer<typeof fields>;
const draftSchema = z.object({ rawText: z.string(), fields, showDetails: z.boolean(), savedAt: z.number() });
export type CaptureDraft = z.infer<typeof draftSchema>;
export function captureDraftSignature(rawText: string, value: CaptureFields): string {
  return JSON.stringify({ rawText, fields: fields.parse(value) });
}
export const captureDraftKey = (uid: string, scope: string) => `karmyatra:task-capture:draft:${uid}:${scope}`;
export const captureDefaultsKey = (uid: string) => `karmyatra:task-capture:defaults:${uid}`;
export function readCaptureDraft(key: string): CaptureDraft | null {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(localStorage.getItem(key) || 'null'));
    if (!parsed.success || Date.now() - parsed.data.savedAt > 7 * 86400000) return null;
    return parsed.data;
  } catch { return null; }
}
export function readCaptureDefaults(uid: string): CaptureFields {
  try { return fields.parse(JSON.parse(localStorage.getItem(captureDefaultsKey(uid)) || '{}')); }
  catch { return {}; }
}
export function reusableCaptureFields(value: unknown): CaptureFields {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const result = fields.safeParse({ ...input, dateId: typeof input.dateId === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.dateId) ? input.dateId : undefined });
  if (!result.success) return {};
  const { notes: _notes, ...defaults } = result.data;
  return defaults;
}
