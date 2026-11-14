import type { NewCalendarEvent } from '@/hooks/useCalendarEvents';

const MAX_FILE_CHARS = 5_000_000;
const MAX_COMPONENTS = 25_000;
const MAX_OCCURRENCES_PER_RULE = 6_000;
const MAX_IMPORTED_EVENTS = 15_000;
const DAY_MS = 86_400_000;

type CivilTime = { year: number; month: number; day: number; hour: number; minute: number; second: number; isDate: boolean };
type IcsProperty = { name: string; params: Record<string, string>; value: string };
type IcsComponent = { name: string; properties: IcsProperty[]; children: IcsComponent[] };
type ParsedDate = { civil: CivilTime; zone?: string; utc: boolean };
type ZoneTransition = { local: number; from: number; to: number; rule: Record<string, string> };
type ZoneDefinition = { initialOffset: number; transitions: ZoneTransition[] };
type DayRule = { ordinal: number; weekday: number };

export type ImportedCalendarEvent = NewCalendarEvent & {
  id: string;
  source: 'ics';
  sourceCalendarId: string;
  sourceCalendarName: string;
  sourceEventUid: string;
  sourceOccurrenceId: string;
  isAllDay: boolean;
};

export interface IcsImportResult {
  sourceId: string;
  calendarName: string;
  events: ImportedCalendarEvent[];
  warnings: string[];
  skippedEvents: number;
}

function hashText(value: string): string {
  // Stable, non-cryptographic IDs keep imported documents deterministic and
  // within Firestore's document-ID limits. Raw calendar UIDs stay in fields.
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ (code + i), 0x85ebca6b);
  }
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}

function splitOutsideQuotes(value: string, delimiter: string): string[] {
  const result: string[] = [];
  let quoted = false;
  let start = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '"' && value[i - 1] !== '\\') quoted = !quoted;
    if (!quoted && value[i] === delimiter) {
      result.push(value.slice(start, i));
      start = i + 1;
    }
  }
  result.push(value.slice(start));
  return result;
}

function parseProperty(line: string): IcsProperty | null {
  const colon = splitOutsideQuotes(line, ':');
  if (colon.length < 2) return null;
  const left = colon.shift()!;
  const value = [colon.join(':')][0];
  const [rawName, ...rawParams] = splitOutsideQuotes(left, ';');
  const name = rawName.trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const raw of rawParams) {
    const index = raw.indexOf('=');
    if (index <= 0) continue;
    const key = raw.slice(0, index).trim().toUpperCase();
    const paramValue = raw.slice(index + 1).trim().replace(/^"|"$/g, '');
    if (key) params[key] = paramValue;
  }
  return { name, params, value };
}

function parseComponents(text: string): IcsComponent {
  const root: IcsComponent = { name: 'ROOT', properties: [], children: [] };
  const stack = [root];
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  let unfolded: string[] = [];
  for (const line of lines) {
    if (/^[ \t]/.test(line) && unfolded.length) unfolded[unfolded.length - 1] += line.slice(1);
    else unfolded.push(line);
  }
  let count = 0;
  for (const line of unfolded) {
    if (!line) continue;
    const property = parseProperty(line);
    if (!property) continue;
    if (property.name === 'BEGIN') {
      const component: IcsComponent = { name: property.value.toUpperCase(), properties: [], children: [] };
      stack[stack.length - 1].children.push(component);
      stack.push(component);
      count += 1;
      if (count > MAX_COMPONENTS) throw new Error('This calendar contains too many components to import safely.');
      continue;
    }
    if (property.name === 'END') {
      if (stack.length === 1 || stack[stack.length - 1].name !== property.value.toUpperCase()) {
        throw new Error('The calendar file has mismatched BEGIN and END sections.');
      }
      stack.pop();
      continue;
    }
    stack[stack.length - 1].properties.push(property);
  }
  if (stack.length !== 1) throw new Error('The calendar file ends before all sections are closed.');
  const calendar = root.children.find((child) => child.name === 'VCALENDAR');
  if (!calendar) throw new Error('This file is not an iCalendar (.ics) file.');
  return calendar;
}

function property(component: IcsComponent, name: string): IcsProperty | undefined {
  return component.properties.find((item) => item.name === name);
}

function unescapeText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_all, character: string) => {
    if (character.toLowerCase() === 'n') return '\n';
    return character;
  });
}

