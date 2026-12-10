import type { SegmentTask, TaskPriority } from '@/types/tasks';
import { parseLocalDateId, toLocalDateId } from './localDate';

export type DurationTargetScope = 'both' | 'estimate' | 'actual';
export type DurationCompareOp = '>' | '>=' | '<' | '<=' | '=' | 'range';

export interface ParsedDurationSearchFilter {
  scope: DurationTargetScope;
  op: DurationCompareOp;
  minMinutes: number;
  maxMinutes?: number;
  negated?: boolean;
}

export interface ParsedPrioritySearchFilter {
  /** Specific levels (1 = High, 2 = Med, 3 = Low) or 'any' (assigned P1-P3 or day top priority) or 'none'. */
  kind: 'levels' | 'any' | 'none';
  levels?: readonly TaskPriority[];
  negated?: boolean;
}

export interface ParsedScheduleSearchFilter {
  kind: 'today' | 'tomorrow' | 'unscheduled' | 'overdue' | 'timed' | 'untimed' | 'repeating' | 'hasNotes' | 'hasSubtasks';
  negated?: boolean;
}

export interface ParsedTaskSearchQuery {
  raw: string;
  textTerms: string[];
  excludedTextTerms: string[];
  priorityFilters: ParsedPrioritySearchFilter[];
  durationFilters: ParsedDurationSearchFilter[];
  tagOrCategoryTerms: { value: string; negated: boolean }[];
  scheduleFilters: ParsedScheduleSearchFilter[];
}

export interface TaskSearchMatchContext {
  todayId?: string;
  topPrioritiesByDate?: ReadonlyMap<string, readonly string[]>;
  recordedMinutesByTaskId?: ReadonlyMap<string, number>;
  categoryNameById?: ReadonlyMap<string, string>;
  childSearchTextByParentId?: ReadonlyMap<string, string>;
}

export interface SyntaxGuideItem {
  token: string;
  insertText: string;
  description: string;
  example?: string;
}

export interface SyntaxGuideGroup {
  title: string;
  items: readonly SyntaxGuideItem[];
}

export const TASK_SEARCH_SYNTAX_GROUPS: readonly SyntaxGuideGroup[] = [
  {
    title: 'Priority & Day Focus',
    items: [
      { token: 'high', insertText: 'high ', description: 'High priority (!1) tasks' },
      { token: 'med / low', insertText: 'med ', description: 'Medium (!2) or Low (!3) tasks' },
      { token: 'priority', insertText: 'priority ', description: 'Any P1–P3 or day top priority' },
      { token: '!1 · !2 · !3', insertText: '!1 ', description: 'Exact priority level match' },
    ],
  },
  {
    title: 'Estimate & Focus Time (~)',
    items: [
      { token: '~50m>', insertText: '~50m> ', description: 'Estimate OR focus time > 50m' },
      { token: '~50m<', insertText: '~50m< ', description: 'Estimate OR focus time < 50m' },
      { token: '~50m~>', insertText: '~50m~> ', description: 'Estimate only > 50m (~)' },
      { token: '~50m.>', insertText: '~50m.> ', description: 'Logged focus time only > 50m (.)' },
      { token: '~20-50m', insertText: '~20-50m ', description: 'Duration range 20 to 50 min' },
      { token: '~1h30m>=', insertText: '~1h30m>= ', description: 'Hours & >= / <= supported' },
    ],
  },
  {
    title: 'Context, Tags & Exact Words',
    items: [
      { token: '#category', insertText: '#', description: 'Category name or tag match' },
      { token: '@today / @overdue', insertText: '@today ', description: 'Today, tomorrow, overdue, unscheduled' },
      { token: '^repeat', insertText: '^repeat ', description: 'Repeating tasks only' },
      { token: '"exact phrase"', insertText: '""', description: 'Force literal word/phrase match' },
    ],
  },
];

