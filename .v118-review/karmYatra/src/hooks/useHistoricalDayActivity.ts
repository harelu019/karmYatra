import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { collection, doc, getDoc, getDocs, query, where } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import type { DayRecord } from '@/types/dayCycle';
import type { FocusSession } from '@/types/focus';
import type { SegmentTask } from '@/types/tasks';
import type { ReflectionEntry } from '@/hooks/useReflections';
import { activityDayBounds } from '@/utils/activityDay';
import { parseLocalDateId } from '@/utils/localDate';

interface HistoricalDayActivity {
  key: string;
  focusSessions: FocusSession[];
  tasks: SegmentTask[];
  dayRecord: DayRecord | null;
  reflection: ReflectionEntry | null;
  loading: boolean;
  failedSources: string[];
}

const emptyActivity: Omit<HistoricalDayActivity, 'key'> = {
  focusSessions: [],
  tasks: [],
  dayRecord: null,
  reflection: null,
  loading: false,
  failedSources: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readFocusSession(id: string, uid: string, raw: unknown): FocusSession | null {
  if (!isRecord(raw)) return null;
  const startedAt = typeof raw.startedAt === 'string' ? raw.startedAt : '';
  const endedAt = typeof raw.endedAt === 'string' ? raw.endedAt : '';
  const durationSeconds = typeof raw.durationSeconds === 'number' ? raw.durationSeconds : NaN;
  if (!Number.isFinite(Date.parse(startedAt)) || !Number.isFinite(Date.parse(endedAt)) ||
      Date.parse(endedAt) < Date.parse(startedAt) || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;

  const phase = raw.phase === 'shortBreak' || raw.phase === 'longBreak' || raw.phase === 'recovery'
    ? raw.phase
    : 'focus';
  const mode = raw.mode === 'ultradian' || raw.mode === 'flow' ? raw.mode : 'pomodoro';
  return {
    ...raw,
    schemaVersion: 1,
    id,
    uid,
    mode,
    phase,
    startedAt,
    endedAt,
    durationSeconds,
    targetDurationSeconds: typeof raw.targetDurationSeconds === 'number' && Number.isFinite(raw.targetDurationSeconds)
      ? Math.max(0, raw.targetDurationSeconds)
      : durationSeconds,
    completed: Boolean(raw.completed),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : startedAt,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : endedAt,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    distractions: Array.isArray(raw.distractions) ? raw.distractions.filter((item): item is string => typeof item === 'string') : [],
  } as FocusSession;
}

function readTask(id: string, raw: unknown): SegmentTask | null {
  if (!isRecord(raw) || typeof raw.dateId !== 'string' || typeof raw.title !== 'string' ||
      (raw.status !== 'pending' && raw.status !== 'finished' && raw.status !== 'dropped')) return null;
  if (raw.purged === true) return null;
  return { ...raw, id } as SegmentTask;
}

/** Loads only the selected activity day for data outside providers' rolling windows. */
export function useHistoricalDayActivity(dateId: string | null, enabled: boolean, boundaryHour: number) {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const validDate = Boolean(dateId && parseLocalDateId(dateId));
  const key = uid && enabled && validDate ? `${uid}:${dateId}` : '';
  const [state, setState] = useState<HistoricalDayActivity | null>(null);

  useEffect(() => {
    if (!key || !uid || !dateId) return;
    const bounds = activityDayBounds(dateId, boundaryHour);
    if (!bounds) return;

    let active = true;
    setState({ key, ...emptyActivity, loading: true });
    const startIso = bounds[0].toISOString();
    const endIso = bounds[1].toISOString();
    const base = ['users', uid] as const;

    const loadFocus = async (): Promise<FocusSession[]> => {
      const focusCollection = collection(db, ...base, 'focusSessions');
      const [byStartedAt, byAttributedDay] = await Promise.all([
        getDocs(query(focusCollection, where('startedAt', '>=', startIso), where('startedAt', '<', endIso))),
        getDocs(query(focusCollection, where('attributedDayId', '==', dateId))),
      ]);
      const unique = new Map<string, FocusSession>();
      for (const item of [...byStartedAt.docs, ...byAttributedDay.docs]) {
        const session = readFocusSession(item.id, uid, item.data());
        if (session) unique.set(session.id, session);
      }
      return [...unique.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    };

    const loadTasks = async (): Promise<SegmentTask[]> => {
      const taskCollection = collection(db, ...base, 'segmentTasks');
      const [scheduled, originallyScheduled] = await Promise.all([
        getDocs(query(taskCollection, where('dateId', '==', dateId))),
        getDocs(query(taskCollection, where('originalDateId', '==', dateId))),
      ]);
      const unique = new Map<string, SegmentTask>();
      for (const item of [...scheduled.docs, ...originallyScheduled.docs]) {
        const task = readTask(item.id, item.data());
        if (task) unique.set(task.id, task);
      }
      return [...unique.values()];
    };

    const loadDayRecord = async (): Promise<DayRecord | null> => {
      const snapshot = await getDoc(doc(db, ...base, 'dayRecords', dateId));
      if (!snapshot.exists()) return null;
      const raw = snapshot.data();
      if (!isRecord(raw) || raw.dateId !== dateId) return null;
      return { ...raw, id: snapshot.id } as DayRecord;
    };

    const loadReflection = async (): Promise<ReflectionEntry | null> => {
      const snapshot = await getDoc(doc(db, ...base, 'reflections', dateId));
      if (!snapshot.exists()) return null;
      const raw = snapshot.data();
      if (!isRecord(raw) || raw.date !== dateId) return null;
      return raw as unknown as ReflectionEntry;
    };

    const settle = async <T,>(name: 'focusSessions' | 'tasks' | 'dayRecord' | 'reflection', promise: Promise<T>) => {
      try {
        const value = await promise;
        if (active) setState(previous => previous?.key === key
          ? { ...previous, [name]: value } as HistoricalDayActivity
          : previous);
      } catch {
        if (active) setState(previous => previous?.key === key
          ? { ...previous, failedSources: [...new Set([...previous.failedSources, name])] }
          : previous);
      }
    };

    const reads = [
      settle('focusSessions', loadFocus()),
      settle('tasks', loadTasks()),
      settle('dayRecord', loadDayRecord()),
      settle('reflection', loadReflection()),
    ];
    // Promise results update independently so a failure in one source cannot hide the others.
    void Promise.allSettled(reads).finally(() => {
      if (active) setState(previous => previous?.key === key ? { ...previous, loading: false } : previous);
    });

    return () => { active = false; };
  }, [uid, key, dateId, boundaryHour]);

  const current = state?.key === key ? state : null;
  return current ?? { key, ...emptyActivity, loading: Boolean(key) };
}