function parseCivil(raw: string, isDate: boolean): CivilTime {
  const match = isDate
    ? /^(\d{4})(\d{2})(\d{2})$/.exec(raw)
    : /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?$/.exec(raw);
  if (!match) throw new Error(`Unsupported iCalendar date value: ${raw}`);
  const civil: CivilTime = {
    year: Number(match[1]), month: Number(match[2]), day: Number(match[3]),
    hour: isDate ? 0 : Number(match[4]), minute: isDate ? 0 : Number(match[5]),
    second: isDate ? 0 : Number(match[6] || 0), isDate,
  };
  const date = new Date(Date.UTC(civil.year, civil.month - 1, civil.day, civil.hour, civil.minute, civil.second));
  if (date.getUTCFullYear() !== civil.year || date.getUTCMonth() !== civil.month - 1 || date.getUTCDate() !== civil.day ||
      civil.hour > 23 || civil.minute > 59 || civil.second > 60) throw new Error(`Invalid iCalendar date value: ${raw}`);
  return civil;
}

function parseDateValue(item: IcsProperty): ParsedDate {
  const raw = item.value.trim();
  const isDate = item.params.VALUE?.toUpperCase() === 'DATE' || /^\d{8}$/.test(raw);
  const utc = !isDate && /Z$/i.test(raw);
  const civil = parseCivil(utc ? raw.slice(0, -1) : raw, isDate);
  return { civil, zone: item.params.TZID, utc };
}

function civilScalar(civil: CivilTime): number {
  return Date.UTC(civil.year, civil.month - 1, civil.day, civil.hour, civil.minute, Math.min(civil.second, 59));
}

function civilFromScalar(value: number, isDate = false): CivilTime {
  const date = new Date(value);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
    hour: isDate ? 0 : date.getUTCHours(), minute: isDate ? 0 : date.getUTCMinutes(),
    second: isDate ? 0 : date.getUTCSeconds(), isDate };
}

function sameCivil(a: CivilTime, b: CivilTime): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute && a.second === b.second;
}

function dateIdFromCivil(civil: CivilTime): string {
  return `${civil.year}-${String(civil.month).padStart(2, '0')}-${String(civil.day).padStart(2, '0')}`;
}

function timeFromCivil(civil: CivilTime): string {
  return `${String(civil.hour).padStart(2, '0')}:${String(civil.minute).padStart(2, '0')}`;
}

function localCivilFromDate(date: Date): CivilTime {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(),
    hour: date.getHours(), minute: date.getMinutes(), second: date.getSeconds(), isDate: false };
}

function partsInZone(epoch: number, zone: string): CivilTime | null {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(epoch));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return { year: Number(values.year), month: Number(values.month), day: Number(values.day),
      hour: Number(values.hour), minute: Number(values.minute), second: Number(values.second), isDate: false };
  } catch { return null; }
}

function offsetInZone(epoch: number, zone: string): number | null {
  const parts = partsInZone(epoch, zone);
  if (!parts) return null;
  return civilScalar(parts) - Math.floor(epoch / 1000) * 1000;
}

function parseOffset(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(value);
  if (!match) return null;
  const milliseconds = (Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] || 0)) * 1000;
  return match[1] === '-' ? -milliseconds : milliseconds;
}

function monthDayForRule(year: number, month: number, dayRule: DayRule): number[] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const matches: number[] = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() === dayRule.weekday) matches.push(day);
  }
  if (!dayRule.ordinal) return matches;
  const index = dayRule.ordinal > 0 ? dayRule.ordinal - 1 : matches.length + dayRule.ordinal;
  return matches[index] ? [matches[index]] : [];
}

function parseDayRule(value: string): DayRule | null {
  const match = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(value.trim());
  if (!match) return null;
  const weekdays = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  return { ordinal: Number(match[1] || 0), weekday: weekdays.indexOf(match[2].toUpperCase()) };
}

function parseRule(value: string): Record<string, string> {
  const rule: Record<string, string> = {};
  for (const entry of value.split(';')) {
    const index = entry.indexOf('=');
    if (index <= 0) continue;
    rule[entry.slice(0, index).toUpperCase()] = entry.slice(index + 1).toUpperCase();
  }
  return rule;
}

function nthWeekdayOfYear(year: number, weekday: number, ordinal: number, date: number): boolean {
  const jan1 = new Date(Date.UTC(year, 0, 1)).getUTCDay();
  const first = 1 + (weekday - jan1 + 7) % 7;
  const nth = Math.floor((date - first) / 7) + 1;
  if (ordinal > 0) return nth === ordinal;
  const daysInYear = new Date(Date.UTC(year + 1, 0, 0)).getUTCDate() === 366 ? 366 : 365;
  const last = date + 7 > daysInYear ? -1 : -Math.floor((daysInYear - date) / 7) - 1;
  return last === ordinal;
}