export const TASK_CAPTURE_SYNTAX_GROUPS: readonly SyntaxGuideGroup[] = [
  {
    title: 'Schedule & Duration',
    items: [
      { token: '@today / @tmrw', insertText: '@today ', description: 'Planned day (@mon, @25dec, @later)' },
      { token: '@14:30', insertText: '@14:30 ', description: 'Scheduled wall-clock start time' },
      { token: '~45m / ~1h30m', insertText: '~45m ', description: 'Estimated duration' },
    ],
  },
  {
    title: 'Organize & Prioritize',
    items: [
      { token: '#work', insertText: '#', description: 'Assign or create category' },
      { token: '>morning', insertText: '>', description: 'Attach to a daily time block' },
      { token: '!1 / !high', insertText: '!1 ', description: 'Priority (!1 High, !2 Med, !3 Low)' },
    ],
  },
  {
    title: 'Repeats & Notes',
    items: [
      { token: '^daily / ^weekdays', insertText: '^daily ', description: 'Repeat rule (^mon,thu, ^3d)' },
      { token: '//note//', insertText: '// ', description: 'Inline task notes (escape via \\@)' },
    ],
  },
];

function parseDurationMinutesValue(rawValue: string): number | null {
  const clean = rawValue.trim().toLowerCase();
  if (!clean) return null;

  const hmMatch = clean.match(/^(\d+(?:\.\d+)?)h(?:(\d+)m?)?$/);
  if (hmMatch) {
    const hours = parseFloat(hmMatch[1]);
    const mins = hmMatch[2] ? parseInt(hmMatch[2], 10) : 0;
    if (!Number.isFinite(hours) || !Number.isFinite(mins)) return null;
    return Math.round(hours * 60 + mins);
  }

  const mMatch = clean.match(/^(\d+)m(?:in(?:utes?)?)?$/);
  if (mMatch) {
    const mins = parseInt(mMatch[1], 10);
    return Number.isFinite(mins) ? mins : null;
  }

  if (/^\d+$/.test(clean)) {
    const mins = parseInt(clean, 10);
    return Number.isFinite(mins) ? mins : null;
  }

  return null;
}

function parseDurationSearchToken(rawToken: string, negated: boolean): ParsedDurationSearchFilter | null {
  if (!rawToken.startsWith('~') || rawToken.length < 2) return null;
  const body = rawToken.slice(1);

  // Range syntax: ~20-50m, ~20m-50m, ~20m~50m, ~20m.50m, ~20-50m~, ~20-50m.
  const rangeMatch = body.match(
    /^(\d+(?:\.\d+)?h(?:\d+m?)?|\d+(?:m(?:in)?)?)(-|~|\.)(\d+(?:\.\d+)?h(?:\d+m?)?|\d+(?:m(?:in)?)?)([~.])?$/i,
  );
  if (rangeMatch) {
    const firstRaw = rangeMatch[1];
    const joiner = rangeMatch[2];
    const secondRaw = rangeMatch[3];
    const trailingScope = rangeMatch[4];
    const min = parseDurationMinutesValue(firstRaw);
    const max = parseDurationMinutesValue(secondRaw);
    if (min !== null && max !== null) {
      const scopeChar = trailingScope ?? (joiner === '~' || joiner === '.' ? joiner : undefined);
      const scope: DurationTargetScope = scopeChar === '~' ? 'estimate' : scopeChar === '.' ? 'actual' : 'both';
      return {
        scope,
        op: 'range',
        minMinutes: Math.min(min, max),
        maxMinutes: Math.max(min, max),
        negated,
      };
    }
  }

  // Comparison syntax: ~50m>, ~50m>=, ~50m<, ~50m<=, ~50m~>, ~50m.>, ~50m~<, ~50m.<, ~50m=, ~50m
  const cmpMatch = body.match(
    /^(\d+(?:\.\d+)?h(?:\d+m?)?|\d+(?:m(?:in)?)?)([~.])?(>=|<=|>|<|=)?$/i,
  );
  if (!cmpMatch) return null;
  const mins = parseDurationMinutesValue(cmpMatch[1]);
  if (mins === null) return null;

  const scopeChar = cmpMatch[2];
  const scope: DurationTargetScope = scopeChar === '~' ? 'estimate' : scopeChar === '.' ? 'actual' : 'both';
  const op = (cmpMatch[3] as DurationCompareOp | undefined) ?? '=';

  return {
    scope,
    op,
    minMinutes: mins,
    negated,
  };
}

