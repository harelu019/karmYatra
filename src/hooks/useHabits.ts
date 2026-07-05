import { useEffect, useMemo, useState } from 'react';
import { Timestamp, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type {
  DailyHabits,
  DayTemplate,
  HabitDefinition,
  HabitHistory,
  HabitState,
  HabitTrackerBackup,
  HabitTemplates,
  NewTimeSegment,
  SegmentTemplate,
  TimeSegment,
} from '../types/habits';

interface UseHabitsReturn {
  segments: TimeSegment[];
  allDayHabits: HabitDefinition[];
  wishlistHabits: string[];
  segmentTemplates: SegmentTemplate[];
  dayTemplates: DayTemplate[];
  historyLogs: HabitHistory;
  loading: boolean;
  templatesLoading: boolean;
  error: string | null;
  createSegment: (segment: NewTimeSegment) => Promise<void>;
  updateSegment: (id: string, updates: Partial<TimeSegment>) => Promise<void>;
  deleteSegment: (id: string) => Promise<void>;
  addHabit: (segmentId: string, habit: string) => Promise<void>;
  removeHabit: (segmentId: string, habitIndex: number) => Promise<void>;
  addAllDayHabit: (habit: HabitDefinition) => Promise<void>;
  removeAllDayHabit: (habitId: string) => Promise<void>;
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
  exportBackup: () => HabitTrackerBackup;
  restoreBackup: (backup: unknown) => Promise<void>;
}

export function getTodayId(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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
    state: { status: 'pending' },
  };
}

function normalizeHabit(habit: unknown): HabitDefinition | null {
  if (typeof habit === 'string') {
    const trimmed = habit.trim();
    return trimmed ? createHabitFromName(trimmed) : null;
  }

  if (!habit || typeof habit !== 'object') return null;
  const source = habit as Partial<HabitDefinition>;
  const name = typeof source.name === 'string' ? source.name.trim() : '';
  if (!name) return null;

  const type = source.type === 'numerical' ? 'numerical' : 'checkmark';
  const rawState: Partial<HabitState> =
    source.state && typeof source.state === 'object' ? source.state : {};
  const status =
    rawState.status === 'finished' || rawState.status === 'skipped'
      ? rawState.status
      : 'pending';
  const value = typeof rawState.value === 'number' ? rawState.value : undefined;

  return {
    id: typeof source.id === 'string' ? source.id : createHabitId(),
    name,
    type,
    targetAtLeast: typeof source.targetAtLeast === 'number' ? source.targetAtLeast : undefined,
    targetAtMost: typeof source.targetAtMost === 'number' ? source.targetAtMost : undefined,
    allowSkipDays: Boolean(source.allowSkipDays),
    skipDays: Array.isArray(source.skipDays)
      ? source.skipDays.filter((day): day is number => typeof day === 'number')
      : [],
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
    state: type === 'numerical' ? { status, value: value ?? 0 } : { status },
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
          dateAcc[date] = typeof state.value === 'number' ? { status, value: state.value } : { status };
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
  return typeof state.value === 'number' ? { status: state.status, value: state.value } : { status: state.status };
}

function cleanHabitDefinitionForFirestore(habit: HabitDefinition): Record<string, unknown> {
  const nextHabit: Record<string, unknown> = {
    id: habit.id,
    name: habit.name,
    type: habit.type,
    allowSkipDays: Boolean(habit.allowSkipDays),
    skipDays: Array.isArray(habit.skipDays) ? habit.skipDays.filter((day): day is number => typeof day === 'number') : [],
    state: cleanHabitState(habit.state),
  };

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
    nextHabit.state = {
      status: habit.state.status,
      value: typeof habit.state.value === 'number' ? habit.state.value : 0,
    };
  }

  return nextHabit;
}

function cleanSegmentForFirestore(segment: TimeSegment): Record<string, unknown> {
  return {
    id: segment.id,
    name: segment.name,
    startTime: segment.startTime,
    endTime: segment.endTime,
    habits: segment.habits
      .filter((habit): habit is HabitDefinition => Boolean(habit))
      .map(cleanHabitDefinitionForFirestore),
    createdAt: segment.createdAt,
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
    id: createHabitId(),
    state: habit.type === 'numerical' ? { status: 'pending', value: 0 } : { status: 'pending' },
  };
}