function enumerateRuleDates(start: ParsedDate, rule: Record<string, string>, untilEpoch: number | null, zones: Map<string, ZoneDefinition>, horizonStart: number, horizonEnd: number, warn: (message: string) => void): CivilTime[] {
  const startCivil = start.civil;
  const frequency = rule.FREQ;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(frequency)) throw new Error(`Unsupported recurrence frequency: ${frequency || 'missing FREQ'}`);
  const interval = Math.max(1, Math.min(10_000, Number(rule.INTERVAL) || 1));
  const count = rule.COUNT ? Math.max(1, Number(rule.COUNT) || 1) : Infinity;
  const unsupported = ['BYWEEKNO', 'BYYEARDAY', 'BYHOUR', 'BYMINUTE', 'BYSECOND'];
  if (unsupported.some((key) => rule[key])) throw new Error(`This recurrence uses an advanced rule (${unsupported.filter((key) => rule[key]).join(', ')}).`);
  const byMonth = rule.BYMONTH?.split(',').map(Number).filter((n) => n >= 1 && n <= 12);
  const byMonthDay = rule.BYMONTHDAY?.split(',').map(Number).filter((n) => n !== 0 && Math.abs(n) <= 31);
  const byDays = rule.BYDAY?.split(',').map(parseDayRule).filter((item): item is DayRule => item !== null);
  const bySetPos = rule.BYSETPOS?.split(',').map(Number).filter((n) => n !== 0 && Math.abs(n) <= 366);
  const weekStart = ({ SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 } as Record<string, number>)[rule.WKST || 'MO'] ?? 1;
  const startScalar = civilScalar(startCivil);
  const startDate = civilFromScalar(Date.UTC(startCivil.year, startCivil.month - 1, startCivil.day), true);
  const startWeekday = new Date(startScalar).getUTCDay();
  const daysFromWeekStart = (startWeekday - weekStart + 7) % 7;
  const startWeekScalar = startScalar - daysFromWeekStart * DAY_MS;
  const dates: CivilTime[] = [startCivil];
  let countUsed = 1;
  const maxPeriods = 50_000;
  let firstPeriod = 0;
  if (count === Infinity) {
    const nowCivil = localCivilFromDate(new Date(horizonStart));
    const daysBack = Math.max(0, (civilScalar(nowCivil) - startScalar) / DAY_MS);
    if (frequency === 'DAILY') firstPeriod = Math.max(0, Math.floor(daysBack / interval) - 2);
    if (frequency === 'WEEKLY') firstPeriod = Math.max(0, Math.floor(daysBack / (7 * interval)) - 2);
    if (frequency === 'MONTHLY') firstPeriod = Math.max(0, Math.floor(((nowCivil.year - startCivil.year) * 12 + nowCivil.month - startCivil.month) / interval) - 2);
    if (frequency === 'YEARLY') firstPeriod = Math.max(0, Math.floor((nowCivil.year - startCivil.year) / interval) - 2);
  }

  for (let period = firstPeriod; period < firstPeriod + maxPeriods && countUsed < count; period += 1) {
    let candidates: CivilTime[] = [];
    if (frequency === 'DAILY') {
      candidates = [civilFromScalar(Date.UTC(startDate.year, startDate.month - 1, startDate.day + period * interval), true)];
    } else if (frequency === 'WEEKLY') {
      const week = startWeekScalar + period * interval * 7 * DAY_MS;
      const weekdays = byDays?.map((item) => item.weekday) ?? [startWeekday];
      candidates = Array.from(new Set(weekdays)).sort((a, b) => ((a - weekStart + 7) % 7) - ((b - weekStart + 7) % 7))
        .map((weekday) => civilFromScalar(week + ((weekday - weekStart + 7) % 7) * DAY_MS, true));
    } else if (frequency === 'MONTHLY') {
      const monthAnchor = new Date(Date.UTC(startCivil.year, startCivil.month - 1 + period * interval, 1));
      candidates = datesForMonth(monthAnchor.getUTCFullYear(), monthAnchor.getUTCMonth() + 1, startCivil.day, byMonthDay, byDays);
    } else {
      const year = startCivil.year + period * interval;
      const months = byMonth?.length ? byMonth : (byMonthDay?.length || byDays?.length ? Array.from({ length: 12 }, (_value, index) => index + 1) : [startCivil.month]);
      if (byDays?.some((item) => item.ordinal) && !byMonth?.length) {
        for (let month = 1; month <= 12; month += 1) candidates.push(...datesForMonth(year, month, startCivil.day, byMonthDay, byDays, true));
      } else {
        for (const month of months) candidates.push(...datesForMonth(year, month, startCivil.day, byMonthDay, byDays));
      }
    }

    candidates = candidates.filter((date) => {
      if (civilScalar(date) < startScalar || (byMonth && !byMonth.includes(date.month))) return false;
      if (byMonthDay) {
        const lastDay = new Date(Date.UTC(date.year, date.month, 0)).getUTCDate();
        const positiveDay = date.day;
        const negativeDay = date.day - lastDay - 1;
        if (!byMonthDay.some((value) => value === positiveDay || value === negativeDay)) return false;
      }
      if (byDays?.length) {
        const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
        const matchingRules = byDays.filter((item) => item.weekday === weekday);
        if (!matchingRules.length) return false;
        if (frequency === 'MONTHLY' || frequency === 'YEARLY') {
          const yearScope = frequency === 'YEARLY' && !byMonth?.length;
          if (!matchingRules.some((item) => !item.ordinal || (yearScope
            ? nthWeekdayOfYear(date.year, weekday, item.ordinal, Math.floor((Date.UTC(date.year, date.month - 1, date.day) - Date.UTC(date.year, 0, 1)) / DAY_MS) + 1)
            : monthDayForRule(date.year, date.month, item).includes(date.day)))) return false;
        }
      }
      return true;
    });
    candidates.sort((a, b) => civilScalar(a) - civilScalar(b));
    if (bySetPos?.length && candidates.length) {
      candidates = Array.from(new Set(bySetPos.map((position) => candidates[position > 0 ? position - 1 : candidates.length + position]).filter(Boolean)));
    }

    for (const date of candidates) {
      const candidate = { ...date, hour: startCivil.hour, minute: startCivil.minute, second: startCivil.second, isDate: startCivil.isDate };
      const scalar = civilScalar(candidate);
      if (scalar === startScalar) continue;
      const epoch = epochFromDate({ ...start, civil: candidate }, zones, warn);
      if (untilEpoch !== null && epoch > untilEpoch) return dates;
      if (epoch > horizonEnd) return dates;
      if (epoch >= horizonStart) {
        if (dates.length >= MAX_OCCURRENCES_PER_RULE) throw new Error('This calendar expands to too many repeated events.');
        dates.push(candidate);
      }
      countUsed += 1;
      if (countUsed >= count) break;
    }
    if (candidates.length && civilScalar(candidates[candidates.length - 1]) > horizonEnd) return dates;
  }
  if (countUsed >= count) return dates;
  if (count === Infinity) throw new Error('This calendar recurrence could not be bounded safely.');
  return dates;
}