function tokenizeSearchQuery(rawQuery: string): { value: string; quoted: boolean }[] {
  const tokens: { value: string; quoted: boolean }[] = [];
  const pattern = /"([^"]*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(rawQuery)) !== null) {
    if (match[1] !== undefined) {
      const phrase = match[1].trim();
      if (phrase) tokens.push({ value: phrase, quoted: true });
    } else if (match[2]) {
      tokens.push({ value: match[2], quoted: false });
    }
  }
  return tokens;
}

/**
 * Parses a Tasks tab search string into structured priority, duration/actual-time,
 * tag/category, schedule, and free-text filters.
 */
export function parseTaskSearchQuery(rawQuery: string): ParsedTaskSearchQuery {
  const parsed: ParsedTaskSearchQuery = {
    raw: rawQuery,
    textTerms: [],
    excludedTextTerms: [],
    priorityFilters: [],
    durationFilters: [],
    tagOrCategoryTerms: [],
    scheduleFilters: [],
  };

  for (const token of tokenizeSearchQuery(rawQuery)) {
    if (token.quoted) {
      parsed.textTerms.push(token.value.toLocaleLowerCase());
      continue;
    }

    const raw = token.value;
    const lower = raw.toLocaleLowerCase();
    const negated = lower.startsWith('-') && lower.length > 1;
    const clean = negated ? lower.slice(1) : lower;

    // 1. Duration & focus actual operators (~50m>, ~50m~>, ~50m.>, ~20-50m, etc.)
    if (clean.startsWith('~')) {
      const durationFilter = parseDurationSearchToken(clean, negated);
      if (durationFilter) {
        parsed.durationFilters.push(durationFilter);
        continue;
      }
    }

    // 2. Priority keywords & codes
    if (clean === 'high' || clean === '!1' || clean === 'p1' || clean === 'prio:high' || clean === 'priority:high') {
      parsed.priorityFilters.push({ kind: 'levels', levels: [1], negated });
      continue;
    }
    if (clean === 'med' || clean === 'medium' || clean === '!2' || clean === 'p2' || clean === 'prio:med' || clean === 'prio:medium' || clean === 'priority:med' || clean === 'priority:medium') {
      parsed.priorityFilters.push({ kind: 'levels', levels: [2], negated });
      continue;
    }
    if (clean === 'low' || clean === '!3' || clean === 'p3' || clean === 'prio:low' || clean === 'priority:low') {
      parsed.priorityFilters.push({ kind: 'levels', levels: [3], negated });
      continue;
    }
    if (clean === 'priority' || clean === 'priorities' || clean === 'top' || clean === 'prio:any' || clean === 'priority:any') {
      parsed.priorityFilters.push({ kind: 'any', negated });
      continue;
    }
    if (clean === '!0' || clean === 'noprio' || clean === 'prio:none' || clean === 'priority:none') {
      parsed.priorityFilters.push({ kind: 'none', negated });
      continue;
    }

    // 3. Tag / Category prefix (#category or #tag)
    if (clean.startsWith('#') && clean.length > 1) {
      parsed.tagOrCategoryTerms.push({ value: clean.slice(1), negated });
      continue;
    }

    // 4. Date / Schedule / Structure shorthands
    if (clean === '@today') {
      parsed.scheduleFilters.push({ kind: 'today', negated });
      continue;
    }
    if (clean === '@tomorrow' || clean === '@tmrw') {
      parsed.scheduleFilters.push({ kind: 'tomorrow', negated });
      continue;
    }
    if (clean === '@unscheduled' || clean === '@later' || clean === '@inbox') {
      parsed.scheduleFilters.push({ kind: 'unscheduled', negated });
      continue;
    }
    if (clean === '@overdue') {
      parsed.scheduleFilters.push({ kind: 'overdue', negated });
      continue;
    }
    if (clean === '@timed') {
      parsed.scheduleFilters.push({ kind: 'timed', negated });
      continue;
    }
    if (clean === '@untimed') {
      parsed.scheduleFilters.push({ kind: 'untimed', negated });
      continue;
    }
    if (clean === '^repeat' || clean === '^recurring') {
      parsed.scheduleFilters.push({ kind: 'repeating', negated });
      continue;
    }
    if (clean === 'has:notes' || clean === '//notes') {
      parsed.scheduleFilters.push({ kind: 'hasNotes', negated });
      continue;
    }
    if (clean === 'has:subtasks') {
      parsed.scheduleFilters.push({ kind: 'hasSubtasks', negated });
      continue;
    }

    // 5. Text terms (treat `-word` of >= 2 chars as excluded text; plain words as required terms)
    if (negated && clean.length >= 2) {
      parsed.excludedTextTerms.push(clean);
    } else {
      parsed.textTerms.push(lower);
    }
  }

  return parsed;
}

