import { TaskPriority, TaskRecurrence } from '../types/tasks';
import { formatDateId } from './taskRecurrence';

export interface ParsedCaptureToken {
  type: 'date' | 'time' | 'duration' | 'category' | 'segment' | 'priority' | 'recurrence' | 'note';
  raw: string;
  start: number;
  end: number;
  value: any;
  label: string;
  warning?: string;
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
  tokens: ParsedCaptureToken[];
  warnings: string[];
}

export interface ParseOptions {
  referenceDate?: Date;
  availableCategories?: { id: string; name: string }[];
  availableSegments?: { id: string; name: string }[];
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
 * Parses date tokens like @today, @tmrw, @tomorrow, @mon, @25dec, @2026-10-28
 * Returns "YYYY-MM-DD" or null.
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

  // Interval: ^every 2 days or ^2days or ^3d
  const intMatch = clean.match(/^(?:every\s*)?(\d+)\s*(?:d|days?)?$/);
  if (intMatch) {
    return { type: 'interval', intervalDays: parseInt(intMatch[1], 10) };
  }

  return null;
}

/**
 * Main Smart Capture Parser
 * Pure, forgiving, non-destructive.
 */
export function parseSmartCapture(rawInput: string, options: ParseOptions = {}): ParsedCaptureResult {
  const tokens: ParsedCaptureToken[] = [];
  const warnings: string[] = [];
  const refDate = options.referenceDate || new Date();

  // First, extract note if '//' exists and is not escaped
  let mainText = rawInput;
  let notes: string | undefined = undefined;

  // A URL such as https://example.com is title text, not a note delimiter.
  const noteIndex = mainText.search(/(?<!\S)\/\//);
  if (noteIndex !== -1) {
    const rawNote = mainText.slice(noteIndex);
    notes = mainText.slice(noteIndex + 2).trim();
    mainText = mainText.slice(0, noteIndex);
    tokens.push({
      type: 'note',
      raw: rawNote,
      start: noteIndex,
      end: rawInput.length,
      value: notes,
      label: `Note: ${notes.slice(0, 20)}${notes.length > 20 ? '...' : ''}`,
    });
  }

  // Split words while respecting escaped characters (\@, \~, \#, \>, \!, \^)
  // We match tokens that start with an unescaped symbol
  const words = mainText.split(/(\s+)/);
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

    // Check for escaped symbol (e.g. \@tag -> @tag in title)
    if (/^\\[@~#>!^]/.test(word)) {
      remainingTitleWords.push(word.slice(1));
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

    // Recurrence: ^...
    if (word.startsWith('^')) {
      const parsedRec = parseRecurrenceToken(word);
      if (parsedRec) {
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

    // Non-token or unrecognised token -> keep in title
    if (/^[@~>!^].+/.test(word)) warnings.push(`“${word}” is not a recognized shortcut and will stay in the title.`);
    remainingTitleWords.push(word);
  }

  // Clean up title spacing
  const title = remainingTitleWords.join('').replace(/\s+/g, ' ').trim();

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
    tokens,
    warnings,
  };
}
