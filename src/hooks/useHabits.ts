// Owns shared live habit state and coordinates habit records with linked task updates.

import { useTasks } from './useTasks';
import type { BlockTaskLinkChange } from '@/utils/blockTaskLinks';
import { useFocusSessions } from './useFocusSessions';
import { manualHabitState, mergeHabitFocusHistory } from '@/utils/focusHabitWork';
import { useHistoricalHabits } from './useHistoricalHabits';
import { resolveHabitLibrary, resolveHabitsForDate, type HabitLibraryRecords } from '@/utils/habitLibrary';
import { useActivityDay } from './useActivityDay';
import { useOptionalDayCycle } from './useDayCycle';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Timestamp, arrayUnion, doc, documentId, getDoc, getDocs, collection, FieldPath, onSnapshot, query, setDoc, where, writeBatch } from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import { getLocalTodayId } from '../utils/localDate';
import { coerceHabitDefinition } from '../utils/habitNormalization';
import { createDefaultSystemHabits, isSystemHabit } from '../utils/dayScheduleTiming';
import { reportNonFatal } from '@/lib/diagnostics';
import type {
  DailyHabits,
  DayTemplate,
  DefaultSleepSettings,
  HabitDefinition,
  HabitHistory,
  HabitState,
  HabitTrackerBackup,
  HabitTemplates,
  NewTimeSegment,
  SegmentTemplate,
  TimeSegment,
} from '../types/habits';

const DEFAULT_SLEEP_SETTINGS: DefaultSleepSettings = {
  enabled: true,
  startTime: '22:30',
  endTime: '06:30',
};

function normalizeDefaultSleep(raw: unknown): DefaultSleepSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_SLEEP_SETTINGS;
  const source = raw as Partial<DefaultSleepSettings>;
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_SLEEP_SETTINGS.enabled,
    startTime: typeof source.startTime === 'string' && source.startTime ? source.startTime : DEFAULT_SLEEP_SETTINGS.startTime,
    endTime: typeof source.endTime === 'string' && source.endTime ? source.endTime : DEFAULT_SLEEP_SETTINGS.endTime,
  };
}

interface UseHabitsReturn {
  savedHabits: HabitDefinition[];
  allHabitRecords: HabitLibraryRecords;
  savedHabitsLoading: boolean;
  savedHabitsError: string | null;
  /** Recurring habits due on the selected day, including its saved historical check-ins. */
  scheduledHabits: HabitDefinition[];
  segments: TimeSegment[];
  /** Read-only overflow segments from the previous day whose `endsNextDay` overnight portion lands on this day. */
  previousDaySegments: TimeSegment[];
  allDayHabits: HabitDefinition[];
  wishlistHabits: string[];
  segmentTemplates: SegmentTemplate[];
  dayTemplates: DayTemplate[];
  historyLogs: HabitHistory;
  defaultSleep: DefaultSleepSettings;
  loading: boolean;
  templatesLoading: boolean;
  error: string | null;
  createSegment: (segment: NewTimeSegment, links?: BlockTaskLinkChange[]) => Promise<void>;
  updateSegment: (id: string, updates: Partial<TimeSegment>, links?: BlockTaskLinkChange[]) => Promise<void>;
  updateSegmentPlacement: (dateId: string, expected: TimeSegment, updates: Pick<TimeSegment, 'startTime' | 'endTime' | 'endsNextDay'>) => Promise<void>;
  deleteSegment: (id: string) => Promise<void>;
  deleteSegmentOnDate: (id: string, targetDate: string) => Promise<void>;
  addHabit: (segmentId: string, habit: string) => Promise<void>;
  removeHabit: (segmentId: string, habitIndex: number) => Promise<void>;
  addAllDayHabit: (habit: HabitDefinition) => Promise<void>;
  removeAllDayHabit: (habitId: string) => Promise<void>;
  editHabit: (habitId: string, updates: Omit<Partial<HabitDefinition>, 'id' | 'type'>) => Promise<void>;
  reorderHabits: (orderedIds: string[]) => Promise<void>;
  resetHabitOrder: () => Promise<void>;
  archiveHabit: (habitId: string) => Promise<void>;
  unarchiveHabit: (habitId: string) => Promise<void>;
  deleteHabit: (habitId: string) => Promise<void>;
  updateHabitState: (segmentId: string, habitId: string, state: HabitState) => Promise<void>;
  updateAllDayHabitState: (habitId: string, state: HabitState) => Promise<void>;
  updateHistoryState: (habitId: string, date: string, state: HabitState) => Promise<void>;
  addWishlistHabit: (habit: string) => Promise<void>;
  removeWishlistHabit: (habitIndex: number) => Promise<void>;
  saveSegmentTemplate: (segment: NewTimeSegment, templateName?: string) => Promise<void>;
  saveDayTemplate: (name: string) => Promise<void>;
  applySegmentTemplate: (template: SegmentTemplate) => Promise<void>;
  applyDayTemplate: (template: DayTemplate) => Promise<void>;
  deleteSegmentTemplate: (id: string) => Promise<void>;
  deleteDayTemplate: (id: string) => Promise<void>;
  updateDefaultSleepSettings: (updates: Partial<DefaultSleepSettings>) => Promise<void>;
  moveSegmentToTomorrow: (id: string) => Promise<void>;
  extendSegmentToNextDay: (id: string) => Promise<void>;
  splitSegment: (id: string) => Promise<void>;
  duplicateSegment: (id: string) => Promise<void>;
  exportBackup: () => HabitTrackerBackup;
  restoreBackup: (backup: unknown) => Promise<void>;
}

/** Parses "HH:MM" into minutes since midnight; falls back to 0 for malformed input. */
function timeToMinutesSafe(time: string): number {
  const [hour, minute] = (time ?? '').split(':').map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return 0;
  return hour * 60 + minute;
}

