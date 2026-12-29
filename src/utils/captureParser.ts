import { TaskPriority, TaskRecurrence } from '../types/tasks';
import { formatDateId } from './taskRecurrence';

export type CaptureTokenType =
  | 'date'
  | 'time'
  | 'duration'
  | 'category'
  | 'segment'
  | 'priority'
  | 'recurrence'
  | 'note'
  | 'subtask';

export interface ParsedCaptureToken {
  type: CaptureTokenType;
  raw: string;
  start: number;
  end: number;
  value: any;
  label: string;
  warning?: string;
}

export interface ParsedCaptureSubtask extends ParsedCaptureResult {
  raw: string;
  start: number;
  end: number;
  closed: boolean;
  hasNestedBrackets?: boolean;
}

export interface ParsedCaptureResult {
  title: string;
  dateId?: string;
  dateDisplay?: string;
  scheduledTime?: string;
  estimatedMinutes?: number;
  categoryId?: string;
  categoryName?: string;
  isNewCategory?: boolean;
  segmentId?: string;
  segmentName?: string;
  priority?: TaskPriority;
  recurrence?: TaskRecurrence;
  notes?: string;
  subtasks: ParsedCaptureSubtask[];
  tokens: ParsedCaptureToken[];
  warnings: string[];
}

export interface ParseOptions {
  referenceDate?: Date;
  availableCategories?: { id: string; name: string }[];
  availableSegments?: { id: string; name: string }[];
  /** Internal recursion guard: subtasks cannot define nested subtasks. */
  allowSubtasks?: boolean;
}

/**
 * Parses duration tokens like ~1h30m, ~45m, ~1.5h, ~90m, ~2h, ~15
 * Returns minutes, or null if invalid.
 */
export function parseDurationToken(raw: string): number | null {
  const clean = raw.replace(/^~/, '').trim().toLowerCase();
  if (!clean) return null;

  // Pattern 1: ~1h30m or ~1h 30m or ~1h
  const hmMatch = clean.match(/^(\d+(?:\.\d+)?)\s*h(?:ours?)?(?:\s*(\d+)\s*m(?:in(?:utes?)?)?)?$/);
  if (hmMatch) {
    const hours = parseFloat(hmMatch[1]);
    const mins = hmMatch[2] ? parseInt(hmMatch[2], 10) : 0;
    return Math.round(hours * 60 + mins);
  }

  // Pattern 2: ~45m or ~45min
  const mMatch = clean.match(/^(\d+)\s*m(?:in(?:utes?)?)?$/);
  if (mMatch) {
    return parseInt(mMatch[1], 10);
  }

  // Pattern 3: plain number like ~30
  if (/^\d+$/.test(clean)) {
    return parseInt(clean, 10);
  }

  return null;
}

/**
 * Parses date tokens like @today, @tmrw, @tomorrow, @yesterday, @mon, @25dec, @10-12-26, @2026-10-28
 * Returns "YYYY-MM-DD" (or "inbox" for unscheduled aliases) or null.
 */
