import { journalForEntry, readJournalDraft, type JournalMethod } from '@/utils/journalMethods';
import type { TaskTriageAction } from './dayClosureIntent';

export type ReflectionField = 'good' | 'wrong' | 'improve' | 'rating' | 'journal';
export type ReviewReflection = { good: string; wrong: string; improve: string; rating: number; journal?: string };
export type ReviewDraft = ReviewReflection & {
  triage: Record<string, TaskTriageAction>;
  // Explicit edits survive source updates, including deliberate clearing of a field.
  dirty?: Partial<Record<ReflectionField, boolean>>;
  base?: ReviewReflection;
};

export function reviewJournalSource(
  autosave: string,
  saved?: Partial<ReviewReflection>,
  queued?: Record<string, unknown>,
): ReviewReflection {
  const draft = queued ? undefined : readJournalDraft(autosave);
  const chosen = queued ? { ...saved, ...queued } : draft ?? saved;
  return {
    good: typeof chosen?.good === 'string' ? chosen.good : '',
    wrong: typeof chosen?.wrong === 'string' ? chosen.wrong : '',
    improve: typeof chosen?.improve === 'string' ? chosen.improve : '',
    rating: typeof chosen?.rating === 'number' ? chosen.rating : 0,
    journal: typeof chosen?.journal === 'string' ? chosen.journal : undefined,
  };
}

export function journalForReview(values: ReviewReflection, method: JournalMethod) {
  return journalForEntry(values.journal || values.good || values.wrong || values.improve ? values : undefined, method);
}

export const reflectionFields: ReflectionField[] = ['good', 'wrong', 'improve', 'rating', 'journal'];

export function restoreReviewDraft(draft: ReviewDraft | null, source: ReviewReflection) {
  const dirty: Partial<Record<ReflectionField, boolean>> = draft?.dirty ? { ...draft.dirty } : {};
  if (draft && !draft.dirty) {
    // Old versions saved a draft merely by opening the dialog. Empty/default values
    // are therefore not evidence of editing; preserve any meaningful legacy text.
    for (const field of ['good', 'wrong', 'improve'] as const) dirty[field] = Boolean(draft[field]);
    dirty.rating = typeof draft.rating === 'number' && draft.rating !== 4;
  }
  const values = { ...source };
  if (draft) for (const field of reflectionFields) {
    if (dirty[field] && (field === 'journal' ? typeof draft[field] === 'string' : typeof draft[field] === typeof source[field])) {
      // The key determines both types, but TypeScript cannot infer that relationship.
      Object.assign(values, { [field]: draft[field] });
    }
  }
  return { values, dirty, base: draft?.base ?? (draft && !draft.dirty ? { ...values } : { ...source }) };
}

export function reviewConflicts(values: ReviewReflection, dirty: Partial<Record<ReflectionField, boolean>>, base: ReviewReflection, source: ReviewReflection): ReflectionField[] {
  return reflectionFields.filter(field => dirty[field] && source[field] !== base[field] && source[field] !== values[field]);
}

export function resolveReviewConflicts(
  fields: ReflectionField[], choice: 'saved' | 'review',
  dirty: Partial<Record<ReflectionField, boolean>>, base: ReviewReflection, source: ReviewReflection,
) {
  const nextDirty = { ...dirty };
  const nextBase = { ...base };
  for (const field of fields) {
    if (choice === 'saved') nextDirty[field] = false;
    Object.assign(nextBase, { [field]: source[field] });
  }
  return { dirty: nextDirty, base: nextBase };
}