function datesForMonth(year: number, month: number, startDay: number, byMonthDay?: number[], byDays?: DayRule[], yearScope = false): CivilTime[] {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days: number[] = [];
  if (byMonthDay?.length) {
    for (const value of byMonthDay) {
      const day = value > 0 ? value : lastDay + value + 1;
      if (day >= 1 && day <= lastDay) days.push(day);
    }
  } else if (!byDays?.length) {
    if (startDay <= lastDay) days.push(startDay);
  } else if (byDays.some((item) => item.ordinal)) {
    for (const rule of byDays) {
      const matches = yearScope && rule.ordinal
        ? Array.from({ length: lastDay }, (_, i) => i + 1).filter((day) =>
          new Date(Date.UTC(year, month - 1, day)).getUTCDay() === rule.weekday && nthWeekdayOfYear(year, rule.weekday, rule.ordinal, Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / DAY_MS) + 1))
        : monthDayForRule(year, month, rule);
      days.push(...matches);
    }
  } else {
    for (const rule of byDays) days.push(...monthDayForRule(year, month, rule));
  }
  return Array.from(new Set(days)).sort((a, b) => a - b).filter((day) => {
    if (!byDays?.length) return true;
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return byDays.some((rule) => {
      if (rule.weekday !== weekday || !rule.ordinal) return rule.weekday === weekday;
      return yearScope
        ? nthWeekdayOfYear(year, weekday, rule.ordinal, Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / DAY_MS) + 1)
        : monthDayForRule(year, month, rule).includes(day);
    });
  }).map((day) => ({ year, month, day, hour: 0, minute: 0, second: 0, isDate: true }));
}

function zoneDefinitions(calendar: IcsComponent): Map<string, ZoneDefinition> {
  const zones = new Map<string, ZoneDefinition>();
  for (const component of calendar.children.filter((item) => item.name === 'VTIMEZONE')) {
    const id = property(component, 'TZID')?.value.trim();
    if (!id) continue;
    const transitions: ZoneTransition[] = [];
    let initialOffset: number | undefined;
    for (const observance of component.children.filter((item) => item.name === 'STANDARD' || item.name === 'DAYLIGHT')) {
      const startProp = property(observance, 'DTSTART');
      const from = parseOffset(property(observance, 'TZOFFSETFROM')?.value);
      const to = parseOffset(property(observance, 'TZOFFSETTO')?.value);
      if (!startProp || from === null || to === null) continue;
      const start = parseDateValue(startProp).civil;
      const recurrence = property(observance, 'RRULE');
      const rule = recurrence ? parseRule(recurrence.value) : {};
      initialOffset ??= from;
      transitions.push({ local: civilScalar(start), from, to, rule });
      for (const dateProp of observance.properties.filter((item) => item.name === 'RDATE')) {
        for (const part of dateProp.value.split(',')) {
          const local = civilScalar(parseCivil(part, false));
          transitions.push({ local, from, to, rule: {} });
        }
      }
    }
    if (initialOffset !== undefined) zones.set(id, { initialOffset, transitions });
  }
  return zones;
}