export function parseDateToken(raw: string, refDate = new Date()): { dateId: string; display: string } | null {
  const clean = raw.replace(/^@/, '').trim().toLowerCase();
  if (!clean) return null;

  const ref = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());

  if (clean === 'later' || clean === 'inbox' || clean === 'unscheduled' || clean === 'someday' || clean === 'backlog') {
    return { dateId: 'inbox', display: 'Plan later' };
  }

  if (clean === 'today') {
    return { dateId: formatDateId(ref), display: 'Today' };
  }

  if (clean === 'tmrw' || clean === 'tomorrow') {
    const tmrw = new Date(ref);
    tmrw.setDate(tmrw.getDate() + 1);
    return { dateId: formatDateId(tmrw), display: 'Tomorrow' };
  }

  if (clean === 'yesterday') {
    const yest = new Date(ref);
    yest.setDate(yest.getDate() - 1);
    return { dateId: formatDateId(yest), display: 'Yesterday' };
  }

  // Day names: @mon, @tue, @wed, @thu, @fri, @sat, @sun
  const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const fullDays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  let targetDay = dayNames.indexOf(clean);
  if (targetDay === -1) {
    targetDay = fullDays.indexOf(clean);
  }

  if (targetDay !== -1) {
    const result = new Date(ref);
    let daysAhead = (targetDay - result.getDay() + 7) % 7;
    if (daysAhead === 0) daysAhead = 7; // Next occurrence
    result.setDate(result.getDate() + daysAhead);
    return {
      dateId: formatDateId(result),
      display: result.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
    };
  }

  // Format: @YYYY-MM-DD
  const isoMatch = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    const date = new Date(y, m - 1, d);
    if (date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d) {
      return {
        dateId: formatDateId(date),
        display: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      };
    }
  }

  // Format: @dd-mm-yy or @dd-mm-yyyy (1- or 2-digit day/month supported)
  const dmyMatch = clean.match(/^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    const rawYear = dmyMatch[3];
    const y = rawYear.length === 2 ? 2000 + parseInt(rawYear, 10) : parseInt(rawYear, 10);
    const date = new Date(y, m - 1, d);
    if (date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d) {
      return {
        dateId: formatDateId(date),
        display: date.toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: rawYear.length === 4 || y !== ref.getFullYear() ? 'numeric' : undefined,
        }),
      };
    }
  }

  // Format: @25dec or @dec25
  const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const dateMonthMatch = clean.match(/^(\d{1,2})([a-z]{3})$/);
  const monthDateMatch = clean.match(/^([a-z]{3})(\d{1,2})$/);

  const d = dateMonthMatch ? parseInt(dateMonthMatch[1], 10) : monthDateMatch ? parseInt(monthDateMatch[2], 10) : null;
  const mStr = dateMonthMatch ? dateMonthMatch[2] : monthDateMatch ? monthDateMatch[1] : null;

  if (d !== null && mStr !== null) {
    const mIdx = monthNames.indexOf(mStr);
    if (mIdx !== -1) {
      let year = ref.getFullYear();
      let testDate = new Date(year, mIdx, d);
      // If the date passed already this year by more than 30 days, assume next year
      if (testDate.getTime() < ref.getTime() - 30 * 86400000) {
        year += 1;
        testDate = new Date(year, mIdx, d);
      }
      if (testDate.getMonth() !== mIdx || testDate.getDate() !== d) return null;
      return {
        dateId: formatDateId(testDate),
        display: testDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      };
    }
  }

  return null;
}

/**
 * Parses recurrence tokens like ^daily, ^weekdays, ^mon,thu, ^every 2 days
 */
export function parseRecurrenceToken(raw: string): TaskRecurrence | null {
  const clean = raw.replace(/^\^/, '').trim().toLowerCase();
  if (!clean) return null;

  if (clean === 'daily' || clean === 'everyday') {
    return { type: 'daily' };
  }

  if (clean === 'weekdays' || clean === 'workdays') {
    return { type: 'weekdays' };
  }

  const dayMap: Record<string, number> = {
    sun: 0,
    sunday: 0,
    mon: 1,
    monday: 1,
    tue: 2,
    tuesday: 2,
    wed: 3,
    wednesday: 3,
    thu: 4,
    thursday: 4,
    fri: 5,
    friday: 5,
    sat: 6,
    saturday: 6,
  };

  const dayParts = clean.split(/[,\s]+/);
  const matchedDays = dayParts.map((p) => dayMap[p]).filter((d) => typeof d === 'number');
  if (matchedDays.length > 0 && matchedDays.length === dayParts.length) {
    return { type: 'specific_days', daysOfWeek: matchedDays };
  }

  // Interval: ^every 2 days or ^2days or ^3d (require an explicit unit so bare "^1" never turns into a daily repeat).
  const intMatch = clean.match(/^(?:every\s+)?(\d+)\s*(?:d|days?)$/);
  if (intMatch) {
    return { type: 'interval', intervalDays: parseInt(intMatch[1], 10) };
  }

  return null;
}

export interface DefaultCaptureSeedOptions {
  initialValue?: string;
  defaultDateId?: string;
  activityTodayId: string;
  defaultTaskDuration?: number;
}

/**
 * Builds an explicit smart-capture seed containing editable default tokens
 * (e.g. " @today ~30m") so users can see and remove/change defaults inline.
 */
export function buildDefaultCaptureSeed({
  initialValue = '',
  defaultDateId,
  activityTodayId,
  defaultTaskDuration,
}: DefaultCaptureSeedOptions): string {
  const base = initialValue.trim();
  const existing = base ? parseSmartCapture(base, {
    referenceDate: /^\d{4}-\d{2}-\d{2}$/.test(activityTodayId)
      ? new Date(`${activityTodayId}T12:00:00`)
      : undefined,
  }) : null;

  const tokens: string[] = [];
  const targetDate = defaultDateId ?? activityTodayId;

  if (!existing?.dateId && targetDate && targetDate !== 'inbox') {
    let tomorrowId = '';
    const parts = activityTodayId.split('-').map(Number);
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      const next = new Date(parts[0], parts[1] - 1, parts[2] + 1);
      tomorrowId = formatDateId(next);
    }
    if (targetDate === activityTodayId) {
      tokens.push('@today');
    } else if (tomorrowId && targetDate === tomorrowId) {
      tokens.push('@tomorrow');
    } else {
      tokens.push(`@${targetDate}`);
    }
  }

  const durationMins = typeof defaultTaskDuration === 'number' && Number.isFinite(defaultTaskDuration) && defaultTaskDuration > 0
    ? Math.round(defaultTaskDuration)
    : 0;
  if (existing?.estimatedMinutes === undefined && durationMins > 0) {
    tokens.push(`~${durationMins}m`);
  }

  const suffix = tokens.join(' ');
  if (!suffix) return base;
  return base ? `${base} ${suffix}` : ` ${suffix}`;
}