/** Shifts a "yyyy-MM-dd" date id by a number of days (negative to go back). */
function shiftDateId(dateId: string, days: number): string {
  const [year, month, day] = dateId.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayId(): string {
  return getLocalTodayId();
}

/** Reads segment blocks for a visible calendar range via one bounded range listener. */
export function useScheduleSegments(dateIds: string[]): Record<string, TimeSegment[]> {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const dateKey = [...new Set(dateIds)].sort().join('|');
  const sortedUniqueDates = useMemo(() => (dateKey ? dateKey.split('|') : []), [dateKey]);
  const cacheKey = `habits:schedule:${dateKey}` as const;
  const cached = uid && dateKey ? localCache.get<Record<string, TimeSegment[]>>(uid, cacheKey) : null;
  const [segmentsByDate, setSegmentsByDate] = useState<Record<string, TimeSegment[]>>(cached ?? {});

  useEffect(() => {
    if (!uid || sortedUniqueDates.length === 0) {
      setSegmentsByDate({});
      return;
    }

    const currentCache = localCache.get<Record<string, TimeSegment[]>>(uid, cacheKey) ?? {};
    setSegmentsByDate(currentCache);
    const requested = new Set(sortedUniqueDates);
    const minDate = sortedUniqueDates[0];
    const maxDate = sortedUniqueDates[sortedUniqueDates.length - 1];
    let pendingFlush = false;
    let active = true;
    let latest: Record<string, TimeSegment[]> = { ...currentCache };

    const scheduleFlush = () => {
      if (pendingFlush || !active) return;
      pendingFlush = true;
      queueMicrotask(() => {
        pendingFlush = false;
        if (!active) return;
        const snapshotCopy = { ...latest };
        setSegmentsByDate(snapshotCopy);
        localCache.set(uid, cacheKey, snapshotCopy);
      });
    };

    const parseSafeSegments = (raw: unknown): TimeSegment[] => (
      Array.isArray(raw)
        ? raw.filter((item): item is TimeSegment => Boolean(
            item && typeof item === 'object' && typeof item.id === 'string' &&
            typeof item.name === 'string' && typeof item.startTime === 'string' &&
            typeof item.endTime === 'string'
          ))
        : []
    );

    // Single-day requests stay on doc() for minimal overhead; multi-day ranges use one range query.
    if (sortedUniqueDates.length === 1) {
      const dateId = sortedUniqueDates[0];
      const unsubscribe = onSnapshot(
        doc(db, 'users', uid, 'dailyHabits', dateId),
        (snapshot) => {
          latest = { ...latest, [dateId]: parseSafeSegments(snapshot.data()?.segments) };
          scheduleFlush();
        },
        (error) => console.warn(`[useScheduleSegments] Could not load ${dateId}`, error),
      );
      return () => { active = false; unsubscribe(); };
    }

    const spanMs = Date.parse(`${maxDate}T12:00:00Z`) - Date.parse(`${minDate}T12:00:00Z`);
    const spanDays = Number.isFinite(spanMs) ? Math.round(spanMs / 86_400_000) + 1 : 0;
    const isSparseWideSpan = spanDays > 45 && sortedUniqueDates.length * 2 < spanDays;

    if (isSparseWideSpan) {
      const next: Record<string, TimeSegment[]> = {};
      for (const id of sortedUniqueDates) next[id] = [];
      latest = next;
      const unsubscribers = sortedUniqueDates.map((dateId) =>
        onSnapshot(
          doc(db, 'users', uid, 'dailyHabits', dateId),
          (snapshot) => {
            latest = { ...latest, [dateId]: parseSafeSegments(snapshot.data()?.segments) };
            scheduleFlush();
          },
          (error) => console.warn(`[useScheduleSegments] Could not load ${dateId}`, error),
        ),
      );
      return () => {
        active = false;
        unsubscribers.forEach((unsub) => unsub());
      };
    }

    const rangeQuery = query(
      collection(db, 'users', uid, 'dailyHabits'),
      where(documentId(), '>=', minDate),
      where(documentId(), '<=', maxDate),
    );
    const unsubscribe = onSnapshot(
      rangeQuery,
      (snapshot) => {
        const next: Record<string, TimeSegment[]> = {};
        for (const id of sortedUniqueDates) next[id] = [];
        for (const docSnap of snapshot.docs) {
          if (!requested.has(docSnap.id)) continue;
          next[docSnap.id] = parseSafeSegments(docSnap.data()?.segments);
        }
        latest = next;
        scheduleFlush();
      },
      (error) => console.warn(`[useScheduleSegments] Could not load range ${minDate}..${maxDate}`, error),
    );

    return () => { active = false; unsubscribe(); };
  }, [uid, cacheKey, dateKey]);

  return segmentsByDate;
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function createSegmentId(): string {
  return createId('seg');
}

function createHabitId(): string {
  return createId('habit');
}

function createHabitFromName(name: string): HabitDefinition {
  return {
    id: createHabitId(),
    name: name.trim(),
    type: 'checkmark',
    allowSkipDays: false,
    skipDays: [],
    schedule: { type: 'daily' },
    archivedAt: null,
    createdAt: Timestamp.now(),
  };
}

function normalizeBacklogTracking(raw: unknown): HabitDefinition['backlogTracking'] {
  if (!raw || typeof raw !== 'object') return { enabled: false };
  const source = raw as Partial<HabitDefinition['backlogTracking']>;
  return {
    enabled: Boolean(source?.enabled),
    enabledSince: typeof source?.enabledSince === 'string' ? source.enabledSince : undefined,
    countSkippedDays: Boolean(source?.countSkippedDays),
    baselineBacklog: typeof source?.baselineBacklog === 'number' ? source.baselineBacklog : undefined,
    baselineDate: typeof source?.baselineDate === 'string' ? source.baselineDate : undefined,
  };
}

function normalizeHabit(habit: unknown): HabitDefinition | null {
  if (typeof habit === 'string') {
    return coerceHabitDefinition(habit);
  }

  if (!habit || typeof habit !== 'object') return null;
  const source = habit as Partial<HabitDefinition>;
  const name = typeof source.name === 'string' ? source.name.trim() : '';
  if (!name) return null;

  const type = source.type === 'numerical' || source.type === 'time_based' ? source.type : 'checkmark';

  return {
    id: typeof source.id === 'string' ? source.id : coerceHabitDefinition(source)!.id,
    name,
    type,
    unit: typeof source.unit === 'string' && source.unit.trim() ? source.unit.trim() : undefined,
    targetAtLeast: typeof source.targetAtLeast === 'number' ? source.targetAtLeast : undefined,
    targetAtMost: typeof source.targetAtMost === 'number' ? source.targetAtMost : undefined,
    targetOperator: source.targetOperator === 'at_most' ? 'at_most' : source.targetOperator === 'at_least' ? 'at_least' : undefined,
    targetFocusMinutes: typeof source.targetFocusMinutes === 'number' ? source.targetFocusMinutes : undefined,
    expectedMinutes: typeof source.expectedMinutes === 'number' && Number.isFinite(source.expectedMinutes) && source.expectedMinutes > 0 ? source.expectedMinutes : undefined,
    notes: typeof source.notes === 'string' ? source.notes.trim().slice(0, 2000) : undefined,
    icon: typeof source.icon === 'string' ? source.icon : undefined,
    sortOrder: typeof source.sortOrder === 'number' && Number.isFinite(source.sortOrder) ? source.sortOrder : undefined,
    categoryId: typeof source.categoryId === 'string' ? source.categoryId : undefined,
    minimumTarget: typeof source.minimumTarget === 'number' ? source.minimumTarget : undefined,
    showInHeader: Boolean(source.showInHeader),
    trackStreaks: source.trackStreaks !== false,
    allowSkipDays: Boolean(source.allowSkipDays),
    skipDays: Array.isArray(source.skipDays)
      ? source.skipDays.filter((day): day is number => typeof day === 'number')
      : [],
    backlogTracking: normalizeBacklogTracking(source.backlogTracking),
    schedule:
      source.schedule && typeof source.schedule === 'object'
        ? {
            type:
              source.schedule.type === 'weekly_frequency' ||
              source.schedule.type === 'specific_days' ||
              source.schedule.type === 'interval'
                ? source.schedule.type
                : 'daily',
            targetCount:
              typeof source.schedule.targetCount === 'number'
                ? source.schedule.targetCount
                : undefined,
            daysOfWeek: Array.isArray(source.schedule.daysOfWeek)
              ? source.schedule.daysOfWeek.filter((day): day is number => typeof day === 'number')
              : undefined,
            intervalPeriod:
              typeof source.schedule.intervalPeriod === 'number'
                ? source.schedule.intervalPeriod
                : undefined,
            anchorDate:
              typeof source.schedule.anchorDate === 'string'
                ? source.schedule.anchorDate
                : undefined,
          }
        : { type: 'daily' },
    archivedAt: source.archivedAt === undefined ? null : source.archivedAt,
    createdOnDate: typeof source.createdOnDate === 'string' ? source.createdOnDate : undefined,
    archivedOnDate: typeof source.archivedOnDate === 'string' ? source.archivedOnDate : null,
    restDays: Array.isArray(source.restDays) ? source.restDays.filter((day): day is string => typeof day === 'string') : undefined,
    isSystemHabit: source.isSystemHabit ? true : undefined,
    systemHabitKind:
      source.systemHabitKind === 'start_on_time' || source.systemHabitKind === 'end_on_time'
        ? source.systemHabitKind
        : undefined,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  };
}

function normalizeHistory(history: unknown): HabitHistory {
  if (!history || typeof history !== 'object') return {};

  return Object.entries(history as Record<string, unknown>).reduce<HabitHistory>(
    (acc, [habitId, rawEntries]) => {
      if (!rawEntries || typeof rawEntries !== 'object') return acc;

      const entries = Object.entries(rawEntries as Record<string, unknown>).reduce<Record<string, HabitState>>(
        (dateAcc, [date, rawState]) => {
          const state = rawState && typeof rawState === 'object' ? rawState as Partial<HabitState> : {};
          const status =
            state.status === 'finished' || state.status === 'skipped'
              ? state.status
              : 'pending';
          dateAcc[date] = { status, ...(typeof state.value === 'number' ? { value: state.value } : {}), ...(typeof state.updatedAt === 'string' ? { updatedAt: state.updatedAt } : {}) };
          return dateAcc;
        },
        {}
      );

      acc[habitId] = entries;
      return acc;
    },
    {}
  );
}

function cleanHabitState(state: HabitState): HabitState {
  return { status: state.status, ...(typeof state.value === 'number' ? { value: state.value } : {}), ...(state.updatedAt ? { updatedAt: state.updatedAt } : {}) };
}

function cleanHabitDefinitionForFirestore(habit: HabitDefinition): Record<string, unknown> {
  const nextHabit: Record<string, unknown> = {
    id: habit.id,
    name: habit.name,
    type: habit.type,
    allowSkipDays: Boolean(habit.allowSkipDays),
    skipDays: Array.isArray(habit.skipDays) ? habit.skipDays.filter((day): day is number => typeof day === 'number') : [],
    archivedAt: habit.archivedAt ?? null,
    showInHeader: Boolean(habit.showInHeader),
    trackStreaks: habit.trackStreaks !== false,
  };
  if (typeof habit.sortOrder === 'number' && Number.isFinite(habit.sortOrder)) nextHabit.sortOrder = habit.sortOrder;
  if (habit.expectedMinutes && habit.expectedMinutes > 0) nextHabit.expectedMinutes = habit.expectedMinutes;
  if (habit.notes?.trim()) nextHabit.notes = habit.notes.trim().slice(0, 2000);
  if (typeof habit.unit === 'string' && habit.unit.trim()) nextHabit.unit = habit.unit.trim();
  if (typeof habit.categoryId === 'string' && habit.categoryId.trim()) nextHabit.categoryId = habit.categoryId.trim();
  if (typeof habit.minimumTarget === 'number') nextHabit.minimumTarget = habit.minimumTarget;
  if (typeof habit.icon === 'string' && habit.icon.trim()) nextHabit.icon = habit.icon.trim();
  if (habit.targetOperator) nextHabit.targetOperator = habit.targetOperator;
  if (habit.createdAt) nextHabit.createdAt = habit.createdAt;
  if (habit.updatedAt) nextHabit.updatedAt = habit.updatedAt;
  if (habit.createdOnDate) nextHabit.createdOnDate = habit.createdOnDate;
  nextHabit.archivedOnDate = habit.archivedOnDate ?? null;
  if (habit.restDays) nextHabit.restDays = habit.restDays;
  if (habit.isSystemHabit) nextHabit.isSystemHabit = true;
  if (habit.systemHabitKind) nextHabit.systemHabitKind = habit.systemHabitKind;

  const schedule = habit.schedule ?? { type: 'daily' as const };
  const nextSchedule: Record<string, unknown> = { type: schedule.type };
  if (typeof schedule.targetCount === 'number') nextSchedule.targetCount = schedule.targetCount;
  if (Array.isArray(schedule.daysOfWeek)) {
    nextSchedule.daysOfWeek = schedule.daysOfWeek.filter((day): day is number => typeof day === 'number');
  }
  if (typeof schedule.intervalPeriod === 'number') nextSchedule.intervalPeriod = schedule.intervalPeriod;
  if (typeof schedule.anchorDate === 'string') nextSchedule.anchorDate = schedule.anchorDate;
  nextHabit.schedule = nextSchedule;

  if (habit.type === 'numerical') {
    if (typeof habit.targetAtLeast === 'number') nextHabit.targetAtLeast = habit.targetAtLeast;
    if (typeof habit.targetAtMost === 'number') nextHabit.targetAtMost = habit.targetAtMost;

    if (habit.backlogTracking?.enabled) {
      const tracking: Record<string, unknown> = { enabled: true };
      if (typeof habit.backlogTracking.enabledSince === 'string') tracking.enabledSince = habit.backlogTracking.enabledSince;
      if (habit.backlogTracking.countSkippedDays) tracking.countSkippedDays = true;
      if (typeof habit.backlogTracking.baselineBacklog === 'number') tracking.baselineBacklog = habit.backlogTracking.baselineBacklog;
      if (typeof habit.backlogTracking.baselineDate === 'string') tracking.baselineDate = habit.backlogTracking.baselineDate;
      nextHabit.backlogTracking = tracking;
    } else {
      nextHabit.backlogTracking = { enabled: false };
    }
  } else if (habit.type === 'time_based' && typeof habit.targetFocusMinutes === 'number') {
    nextHabit.targetFocusMinutes = habit.targetFocusMinutes;
  }

  return nextHabit;
}

function cleanSegmentForFirestore(segment: TimeSegment): Record<string, unknown> {
  return {
    id: segment.id,
    ...(segment.sourceTemplateId ? { sourceTemplateId: segment.sourceTemplateId } : {}),
    name: segment.name,
    startTime: segment.startTime,
    endTime: segment.endTime,
    habits: segment.habits
      .filter((habit): habit is HabitDefinition => Boolean(habit))
      .map(cleanHabitDefinitionForFirestore),
    goalIds: segment.goalIds ?? [],
    createdAt: segment.createdAt,
    ...(segment.isLogged ? { isLogged: true } : {}),
    ...(segment.isDefaultSleep ? { isDefaultSleep: true } : {}),
    ...(segment.endsNextDay ? { endsNextDay: true } : {}),
    ...(segment.isLogged ? { description: segment.description ?? '' } : {}),
    ...(segment.notes ? { notes: segment.notes } : {}),
  };
}

function cleanSegmentTemplateForFirestore(template: SegmentTemplate): Record<string, unknown> {
  return {
    id: template.id,
    name: template.name,
    startTime: template.startTime,
    endTime: template.endTime,
    ...(template.endsNextDay ? { endsNextDay: true } : {}),
    habits: normalizeHabits(template.habits).map(cleanHabitDefinitionForFirestore),
    goalIds: template.goalIds ?? [],
    createdAt: template.createdAt,
  };
}

function cleanDayTemplateForFirestore(template: DayTemplate): Record<string, unknown> {
  return {
    id: template.id,
    name: template.name,
    segments: template.segments.map((segment) => cleanSegmentTemplateForFirestore(segment)),
    allDayHabits: normalizeHabits(template.allDayHabits).map(cleanHabitDefinitionForFirestore),
    wishlistHabits: (template.wishlistHabits ?? []).filter((habit): habit is string => typeof habit === 'string'),
    createdAt: template.createdAt,
  };
}

function cleanDailyHabitsPayload(
  date: string,
  nextSegments: TimeSegment[],
  nextWishlistHabits: string[],
  nextAllDayHabits: HabitDefinition[]
): Record<string, unknown> {
  return {
    date,
    segments: nextSegments.map(cleanSegmentForFirestore),
    allDayHabits: nextAllDayHabits.map(cleanHabitDefinitionForFirestore),
    wishlistHabits: nextWishlistHabits.filter((habit): habit is string => typeof habit === 'string'),
    updatedAt: Timestamp.now(),
  };
}

function cleanHistoryLogs(history: HabitHistory): HabitHistory {
  return Object.entries(history).reduce<HabitHistory>((acc, [habitId, entries]) => {
    acc[habitId] = Object.entries(entries ?? {}).reduce<Record<string, HabitState>>((dateAcc, [date, state]) => {
      dateAcc[date] = cleanHabitState(state);
      return dateAcc;
    }, {});
    return acc;
  }, {});
}

function normalizeHabits(habits: unknown): HabitDefinition[] {
  if (!Array.isArray(habits)) return [];
  return habits.map(normalizeHabit).filter((habit): habit is HabitDefinition => Boolean(habit));
}

function resetHabitState(habit: HabitDefinition): HabitDefinition {
  return {
    ...habit,
    archivedAt: null,
  };
}

function normalizeSegment(segment: unknown): TimeSegment | null {
  if (!segment || typeof segment !== 'object') return null;
  const source = segment as Partial<TimeSegment>;
  if (!source.name || !source.startTime || !source.endTime) return null;

  return {
    id: typeof source.id === 'string' ? source.id : createSegmentId(),
    ...(source.sourceTemplateId ? { sourceTemplateId: source.sourceTemplateId } : {}),
    name: source.name,
    startTime: source.startTime,
    endTime: source.endTime,
    habits: normalizeHabits(source.habits),
    goalIds: Array.isArray(source.goalIds) ? source.goalIds.filter((id): id is string => typeof id === 'string') : [],
    createdAt: source.createdAt ?? Timestamp.now(),
    ...(source.isLogged === true ? { isLogged: true } : {}),
    ...(source.isDefaultSleep === true ? { isDefaultSleep: true } : {}),
    ...(source.endsNextDay === true ? { endsNextDay: true } : {}),
    ...(typeof source.description === 'string' && source.description ? { description: source.description } : {}),
    ...(typeof source.notes === 'string' && source.notes ? { notes: source.notes } : {}),
  };
}

function normalizeSegments(segments: unknown): TimeSegment[] {
  if (!Array.isArray(segments)) return [];
  return segments
    .map(normalizeSegment)
    .filter((segment): segment is TimeSegment => Boolean(segment));
}

function sortSegments(segments: TimeSegment[]): TimeSegment[] {
  return [...segments].sort((a, b) => {
    if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
    return a.endTime.localeCompare(b.endTime);
  });
}

/**
 * Ensures no habit in `habits` collides with an id already in `seenIds` (which is mutated as
 * ids get claimed) — reassigning a fresh id only on an actual collision. historyLogs is keyed
 * by habitId + date with no segmentId (see duplicateSegment above), so two same-day habit
 * instances sharing an id would silently share one completion state: checking one off would
 * also, incorrectly, check off the other. Leaving non-colliding ids untouched matters just as
 * much — that's what lets a template's habit keep its accumulated history/streak when it
 * reappears on a NEW day, which is the whole point of reusing a template.
 */
function dedupeHabitIds(habits: HabitDefinition[], seenIds: Set<string>): HabitDefinition[] {
  return habits.map((habit) => {
    if (seenIds.has(habit.id)) {
      const deduped = { ...habit, id: createHabitId() };
      seenIds.add(deduped.id);
      return deduped;
    }
    seenIds.add(habit.id);
    return habit;
  });
}

function templateToSegment(template: SegmentTemplate, seenIds: Set<string>): TimeSegment {
  return {
    id: createSegmentId(),
    sourceTemplateId: template.id,
    name: template.name,
    startTime: template.startTime,
    endTime: template.endTime,
    ...(template.endsNextDay ? { endsNextDay: true } : {}),
    habits: dedupeHabitIds(normalizeHabits(template.habits).map(resetHabitState), seenIds),
    goalIds: template.goalIds ?? [],
    createdAt: Timestamp.now(),
  };
}

/** Set enabled to false when a closed screen should release habit listeners. */
export function useHabits(selectedDateId?: string, enabled = true): UseHabitsReturn {
  const { saveBlockWithTaskLinks, getTasksForDate } = useTasks();
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const dateId = selectedDateId ?? todayId;
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const cacheKey = `habits:${dateId}` as const;
  const cached = uid ? localCache.get<TimeSegment[]>(uid, cacheKey) : null;
  const dayScope = `${uid}:${dateId}`;
  const currentDayScope = useRef(dayScope);
  currentDayScope.current = dayScope;
  const [loadedDayScope, setLoadedDayScope] = useState<string | null>(cached !== null ? dayScope : null);
  const cachedTemplates = uid ? localCache.get<HabitTemplates>(uid, 'habitTemplates') : null;
  const historical = useHistoricalHabits(uid, enabled);
  const [definitionsUid, setDefinitionsUid] = useState(uid);
  const [habitDefinitions, setHabitDefinitions] = useState<HabitLibraryRecords>(cachedTemplates?.habitDefinitions ?? {});

  const [segments, setSegments] = useState<TimeSegment[]>(sortSegments(normalizeSegments(cached)));
  const [previousDaySegments, setPreviousDaySegments] = useState<TimeSegment[]>([]);
  const [allDayHabits, setAllDayHabits] = useState<HabitDefinition[]>([]);
  const [wishlistHabits, setWishlistHabits] = useState<string[]>([]);
  const [segmentTemplates, setSegmentTemplates] = useState<SegmentTemplate[]>(cachedTemplates?.segmentTemplates ?? []);
  const [dayTemplates, setDayTemplates] = useState<DayTemplate[]>(cachedTemplates?.dayTemplates ?? []);
  const { habitCredits } = useFocusSessions();
  const [historyLogs, setHistoryLogs] = useState<HabitHistory>(normalizeHistory(cachedTemplates?.historyLogs));
  const effectiveHistory = useMemo(() => mergeHabitFocusHistory(historyLogs, habitCredits), [historyLogs, habitCredits]);
  const [defaultSleep, setDefaultSleep] = useState<DefaultSleepSettings>(normalizeDefaultSleep(cachedTemplates?.defaultSleep));
  const [systemHabitsSeeded, setSystemHabitsSeeded] = useState<boolean>(Boolean(cachedTemplates?.systemHabitsSeeded));
  const [templatesSnapshotConfirmedUid, setTemplatesSnapshotConfirmedUid] = useState<string>('');
  const seededSystemForUidRef = useRef<string>('');
  const [loading, setLoading] = useState(cached === null);
  const [templatesLoading, setTemplatesLoading] = useState(cachedTemplates === null);
  const [error, setError] = useState<string | null>(null);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const savedHabits = useMemo(() => resolveHabitLibrary(historical.habits, [
    ...(loadedDayScope === dayScope ? [...allDayHabits, ...segments.flatMap(segment => segment.habits)] : []),
    ...(definitionsUid === uid ? [
      ...segmentTemplates.flatMap(template => template.habits),
      ...dayTemplates.flatMap(template => [...(template.allDayHabits ?? []), ...template.segments.flatMap(segment => segment.habits)]),
    ] : []),
  ], definitionsUid === uid ? habitDefinitions : {}), [historical.habits, allDayHabits, segments, segmentTemplates, dayTemplates, habitDefinitions, definitionsUid, uid, loadedDayScope, dayScope]);
  const scheduledHabits = useMemo(() => resolveHabitsForDate(savedHabits,
    loadedDayScope === dayScope ? [...allDayHabits, ...segments.flatMap(segment => segment.habits)] : [],
    definitionsUid === uid ? habitDefinitions : {}, definitionsUid === uid ? effectiveHistory : {}, dateId, todayId),
  [savedHabits, allDayHabits, segments, loadedDayScope, dayScope, habitDefinitions, definitionsUid, uid, effectiveHistory, dateId, todayId]);

  /** null = not yet confirmed by Firestore; false = this day's doc has never been created (safe to seed defaults). */
  const [dayDocExists, setDayDocExists] = useState<boolean | null>(null);

  useEffect(() => {
    if (!uid || !enabled) {
      setSegments([]);
      setAllDayHabits([]);
      setWishlistHabits([]);
      setLoadedDayScope(null);
      setLoading(false);
      setDayDocExists(null);
      return;
    }

    setDayDocExists(null);
    const freshCached = localCache.get<TimeSegment[]>(uid, cacheKey);
    const freshCachedDaily = localCache.get<DailyHabits>(uid, `${cacheKey}:daily`);
    if (freshCached !== null) {
      setLoadedDayScope(dayScope);
      setSegments(sortSegments(normalizeSegments(freshCached)));
      setAllDayHabits(normalizeHabits(freshCachedDaily?.allDayHabits));
      setWishlistHabits(freshCachedDaily?.wishlistHabits ?? []);
      setLoading(false);
    } else {
      setLoadedDayScope(null);
      setSegments([]);
      setAllDayHabits([]);
      setWishlistHabits([]);
      setLoading(true);
    }

    const habitsRef = doc(db, 'users', uid, 'dailyHabits', dateId);
    const unsubscribe = onSnapshot(
      habitsRef,
      (snapshot) => {
        if (currentDayScope.current !== dayScope) return;
        const data = snapshot.data() as DailyHabits | undefined;
        setLoadedDayScope(dayScope);
        const fetched = sortSegments(normalizeSegments(data?.segments));
        const fetchedAllDayHabits = normalizeHabits(data?.allDayHabits);
        setSegments(fetched);
        setAllDayHabits(fetchedAllDayHabits);
        setWishlistHabits(data?.wishlistHabits ?? []);
        setDayDocExists(snapshot.exists());
        localCache.set(uid, cacheKey, fetched);
        localCache.set(uid, `${cacheKey}:daily`, {
          date: dateId,
          segments: fetched,
          allDayHabits: fetchedAllDayHabits,
          wishlistHabits: data?.wishlistHabits ?? [],
          updatedAt: data?.updatedAt,
        });
        setLoading(false);
        setError(null);
      },
      (err) => {
        if (currentDayScope.current !== dayScope) return;
        console.error('[useHabits] Firestore listener error:', err);
        setError('Failed to load habits. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid, dateId, cacheKey, enabled]);

  // Read-only listener on the previous day's doc, surfacing only its overnight-overflow
  // segments (endsNextDay: true) so today's grid can render the tail end of an overnight block.
  useEffect(() => {
    if (!uid || !enabled) {
      setPreviousDaySegments([]);
      return;
    }

    const previousDayId = shiftDateId(dateId, -1);
    const previousRef = doc(db, 'users', uid, 'dailyHabits', previousDayId);
    const unsubscribe = onSnapshot(
      previousRef,
      (snapshot) => {
        const data = snapshot.data() as DailyHabits | undefined;
        const overflow = sortSegments(normalizeSegments(data?.segments)).filter(
          (segment) => segment.endsNextDay
        );
        setPreviousDaySegments(overflow);
      },
      (err) => {
        console.error('[useHabits] Previous-day listener error:', err);
      }
    );

    return () => unsubscribe();
  }, [uid, dateId, enabled]);

  useEffect(() => {
    if (!uid || !enabled) {
      setDefinitionsUid(uid);
      setHabitDefinitions({});
      setSegmentTemplates([]);
      setDayTemplates([]);
      setHistoryLogs({});
      setDefaultSleep(DEFAULT_SLEEP_SETTINGS);
      setSystemHabitsSeeded(false);
      setTemplatesSnapshotConfirmedUid('');
      seededSystemForUidRef.current = '';
      setTemplatesLoading(false);
      setTemplatesError(null);
      return;
    }

    const freshCached = localCache.get<HabitTemplates>(uid, 'habitTemplates');
    setTemplatesError(null);
    setDefinitionsUid(uid);
    setHabitDefinitions(freshCached?.habitDefinitions ?? {});
    setSystemHabitsSeeded(Boolean(freshCached?.systemHabitsSeeded));
    if (freshCached !== null) {
      setSegmentTemplates(freshCached.segmentTemplates ?? []);
      setDayTemplates(freshCached.dayTemplates ?? []);
      setHistoryLogs(normalizeHistory(freshCached.historyLogs));
      setDefaultSleep(normalizeDefaultSleep(freshCached.defaultSleep));
      setTemplatesLoading(false);
    } else {
      setTemplatesLoading(true);
    }

    const templatesRef = doc(db, 'users', uid, 'habitTemplates', 'main');
    const unsubscribe = onSnapshot(
      templatesRef,
      (snapshot) => {
        const data = snapshot.data() as HabitTemplates | undefined;
        const nextTemplates: HabitTemplates = {
          habitDefinitions: data?.habitDefinitions ?? {},
          segmentTemplates: data?.segmentTemplates ?? [],
          dayTemplates: data?.dayTemplates ?? [],
          historyLogs: normalizeHistory(data?.historyLogs),
          defaultSleep: normalizeDefaultSleep(data?.defaultSleep),
          systemHabitsSeeded: Boolean(data?.systemHabitsSeeded),
          updatedAt: data?.updatedAt,
        };
        setHabitDefinitions(nextTemplates.habitDefinitions ?? {});
        setSegmentTemplates(nextTemplates.segmentTemplates);
        setDayTemplates(nextTemplates.dayTemplates);
        setHistoryLogs(nextTemplates.historyLogs ?? {});
        setDefaultSleep(nextTemplates.defaultSleep ?? DEFAULT_SLEEP_SETTINGS);
        setSystemHabitsSeeded(Boolean(nextTemplates.systemHabitsSeeded));
        setTemplatesSnapshotConfirmedUid(uid);
        localCache.set(uid, 'habitTemplates', nextTemplates);
        setTemplatesLoading(false);
        setTemplatesError(null);
      },
      (err) => {
        console.error('[useHabits] Template listener error:', err);
        setTemplatesError('Failed to load habit templates. Please try again.');
        setTemplatesLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid, enabled]);

  useEffect(() => {
    if (!enabled || !uid || templatesSnapshotConfirmedUid !== uid) return;
    if (seededSystemForUidRef.current === uid) return;
    seededSystemForUidRef.current = uid;
    if (systemHabitsSeeded) return;

    const defaults = createDefaultSystemHabits(todayId, new Date().toISOString());
    const missing = Object.entries(defaults).filter(([id]) => !habitDefinitions[id]);
    if (missing.length === 0) {
      void setDoc(doc(db, 'users', uid, 'habitTemplates', 'main'), { systemHabitsSeeded: true }, { merge: true }).catch((err) => {
        reportNonFatal('useHabits.markSystemHabitsSeeded', err);
      });
      return;
    }
    const cleanedMissing = Object.fromEntries(
      missing.map(([id, def]) => [id, cleanHabitDefinitionForFirestore(def)])
    );
    void setDoc(
      doc(db, 'users', uid, 'habitTemplates', 'main'),
      { systemHabitsSeeded: true, habitDefinitions: cleanedMissing, updatedAt: Timestamp.now() },
      { merge: true }
    ).catch((err) => {
      console.warn('[useHabits] Failed to seed built-in Start/End On Time habits:', err);
    });
  }, [uid, enabled, templatesSnapshotConfirmedUid, systemHabitsSeeded, habitDefinitions, todayId]);

  const persistDailyHabits = async (
    nextSegments: TimeSegment[],
    nextWishlistHabits = wishlistHabits,
    nextAllDayHabits = allDayHabits,
    newDefinitions: HabitDefinition[] = []
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    if (currentDayScope.current !== dayScope || loadedDayScope !== dayScope || loading) throw new Error('The selected day changed or is still loading. Please try again once it finishes loading.');

    const sorted = sortSegments(nextSegments);
    const habitsRef = doc(db, 'users', uid, 'dailyHabits', dateId);
    const payload = cleanDailyHabitsPayload(dateId, sorted, nextWishlistHabits, nextAllDayHabits);
    const batch = writeBatch(db);
    batch.set(habitsRef, payload, { merge: true });
    const definitions = Object.fromEntries(newDefinitions.filter(habit => !habitDefinitions[habit.id]).map(habit => [habit.id, cleanHabitDefinitionForFirestore(habit)]));
    if (Object.keys(definitions).length) batch.set(doc(db, 'users', uid, 'habitTemplates', 'main'), { habitDefinitions: definitions }, { merge: true });
    await batch.commit();
  };

  const persistTemplates = async (
    nextSegmentTemplates = segmentTemplates,
    nextDayTemplates = dayTemplates,
    nextHistoryLogs = historyLogs,
    nextDefaultSleep = defaultSleep
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');

    const cleanedHistoryLogs = cleanHistoryLogs(nextHistoryLogs);
    const nextTemplates: HabitTemplates = {
      habitDefinitions,
      segmentTemplates: nextSegmentTemplates,
      dayTemplates: nextDayTemplates,
      historyLogs: cleanedHistoryLogs,
      defaultSleep: nextDefaultSleep,
      systemHabitsSeeded,
      updatedAt: Timestamp.now(),
    };
    const templatesRef = doc(db, 'users', uid, 'habitTemplates', 'main');
    await setDoc(
      templatesRef,
      {
        segmentTemplates: nextSegmentTemplates.map(cleanSegmentTemplateForFirestore),
        dayTemplates: nextDayTemplates.map(cleanDayTemplateForFirestore),
        historyLogs: cleanedHistoryLogs,
        defaultSleep: nextDefaultSleep,
        updatedAt: nextTemplates.updatedAt,
      },
      { merge: true }
    );
    // The durable document subscription updates the templates and cache for
    // this workspace, including changes committed by another window.
  };

  /**
   * Writes to BOTH the day's `dailyHabits/{dateId}` doc and the shared `habitTemplates/main`
   * doc in a single atomic Firestore batch. Used whenever a single logical edit (e.g. toggling
   * a habit's backlog tracking) needs to update the same habit id everywhere it lives —
   * `persistDailyHabits` and `persistTemplates` used to be called back-to-back as two separate
   * writes, which left a window where a dropped connection or failed second write could commit
   * the change to one document but not the other. The next read from whichever doc missed the
   * write (e.g. re-applying a segment template) would then show the old, un-toggled state —
   * looking exactly like the flag "reverting" on its own. Batching removes that window: both
   * writes land together, or neither does.
   */
  const persistHabitsAndTemplates = async (
    nextSegments: TimeSegment[],
    nextWishlistHabits: string[],
    nextAllDayHabits: HabitDefinition[],
    nextSegmentTemplates: SegmentTemplate[] = segmentTemplates,
    nextDayTemplates: DayTemplate[] = dayTemplates,
    nextHistoryLogs: HabitHistory = historyLogs,
    nextDefaultSleep: DefaultSleepSettings = defaultSleep,
    addLinkedHistory?: (batch: ReturnType<typeof writeBatch>) => void,
    libraryChanges: HabitLibraryRecords = {}
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    if (currentDayScope.current !== dayScope || loadedDayScope !== dayScope || loading) throw new Error('The selected day changed or is still loading. Please try again once it finishes loading.');

    const sorted = sortSegments(nextSegments);
    const dailyPayload = cleanDailyHabitsPayload(dateId, sorted, nextWishlistHabits, nextAllDayHabits);
    const cleanedHistoryLogs = cleanHistoryLogs(nextHistoryLogs);
    const templatesUpdatedAt = Timestamp.now();
    const templatesPayload = {
      segmentTemplates: nextSegmentTemplates.map(cleanSegmentTemplateForFirestore),
      dayTemplates: nextDayTemplates.map(cleanDayTemplateForFirestore),
      historyLogs: cleanedHistoryLogs,
      defaultSleep: nextDefaultSleep,
      updatedAt: templatesUpdatedAt,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'dailyHabits', dateId), dailyPayload, { merge: true });
    batch.set(doc(db, 'users', uid, 'habitTemplates', 'main'), templatesPayload, { merge: true });
    for (const [id, habit] of Object.entries(libraryChanges)) batch.update(doc(db, 'users', uid, 'habitTemplates', 'main'), new FieldPath('habitDefinitions', id), { ...cleanHabitDefinitionForFirestore(habit), ...(habit.deletedAt ? { deletedAt: habit.deletedAt, deletedOnDate: habit.deletedOnDate ?? todayId } : {}) });
    addLinkedHistory?.(batch);
    await batch.commit();
    if (currentDayScope.current !== dayScope) return;


    // Today's segments/allDayHabits arrive shortly via the dailyHabits onSnapshot listener,
    // but the templates doc has no listener-driven refresh path here beyond its own
    // onSnapshot, so mirror it (and its cache) locally right away for a consistent UI.
    setHabitDefinitions(previous => ({ ...previous, ...libraryChanges }));
    setSegmentTemplates(nextSegmentTemplates);
    setDayTemplates(nextDayTemplates);
    setHistoryLogs(cleanedHistoryLogs);
    setDefaultSleep(nextDefaultSleep);
    localCache.set(uid, 'habitTemplates', {
      habitDefinitions: { ...habitDefinitions, ...libraryChanges },
      segmentTemplates: nextSegmentTemplates,
      dayTemplates: nextDayTemplates,
      historyLogs: cleanedHistoryLogs,
      defaultSleep: nextDefaultSleep,
      systemHabitsSeeded,
      updatedAt: templatesUpdatedAt,
    });
  };

  /**
   * Maps every habit id currently known across today's live data (all-day + every segment) to
   * its freshest definition. Habit objects arriving here from SegmentModal in particular can be
   * stale: the modal snapshots `segment.habits` (and its habit-picker list) once when it opens
   * and keeps that copy in local state for as long as it's open, so if a habit's definition
   * changes elsewhere in the meantime (e.g. backlog tracking toggled on via HabitEditor), saving
   * the modal would otherwise silently overwrite that change with the old copy it started with.
   * Reconciling by id right before persisting keeps the UI's intent (which habits are selected,
   * any brand-new segment-only habits) while never regressing an existing habit's already-saved
   * fields.
   */
  const reconcileHabits = (habits: HabitDefinition[]): HabitDefinition[] => {
    const liveHabitsById = new Map<string, HabitDefinition>();
    allDayHabits.forEach((habit) => liveHabitsById.set(habit.id, habit));
    segments.forEach((segment) => segment.habits.forEach((habit) => liveHabitsById.set(habit.id, habit)));
    savedHabits.forEach(habit => liveHabitsById.set(habit.id, habit));
    return normalizeHabits(habits).filter(habit => !habitDefinitions[habit.id]?.deletedAt)
      .map((habit) => liveHabitsById.get(habit.id) ?? { ...habit, createdOnDate: habit.createdOnDate ?? dateId });
  };

  const persistSegmentWithLinks = async (
    block: TimeSegment,
    links: BlockTaskLinkChange[],
    edits?: Partial<TimeSegment>,
  ) => {
    if (!uid || currentDayScope.current !== dayScope || loadedDayScope !== dayScope || loading) {
      throw new Error('Wait for the selected day to load before saving this block.');
    }
    const ref = doc(db, 'users', uid, 'dailyHabits', dateId);
    await saveBlockWithTaskLinks(dateId, block, links, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const latest = normalizeSegments(snapshot.data()?.segments);
      const existing = latest.find(item => item.id === block.id);
      if (edits && !existing) throw new Error('This block no longer exists. Refresh the schedule and try again.');
      const next = existing ? { ...existing, ...edits } : block;
      const updated = sortSegments(existing ? latest.map(item => item.id === block.id ? next : item) : [...latest, next]);
      const definitions = Object.fromEntries(next.habits.filter(habit => !habitDefinitions[habit.id]).map(habit => [
        habit.id, cleanHabitDefinitionForFirestore(habit),
      ]));
      return () => {
        transaction.set(ref, { date: dateId, segments: updated.map(cleanSegmentForFirestore), updatedAt: Timestamp.now() }, { merge: true });
        if (Object.keys(definitions).length) {
          transaction.set(doc(db, 'users', uid, 'habitTemplates', 'main'), { habitDefinitions: definitions }, { merge: true });
        }
      };
    });
  };

  const createSegment = async (segment: NewTimeSegment, links?: BlockTaskLinkChange[]): Promise<void> => {
    const nextSegment: TimeSegment = {
      ...segment,
      id: createSegmentId(),
      habits: reconcileHabits(segment.habits),
      goalIds: segment.goalIds ?? [],
      createdAt: Timestamp.now(),
    };
    if (links?.length) await persistSegmentWithLinks(nextSegment, links);
    else await persistDailyHabits([...segments, nextSegment], wishlistHabits, allDayHabits, nextSegment.habits);
  };

  const updateSegment = async (id: string, updates: Partial<TimeSegment>, links?: BlockTaskLinkChange[]): Promise<void> => {
    const segment = segments.find(item => item.id === id);
    if (!segment) throw new Error('This block no longer exists. Refresh the schedule and try again.');
    const edits = updates.habits ? { ...updates, habits: reconcileHabits(updates.habits) } : updates;
    const nextSegment = { ...segment, ...edits };
    if (links?.length) await persistSegmentWithLinks(nextSegment, links, edits);
    else await persistDailyHabits(segments.map(item => item.id === id ? nextSegment : item));
  };

  const updateSegmentPlacement: UseHabitsReturn['updateSegmentPlacement'] = async (targetDate, expected, updates) => {
    if (!uid) throw new Error('Sign in to update this block.');
    const ref = doc(db, 'users', uid, 'dailyHabits', targetDate);
    await saveBlockWithTaskLinks(targetDate, expected, [], async (transaction) => {
      const snapshot = await transaction.get(ref);
      const latest = normalizeSegments(snapshot.data()?.segments);
      const original = latest.find(item => item.id === expected.id);
      if (!original || original.startTime !== expected.startTime || original.endTime !== expected.endTime
        || Boolean(original.endsNextDay) !== Boolean(expected.endsNextDay)) {
        throw new Error('This block changed while you were editing.');
      }
      const placed = sortSegments(latest.map(item => item.id === expected.id ? { ...item, ...updates } : item));
      return () => { transaction.set(ref, { segments: placed.map(cleanSegmentForFirestore), updatedAt: Timestamp.now() }, { merge: true }); };
    });
  };

  const removeSegment = async (id: string, moveToDate?: string): Promise<void> => {
    if (!uid || currentDayScope.current !== dayScope || loadedDayScope !== dayScope || loading) {
      throw new Error('Wait for the selected day to load before changing this block.');
    }
    const segment = segments.find(item => item.id === id);
    if (!segment) throw new Error('This block no longer exists.');
    const links = getTasksForDate(dateId)
      .filter(task => task.segmentId === id && !task.deletedAt && !task.isInbox && task.status !== 'dropped')
      .map(task => ({ taskId: task.id, previousBlockId: id, linked: false }));
    const ref = doc(db, 'users', uid, 'dailyHabits', dateId);
    const destination = moveToDate ? doc(db, 'users', uid, 'dailyHabits', moveToDate) : null;
    const movedId = destination ? createSegmentId() : null;
    await saveBlockWithTaskLinks(dateId, segment, links, async (transaction) => {
      const [source, target] = await Promise.all([transaction.get(ref), destination ? transaction.get(destination) : null]);
      const latest = normalizeSegments(source.data()?.segments);
      const original = latest.find(item => item.id === id);
      if (!original) throw new Error('This block has already been moved or deleted.');
      return () => {
        transaction.set(ref, { segments: latest.filter(item => item.id !== id).map(cleanSegmentForFirestore), updatedAt: Timestamp.now() }, { merge: true });
        if (destination && movedId) {
          const moved = { ...original, id: movedId, createdAt: Timestamp.now() };
          const next = sortSegments([...normalizeSegments(target?.data()?.segments), moved]);
          transaction.set(destination, { date: moveToDate, segments: next.map(cleanSegmentForFirestore), updatedAt: Timestamp.now() }, { merge: true });
        }
      };
    });
  };

  const deleteSegment = (id: string) => removeSegment(id);
  const deleteSegmentOnDate = async (id: string, targetDate: string) => {
    const links = getTasksForDate(targetDate)
      .filter(task => task.segmentId === id && !task.deletedAt && !task.isInbox && task.status !== 'dropped')
      .map(task => ({ taskId: task.id, previousBlockId: id, linked: false }));
    const ref = doc(db, 'users', uid, 'dailyHabits', targetDate);
    await saveBlockWithTaskLinks(targetDate, { id, name: '' }, links, async transaction => {
      const snapshot = await transaction.get(ref);
      const latest = normalizeSegments(snapshot.data()?.segments);
      if (!latest.some(block => block.id === id)) throw new Error('This block has already been moved or deleted.');
      return () => { transaction.set(ref, { segments: latest.filter(block => block.id !== id).map(cleanSegmentForFirestore), updatedAt: Timestamp.now() }, { merge: true }); };
    });
  };

  const addHabit = async (segmentId: string, habit: string): Promise<void> => {
    const trimmed = habit.trim();
    if (!trimmed) return;
    const definition = createHabitFromName(trimmed);
    definition.createdOnDate = dateId;
    const nextSegments = segments.map((segment) =>
      segment.id === segmentId
        ? { ...segment, habits: [...segment.habits, definition] }
        : segment
    );
    await persistDailyHabits(nextSegments, wishlistHabits, allDayHabits, [definition]);
  };

  const removeHabit = async (segmentId: string, habitIndex: number): Promise<void> => {
    const nextSegments = segments.map((segment) =>
      segment.id === segmentId
        ? { ...segment, habits: segment.habits.filter((_, index) => index !== habitIndex) }
        : segment
    );
    await persistDailyHabits(nextSegments);
  };

  const addAllDayHabit = async (habit: HabitDefinition): Promise<void> => {
    if (!uid || currentDayScope.current !== dayScope) throw new Error('Your workspace or selected day changed. Please retry.');
    const normalizedHabit = normalizeHabit(habit);
    if (!normalizedHabit) throw new Error('Enter a valid habit.');
    const definition = cleanHabitDefinitionForFirestore({ ...normalizedHabit,
      archivedAt: normalizedHabit.archivedAt ?? null, createdAt: normalizedHabit.createdAt ?? Timestamp.now(),
      createdOnDate: normalizedHabit.createdOnDate ?? dateId });
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'dailyHabits', dateId), { date: dateId, allDayHabits: arrayUnion(definition), updatedAt: Timestamp.now() }, { merge: true });
    if (!habitDefinitions[normalizedHabit.id]) batch.set(doc(db, 'users', uid, 'habitTemplates', 'main'), { habitDefinitions: { [normalizedHabit.id]: definition } }, { merge: true });
    await batch.commit();
  };

  const removeAllDayHabit = async (habitId: string): Promise<void> => {
    await persistDailyHabits(
      segments,
      wishlistHabits,
      allDayHabits.filter((habit) => habit.id !== habitId)
    );
  };

  const updateHabitEverywhere = async (
    habitId: string,
    updater: (habit: HabitDefinition) => HabitDefinition,
    nextWishlistHabits: string[] = wishlistHabits
  ): Promise<void> => {
    const updateHabits = (habits: HabitDefinition[] | undefined): HabitDefinition[] =>
      normalizeHabits(habits).map((habit) => (habit.id === habitId ? updater(habit) : habit));

    const nextSegments = segments.map((segment) => ({
      ...segment,
      habits: updateHabits(segment.habits),
    }));
    const nextAllDayHabits = updateHabits(allDayHabits);
    const nextSegmentTemplates = segmentTemplates.map((template) => ({
      ...template,
      habits: updateHabits(template.habits),
    }));
    const nextDayTemplates = dayTemplates.map((template) => ({
      ...template,
      allDayHabits: updateHabits(template.allDayHabits),
      segments: template.segments.map((segment) => ({
        ...segment,
        habits: updateHabits(segment.habits),
      })),
    }));

    await persistHabitsAndTemplates(
      nextSegments,
      nextWishlistHabits,
      nextAllDayHabits,
      nextSegmentTemplates,
      nextDayTemplates,
      historyLogs,
      defaultSleep,
      undefined,
      Object.fromEntries(savedHabits.filter(habit => habit.id === habitId).map(habit => [habit.id, updater(habit)]))
    );
  };

  const editHabit = async (
    habitId: string,
    updates: Omit<Partial<HabitDefinition>, 'id' | 'type'>
  ): Promise<void> => {
    const currentHabit = [...savedHabits, ...allDayHabits, ...segments.flatMap((segment) => segment.habits), ...segmentTemplates.flatMap((template) => template.habits), ...dayTemplates.flatMap((template) => [
      ...(template.allDayHabits ?? []),
      ...template.segments.flatMap((segment) => segment.habits),
    ])].find((habit) => habit.id === habitId);

    const nextName = typeof updates.name === 'string' ? updates.name.trim() : currentHabit?.name;
    const nextWishlistHabits =
      currentHabit && nextName && currentHabit.name.trim().toLowerCase() !== nextName.trim().toLowerCase()
        ? wishlistHabits.map((entry) =>
            entry.trim().toLowerCase() === currentHabit.name.trim().toLowerCase() ? nextName.trim() : entry
          )
        : wishlistHabits;

    await updateHabitEverywhere(
      habitId,
      (habit) => ({
        ...habit,
        ...updates,
        id: habit.id,
        type: habit.type,
        ...(habit.isSystemHabit ? { isSystemHabit: true } : {}),
        ...(habit.systemHabitKind ? { systemHabitKind: habit.systemHabitKind } : {}),
        name: typeof updates.name === 'string' ? updates.name.trim() : habit.name,
        unit: typeof updates.unit === 'string' && updates.unit.trim() ? updates.unit.trim() : undefined,
        updatedAt: Timestamp.now(),
      }),
      nextWishlistHabits
    );
  };

  /** Save the manual order across saved, scheduled, and template copies of each habit. */
  const reorderHabits: UseHabitsReturn['reorderHabits'] = async (orderedIds) => {
    for (const [index, habitId] of orderedIds.entries()) {
      await updateHabitEverywhere(habitId, (habit) =>
        habit.sortOrder === index ? habit : { ...habit, sortOrder: index, updatedAt: Timestamp.now() },
      );
    }
  };

  const resetHabitOrder: UseHabitsReturn['resetHabitOrder'] = async () => {
    const clearOrder = (items: HabitDefinition[] | undefined) => normalizeHabits(items).map((habit) =>
      habit.sortOrder === undefined ? habit : { ...habit, sortOrder: undefined, updatedAt: Timestamp.now() },
    );
    const libraryChanges = Object.fromEntries(savedHabits
      .filter((habit) => habit.sortOrder !== undefined)
      .map((habit) => [habit.id, { ...habit, sortOrder: undefined, updatedAt: Timestamp.now() }]));
    if (Object.keys(libraryChanges).length === 0) return;
    const nextSegments = segments.map((segment) => ({ ...segment, habits: clearOrder(segment.habits) }));
    const nextAllDayHabits = clearOrder(allDayHabits);
    const nextSegmentTemplates = segmentTemplates.map((template) => ({ ...template, habits: clearOrder(template.habits) }));
    const nextDayTemplates = dayTemplates.map((template) => ({
      ...template,
      allDayHabits: clearOrder(template.allDayHabits),
      segments: template.segments.map((segment) => ({ ...segment, habits: clearOrder(segment.habits) })),
    }));
    await persistHabitsAndTemplates(nextSegments, wishlistHabits, nextAllDayHabits, nextSegmentTemplates, nextDayTemplates, historyLogs, defaultSleep, undefined, libraryChanges);
  };

  const archiveHabit = async (habitId: string): Promise<void> => {
    await updateHabitEverywhere(habitId, (habit) => ({
      ...habit,
      archivedAt: Timestamp.now(),
      archivedOnDate: todayId,
      updatedAt: Timestamp.now(),
    }));
  };

  const unarchiveHabit = async (habitId: string): Promise<void> => {
    await updateHabitEverywhere(habitId, (habit) => ({
      ...habit,
      archivedAt: null,
      archivedOnDate: null,
      updatedAt: Timestamp.now(),
    }));
  };

  const deleteHabit = async (habitId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const targetHabit = savedHabits.find((habit) => habit.id === habitId) ?? habitDefinitions[habitId];
    if (isSystemHabit(targetHabit) || isSystemHabit({ id: habitId })) {
      throw new Error('Built-in Start/End On Time habits cannot be deleted. Archive them if you do not want to track them.');
    }
    // Preserve the goal connection and all past check-ins when retiring a definition.
    const past = await getDocs(collection(db, 'users', uid, 'dailyHabits'));
    const linkedSegments = [...segments, ...segmentTemplates, ...dayTemplates.flatMap(day => day.segments), ...past.docs.flatMap(snapshot => (snapshot.data().segments ?? []) as TimeSegment[])];
    const linkedGoals = new Set<string>();
    let habitName = allDayHabits.find(habit => habit.id === habitId)?.name ?? '';
    linkedSegments.forEach(segment => {
      const habit = segment.habits.find(item => item.id === habitId);
      if (!habit) return;
      habitName = habit.name;
      segment.goalIds?.forEach(id => linkedGoals.add(id));
    });
    const dates = Object.entries(effectiveHistory[habitId] ?? {}).filter(([, state]) => state.status === 'finished').map(([date]) => date);
    const traceGoals = [] as ReturnType<typeof doc>[];
    for (const goalId of linkedGoals) {
      const goalRef = doc(db, 'users', uid, 'goals', goalId);
      if ((await getDoc(goalRef)).exists()) traceGoals.push(goalRef);
    }
    const filterHabits = (habits: HabitDefinition[] | undefined): HabitDefinition[] =>
      normalizeHabits(habits).filter((habit) => habit.id !== habitId);

    const nextSegments = segments.map((segment) => ({
      ...segment,
      habits: filterHabits(segment.habits),
    }));
    const nextAllDayHabits = filterHabits(allDayHabits);
    const nextSegmentTemplates = segmentTemplates.map((template) => ({
      ...template,
      habits: filterHabits(template.habits),
    }));
    const nextDayTemplates = dayTemplates.map((template) => ({
      ...template,
      allDayHabits: filterHabits(template.allDayHabits),
      segments: template.segments.map((segment) => ({
        ...segment,
        habits: filterHabits(segment.habits),
      })),
    }));

    await persistHabitsAndTemplates(
      nextSegments,
      wishlistHabits,
      nextAllDayHabits,
      nextSegmentTemplates,
      nextDayTemplates,
      historyLogs,
      defaultSleep,
      batch => traceGoals.forEach(goalRef => batch.update(goalRef, new FieldPath('workHistory', `habit:${habitId}`), { id: habitId, kind: 'habit', title: habitName, notes: '', completedDates: dates, deletedAt: new Date().toISOString() })),
      Object.fromEntries(savedHabits.filter(habit => habit.id === habitId).map(habit => [habit.id, { ...habit, deletedAt: new Date().toISOString(), deletedOnDate: todayId }]))
    );
  };

  const updateHabitState = (_segmentId: string, habitId: string, state: HabitState) => updateHistoryState(habitId, dateId, state);
  const updateAllDayHabitState = (habitId: string, state: HabitState) => updateHistoryState(habitId, dateId, state);

  const updateHistoryState = async (
    habitId: string,
    date: string,
    state: HabitState
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const ref = doc(db, 'users', uid, 'habitTemplates', 'main');
    const batch = writeBatch(db);
    // Create a missing legacy document and replace just this day's state atomically.
    batch.set(ref, {}, { merge: true });
    batch.update(ref, new FieldPath('historyLogs', habitId, date), manualHabitState(state, habitCredits[habitId]?.[date]), 'updatedAt', Timestamp.now());
    await batch.commit();
  };

  const addWishlistHabit = async (habit: string): Promise<void> => {
    const trimmed = habit.trim();
    if (!trimmed) return;
    await persistDailyHabits(segments, [...wishlistHabits, trimmed]);
  };

  const removeWishlistHabit = async (habitIndex: number): Promise<void> => {
    await persistDailyHabits(
      segments,
      wishlistHabits.filter((_, index) => index !== habitIndex)
    );
  };

  const saveSegmentTemplate = async (
    segment: NewTimeSegment,
    templateName = segment.name
  ): Promise<void> => {
    const nextTemplate: SegmentTemplate = {
      id: createId('seg_tpl'),
      name: templateName.trim() || segment.name.trim(),
      startTime: segment.startTime,
      endTime: segment.endTime,
      ...(segment.endsNextDay ? { endsNextDay: true } : {}),
      habits: reconcileHabits(segment.habits),
      goalIds: segment.goalIds ?? [],
      createdAt: Timestamp.now(),
    };
    await persistTemplates([nextTemplate, ...segmentTemplates], dayTemplates);
  };

  const saveDayTemplate = async (name: string): Promise<void> => {
    const trimmedName = name.trim();
    if (!trimmedName) throw new Error('Template name is required');
    if (segments.length === 0 && allDayHabits.length === 0 && wishlistHabits.length === 0) {
      throw new Error('Add a segment, all-day habit, or wishlist habit before saving a day template.');
    }

    const nextTemplate: DayTemplate = {
      id: createId('day_tpl'),
      name: trimmedName,
      segments: segments.map((segment) => ({
        id: createId('seg_tpl'),
        name: segment.name,
        startTime: segment.startTime,
        endTime: segment.endTime,
        ...(segment.endsNextDay ? { endsNextDay: true } : {}),
        habits: normalizeHabits(segment.habits),
        goalIds: segment.goalIds ?? [],
        createdAt: Timestamp.now(),
      })),
      allDayHabits: normalizeHabits(allDayHabits),
      wishlistHabits: [...wishlistHabits],
      createdAt: Timestamp.now(),
    };
    await persistTemplates(segmentTemplates, [nextTemplate, ...dayTemplates]);
  };

  const applySegmentTemplate = async (template: SegmentTemplate): Promise<void> => {
    const seenIds = new Set<string>([
      ...allDayHabits.map((habit) => habit.id),
      ...segments.flatMap((existingSegment) => existingSegment.habits.map((habit) => habit.id)),
    ]);
    await persistDailyHabits([...segments, templateToSegment(template, seenIds)]);
  };

  const applyDayTemplate = async (template: DayTemplate): Promise<void> => {
    // A day template replaces today outright, so there's nothing existing to collide with —
    // but the template's OWN segments/allDayHabits could still collide with each other (e.g.
    // a segment template that was itself applied twice while the day template was being
    // built), so the same seenIds set is threaded across all of them.
    const seenIds = new Set<string>();
    const nextAllDayHabits = dedupeHabitIds(
      normalizeHabits(template.allDayHabits).map(resetHabitState),
      seenIds
    );
    const nextSegments = template.segments.map((segment) => templateToSegment(segment, seenIds));
    await persistDailyHabits(nextSegments, [...(template.wishlistHabits ?? [])], nextAllDayHabits);
  };

  const deleteSegmentTemplate = async (id: string): Promise<void> => {
    await persistTemplates(
      segmentTemplates.filter((template) => template.id !== id),
      dayTemplates
    );
  };

  const deleteDayTemplate = async (id: string): Promise<void> => {
    await persistTemplates(
      segmentTemplates,
      dayTemplates.filter((template) => template.id !== id)
    );
  };

  const updateDefaultSleepSettings = async (updates: Partial<DefaultSleepSettings>): Promise<void> => {
    const nextDefaultSleep = normalizeDefaultSleep({ ...defaultSleep, ...updates });
    await persistTemplates(segmentTemplates, dayTemplates, historyLogs, nextDefaultSleep);
  };

  const moveSegmentToTomorrow = (id: string) => removeSegment(id, shiftDateId(dateId, 1));

  const extendSegmentToNextDay = moveSegmentToTomorrow;

  /** Splits a segment into two equal-duration, back-to-back halves. Both halves share the exact same habits (same IDs) as the original — nothing is duplicated. */
  const splitSegment = async (id: string): Promise<void> => {
    const segment = segments.find((item) => item.id === id);
    if (!segment) return;

    const startMinutes = timeToMinutesSafe(segment.startTime);
    // Overnight segments end "past midnight", so treat the end as being on the next day
    // (add 24h) for the midpoint math; the resulting split point is then wrapped back
    // into 0-1439 for whichever half it actually lands on.
    const rawEndMinutes = timeToMinutesSafe(segment.endTime);
    const endMinutes = segment.endsNextDay && rawEndMinutes <= startMinutes
      ? rawEndMinutes + 24 * 60
      : rawEndMinutes;

    // Guard against a segment too short to meaningfully split (under 10 minutes).
    if (endMinutes - startMinutes < 10) return;

    const midMinutes = Math.round((startMinutes + endMinutes) / 2 / 5) * 5;
    const midTime = `${String(Math.floor((midMinutes % 1440) / 60)).padStart(2, '0')}:${String(midMinutes % 60).padStart(2, '0')}`;
    const midCrossesMidnight = midMinutes >= 1440;

    const firstHalf: TimeSegment = {
      ...segment,
      endTime: midTime,
      endsNextDay: midCrossesMidnight,
    };
    // Both halves reference the exact same habit objects/IDs as the original — splitting a
    // segment must not fork or duplicate its habits, since that would disconnect the second
    // half from the habit's existing tracking history (historyLogs is keyed by habitId).
    const secondHalf: TimeSegment = {
      ...segment,
      id: createSegmentId(),
      startTime: midTime,
      createdAt: Timestamp.now(),
    };

    const nextSegments = segments.flatMap((item) =>
      item.id === id ? [firstHalf, secondHalf] : [item]
    );
    await persistDailyHabits(nextSegments);
  };

  /**
   * Duplicates a segment as a fully independent copy, placed at the exact same start/end
   * time as the original (deliberately overlapping — the user drags one to a new slot if
   * they want back-to-back instead). Unlike `splitSegment`, every habit inside the copy is
   * given a brand-new id: sharing ids with the original would mean checking a habit off on
   * one card silently also marks it done on the other, since historyLogs is keyed purely by
   * habitId + date with no segmentId — the opposite of "independent". Tasks intentionally do
   * NOT carry over: one-time tasks are tied to a specific occurrence, and copying them risks
   * confusing "did I already do this?" state on the new card.
   */
  const duplicateSegment = async (id: string): Promise<void> => {
    const segment = segments.find((item) => item.id === id);
    if (!segment) return;
    // Quick-logged past events aren't really "segments" to duplicate — nothing to copy.
    if (segment.isLogged) return;

    const duplicate: TimeSegment = {
      ...segment,
      id: createSegmentId(),
      habits: segment.habits.map((habit) => ({ ...habit, id: createHabitId() })),
      isDefaultSleep: false,
      createdAt: Timestamp.now(),
    };

    // Insert immediately after the original so the duplicate reads as "this, again" in the
    // list — sortSegments (by start time) will re-order both by clock time right after anyway.
    const nextSegments = segments.flatMap((item) =>
      item.id === id ? [item, duplicate] : [item]
    );
    await persistDailyHabits(nextSegments);
  };

  const getMasterHabits = (): HabitDefinition[] => savedHabits.filter(habit => !habit.archivedAt);

  const exportBackup = (): HabitTrackerBackup => ({
    version: 1,
    exportedAt: new Date().toISOString(),
    habits: getMasterHabits(),
    history: cleanHistoryLogs(effectiveHistory),
    settings: {
      source: 'journalsAbhiTak',
      includesFocusTime: true,
    },
  });

  const restoreBackup = async (backup: unknown): Promise<void> => {
    if (!backup || typeof backup !== 'object') {
      throw new Error('Backup file is not a valid JSON object.');
    }

    const candidate = backup as Partial<HabitTrackerBackup>;
    if (!Array.isArray(candidate.habits)) {
      throw new Error('Backup must include a habits list.');
    }
    if (!candidate.history || typeof candidate.history !== 'object' || Array.isArray(candidate.history)) {
      throw new Error('Backup must include a valid habit history object.');
    }

    const habits = normalizeHabits(candidate.habits);
    const history = normalizeHistory(candidate.history);
    if (candidate.settings?.includesFocusTime) {
      for (const [id, dates] of Object.entries(history)) {
        for (const [date, state] of Object.entries(dates)) {
          const credit = habitCredits[id]?.[date];
          if (credit) dates[date] = manualHabitState(state, credit);
        }
      }
    }
    if (candidate.habits.length > 0 && habits.length === 0) {
      throw new Error('Backup does not contain any valid habits.');
    }

    // Only habits + history come from a backup — segment/day templates are unrelated,
    // so keep the user's existing templates instead of wiping them. History may include
    // archived or deleted habits because exports preserve historical records; keep those
    // entries rather than making the app's own backup fail validation. Empty habit lists
    // are also valid (for example, when every habit has been archived). Written atomically
    // so a restore can't partially apply (habits updated but history left stale, or vice versa).
    await persistHabitsAndTemplates([], [], habits, segmentTemplates, dayTemplates, history, defaultSleep, undefined, Object.fromEntries(habits.map(habit => [habit.id, habit])));
  };

  return {
    savedHabits,
    allHabitRecords: definitionsUid === uid ? habitDefinitions : {},
    scheduledHabits,
    savedHabitsLoading: historical.loading || templatesLoading,
    savedHabitsError: historical.error || templatesError,
    segments,
    previousDaySegments,
    allDayHabits,
    wishlistHabits,
    segmentTemplates,
    dayTemplates,
    historyLogs: effectiveHistory,
    defaultSleep,
    loading,
    templatesLoading,
    error: error || templatesError,
    createSegment,
    updateSegment,
    updateSegmentPlacement,
    deleteSegment,
    deleteSegmentOnDate,
    addHabit,
    removeHabit,
    addAllDayHabit,
    removeAllDayHabit,
    editHabit,
    reorderHabits,
    resetHabitOrder,
    archiveHabit,
    unarchiveHabit,
    deleteHabit,
    updateHabitState,
    updateAllDayHabitState,
    updateHistoryState,
    addWishlistHabit,
    removeWishlistHabit,
    saveSegmentTemplate,
    saveDayTemplate,
    applySegmentTemplate,
    applyDayTemplate,
    deleteSegmentTemplate,
    deleteDayTemplate,
    updateDefaultSleepSettings,
    moveSegmentToTomorrow,
    extendSegmentToNextDay,
    splitSegment,
    duplicateSegment,
    exportBackup,
    restoreBackup,
  };
}