function compareMinutesValue(
  minutes: number | null,
  op: DurationCompareOp,
  minMinutes: number,
  maxMinutes?: number,
): boolean {
  if (op === 'range' && maxMinutes !== undefined) {
    return minutes !== null && minutes >= minMinutes && minutes <= maxMinutes;
  }
  if (op === '>') return minutes !== null && minutes > minMinutes;
  if (op === '>=') return minutes !== null && minutes >= minMinutes;
  if (op === '<') {
    if (minutes === null) return false;
    return minMinutes === 0 ? minutes < 0 : minutes > 0 && minutes < minMinutes;
  }
  if (op === '<=') {
    if (minutes === null) return false;
    return minMinutes === 0 ? minutes <= 0 : minutes > 0 && minutes <= minMinutes;
  }
  // Exact equality (=)
  if (minMinutes === 0) return minutes === null || minutes === 0;
  return minutes !== null && Math.round(minutes) === minMinutes;
}

function taskLoggedMinutes(task: SegmentTask, recordedMinutesByTaskId?: ReadonlyMap<string, number>): number | null {
  const sessionMinutes = recordedMinutesByTaskId?.get(task.id);
  const storedActual = typeof task.actualMinutes === 'number' && Number.isFinite(task.actualMinutes) ? task.actualMinutes : 0;
  const best = Math.max(sessionMinutes ?? 0, storedActual);
  return best > 0 ? best : null;
}

function matchesDurationFilter(
  task: SegmentTask,
  filter: ParsedDurationSearchFilter,
  recordedMinutesByTaskId?: ReadonlyMap<string, number>,
): boolean {
  const est = typeof task.estimatedMinutes === 'number' && Number.isFinite(task.estimatedMinutes) && task.estimatedMinutes > 0
    ? task.estimatedMinutes
    : null;
  const actual = taskLoggedMinutes(task, recordedMinutesByTaskId);

  let matched = false;
  if (filter.scope === 'estimate') {
    matched = compareMinutesValue(est, filter.op, filter.minMinutes, filter.maxMinutes);
  } else if (filter.scope === 'actual') {
    matched = compareMinutesValue(actual, filter.op, filter.minMinutes, filter.maxMinutes);
  } else {
    matched =
      compareMinutesValue(est, filter.op, filter.minMinutes, filter.maxMinutes)
      || compareMinutesValue(actual, filter.op, filter.minMinutes, filter.maxMinutes);
  }
  return filter.negated ? !matched : matched;
}

function isUnscheduled(task: Pick<SegmentTask, 'isInbox' | 'dateId'>): boolean {
  return Boolean(task.isInbox || !task.dateId || task.dateId === 'inbox');
}