function findClosingNoteDelimiter(text: string, contentStart: number): number {
  for (let i = contentStart; i < text.length - 1; i++) {
    if (text[i] === '/' && text[i + 1] === '/') {
      const prev = i > contentStart ? text[i - 1] : '';
      // Do not mistake URL schemes (https://, http://) or escaped \// inside a note for a closing delimiter.
      if (prev === ':' || prev === '\\') {
        i += 1;
        continue;
      }
      return i;
    }
  }
  return -1;
}

interface SubtaskSpan {
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
  closed: boolean;
  hasNestedBrackets: boolean;
}

/**
 * Scans top-level `[...]` subtask spans while ignoring `\[` / `\]` escapes
 * and brackets inside parent `// note //` blocks.
 */
function extractSubtaskSpans(rawInput: string): SubtaskSpan[] {
  const spans: SubtaskSpan[] = [];
  for (let i = 0; i < rawInput.length; i++) {
    const ch = rawInput[i];
    if (ch === '\\' && i + 1 < rawInput.length) {
      i += 1;
      continue;
    }
    if ((i === 0 || /\s/.test(rawInput[i - 1])) && ch === '/' && rawInput[i + 1] === '/') {
      const noteClose = findClosingNoteDelimiter(rawInput, i + 2);
      if (noteClose === -1) break;
      i = noteClose + 1;
      continue;
    }
    if (ch === '[') {
      const start = i;
      let nestedDepth = 0;
      let hasNestedBrackets = false;
      let closed = false;
      let closeEnd = rawInput.length;
      for (let j = i + 1; j < rawInput.length; j++) {
        const innerCh = rawInput[j];
        if (innerCh === '\\' && j + 1 < rawInput.length) {
          j += 1;
          continue;
        }
        if ((j === i + 1 || /\s/.test(rawInput[j - 1])) && innerCh === '/' && rawInput[j + 1] === '/') {
          const noteClose = findClosingNoteDelimiter(rawInput, j + 2);
          if (noteClose !== -1) {
            j = noteClose + 1;
            continue;
          }
        }
        if (innerCh === '[') {
          nestedDepth += 1;
          hasNestedBrackets = true;
          continue;
        }
        if (innerCh === ']') {
          if (nestedDepth > 0) {
            nestedDepth -= 1;
            continue;
          }
          closed = true;
          closeEnd = j + 1;
          break;
        }
      }
      spans.push({
        start,
        end: closeEnd,
        contentStart: start + 1,
        contentEnd: closed ? closeEnd - 1 : rawInput.length,
        closed,
        hasNestedBrackets,
      });
      if (!closed) break;
      i = closeEnd - 1;
    }
  }
  return spans;
}