function transitionsForYear(definition: ZoneDefinition, year: number): Array<{ local: number; from: number; to: number }> {
  const result: Array<{ local: number; from: number; to: number }> = [];
  for (const item of definition.transitions) {
    const base = civilFromScalar(item.local, false);
    const rule = item.rule;
    if (rule.FREQ === 'YEARLY') {
      const months = rule.BYMONTH?.split(',').map(Number) ?? [base.month];
      const dayRules = rule.BYDAY?.split(',').map(parseDayRule).filter((value): value is DayRule => value !== null) ?? [];
      const monthDays = rule.BYMONTHDAY?.split(',').map(Number) ?? [];
      for (const month of months) {
        const days = monthDays.length
          ? monthDays.map((day) => day > 0 ? day : new Date(Date.UTC(year, month, 0)).getUTCDate() + day + 1)
          : dayRules.length
            ? dayRules.flatMap((day) => monthDayForRule(year, month, day))
            : [base.day];
        for (const day of days) {
          if (day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate()) {
            result.push({ local: Date.UTC(year, month - 1, day, base.hour, base.minute, base.second), from: item.from, to: item.to });
          }
        }
      }
    } else if (base.year <= year) {
      result.push({ local: item.local, from: item.from, to: item.to });
    }
  }
  return result.sort((a, b) => a.local - b.local);
}

function customZoneOffset(civil: CivilTime, definition: ZoneDefinition): number {
  const wall = civilScalar(civil);
  const transitions = [
    ...transitionsForYear(definition, civil.year - 1),
    ...transitionsForYear(definition, civil.year),
    ...transitionsForYear(definition, civil.year + 1),
  ].sort((a, b) => a.local - b.local);
  let offset = definition.initialOffset;
  for (const transition of transitions) {
    const delta = transition.to - transition.from;
    const ambiguousRangeStart = delta < 0 ? transition.local + delta : transition.local;
    const ambiguousRangeEnd = delta < 0 ? transition.local : transition.local + delta;
    if (wall >= ambiguousRangeStart && wall < ambiguousRangeEnd) return transition.from;
    if (transition.local <= wall) offset = transition.to;
    else break;
  }
  return offset;
}

function epochFromDate(value: ParsedDate, zones: Map<string, ZoneDefinition>, warn: (message: string) => void): number {
  const wall = civilScalar(value.civil);
  if (value.utc || !value.zone) return value.utc ? wall : new Date(value.civil.year, value.civil.month - 1, value.civil.day, value.civil.hour, value.civil.minute, value.civil.second).getTime();

  const samples = [wall, wall - DAY_MS, wall + DAY_MS, wall - 183 * DAY_MS, wall + 183 * DAY_MS];
  const offsets = new Set<number>();
  for (const sample of samples) {
    const offset = offsetInZone(sample, value.zone);
    if (offset !== null) offsets.add(offset);
  }
  if (offsets.size) {
    const matches = Array.from(offsets).map((offset) => wall - offset).filter((epoch) => {
      const fields = partsInZone(epoch, value.zone!);
      return fields ? sameCivil(fields, value.civil) : false;
    }).sort((a, b) => a - b);
    if (matches.length) return matches[0];
    // A local time in the spring DST gap is advanced by the gap using the
    // offset in force before the transition, matching RFC 5545's rule.
    const before = offsetInZone(wall - 36 * 60 * 60 * 1000, value.zone);
    if (before !== null) return wall - before;
  }

  const custom = zones.get(value.zone);
  if (custom) return wall - customZoneOffset(value.civil, custom);
  warn(`Time zone “${value.zone}” is not available on this device; those events use their local clock time.`);
  return new Date(value.civil.year, value.civil.month - 1, value.civil.day, value.civil.hour, value.civil.minute, value.civil.second).getTime();
}

function dateTimeKey(epoch: number): string {
  return String(Math.round(epoch / 1000));
}

function parseDuration(value: string): { days: number; milliseconds: number } {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(value.trim());
  if (!match || !match.slice(2).some((part) => Number(part || 0) > 0)) throw new Error(`Unsupported event duration: ${value}`);
  const sign = match[1] === '-' ? -1 : 1;
  const days = sign * (Number(match[2] || 0) * 7 + Number(match[3] || 0));
  const milliseconds = sign * (Number(match[4] || 0) * 3_600_000 + Number(match[5] || 0) * 60_000 + Number(match[6] || 0) * 1000);
  return { days, milliseconds };
}