function normalizeSegment(segment: unknown): TimeSegment | null {
  if (!segment || typeof segment !== 'object') return null;
  const source = segment as Partial<TimeSegment>;
  if (!source.name || !source.startTime || !source.endTime) return null;

  return {
    id: typeof source.id === 'string' ? source.id : createSegmentId(),
    name: source.name,
    startTime: source.startTime,
    endTime: source.endTime,
    habits: normalizeHabits(source.habits),
    createdAt: source.createdAt ?? Timestamp.now(),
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

function templateToSegment(template: SegmentTemplate): TimeSegment {
  return {
    id: createSegmentId(),
    name: template.name,
    startTime: template.startTime,
    endTime: template.endTime,
    habits: normalizeHabits(template.habits).map(resetHabitState),
    createdAt: Timestamp.now(),
  };
}

export function useHabits(dateId = getTodayId()): UseHabitsReturn {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const cacheKey = `habits:${dateId}` as const;
  const cached = uid ? localCache.get<TimeSegment[]>(uid, cacheKey) : null;
  const cachedTemplates = uid ? localCache.get<HabitTemplates>(uid, 'habitTemplates') : null;

  const [segments, setSegments] = useState<TimeSegment[]>(sortSegments(normalizeSegments(cached)));
  const [allDayHabits, setAllDayHabits] = useState<HabitDefinition[]>([]);
  const [wishlistHabits, setWishlistHabits] = useState<string[]>([]);
  const [segmentTemplates, setSegmentTemplates] = useState<SegmentTemplate[]>(cachedTemplates?.segmentTemplates ?? []);
  const [dayTemplates, setDayTemplates] = useState<DayTemplate[]>(cachedTemplates?.dayTemplates ?? []);
  const [historyLogs, setHistoryLogs] = useState<HabitHistory>(normalizeHistory(cachedTemplates?.historyLogs));
  const [loading, setLoading] = useState(cached === null);
  const [templatesLoading, setTemplatesLoading] = useState(cachedTemplates === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setSegments([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<TimeSegment[]>(uid, cacheKey);
    const freshCachedDaily = localCache.get<DailyHabits>(uid, `${cacheKey}:daily`);
    if (freshCached !== null) {
      setSegments(sortSegments(normalizeSegments(freshCached)));
      setAllDayHabits(normalizeHabits(freshCachedDaily?.allDayHabits));
      setWishlistHabits(freshCachedDaily?.wishlistHabits ?? []);
      setLoading(false);
    } else {
      setSegments([]);
      setAllDayHabits([]);
      setWishlistHabits([]);
      setLoading(true);
    }

    const habitsRef = doc(db, 'users', uid, 'dailyHabits', dateId);
    const unsubscribe = onSnapshot(
      habitsRef,
      (snapshot) => {
        const data = snapshot.data() as DailyHabits | undefined;
        const fetched = sortSegments(normalizeSegments(data?.segments));
        const fetchedAllDayHabits = normalizeHabits(data?.allDayHabits);
        setSegments(fetched);
        setAllDayHabits(fetchedAllDayHabits);
        setWishlistHabits(data?.wishlistHabits ?? []);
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
        console.error('[useHabits] Firestore listener error:', err);
        setError('Failed to load habits. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid, dateId, cacheKey]);

  useEffect(() => {
    if (!uid) {
      setSegmentTemplates([]);
      setDayTemplates([]);
      setHistoryLogs({});
      setTemplatesLoading(false);
      return;
    }

    const freshCached = localCache.get<HabitTemplates>(uid, 'habitTemplates');
    if (freshCached !== null) {
      setSegmentTemplates(freshCached.segmentTemplates ?? []);
      setDayTemplates(freshCached.dayTemplates ?? []);
      setHistoryLogs(normalizeHistory(freshCached.historyLogs));
      setTemplatesLoading(false);
    } else {
      setTemplatesLoading(true);
    }

    const templatesRef = doc(db, 'users', uid, 'habitTemplates', 'main');
    const unsubscribe = onSnapshot(
      templatesRef,
      (snapshot) => {
        const data = snapshot.data() as HabitTemplates | undefined;
        const nextTemplates = {
          segmentTemplates: data?.segmentTemplates ?? [],
          dayTemplates: data?.dayTemplates ?? [],
          historyLogs: normalizeHistory(data?.historyLogs),
          updatedAt: data?.updatedAt,
        };
        setSegmentTemplates(nextTemplates.segmentTemplates);
        setDayTemplates(nextTemplates.dayTemplates);
        setHistoryLogs(nextTemplates.historyLogs);
        localCache.set(uid, 'habitTemplates', nextTemplates);
        setTemplatesLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[useHabits] Template listener error:', err);
        setError('Failed to load habit templates. Please try again.');
        setTemplatesLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const persistDailyHabits = async (
    nextSegments: TimeSegment[],
    nextWishlistHabits = wishlistHabits,
    nextAllDayHabits = allDayHabits
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');

    const sorted = sortSegments(nextSegments);
    const habitsRef = doc(db, 'users', uid, 'dailyHabits', dateId);
    const payload = cleanDailyHabitsPayload(dateId, sorted, nextWishlistHabits, nextAllDayHabits);
    await setDoc(
      habitsRef,
      payload,
      { merge: true }
    );
  };

  const persistTemplates = async (
    nextSegmentTemplates = segmentTemplates,
    nextDayTemplates = dayTemplates,
    nextHistoryLogs = historyLogs
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');

    const cleanedHistoryLogs = cleanHistoryLogs(nextHistoryLogs);
    const nextTemplates: HabitTemplates = {
      segmentTemplates: nextSegmentTemplates,
      dayTemplates: nextDayTemplates,
      historyLogs: cleanedHistoryLogs,
      updatedAt: Timestamp.now(),
    };
    setSegmentTemplates(nextSegmentTemplates);
    setDayTemplates(nextDayTemplates);
    setHistoryLogs(cleanedHistoryLogs);
    localCache.set(uid, 'habitTemplates', nextTemplates);

    const templatesRef = doc(db, 'users', uid, 'habitTemplates', 'main');
    await setDoc(
      templatesRef,
      nextTemplates,
      { merge: true }
    );
  };

  const createSegment = async (segment: NewTimeSegment): Promise<void> => {
    const nextSegment: TimeSegment = {
      ...segment,
      id: createSegmentId(),
      habits: normalizeHabits(segment.habits),
      createdAt: Timestamp.now(),
    };
    await persistDailyHabits([...segments, nextSegment]);
  };

  const updateSegment = async (id: string, updates: Partial<TimeSegment>): Promise<void> => {
    const nextSegments = segments.map((segment) =>
      segment.id === id
        ? {
            ...segment,
            ...updates,
            habits: updates.habits
              ? normalizeHabits(updates.habits)
              : segment.habits,
          }
        : segment
    );
    await persistDailyHabits(nextSegments);
  };

  const deleteSegment = async (id: string): Promise<void> => {
    await persistDailyHabits(segments.filter((segment) => segment.id !== id));
  };

  const addHabit = async (segmentId: string, habit: string): Promise<void> => {
    const trimmed = habit.trim();
    if (!trimmed) return;
    const nextSegments = segments.map((segment) =>
      segment.id === segmentId
        ? { ...segment, habits: [...segment.habits, createHabitFromName(trimmed)] }
        : segment
    );
    await persistDailyHabits(nextSegments);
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
    const normalizedHabit = normalizeHabit(habit);
    if (!normalizedHabit) return;
    await persistDailyHabits(segments, wishlistHabits, [...allDayHabits, normalizedHabit]);
  };

  const removeAllDayHabit = async (habitId: string): Promise<void> => {
    await persistDailyHabits(
      segments,
      wishlistHabits,
      allDayHabits.filter((habit) => habit.id !== habitId)
    );
  };

  const updateHabitState = async (
    segmentId: string,
    habitId: string,
    state: HabitState
  ): Promise<void> => {
    const nextSegments = segments.map((segment) =>
      segment.id === segmentId
        ? {
            ...segment,
            habits: segment.habits.map((habit) =>
              habit.id === habitId ? { ...habit, state } : habit
            ),
          }
        : segment
    );
    await persistDailyHabits(nextSegments);
    await persistTemplates(segmentTemplates, dayTemplates, {
      ...historyLogs,
      [habitId]: {
        ...(historyLogs[habitId] ?? {}),
        [dateId]: cleanHabitState(state),
      },
    });
  };

  const updateAllDayHabitState = async (
    habitId: string,
    state: HabitState
  ): Promise<void> => {
    await persistDailyHabits(
      segments,
      wishlistHabits,
      allDayHabits.map((habit) => (habit.id === habitId ? { ...habit, state } : habit))
    );
    await persistTemplates(segmentTemplates, dayTemplates, {
      ...historyLogs,
      [habitId]: {
        ...(historyLogs[habitId] ?? {}),
        [dateId]: cleanHabitState(state),
      },
    });
  };

  const updateHistoryState = async (
    habitId: string,
    date: string,
    state: HabitState
  ): Promise<void> => {
    await persistTemplates(segmentTemplates, dayTemplates, {
      ...historyLogs,
      [habitId]: {
        ...(historyLogs[habitId] ?? {}),
        [date]: cleanHabitState(state),
      },
    });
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
      habits: normalizeHabits(segment.habits).map((habit) => ({
        ...habit,
        state: habit.type === 'numerical' ? { status: 'pending', value: 0 } : { status: 'pending' },
      })),
      createdAt: Timestamp.now(),
    };
    await persistTemplates([nextTemplate, ...segmentTemplates], dayTemplates);
  };

  const saveDayTemplate = async (name: string): Promise<void> => {
    const trimmedName = name.trim();
    if (!trimmedName) throw new Error('Template name is required');
    if (segments.length === 0 && wishlistHabits.length === 0) {
      throw new Error('Add at least one segment or wishlist habit before saving a day template.');
    }

    const nextTemplate: DayTemplate = {
      id: createId('day_tpl'),
      name: trimmedName,
      segments: segments.map((segment) => ({
        id: createId('seg_tpl'),
        name: segment.name,
        startTime: segment.startTime,
        endTime: segment.endTime,
        habits: segment.habits.map((habit) => ({
          ...habit,
          state: habit.type === 'numerical' ? { status: 'pending', value: 0 } : { status: 'pending' },
        })),
        createdAt: Timestamp.now(),
      })),
      allDayHabits: allDayHabits.map((habit) => ({
        ...habit,
        state: habit.type === 'numerical' ? { status: 'pending', value: 0 } : { status: 'pending' },
      })),
      wishlistHabits: [...wishlistHabits],
      createdAt: Timestamp.now(),
    };
    await persistTemplates(segmentTemplates, [nextTemplate, ...dayTemplates]);
  };

  const applySegmentTemplate = async (template: SegmentTemplate): Promise<void> => {
    await persistDailyHabits([...segments, templateToSegment(template)]);
  };

  const applyDayTemplate = async (template: DayTemplate): Promise<void> => {
    const nextSegments = template.segments.map(templateToSegment);
    const nextAllDayHabits = normalizeHabits(template.allDayHabits).map(resetHabitState);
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

  const getMasterHabits = (): HabitDefinition[] => {
    const map = new Map<string, HabitDefinition>();

    const addHabit = (habit: HabitDefinition) => {
      const key = habit.id || `${habit.name.toLowerCase()}-${habit.type}`;
      if (!map.has(key)) map.set(key, habit);
    };

    allDayHabits.forEach(addHabit);
    segments.forEach((segment) => segment.habits.forEach(addHabit));
    segmentTemplates.forEach((template) => template.habits.forEach(addHabit));
    dayTemplates.forEach((template) => {
      normalizeHabits(template.allDayHabits).forEach(addHabit);
      template.segments.forEach((segment) => normalizeHabits(segment.habits).forEach(addHabit));
    });

    return Array.from(map.values());
  };

  const exportBackup = (): HabitTrackerBackup => ({
    version: 1,
    exportedAt: new Date().toISOString(),
    habits: getMasterHabits(),
    history: historyLogs,
    settings: {
      source: 'journalsAbhiTak',
    },
  });

  const restoreBackup = async (backup: unknown): Promise<void> => {
    if (!backup || typeof backup !== 'object') {
      throw new Error('Backup file is not a valid JSON object.');
    }

    const candidate = backup as Partial<HabitTrackerBackup>;
    const habits = normalizeHabits(candidate.habits);
    const history = normalizeHistory(candidate.history);
    const validHabitIds = new Set(habits.map((habit) => habit.id));

    if (!Array.isArray(candidate.habits) || !candidate.history || habits.length === 0) {
      throw new Error('Backup must include non-empty habits and history keys.');
    }

    const hasInvalidHistory = Object.keys(history).some((habitId) => !validHabitIds.has(habitId));
    if (hasInvalidHistory) {
      throw new Error('Backup history contains records for unknown habit IDs.');
    }

    await persistDailyHabits([], [], habits);
    await persistTemplates([], [], history);
  };

  return {
    segments,
    allDayHabits,
    wishlistHabits,
    segmentTemplates,
    dayTemplates,
    historyLogs,
    loading,
    templatesLoading,
    error,
    createSegment,
    updateSegment,
    deleteSegment,
    addHabit,
    removeHabit,
    addAllDayHabit,
    removeAllDayHabit,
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
    exportBackup,
    restoreBackup,
  };
}