function unescapeCaptureText(text: string): string {
  return text.replace(/\\([@~#>!^[\]])/g, '$1');
}

/**
 * Main Smart Capture Parser
 * Pure, forgiving, non-destructive.
 */
export function parseSmartCapture(rawInput: string, options: ParseOptions = {}): ParsedCaptureResult {
  const tokens: ParsedCaptureToken[] = [];
  const warnings: string[] = [];
  const subtasks: ParsedCaptureSubtask[] = [];
  const refDate = options.referenceDate || new Date();

  let maskedText = rawInput;

  // Extract inline `[...]` subtasks first (unless inside a subtask parse, since subtasks cannot nest subtasks).
  if (options.allowSubtasks !== false) {
    const spans = extractSubtaskSpans(rawInput);
    for (const span of spans) {
      const innerRaw = rawInput.slice(span.contentStart, span.contentEnd);
      const parsedInner = parseSmartCapture(innerRaw, { ...options, allowSubtasks: false });
      const nestedWarning = span.hasNestedBrackets
        ? 'Subtasks cannot contain nested [subtasks] for now; brackets kept as text.'
        : undefined;
      const emptyWarning = !parsedInner.title ? 'Add a subtask title inside [ ].' : undefined;
      const unclosedWarning = !span.closed ? 'Add ] to close this subtask.' : undefined;
      const combinedWarning = nestedWarning ?? emptyWarning ?? unclosedWarning;
      if (nestedWarning) warnings.push(nestedWarning);
      else if (emptyWarning) warnings.push(emptyWarning);
      const subtaskEntry: ParsedCaptureSubtask = {
        ...parsedInner,
        raw: rawInput.slice(span.start, span.end),
        start: span.start,
        end: span.end,
        closed: span.closed,
        hasNestedBrackets: span.hasNestedBrackets || undefined,
        warnings: combinedWarning
          ? [...new Set([...parsedInner.warnings, combinedWarning])]
          : parsedInner.warnings,
      };
      subtasks.push(subtaskEntry);
      tokens.push({
        type: 'subtask',
        raw: subtaskEntry.raw,
        start: span.start,
        end: span.end,
        value: subtaskEntry,
        label: parsedInner.title || 'Untitled subtask',
        ...(combinedWarning ? { warning: combinedWarning } : {}),
      });
      maskedText =
        maskedText.slice(0, span.start)
        + ' '.repeat(span.end - span.start)
        + maskedText.slice(span.end);
    }
  }

  // Extract // note // blocks (or unclosed trailing // note) by masking their spans with spaces
  // so remaining tokens keep exact [start, end) indices relative to rawInput.
  const noteChunks: string[] = [];
  while (true) {
    const match = maskedText.match(/(?<!\S)\/\//);
    if (!match || match.index === undefined) break;
    const noteStart = match.index;
    const contentStart = noteStart + 2;
    const closeIdx = findClosingNoteDelimiter(maskedText, contentStart);
    const noteEnd = closeIdx !== -1 ? closeIdx + 2 : maskedText.length;
    const contentEnd = closeIdx !== -1 ? closeIdx : maskedText.length;
    const rawNote = rawInput.slice(noteStart, noteEnd);
    const chunk = rawInput.slice(contentStart, contentEnd).trim();
    noteChunks.push(chunk);
    tokens.push({
      type: 'note',
      raw: rawNote,
      start: noteStart,
      end: noteEnd,
      value: chunk,
      label: chunk ? `${chunk.slice(0, 28)}${chunk.length > 28 ? '...' : ''}` : 'Empty note',
    });
    maskedText =
      maskedText.slice(0, noteStart)
      + ' '.repeat(noteEnd - noteStart)
      + maskedText.slice(noteEnd);
  }
  const notes: string | undefined = noteChunks.length > 0 ? noteChunks.filter(Boolean).join('\n') : undefined;

  // Split words while respecting escaped characters (\@, \~, \#, \>, \!, \^, \[, \])
  const words = maskedText.split(/(\s+)/);
  const remainingTitleWords: string[] = [];

  let dateId: string | undefined;
  let dateDisplay: string | undefined;
  let scheduledTime: string | undefined;
  let estimatedMinutes: number | undefined;
  let categoryId: string | undefined;
  let categoryName: string | undefined;
  let isNewCategory: boolean | undefined;
  let segmentId: string | undefined;
  let segmentName: string | undefined;
  let priority: TaskPriority | undefined;
  let recurrence: TaskRecurrence | undefined;

  let offset = 0;
  for (const word of words) {
    const start = offset;
    offset += word.length;
    if (!word || /^\s+$/.test(word)) {
      remainingTitleWords.push(word);
      continue;
    }

    // Check for escaped leading symbol (e.g. \@tag -> @tag, \[foo -> [foo)
    if (/^\\[@~#>!^[\]]/.test(word)) {
      remainingTitleWords.push(unescapeCaptureText(word));
      continue;
    }

    // Start time is independent of the scheduled date: @today @14:30.
    const timeMatch = word.match(/^@(\d{1,2}):([0-5]\d)$/);
    if (timeMatch && Number(timeMatch[1]) <= 23) {
      scheduledTime = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
      tokens.push({ type: 'time', raw: word, start, end: offset, value: scheduledTime, label: `Starts ${scheduledTime}` });
      continue;
    }

    // Date: @...
    if (word.startsWith('@')) {
      const parsedDate = parseDateToken(word, refDate);
      if (parsedDate) {
        if (dateId) {
          warnings.push(`Multiple dates specified. Using ${parsedDate.display}`);
        }
        dateId = parsedDate.dateId;
        dateDisplay = parsedDate.display;
        tokens.push({
          type: 'date',
          raw: word,
          start,
          end: offset,
          value: dateId,
          label: dateDisplay,
        });
        continue;
      }
    }

    // Duration: ~...
    if (word.startsWith('~')) {
      const parsedMins = parseDurationToken(word);
      if (parsedMins !== null) {
        if (estimatedMinutes !== undefined) {
          warnings.push(`Multiple durations specified. Using ${parsedMins}m`);
        }
        estimatedMinutes = parsedMins;
        const h = Math.floor(parsedMins / 60);
        const m = parsedMins % 60;
        const durLabel = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
        tokens.push({
          type: 'duration',
          raw: word,
          start,
          end: offset,
          value: parsedMins,
          label: `~${durLabel}`,
        });
        continue;
      }
    }

    // Category: #...
    if (word.startsWith('#')) {
      const cleanName = word.slice(1).trim();
      if (cleanName) {
        const found = options.availableCategories?.find(
          (c) => c.name.toLowerCase() === cleanName.toLowerCase() || c.id === cleanName
        );
        if (found) {
          categoryId = found.id;
          categoryName = found.name;
          isNewCategory = false;
          tokens.push({
            type: 'category',
            raw: word,
            start,
            end: offset,
            value: found.id,
            label: `#${found.name}`,
          });
        } else {
          categoryId = undefined; categoryName = cleanName; isNewCategory = true;
          tokens.push({
            type: 'category',
            raw: word,
            start,
            end: offset,
            value: cleanName,
            label: `#${cleanName} · creates category on save`,
          });
        }
        continue;
      }
    }

    // Segment: >...
    if (word.startsWith('>')) {
      const cleanSeg = word.slice(1).trim();
      if (cleanSeg) {
        const foundSeg = options.availableSegments?.find(
          (s) => s.name.toLowerCase().includes(cleanSeg.toLowerCase()) || s.id === cleanSeg
        );
        if (foundSeg) {
          segmentId = foundSeg.id;
          segmentName = foundSeg.name;
          tokens.push({
            type: 'segment',
            raw: word,
            start,
            end: offset,
            value: foundSeg.id,
            label: `>${foundSeg.name}`,
          });
        } else {
          tokens.push({
            type: 'segment',
            raw: word,
            start,
            end: offset,
            value: cleanSeg,
            label: `>${cleanSeg}`,
            warning: 'Time block not found. Kept in the title; choose a block in Attributes.',
          });
          remainingTitleWords.push(word);
        }
        continue;
      }
    }

    // Priority: !1, !2, !3, !high, !med, !low
    if (word.startsWith('!')) {
      const p = word.slice(1).toLowerCase();
      let resolvedPriority: TaskPriority | undefined;
      if (p === '1' || p === 'high') resolvedPriority = 1;
      else if (p === '2' || p === 'med' || p === 'medium') resolvedPriority = 2;
      else if (p === '3' || p === 'low') resolvedPriority = 3;

      if (resolvedPriority) {
        priority = resolvedPriority;
        const pLabel = priority === 1 ? 'High (!1)' : priority === 2 ? 'Medium (!2)' : 'Low (!3)';
        tokens.push({
          type: 'priority',
          raw: word,
          start,
          end: offset,
          value: priority,
          label: pLabel,
        });
        continue;
      }
    }

    // Recurrence: ^... (subtasks strictly mirror their parent's repeat schedule).
    if (word.startsWith('^')) {
      const parsedRec = parseRecurrenceToken(word);
      if (parsedRec) {
        if (options.allowSubtasks === false) {
          const msg = 'Subtasks mirror the parent task repeat schedule; repeat token ignored.';
          warnings.push(msg);
          tokens.push({
            type: 'recurrence',
            raw: word,
            start,
            end: offset,
            value: undefined,
            label: word,
            warning: msg,
          });
          continue;
        }
        recurrence = parsedRec;
        tokens.push({
          type: 'recurrence',
          raw: word,
          start,
          end: offset,
          value: recurrence,
          label: `^${recurrence.type}`,
        });
        continue;
      }
    }

    // Non-token or unrecognised token -> keep in title (with escaped brackets restored)
    if (/^[@~>!^].+/.test(word)) warnings.push(`“${word}” is not a recognized shortcut and will stay in the title.`);
    remainingTitleWords.push(unescapeCaptureText(word));
  }

  // Clean up title spacing
  const title = remainingTitleWords.join('').replace(/\s+/g, ' ').trim();
  tokens.sort((a, b) => a.start - b.start);

  return {
    title,
    dateId,
    dateDisplay,
    scheduledTime,
    estimatedMinutes,
    categoryId,
    categoryName,
    isNewCategory,
    segmentId,
    segmentName,
    priority,
    recurrence,
    notes,
    subtasks,
    tokens,
    warnings,
  };
}