function getEventEndDate(event: IcsComponent, start: ParsedDate, startEpoch: number, zones: Map<string, ZoneDefinition>, warn: (message: string) => void): { epoch: number; allDayDays: number } {
  const endProperty = property(event, 'DTEND');
  if (endProperty) {
    const end = parseDateValue(endProperty);
    if (start.civil.isDate !== end.civil.isDate) {
      throw new Error('DTEND must use the same date type as DTSTART.');
    }
    if (start.civil.isDate && end.civil.isDate) {
      if (civilScalar(end.civil) <= civilScalar(start.civil)) throw new Error('The event must end after it starts.');
      const days = Math.round((civilScalar(end.civil) - civilScalar(start.civil)) / DAY_MS);
      return { epoch: startEpoch + days * DAY_MS, allDayDays: days };
    }
    const endEpoch = epochFromDate(end, zones, warn);
    if (endEpoch <= startEpoch) throw new Error('The event must end after it starts.');
    return { epoch: endEpoch, allDayDays: 0 };
  }
  const durationProperty = property(event, 'DURATION');
  if (durationProperty) {
    const duration = parseDuration(durationProperty.value);
    if (duration.days < 0 || duration.milliseconds < 0) throw new Error('Event duration cannot be negative.');
    if (start.civil.isDate) {
      if (!duration.days || duration.milliseconds) throw new Error('All-day events require a whole-day duration.');
      const days = duration.days;
      return { epoch: startEpoch + days * DAY_MS, allDayDays: days };
    }
    return { epoch: startEpoch + duration.days * DAY_MS + duration.milliseconds, allDayDays: 0 };
  }
  return { epoch: start.civil.isDate ? startEpoch + DAY_MS : startEpoch + 30 * 60_000, allDayDays: start.civil.isDate ? 1 : 0 };
}

function parseUntil(value: string | undefined, start: ParsedDate, zones: Map<string, ZoneDefinition>, warn: (message: string) => void): ParsedDate | null {
  if (!value) return null;
  const utc = /Z$/i.test(value);
  return { civil: parseCivil(utc ? value.slice(0, -1) : value, /^\d{8}$/.test(value)), zone: utc ? undefined : start.zone, utc };
}

function splitEventAcrossDays(
  event: IcsComponent,
  eventStart: ParsedDate,
  startEpoch: number,
  endEpoch: number,
  allDayDays: number,
  sourceId: string,
  calendarName: string,
  uid: string,
  occurrenceKey: string,
  title: string,
  notes: string,
): ImportedCalendarEvent[] {
  const segments: ImportedCalendarEvent[] = [];
  const civilStart = `${dateIdFromCivil(eventStart.civil)}T${timeFromCivil(eventStart.civil)}:${String(eventStart.civil.second).padStart(2, '0')}`;
  const endCivil = eventStart.civil.isDate
    ? civilFromScalar(civilScalar(eventStart.civil) + allDayDays * DAY_MS, true)
    : eventStart.zone ? partsInZone(endEpoch, eventStart.zone) ?? localCivilFromDate(new Date(endEpoch))
      : eventStart.utc ? civilFromScalar(endEpoch) : localCivilFromDate(new Date(endEpoch));
  const occurrence = {
    sourceStartAt: new Date(startEpoch).toISOString(), sourceEndAt: new Date(endEpoch).toISOString(),
    sourceLocalStart: civilStart,
    sourceLocalEnd: `${dateIdFromCivil(endCivil)}T${timeFromCivil(endCivil)}:${String(endCivil.second).padStart(2, '0')}`,
    sourceStartDate: dateIdFromCivil(eventStart.civil),
    ...(eventStart.zone ? { sourceTimeZone: eventStart.zone } : {}),
    sourceTimeSemantics: eventStart.civil.isDate ? 'date' as const : !eventStart.utc && !eventStart.zone ? 'floating' as const : 'instant' as const,
    ...(eventStart.civil.isDate ? { sourceEndDate: dateIdFromCivil(civilFromScalar(civilScalar(eventStart.civil) + allDayDays * DAY_MS, true)) } : {}),
  };
  if (eventStart.civil.isDate) {
    if (allDayDays > MAX_IMPORTED_EVENTS) throw new Error('This all-day event spans too many dates to import safely.');
    for (let offset = 0; offset < allDayDays; offset += 1) {
      const date = civilFromScalar(civilScalar(eventStart.civil) + offset * DAY_MS, true);
      const dateId = dateIdFromCivil(date);
      segments.push({ ...occurrence, id: `ics_${hashText(`${sourceId}|${uid}|${occurrenceKey}|${dateId}`)}`, title, dateId, startTime: '', endTime: '', notes,
        source: 'ics', sourceCalendarId: sourceId, sourceCalendarName: calendarName, sourceEventUid: uid, sourceOccurrenceId: occurrenceKey, isAllDay: true });
    }
    return segments;
  }

  if (endEpoch - startEpoch > 8 * DAY_MS) {
    throw new Error('This timed event spans more than 8 days and cannot be represented safely in the schedule.');
  }
  let cursor = startEpoch;
  // Eight elapsed days can span nine calendar dates when starting after
  // midnight. The duration check above bounds this loop without losing the tail.
  while (cursor < endEpoch) {
    const current = new Date(cursor);
    const dayStart = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
    const nextDay = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1).getTime();
    const segmentEnd = Math.min(endEpoch, nextDay);
    const startTime = timeFromCivil(localCivilFromDate(current));
    const endDate = new Date(segmentEnd);
    const endsAtMidnight = segmentEnd === nextDay;
    const endTime = endsAtMidnight ? '24:00' : timeFromCivil(localCivilFromDate(endDate));
    const localDate = localCivilFromDate(new Date(dayStart));
    const dateId = dateIdFromCivil(localDate);
    segments.push({ ...occurrence, id: `ics_${hashText(`${sourceId}|${uid}|${occurrenceKey}|${dateId}`)}`, title, dateId, startTime, endTime, notes,
      source: 'ics', sourceCalendarId: sourceId, sourceCalendarName: calendarName, sourceEventUid: uid, sourceOccurrenceId: occurrenceKey, isAllDay: false });
    cursor = segmentEnd;
  }
  return segments;
}