function shiftDateLocal(dateId: string, days: number): string {
  const parsed = parseLocalDateId(dateId);
  if (!parsed) return '';
  parsed.setDate(parsed.getDate() + days);
  return toLocalDateId(parsed);
}

export function matchesSmartTaskSearch(
  task: SegmentTask,
  parsed: ParsedTaskSearchQuery,
  searchIndex: ReadonlyMap<string, string>,
  context: TaskSearchMatchContext = {},
): boolean {
  const todayId = context.todayId || toLocalDateId(new Date());
  const isTopPriority = Boolean(
    !isUnscheduled(task)
    && context.topPrioritiesByDate?.get(task.dateId)?.includes(task.id),
  );

  for (const pf of parsed.priorityFilters) {
    let matched = false;
    if (pf.kind === 'levels' && pf.levels) {
      matched = Boolean(task.priority && pf.levels.includes(task.priority));
    } else if (pf.kind === 'any') {
      matched = Boolean(task.priority) || isTopPriority;
    } else if (pf.kind === 'none') {
      matched = !task.priority && !isTopPriority;
    }
    if (pf.negated ? matched : !matched) return false;
  }

  for (const df of parsed.durationFilters) {
    if (!matchesDurationFilter(task, df, context.recordedMinutesByTaskId)) return false;
  }

  for (const tagTerm of parsed.tagOrCategoryTerms) {
    const categoryName = (context.categoryNameById?.get(task.categoryId ?? '') ?? '').toLocaleLowerCase();
    const tags = (task.tags ?? []).map((item) => item.trim().toLocaleLowerCase());
    const matched = categoryName.includes(tagTerm.value) || tags.some((tag) => tag.includes(tagTerm.value));
    if (tagTerm.negated ? matched : !matched) return false;
  }

  for (const sf of parsed.scheduleFilters) {
    let matched = false;
    if (sf.kind === 'today') {
      matched = !isUnscheduled(task) && task.dateId === todayId;
    } else if (sf.kind === 'tomorrow') {
      const tomorrowId = shiftDateLocal(todayId, 1);
      matched = Boolean(tomorrowId) && !isUnscheduled(task) && task.dateId === tomorrowId;
    } else if (sf.kind === 'unscheduled') {
      matched = isUnscheduled(task);
    } else if (sf.kind === 'overdue') {
      matched =
        task.status === 'pending'
        && (Boolean(task.dueDate && task.dueDate < todayId) || (!isUnscheduled(task) && task.dateId < todayId));
    } else if (sf.kind === 'timed') {
      matched = !isUnscheduled(task) && Boolean(task.scheduledTime);
    } else if (sf.kind === 'untimed') {
      matched = !task.scheduledTime;
    } else if (sf.kind === 'repeating') {
      matched = Boolean(task.recurrence || task.recurrenceSeriesId || task.recurrenceRules);
    } else if (sf.kind === 'hasNotes') {
      matched = Boolean(task.notes?.trim());
    } else if (sf.kind === 'hasSubtasks') {
      matched = Boolean(task.subtasks?.length || context.childSearchTextByParentId?.get(task.id));
    }
    if (sf.negated ? matched : !matched) return false;
  }

  if (parsed.textTerms.length > 0 || parsed.excludedTextTerms.length > 0) {
    const baseText = searchIndex.get(task.id) ?? [
      task.title,
      task.notes,
      ...(task.tags ?? []),
      ...(task.subtasks ?? []).map((item) => item.title),
    ].join(' ').toLocaleLowerCase();
    const childText = context.childSearchTextByParentId?.get(task.id) ?? '';
    const categoryText = (context.categoryNameById?.get(task.categoryId ?? '') ?? '').toLocaleLowerCase();
    const fullText = `${baseText} ${categoryText} ${childText}`;

    if (!parsed.textTerms.every((term) => fullText.includes(term))) return false;
    if (parsed.excludedTextTerms.some((term) => fullText.includes(term))) return false;
  }

  return true;
}
