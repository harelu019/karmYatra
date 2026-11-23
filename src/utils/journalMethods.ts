import type { ReflectionEntry } from '@/hooks/useReflections';

export interface JournalPrompt { heading: string; color: string }
export interface JournalMethod { name: string; stars: 0 | 3 | 5; prompts: JournalPrompt[] }
export interface JournalContent { method: JournalMethod; answers: string[] }

export const journalPresets: JournalMethod[] = [
  {
    name: 'Three Good Things', stars: 5,
    prompts: ['First', 'Second', 'Third'].map((order, index) => ({
      heading: `${order} good thing and why it happened`,
      color: ['#eab308', '#14b8a6', '#8b5cf6'][index],
    })),
  },
  {
    name: 'If–Then Plan', stars: 0,
    prompts: [
      { heading: 'What specific goal do I want to work on tomorrow?', color: '#14b8a6' },
      { heading: 'What situation or obstacle is likely to get in the way?', color: '#f97316' },
      { heading: 'If that happens, what action will I take?', color: '#8b5cf6' },
    ],
  },
  {
    name: 'Daily Review', stars: 5,
    prompts: [
      { heading: 'What went well today?', color: '#eab308' },
      { heading: 'What felt difficult?', color: '#f43f5e' },
      { heading: 'What would you like to improve?', color: '#10b981' },
    ],
  },
];
export const legacyJournalMethod = journalPresets[2];
export const defaultJournalMethod = legacyJournalMethod;
export const journalPresetSources = [
  'https://pubmed.ncbi.nlm.nih.gov/16045394/',
  'https://doi.org/10.1016/S0065-2601(06)38300-2',
];

export function normalizeJournalMethod(value: unknown): JournalMethod {
  const candidate = value as Partial<JournalMethod> | null | undefined;
  if (!candidate || typeof candidate.name !== 'string' || !candidate.name.trim() ||
      !Array.isArray(candidate.prompts) || !candidate.prompts.length || candidate.prompts.length > 30 ||
      ![0, 3, 5].includes(candidate.stars ?? -1)) return defaultJournalMethod;
  if (candidate.prompts.some(prompt => typeof prompt?.heading !== 'string' || !prompt.heading.trim())) return defaultJournalMethod;
  return {
    name: candidate.name.trim().slice(0, 80),
    stars: candidate.stars!,
    prompts: candidate.prompts.map(prompt => ({
      heading: prompt.heading.trim().slice(0, 180),
      color: /^#[a-f\d]{6}$/i.test(prompt.color) ? prompt.color : '#64748b',
    })),
  };
}

export function parseJournal(value?: string): JournalContent | undefined {
  if (!value) return;
  try {
    const data = JSON.parse(value) as JournalContent;
    if (!data?.method || !Array.isArray(data.answers)) return;
    const method = normalizeJournalMethod(data.method);
    return { method, answers: method.prompts.map((_, i) => typeof data.answers[i] === 'string' ? data.answers[i] : '') };
  } catch { return; }
}

/** Older autosaves stored plain text before drafts began storing structured entries. */
export function readJournalDraft(value: string): Partial<ReflectionEntry> | undefined {
  if (!value) return;
  try {
    const decoded: unknown = JSON.parse(value);
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) return decoded as Partial<ReflectionEntry>;
  } catch { /* Preserve legacy plain text. */ }
  return { good: value };
}

export function journalForEntry(entry?: Partial<ReflectionEntry> | null, method = defaultJournalMethod): JournalContent {
  return parseJournal(entry?.journal) ?? (entry
    ? { method: legacyJournalMethod, answers: [entry.good ?? '', entry.wrong ?? '', entry.improve ?? ''] }
    : { method, answers: method.prompts.map(() => '') });
}

export function journalFields(entry: Partial<ReflectionEntry>) {
  const { method, answers } = journalForEntry(entry);
  return method.prompts.map((prompt, index) => ({ ...prompt, text: answers[index] ?? '' }));
}

export function journalRatingScale(entry?: Partial<ReflectionEntry> | null) {
  return parseJournal(entry?.journal)?.method.stars ?? 5;
}

export function journalRatingOutOfFive(entry?: Partial<ReflectionEntry> | null) {
  const scale = journalRatingScale(entry);
  return entry?.rating && scale ? entry.rating * 5 / scale : null;
}

export function journalPatch(content: JournalContent, rating: number) {
  const answers = content.answers.map(answer => answer.trim());
  const legacy = content.method.name === legacyJournalMethod.name &&
    content.method.prompts.every((prompt, i) => prompt.heading === legacyJournalMethod.prompts[i]?.heading);
  const actionPlan = content.method.name === journalPresets[1].name &&
    content.method.prompts.every((prompt, i) => prompt.heading === journalPresets[1].prompts[i]?.heading);
  return {
    journal: JSON.stringify({ method: content.method, answers }),
    good: legacy ? answers[0] ?? '' : '',
    wrong: legacy ? answers[1] ?? '' : '',
    improve: legacy || actionPlan ? answers[2] ?? '' : '',
    rating: Math.min(content.method.stars, Math.max(0, rating)),
  };
}


/** Saved templates are independent from the snapshots attached to journal entries. */
export interface SavedJournalMethod { id: string; method: JournalMethod }
export function normalizeSavedJournalMethods(value: unknown): SavedJournalMethod[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(item => {
    if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id)) return [];
    const method = normalizeJournalMethod(item.method);
    if (method === defaultJournalMethod) return [];
    seen.add(item.id);
    return [{ id: item.id, method }];
  });
}

export function moveJournalPrompt(method: JournalMethod, from: number, to: number): JournalMethod {
  if (from === to || from < 0 || to < 0 || from >= method.prompts.length || to >= method.prompts.length) return method;
  const prompts = [...method.prompts];
  prompts.splice(to, 0, prompts.splice(from, 1)[0]);
  return { ...method, prompts };
}