function eventDescription(event: IcsComponent): string {
  const description = property(event, 'DESCRIPTION')?.value;
  const location = property(event, 'LOCATION')?.value;
  return [description ? unescapeText(description).trim() : '', location ? `Location: ${unescapeText(location).trim()}` : ''].filter(Boolean).join('\n');
}

function expandEvent(
  event: IcsComponent,
  exceptions: IcsComponent[],
  sourceId: string,
  calendarName: string,
  zones: Map<string, ZoneDefinition>,
  warnings: Set<string>,
  horizonStart: number,
  horizonEnd: number,
): ImportedCalendarEvent[] {
  const warn = (message: string) => warnings.add(message);
  const startProperty = property(event, 'DTSTART');
  if (!startProperty) throw new Error('Event has no DTSTART.');
  const start = parseDateValue(startProperty);
  const startEpoch = epochFromDate(start, zones, warn);
  const endInfo = getEventEndDate(event, start, startEpoch, zones, warn);
  const uid = property(event, 'UID')?.value.trim() || `generated-${hashText(`${property(event, 'SUMMARY')?.value || ''}|${startProperty.value}`)}`;
  const title = unescapeText(property(event, 'SUMMARY')?.value || 'Untitled event').trim().slice(0, 180) || 'Untitled event';
  const notes = eventDescription(event).slice(0, 5000);
  const ruleProperty = property(event, 'RRULE');
  const rule = ruleProperty ? parseRule(ruleProperty.value) : null;
  const occurrences = new Map<string, ParsedDate>();
  if (rule) {
    const until = parseUntil(rule.UNTIL, start, zones, warn);
    const untilEpoch = until ? epochFromDate(until, zones, warn) : null;
    const dates = enumerateRuleDates(start, rule, untilEpoch, zones, horizonStart, horizonEnd, warn);
    for (const civil of dates) occurrences.set(dateTimeKey(epochFromDate({ ...start, civil }, zones, warn)), { ...start, civil });
  } else occurrences.set(dateTimeKey(startEpoch), start);

  for (const dateProperty of event.properties.filter((item) => item.name === 'RDATE')) {
    for (const value of dateProperty.value.split(',')) {
      const parsed = parseDateValue({ ...dateProperty, value });
      occurrences.set(dateTimeKey(epochFromDate(parsed, zones, warn)), parsed);
    }
  }
  const excluded = new Set<string>();
  for (const dateProperty of event.properties.filter((item) => item.name === 'EXDATE')) {
    for (const value of dateProperty.value.split(',')) {
      const parsed = parseDateValue({ ...dateProperty, value });
      excluded.add(dateTimeKey(epochFromDate(parsed, zones, warn)));
    }
  }

  const exceptionMap = new Map<string, IcsComponent>();
  for (const exception of exceptions) {
    const recurrenceId = property(exception, 'RECURRENCE-ID');
    if (!recurrenceId) continue;
    const parsed = parseDateValue(recurrenceId);
    const key = dateTimeKey(epochFromDate(parsed, zones, warn));
    if (recurrenceId.params.RANGE) warn('A recurrence series with RANGE=THISANDFUTURE has an exception that applies only to its stated occurrence.');
    exceptionMap.set(key, exception);
  }

  const results: ImportedCalendarEvent[] = [];
  const sorted = [...occurrences.entries()].sort(([a], [b]) => Number(a) - Number(b));
  for (const [key, occurrence] of sorted) {
    if (excluded.has(key)) continue;
    const exception = exceptionMap.get(key);
    if (exception && property(exception, 'STATUS')?.value.toUpperCase() === 'CANCELLED') continue;
    const actual = exception ? parseDateValue(property(exception, 'DTSTART') ?? startProperty) : occurrence;
    const actualStart = epochFromDate(actual, zones, warn);
    if (!rule && (actualStart < horizonStart - 370 * DAY_MS || actualStart > horizonEnd + 370 * DAY_MS)) {
      // Keep single events beyond the expansion window; imported calendars are
      // often used for older plans and should not silently lose their history.
    }
    const actualComponent = exception ?? event;
    const end = exception
      ? getEventEndDate(exception, actual, actualStart, zones, warn)
      : { epoch: actualStart + (endInfo.epoch - startEpoch), allDayDays: endInfo.allDayDays };
    const recurring = rule || event.properties.some(item => item.name === 'RDATE');
    const civilKey = `${dateIdFromCivil(occurrence.civil)}T${timeFromCivil(occurrence.civil)}:${String(occurrence.civil.second).padStart(2, '0')}`;
    const occurrenceKey = !recurring ? 'single' : occurrence.civil.isDate ? `date:${dateIdFromCivil(occurrence.civil)}` : !occurrence.utc && !occurrence.zone ? `floating:${civilKey}` : key;
    results.push(...splitEventAcrossDays(actualComponent, actual, actualStart, end.epoch, end.allDayDays, sourceId, calendarName, uid, occurrenceKey,
      unescapeText(property(actualComponent, 'SUMMARY')?.value || title).trim().slice(0, 180) || title,
      eventDescription(actualComponent).slice(0, 5000)));
    if (results.length > MAX_IMPORTED_EVENTS) throw new Error('This calendar expands to more than 15,000 event entries. Narrow the export before importing.');
  }
  return results;
}

