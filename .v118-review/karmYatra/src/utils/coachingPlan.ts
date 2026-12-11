import { addDays, differenceInCalendarDays, format } from 'date-fns';
import type { CoachingPlan } from '@/types/reports';
import { getLocalTodayId, parseLocalDateId } from '@/utils/localDate';

export type CoachingPlanExtraction =
  | { kind: 'none' }
  | { kind: 'invalid'; message: string }
  | { kind: 'valid'; plan: CoachingPlan };

export type CoachingPlanValidation = Exclude<CoachingPlanExtraction, { kind: 'none' }>;

const PLAN_BLOCK = /```karmyatra-plan-v1[ \t]*\r?\n([\s\S]*?)\r?\n```/g;
const MAX_BLOCK_BYTES = 16_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  return actual.length === expected.length && actual.every((key, index) => key === [...expected].sort()[index]);
}

function cleanText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string') throw new Error(`${label} must be text.`);
  const text = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!text) throw new Error(`${label} cannot be empty.`);
  if (text.length > maxLength) throw new Error(`${label} is too long.`);
  return text;
}

function cleanStringList(value: unknown, label: string, min: number, max: number, itemLimit: number): string[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new Error(`${label} must contain ${min === max ? min : `${min}–${max}`} items.`);
  }
  const items = value.map((item, index) => cleanText(item, `${label} item ${index + 1}`, itemLimit));
  if (new Set(items.map(item => item.toLocaleLowerCase())).size !== items.length) {
    throw new Error(`${label} cannot contain duplicates.`);
  }
  return items;
}

function isDateId(value: unknown): value is string {
  return typeof value === 'string' && parseLocalDateId(value) !== null;
}

function validatePlan(value: unknown, todayId: string, allowHistorical: boolean): CoachingPlan {
  if (!isRecord(value) || !hasExactKeys(value, [
    'schemaVersion', 'title', 'planDates', 'goal', 'actionSteps', 'successSignals', 'fallback', 'reviewDate', 'evidenceReferences',
  ])) throw new Error('The plan fields do not match the supported format.');
  if (value.schemaVersion !== 1) throw new Error('This plan version is not supported.');
  if (!isRecord(value.planDates) || !hasExactKeys(value.planDates, ['start', 'end'])) {
    throw new Error('Plan dates are missing or invalid.');
  }
  const start = value.planDates.start;
  const end = value.planDates.end;
  const reviewDate = value.reviewDate;
  if (!isDateId(start) || !isDateId(end) || !isDateId(reviewDate)) {
    throw new Error('Plan dates must use valid YYYY-MM-DD dates.');
  }

  const startDate = parseLocalDateId(start)!;
  const endDate = parseLocalDateId(end)!;
  const today = parseLocalDateId(todayId)!;
  if (!allowHistorical && (start < format(addDays(today, -14), 'yyyy-MM-dd') || start > format(addDays(today, 30), 'yyyy-MM-dd'))) {
    throw new Error('The plan start date must be within 14 days before or 30 days after today.');
  }
  const planLength = differenceInCalendarDays(endDate, startDate) + 1;
  if (planLength < 1 || planLength > 90 || (!allowHistorical && end > format(addDays(today, 180), 'yyyy-MM-dd'))) {
    throw new Error('The plan must last 1–90 days and end within the next 180 days.');
  }
  if (reviewDate < start || reviewDate > end) {
    throw new Error('The review date must fall within the plan dates.');
  }

  const evidenceReferences = value.evidenceReferences;
  if (!Array.isArray(evidenceReferences) || evidenceReferences.length > 8) {
    throw new Error('Evidence references must contain at most 8 items.');
  }

  return {
    schemaVersion: 1,
    title: cleanText(value.title, 'Title', 120),
    planDates: { start, end },
    goal: cleanText(value.goal, 'Goal', 500),
    actionSteps: cleanStringList(value.actionSteps, 'Action steps', 1, 3, 200),
    successSignals: cleanStringList(value.successSignals, 'Success signals', 1, 3, 180),
    fallback: cleanText(value.fallback, 'Low-capacity fallback', 300),
    reviewDate,
    evidenceReferences: evidenceReferences.map((item, index) => cleanText(item, `Evidence reference ${index + 1}`, 160)),
  };
}

export function validateCoachingPlan(
  value: unknown,
  todayId = getLocalTodayId(),
  options: { allowHistorical?: boolean } = {},
): CoachingPlanValidation {
  try {
    return { kind: 'valid', plan: validatePlan(value, todayId, options.allowHistorical ?? false) };
  } catch (error) {
    return {
      kind: 'invalid',
      message: error instanceof Error ? error.message : 'The coaching plan is invalid.',
    };
  }
}

export function extractCoachingPlanBlock(
  response: string,
  todayId = getLocalTodayId(),
): CoachingPlanExtraction {
  const matches = [...response.matchAll(PLAN_BLOCK)];
  if (!matches.length) return { kind: 'none' };
  if (matches.length !== 1) return { kind: 'invalid', message: 'Include only one coaching plan block.' };

  const jsonText = matches[0][1].trim();
  if (new TextEncoder().encode(jsonText).length > MAX_BLOCK_BYTES) {
    return { kind: 'invalid', message: 'The structured plan block is too large to import.' };
  }
  try {
    return validateCoachingPlan(JSON.parse(jsonText) as unknown, todayId);
  } catch (error) {
    return {
      kind: 'invalid',
      message: error instanceof Error ? error.message : 'The structured plan block is invalid.',
    };
  }
}