export function parseIcsCalendar(text: string, fileName = 'Imported calendar.ics'): IcsImportResult {
  if (text.length > MAX_FILE_CHARS) throw new Error('This calendar file is too large to import (maximum 5 MB).');
  const calendar = parseComponents(text);
  const calendarName = unescapeText(property(calendar, 'X-WR-CALNAME')?.value || fileName.replace(/\.(ics|ical)$/i, '') || 'Imported calendar').trim().slice(0, 120);
  const sourceId = `ics_${hashText(`${calendarName.toLowerCase()}|${fileName.trim().toLowerCase()}`)}`;
  const zones = zoneDefinitions(calendar);
  const warnings = new Set<string>();
  const events = calendar.children.filter((item) => item.name === 'VEVENT');
  const masters = new Map<string, IcsComponent>();
  const exceptions = new Map<string, IcsComponent[]>();
  let skippedEvents = 0;
  for (const event of events) {
    const uid = property(event, 'UID')?.value.trim();
    if (property(event, 'RECURRENCE-ID')) {
      if (uid) exceptions.set(uid, [...(exceptions.get(uid) ?? []), event]);
      else skippedEvents += 1;
    } else if (property(event, 'STATUS')?.value.toUpperCase() !== 'CANCELLED') {
      const key = uid || `generated-${hashText(`${property(event, 'SUMMARY')?.value || ''}|${property(event, 'DTSTART')?.value || ''}`)}`;
      masters.set(key, event);
    }
  }
  const today = new Date();
  const horizonStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 365).getTime();
  const horizonEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 730).getTime();
  const imported: ImportedCalendarEvent[] = [];
  for (const [uid, event] of masters) {
    try {
      const expanded = expandEvent(event, exceptions.get(uid) ?? [], sourceId, calendarName, zones, warnings, horizonStart, horizonEnd);
      // Infinite rules are materialized for a bounded range. Keep one-off events
      // and their complete date range even when they are outside that window.
      for (const occurrence of expanded) {
        const occurrenceDate = Date.parse(`${occurrence.dateId}T${occurrence.startTime || '00:00'}:00`);
        if (property(event, 'RRULE') && Number.isFinite(occurrenceDate) && (occurrenceDate < horizonStart || occurrenceDate > horizonEnd)) continue;
        imported.push(occurrence);
    if (imported.length > MAX_IMPORTED_EVENTS) throw new Error('This calendar expands to more than 15,000 event entries. Narrow the export before importing.');
      }
    } catch (error) {
      skippedEvents += 1;
      warnings.add(`${unescapeText(property(event, 'SUMMARY')?.value || 'An event').slice(0, 80)}: ${error instanceof Error ? error.message : 'could not be expanded'}`);
    }
  }
  if (exceptions.size && events.some((event) => property(event, 'RECURRENCE-ID'))) {
    const unmatched = [...exceptions.keys()].filter((uid) => !masters.has(uid)).length;
    if (unmatched) warnings.add(`${unmatched} recurrence exception group(s) had no matching master event and were skipped.`);
  }
  if (!events.length) warnings.add('No VEVENT entries were found in this calendar file.');
  if (!imported.length && !skippedEvents && events.length) warnings.add('No events fall in the imported date range. Repeating events are expanded from one year ago through the next two years.');
  return { sourceId, calendarName, events: imported, warnings: [...warnings].slice(0, 30), skippedEvents };
}
