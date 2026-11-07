import { useSettings } from "@/context/SettingsContext";
import { normalizeTaskTitle } from "@/utils/taskTitle";
import { useActivityDay } from "./useActivityDay";
import { createContext, createElement, useContext, type ReactNode } from "react";
import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  collection,
  arrayUnion,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  query,
  orderBy,
  deleteField,
  writeBatch,
  runTransaction,
} from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type {
  NewSegmentTask,
  SegmentTask,
  TaskStatus,
  TaskPriority,
  TaskSubtask,
  TaskRecurrence,
  TaskTemplate,
  RecurrenceEditScope,
} from '../types/tasks';
import type { TimeSegment } from '../types/habits';
import {
  getNextRecurrenceDate,
  getRecurrenceOccurrenceId,
  findMissingRecurringOccurrencesForToday,
  isRecurrenceEnded,
  projectRecurringTasks,
  getTaskSeriesId,
  getOccurrenceDate,
} from '../utils/taskRecurrence';

import { toast } from '@/lib/toast';
import { makeTaskUndo, taskUndoPatch, assertTaskUndoAllowed, type TaskUndoAction } from '../utils/taskRecovery';

const FINISHED_HISTORY_LIMIT = 50;
const migratedInboxUsers = new Set<string>();

async function migrateLegacyInboxTasks(uid: string, legacyTasks: SegmentTask[], todayId: string): Promise<void> {
  if (!legacyTasks.length || migratedInboxUsers.has(uid)) return;
  migratedInboxUsers.add(uid);
  try {
    for (let index = 0; index < legacyTasks.length; index += 450) {
      const batch = writeBatch(db);
      for (const task of legacyTasks.slice(index, index + 450)) {
        batch.update(doc(db, 'users', uid, 'segmentTasks', task.id), {
          dateId: todayId,
          isInbox: false,
          updatedAt: new Date().toISOString(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    migratedInboxUsers.delete(uid);
    console.warn('[useTasks] Could not move former Inbox tasks to Today', error);
  }
}

export interface TaskEdits {
  title?: string;
  estimatedMinutes?: number | null;
  notes?: string | null;
  categoryId?: string | null;
  priority?: TaskPriority | null;
  dueDate?: string | null;
  subtasks?: TaskSubtask[];
  tags?: string[];
  goalId?: string | null;
  isInbox?: boolean;
  actualMinutes?: number;
  recurrence?: TaskRecurrence | null;
  order?: number;
  matrixQuadrant?: 'do_first' | 'schedule' | 'delegate' | 'eliminate' | null;
  dateId?: string;
  segmentId?: string;
  segmentName?: string;
  attributedDayId?: string | null;
  scheduledTime?: string | null;
  reminderEnabled?: boolean;
  reminderMinutesBefore?: 5 | 15 | 30;
}

export interface UseTasksReturn {
  allTasks: SegmentTask[];
  trashedTasks: SegmentTask[];
  canUndoTaskAction: boolean;
  canRedoTaskAction: boolean;
  redoLastTaskAction: () => Promise<void>;
  undoLastTaskAction: () => Promise<void>;
  restoreTask: (taskId: string) => Promise<void>;
  editTaskRecurrence: (taskId: string, recurrence: TaskRecurrence | null, scope: RecurrenceEditScope) => Promise<void>;
  getTasksForDate: (dateId: string) => SegmentTask[];
  getTasksForDates: (dateIds: string[]) => SegmentTask[];
  getTasksForSegment: (segmentId: string) => SegmentTask[];
  todayTasks: SegmentTask[];
  pastTasks: SegmentTask[];
  futureTasks: SegmentTask[];
  overdueTasks: SegmentTask[];
  upcomingTasks: SegmentTask[];
  noEstimateTasks: SegmentTask[];
  droppedTasks: SegmentTask[];
  recentFinishedTasks: SegmentTask[];
  taskTemplates: TaskTemplate[];
  loading: boolean;
  error: string | null;
  addTask: (task: NewSegmentTask) => Promise<SegmentTask | void>;
  editTask: (taskId: string, edits: TaskEdits) => Promise<void>;
  reorderTasks: (reorderedTasks: SegmentTask[]) => Promise<void>;
  setTaskQuadrant: (taskId: string, quadrant: 'do_first' | 'schedule' | 'delegate' | 'eliminate' | null) => Promise<void>;
  toggleTaskStatus: (taskId: string) => Promise<void>;
  setTaskStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  assignTaskToTodaySegment: (taskId: string, segmentId: string, segmentName: string) => Promise<void>;
  // Subtasks
  toggleSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  addSubtask: (taskId: string, title: string) => Promise<void>;
  deleteSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  // Recurrence
  skipRecurrenceOccurrence: (taskId: string) => Promise<void>;
  // Bulk actions
  bulkSetStatus: (taskIds: string[], status: TaskStatus) => Promise<void>;
  bulkMoveDate: (taskIds: string[], targetDateId: string) => Promise<void>;
  bulkSetCategory: (taskIds: string[], categoryId: string | null) => Promise<void>;
  bulkLinkSegment: (taskIds: string[], segmentId: string, segmentName: string) => Promise<void>;
  bulkDelete: (taskIds: string[]) => Promise<void>;
  // Templates
  saveTaskAsTemplate: (taskId: string) => Promise<TaskTemplate>;
  addTaskFromTemplate: (templateId: string, targetDateId?: string) => Promise<void>;
  deleteTaskTemplate: (templateId: string) => Promise<void>;
}

function useTasksState(): UseTasksReturn {
  const { settings } = useSettings();
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cached = uid ? localCache.get<SegmentTask[]>(uid, 'segmentTasks') : null;
  const cachedTemplates = uid ? localCache.get<TaskTemplate[]>(uid, 'taskTemplates') : null;

  const [storedTasks, setTasks] = useState<SegmentTask[]>(cached ?? []);
  const tasks = useMemo(() => storedTasks.filter((task) => !task.deletedAt), [storedTasks]);
  const trashedTasks = useMemo(() => storedTasks.filter((task) => task.deletedAt), [storedTasks]);
  const undoStack = useRef<TaskUndoAction[]>([]);
  const redoStack = useRef<TaskUndoAction[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const historyBusy = useRef(false);
  const activeUid = useRef(uid); activeUid.current = uid;
  useEffect(() => { undoStack.current = []; redoStack.current = []; setUndoCount(0); setRedoCount(0); }, [uid]);

  async function replayTaskAction(action: TaskUndoAction): Promise<TaskUndoAction> {
    return runTransaction(db, async (tx) => {
      if (activeUid.current !== action.uid) throw new Error('Workspace changed. Return to the original workspace to undo.');
      const saved = await Promise.all(action.changes.map((change) => tx.get(doc(db, 'users', action.uid, 'segmentTasks', change.id))));
      saved.forEach((snapshot, i) => assertTaskUndoAllowed(snapshot.data(), action.changes[i]));
      const inverse: TaskUndoAction = { uid: action.uid, label: action.label, changes: [] };
      action.changes.forEach((change, i) => {
        const patch = taskUndoPatch(change);
        // Restore the version that preceded this action so consecutive undos on
        // the same task remain valid. Unrelated later writes still fail above.
        const token = change.previousMutationId ?? crypto.randomUUID();
        inverse.changes.push(makeTaskUndo({ ...saved[i].data(), id: change.id } as SegmentTask, patch, token));
        tx.update(doc(db, 'users', action.uid, 'segmentTasks', change.id), {
          ...patch, updatedAt: new Date().toISOString(), lastTaskMutationId: token,
        });
      });
      return inverse;
    }, { workspaceUid: action.uid });
  }
  async function travelTaskHistory(direction: 'undo' | 'redo'): Promise<void> {
    if (historyBusy.current) return;
    const source = direction === 'undo' ? undoStack : redoStack;
    const destination = direction === 'undo' ? redoStack : undoStack;
    const action = source.current.at(-1);
    if (!action || action.uid !== uid) return;
    historyBusy.current = true;
    try {
      const inverse = await replayTaskAction(action);
      if (activeUid.current !== action.uid) return;
      source.current = source.current.filter((item) => item !== action);
      destination.current = [...destination.current.slice(-19), inverse];
      setUndoCount(undoStack.current.length);
      setRedoCount(redoStack.current.length);
    } finally { historyBusy.current = false; }
  }
  async function undoLastTaskAction(): Promise<void> { await travelTaskHistory('undo'); }
  async function redoLastTaskAction(): Promise<void> { await travelTaskHistory('redo'); }
  function rememberUndo(action: TaskUndoAction) {
    if (activeUid.current !== action.uid || !action.changes.length) return;
    undoStack.current = [...undoStack.current.slice(-19), action];
    redoStack.current = [];
    setUndoCount(undoStack.current.length);
    setRedoCount(0);
  }
  const [taskTemplates, setTaskTemplates] = useState<TaskTemplate[]>(cachedTemplates ?? []);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);
  const { todayId } = useActivityDay();

  useEffect(() => {
    if (!uid) {
      setTasks([]);
      setTaskTemplates([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<SegmentTask[]>(uid, 'segmentTasks');
    if (freshCached !== null) {
      setTasks(freshCached);
      setLoading(false);
    } else {
      setTasks([]);
      setLoading(true);
    }

    const tasksRef = collection(db, 'users', uid, 'segmentTasks');
    const q = query(tasksRef, orderBy('createdAt', 'desc'));

    const unsubscribeTasks = onSnapshot(
      q,
      (snapshot) => {
        const fetched: SegmentTask[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SegmentTask, 'id'>),
        }));
        void migrateLegacyInboxTasks(uid, fetched.filter((task) => task.isInbox || !task.dateId || task.dateId === 'inbox'), todayId);
        setTasks(fetched);
        localCache.set(uid, 'segmentTasks', fetched);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[useTasks] Firestore listener error:', err);
        setError('Failed to load tasks. Please try again.');
        setLoading(false);
      }
    );

    // Templates listener
    const templatesRef = collection(db, 'users', uid, 'taskTemplates');
    const qTemplates = query(templatesRef, orderBy('createdAt', 'desc'));
    const unsubscribeTemplates = onSnapshot(
      qTemplates,
      (snapshot) => {
        const fetched: TaskTemplate[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TaskTemplate, 'id'>),
        }));
        setTaskTemplates(fetched);
        localCache.set(uid, 'taskTemplates', fetched);
      },
      (err) => {
        console.warn('[useTasks] Task templates listener error:', err);
      }
    );

    return () => {
      unsubscribeTasks();
      unsubscribeTemplates();
    };
  }, [uid]);

  // Synchronize recurring tasks for today:
  // If a task repeats today and has no instance for today, auto-spawn it,
  // leaving yesterday's (or older) instances untouched as overdue!
  const hasSyncedRecurrenceRef = useRef<string>('');
  useEffect(() => {
    if (!uid || loading || tasks.length === 0) return;
    const syncKey = `${uid}_${todayId}_${tasks.filter((task) => task.recurrence).map((task) => `${task.id}:${task.dateId}:${JSON.stringify([task.recurrence, task.recurrenceRules])}`).sort().join('|')}`;
    if (hasSyncedRecurrenceRef.current === syncKey) return;

    const missingPlans = findMissingRecurringOccurrencesForToday(storedTasks, todayId);
    if (missingPlans.length === 0) {
      hasSyncedRecurrenceRef.current = syncKey;
      return;
    }

    hasSyncedRecurrenceRef.current = syncKey;
    let cancelled = false;
    void (async () => {
      try {
        for (const plan of missingPlans) {
          if (cancelled) return;
          const nextTask = { ...plan.sourceTask, id: plan.occurrenceId };
          const { id, ...data } = nextTask;
          await runTransaction(db, async (tx) => {
            const existing = await tx.get(doc(db, 'users', uid, 'segmentTasks', id));
            const root = await tx.get(doc(db, 'users', uid, 'segmentTasks', plan.seriesId));
            const current = root.exists() ? { ...root.data(), id: plan.seriesId } as SegmentTask : null;
            const fresh = current ? projectRecurringTasks([...storedTasks.filter((task) => task.id !== plan.seriesId), current], [todayId], todayId).find((task) => task.id === id) : null;
            if (!existing.exists() && fresh) {
              const { id: ignored, ...value } = fresh;
              tx.set(doc(db, 'users', uid, 'segmentTasks', id), value);
            }
          }, { workspaceUid: uid });
        }
      } catch (error) {
        hasSyncedRecurrenceRef.current = '';
        console.warn('[useTasks] Recurrence sync will retry when connected', error);
      }
    })();
    const retry = () => { hasSyncedRecurrenceRef.current = ''; setTasks((items) => [...items]); };
    window.addEventListener('online', retry);
    return () => { cancelled = true; window.removeEventListener('online', retry); };
  }, [uid, loading, storedTasks, todayId]);

  const addTask = async (task: NewSegmentTask): Promise<SegmentTask | void> => {
    if (!uid) throw new Error('User not authenticated');
    const title = normalizeTaskTitle(task.title, settings.autoCapitalizeTasks);
    if (!title) return;
    const tasksRef = collection(db, 'users', uid, 'segmentTasks');

    const dateId = task.dateId && task.dateId !== 'inbox' ? task.dateId : todayId;
    const dateTasks = tasks.filter((existing) => existing.dateId === dateId && !existing.isInbox);
    const nextOrder = dateTasks.reduce(
      (lowest, existing) => typeof existing.order === 'number' ? Math.min(lowest, existing.order) : lowest,
      0
    ) - 1;

    const data: Record<string, unknown> = {
      segmentId: task.segmentId || '',
      segmentName: task.segmentName || '',
      dateId,
      title,
      status: 'pending',
      createdAt: new Date().toISOString(),
      ...(typeof task.estimatedMinutes === 'number' ? { estimatedMinutes: task.estimatedMinutes } : {}),
      ...(task.notes ? { notes: task.notes.trim() } : {}),
      ...(task.categoryId ? { categoryId: task.categoryId } : {}),
      ...(task.goalId ? { goalId: task.goalId } : {}),
      ...(task.priority ? { priority: task.priority } : {}),
      ...(task.dueDate ? { dueDate: task.dueDate } : {}),
      ...(Array.isArray(task.subtasks) ? { subtasks: task.subtasks } : {}),
      ...(Array.isArray(task.tags) ? { tags: task.tags } : {}),
      ...(task.recurrence ? { recurrence: task.recurrence } : {}),
      ...(task.templateId ? { templateId: task.templateId } : {}),
      order: typeof task.order === 'number' ? task.order : nextOrder,
      ...(task.matrixQuadrant ? { matrixQuadrant: task.matrixQuadrant } : {}),
      ...(task.attributedDayId ? { attributedDayId: task.attributedDayId } : {}),
      ...(task.scheduledTime ? { scheduledTime: task.scheduledTime } : {}),
      ...(typeof task.reminderEnabled === 'boolean' ? { reminderEnabled: task.reminderEnabled } : {}),
      ...(task.reminderMinutesBefore ? { reminderMinutesBefore: task.reminderMinutesBefore } : {}),
      ...(task.linkedTemplateId
        ? { linkedTemplateId: task.linkedTemplateId, linkedTemplateName: task.linkedTemplateName ?? '', resolved: false }
        : {}),
    };

    const docRef = await addDoc(tasksRef, data);
    const newTask: SegmentTask = {
      id: docRef.id,
      ...data,
    } as SegmentTask;

    setTasks((prev) => {
      const updated = [newTask, ...prev.filter((t) => t.id !== newTask.id)];
      if (uid) localCache.set(uid, 'segmentTasks', updated);
      return updated;
    });

    return newTask;
  };

  const resolveTask = (taskId: string): SegmentTask | undefined => {
    const existing = tasks.find((task) => task.id === taskId);
    if (existing) return existing;
    if (!taskId.startsWith('rec_')) return;
    const dateId = taskId.slice(-10);
    return projectRecurringTasks(tasks, [dateId], todayId).find((task) => task.id === taskId);
  };

  const materializing = useRef(new Map<string, Promise<SegmentTask | undefined>>());
  const materializeTask = async (taskId: string): Promise<SegmentTask | undefined> => {
    const existing = tasks.find((task) => task.id === taskId);
    if (existing) return existing;
    const key = `${uid}:${taskId}`;
    const pending = materializing.current.get(key);
    if (pending) return pending;
    const task = resolveTask(taskId);
    if (!task) throw new Error('This task is no longer available');
    const operation = (async () => {
      const ref = doc(db, 'users', uid, 'segmentTasks', taskId);
      return runTransaction(db, async (tx) => {
        const saved = await tx.get(ref);
        if (saved.exists()) return { ...saved.data(), id: taskId } as SegmentTask;
        const seriesId = getTaskSeriesId(task);
        const root = await tx.get(doc(db, 'users', uid, 'segmentTasks', seriesId));
        const canonical = root.exists() ? projectRecurringTasks([
          ...storedTasks.filter((item) => item.id !== seriesId), { ...root.data(), id: seriesId } as SegmentTask,
        ], [task.dateId], todayId).find((item) => item.id === taskId) : null;
        if (!canonical) throw new Error('The repeat schedule changed. Refresh this day before editing.');
        const { id, ...data } = canonical;
        tx.set(ref, data);
        return canonical;
      }, { workspaceUid: uid });
    })();
    materializing.current.set(key, operation);
    try { return await operation; }
    finally { materializing.current.delete(key); }
  };

  const changeTasks = async (updates: Array<{ id: string; data: Record<string, unknown> }>, label = 'Tasks updated') => {
    if (!uid) throw new Error('User not authenticated');
    if (updates.length > 450) throw new Error('Select up to 450 tasks per action to keep changes atomic.');
    const batch = writeBatch(db);
    const changes = [];
    for (const update of updates) {
      const task = storedTasks.find((item) => item.id === update.id) ?? await materializeTask(update.id);
      if (!task) throw new Error('Task no longer available');
      const token = crypto.randomUUID();
      const payload: Record<string, unknown> = { ...update.data, lastTaskMutationId: token, updatedAt: new Date().toISOString() };
      if (update.data.dateId && (task.recurrence || task.recurrenceSeriesId)) payload.recurrenceDateId = getOccurrenceDate(task);
      changes.push(makeTaskUndo(task, payload, token));
      batch.update(doc(db, 'users', uid, 'segmentTasks', task.id), payload);
    }
    await batch.commit();
    rememberUndo({ uid, label, changes });
  };

  const editTaskRecurrence = async (taskId: string, rule: TaskRecurrence | null, scope: RecurrenceEditScope): Promise<void> => {
    const task = await materializeTask(taskId);
    if (!task) return;
    const seriesId = getTaskSeriesId(task);
    const rootRef = doc(db, 'users', uid, 'segmentTasks', seriesId);
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    await runTransaction(db, async (tx) => {
      const rootSnapshot = await tx.get(rootRef);
      const currentSnapshot = taskId === seriesId ? rootSnapshot : await tx.get(taskRef);
      if (!rootSnapshot.exists() || !currentSnapshot.exists()) throw new Error('This recurring series is no longer available');
      const root = { ...rootSnapshot.data(), id: seriesId } as SegmentTask;
      const current = { ...currentSnapshot.data(), id: taskId } as SegmentTask;
      const anchor = getOccurrenceDate(root);
      const originalRules = root.recurrenceRules ?? (root.recurrence ? [{ fromDate: anchor, rule: root.recurrence }] : []);
      const date = scope === 'series' ? anchor : getOccurrenceDate(current);
      const normalized = rule ? Object.fromEntries(Object.entries(rule).filter(([key, value]) => key !== 'parentSeriesId' && value !== undefined)) as unknown as TaskRecurrence : null;
      const rootPatch: Record<string, unknown> = { recurrenceSeriesId: seriesId, lastTaskMutationId: crypto.randomUUID(), updatedAt: new Date().toISOString() };
      if (scope === 'occurrence') rootPatch.recurrenceRules = originalRules;
      else rootPatch.recurrenceRules = [...(scope === 'series' ? [] : originalRules.filter((item) => item.fromDate < date)), { fromDate: date, rule: normalized, preserveBeforeDate: todayId }];
      const occurrencePatch = { recurrenceSeriesId: seriesId, recurrenceException: scope === 'occurrence', recurrence: normalized ? { ...normalized, parentSeriesId: seriesId } : deleteField() };
      tx.update(rootRef, { ...rootPatch, ...(taskId === seriesId ? occurrencePatch : {}) });
      if (taskId !== seriesId) tx.update(taskRef, { ...occurrencePatch, updatedAt: new Date().toISOString() });
    }, { workspaceUid: uid });
  };

  const editTask = async (taskId: string, edits: TaskEdits): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const currentTask = await materializeTask(taskId);
    if (edits.isInbox || edits.dateId === 'inbox') {
      edits = { ...edits, dateId: todayId, isInbox: false };
    }
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    const payload: Record<string, unknown> = { updatedAt: new Date().toISOString() };

    if (edits.title !== undefined) {
      const trimmed = normalizeTaskTitle(edits.title, settings.autoCapitalizeTasks);
      if (!trimmed) return;
      payload.title = trimmed;
    }

    if (edits.estimatedMinutes !== undefined) {
      payload.estimatedMinutes = edits.estimatedMinutes === null ? deleteField() : edits.estimatedMinutes;
    }

    if (edits.notes !== undefined) {
      payload.notes = edits.notes === null || edits.notes.trim() === '' ? deleteField() : edits.notes.trim();
    }

    if (edits.categoryId !== undefined) {
      payload.categoryId = edits.categoryId === null ? deleteField() : edits.categoryId;
    }

    if (edits.priority !== undefined) {
      payload.priority = edits.priority === null ? deleteField() : edits.priority;
    }

    if (edits.dueDate !== undefined) {
      payload.dueDate = edits.dueDate === null ? deleteField() : edits.dueDate;
    }

    if (edits.subtasks !== undefined) {
      payload.subtasks = edits.subtasks;
    }

    if (edits.tags !== undefined) {
      payload.tags = edits.tags;
    }

    if (edits.goalId !== undefined) {
      payload.goalId = edits.goalId === null ? deleteField() : edits.goalId;
    }

    if (edits.isInbox !== undefined) {
      payload.isInbox = edits.isInbox;
      if (edits.isInbox) {
        payload.dateId = 'inbox';
        payload.segmentId = '';
        payload.segmentName = '';
        payload.scheduledTime = deleteField();
      }
    }

    if (edits.recurrence !== undefined) {
      payload.recurrence = edits.recurrence === null ? deleteField() : edits.recurrence;
    }

    if (edits.order !== undefined) {
      payload.order = edits.order;
    }

    if (edits.actualMinutes !== undefined) {
      payload.actualMinutes = edits.actualMinutes;
    }

    if (edits.matrixQuadrant !== undefined) {
      payload.matrixQuadrant = edits.matrixQuadrant === null ? deleteField() : edits.matrixQuadrant;
    }

    if (edits.dateId !== undefined) {
      payload.dateId = edits.dateId;
      if (currentTask && (currentTask.recurrence || currentTask.recurrenceSeriesId) && edits.dateId !== currentTask.dateId) {
        payload.recurrenceDateId = currentTask.recurrenceDateId ??
          (currentTask.id.startsWith('rec_') ? currentTask.id.slice(-10) : currentTask.dateId);
      }
      if (edits.dateId !== 'inbox') {
        payload.isInbox = false;
      } else {
        payload.isInbox = true;
        payload.segmentId = '';
        payload.segmentName = '';
        payload.scheduledTime = deleteField();
      }
    }

    if (edits.segmentId !== undefined) {
      payload.segmentId = edits.segmentId;
      payload.segmentName = edits.segmentName || '';
    }

    if (edits.attributedDayId !== undefined) {
      payload.attributedDayId = edits.attributedDayId === null ? deleteField() : edits.attributedDayId;
    }

    if (edits.scheduledTime !== undefined) {
      payload.scheduledTime = edits.scheduledTime === null ? deleteField() : edits.scheduledTime;
    }

    if (edits.reminderEnabled !== undefined) {
      payload.reminderEnabled = edits.reminderEnabled;
    }

    if (edits.reminderMinutesBefore !== undefined) {
      payload.reminderMinutesBefore = edits.reminderMinutesBefore;
    }

    await changeTasks([{ id: taskId, data: payload }], edits.dateId ? 'Task moved' : 'Task updated');
  };

  const reorderTasks = async (reorderedTasks: SegmentTask[]): Promise<void> => {
    if (!uid || reorderedTasks.length === 0) return;

    // Firestore snapshots provide immediate local feedback and rollback on rejection.
    await changeTasks( reorderedTasks.map((task, order) => ({
      id: task.id, data: { order, updatedAt: new Date().toISOString() },
    })));
  };

  const setTaskQuadrant = async (
    taskId: string,
    quadrant: 'do_first' | 'schedule' | 'delegate' | 'eliminate' | null
  ): Promise<void> => {
    await editTask(taskId, { matrixQuadrant: quadrant });
  };

  const setTaskStatus = async (taskId: string, status: TaskStatus): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const task = await materializeTask(taskId);
    if (!task) return;

    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    const now = new Date().toISOString();

    const payload: Record<string, unknown> = {
      status,
      updatedAt: now,
      completedAt: status === 'finished' ? now : null,
      ...(status === 'finished' ? { completionDates: arrayUnion(now) } : {}),
    };

    if (status === 'finished' && task.subtasks) {
      payload.subtasks = task.subtasks.map(subtask => ({ ...subtask, completed: true }));
    }

    const token = crypto.randomUUID();
    payload.lastTaskMutationId = token;
    let before = task;
    if (task.recurrence && (typeof navigator === 'undefined' || navigator.onLine)) {
      await runTransaction(db, async (tx) => {
        const current = await tx.get(taskRef);
        if (!current.exists()) throw new Error('Task is no longer available');
        before = { ...current.data(), id: taskId } as SegmentTask;
        if (before.deletedAt) throw new Error('Restore this task from Trash first');
        const seriesId = getTaskSeriesId(before);
        const root = seriesId === taskId ? current : await tx.get(doc(db, 'users', uid, 'segmentTasks', seriesId));
        const freshTasks = [...storedTasks.filter((item) => item.id !== seriesId && item.id !== taskId), before,
          ...(seriesId !== taskId && root.exists() ? [{ ...root.data(), id: seriesId } as SegmentTask] : [])];
        const nextDate = getNextRecurrenceDate(getOccurrenceDate(before), before.recurrence ?? task.recurrence!);
        const nextTask = projectRecurringTasks(freshTasks, [nextDate], getOccurrenceDate(before))
          .find((item) => getTaskSeriesId(item) === seriesId && item.dateId === nextDate);
        const nextRef = nextTask ? doc(db, 'users', uid, 'segmentTasks', nextTask.id) : null;
        const existing = nextRef ? await tx.get(nextRef) : null;
        if (before.status === status) return;
        tx.update(taskRef, payload);
        if (status === 'finished' && nextTask && nextRef && !existing?.exists()) {
          const { id, ...data } = nextTask; tx.set(nextRef, data);
        }
      }, { workspaceUid: uid });
      if (before.status !== status) rememberUndo({ uid, label: status === 'finished' ? 'Task completed' : 'Task status updated', changes: [makeTaskUndo(before, payload, token)] });
    } else {
      await changeTasks([{ id: taskId, data: payload }], status === 'finished' ? 'Task completed' : 'Task status updated');
    }
  };

  const toggleTaskStatus = async (taskId: string): Promise<void> => {
    const task = resolveTask(taskId);
    if (!task) return;
    const nextStatus: TaskStatus = task.status === 'finished' ? 'pending' : 'finished';
    await setTaskStatus(taskId, nextStatus);
  };

  const skipRecurrenceOccurrence = async (taskId: string): Promise<void> => {
    await setTaskStatus(taskId, 'dropped');
  };

  const deleteTask = async (taskId: string): Promise<void> => {
    await changeTasks([{ id: taskId, data: { deletedAt: new Date().toISOString() } }], 'Task moved to Trash');
  };
  const restoreTask = async (taskId: string): Promise<void> => {
    await changeTasks([{ id: taskId, data: { deletedAt: deleteField(), ...(storedTasks.find((task) => task.id === taskId)?.recurrenceSeriesId ? { recurrenceException: true } : {}) } }], 'Task restored');
  };

  const assignTaskToTodaySegment = async (
    taskId: string,
    segmentId: string,
    segmentName: string
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    await updateDoc(taskRef, {
      segmentId,
      segmentName,
      dateId: todayId,
      isInbox: false,
      updatedAt: new Date().toISOString(),
      linkedTemplateId: deleteField(),
      linkedTemplateName: deleteField(),
      resolved: deleteField(),
    });
  };

  // ── Subtasks ──────────────────────────────────────────────────────────
  const toggleSubtask = async (taskId: string, subtaskId: string): Promise<void> => {
    const task = await materializeTask(taskId);
    if (!task || !task.subtasks) return;
    const updatedSubtasks = task.subtasks.map((st) =>
      st.id === subtaskId ? { ...st, completed: !st.completed } : st
    );
    await editTask(taskId, { subtasks: updatedSubtasks });
  };

  const addSubtask = async (taskId: string, title: string): Promise<void> => {
    const task = await materializeTask(taskId);
    if (!task) return;
    const trimmed = title.trim();
    if (!trimmed) return;
    const newSubtask: TaskSubtask = {
      id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      completed: false,
    };
    const updatedSubtasks = [...(task.subtasks || []), newSubtask];
    await editTask(taskId, { subtasks: updatedSubtasks });
  };

  const deleteSubtask = async (taskId: string, subtaskId: string): Promise<void> => {
    const task = await materializeTask(taskId);
    if (!task || !task.subtasks) return;
    const updatedSubtasks = task.subtasks.filter((st) => st.id !== subtaskId);
    await editTask(taskId, { subtasks: updatedSubtasks });
  };

  // ── Bulk Actions ──────────────────────────────────────────────────────
  const bulkSetStatus = async (taskIds: string[], status: TaskStatus): Promise<void> => {
    if (!uid || taskIds.length === 0) return;
    const now = new Date().toISOString();
    await changeTasks( [...new Set(taskIds)].map(id => ({ id, data: {
        status,
        updatedAt: now,
        completedAt: status === 'finished' ? now : null,
      ...(status === 'finished' ? { completionDates: arrayUnion(now) } : {}),
      } })));
  };

  const bulkMoveDate = async (taskIds: string[], targetDateId: string): Promise<void> => {
    if (!uid || taskIds.length === 0) return;
    const now = new Date().toISOString();
    const dateId = targetDateId && targetDateId !== 'inbox' ? targetDateId : todayId;
    await changeTasks( [...new Set(taskIds)].map(id => ({ id, data: {
        dateId,
        isInbox: false,
        updatedAt: now,
      } })));
  };

  const bulkSetCategory = async (taskIds: string[], categoryId: string | null): Promise<void> => {
    if (!uid || taskIds.length === 0) return;
    const now = new Date().toISOString();
    await changeTasks( [...new Set(taskIds)].map(id => ({ id, data: {
        categoryId: categoryId === null ? deleteField() : categoryId,
        updatedAt: now,
      } })));
  };

  const bulkLinkSegment = async (
    taskIds: string[],
    segmentId: string,
    segmentName: string
  ): Promise<void> => {
    if (!uid || taskIds.length === 0) return;
    const now = new Date().toISOString();
    await changeTasks( [...new Set(taskIds)].map(id => ({ id, data: {
        segmentId,
        segmentName,
        updatedAt: now,
      } })));
  };

  const bulkDelete = async (taskIds: string[]): Promise<void> => {
    await changeTasks([...new Set(taskIds)].map((id) => ({ id, data: { deletedAt: new Date().toISOString() } })), 'Tasks moved to Trash');
  };

  // ── Task Templates ────────────────────────────────────────────────────
  const saveTaskAsTemplate = async (taskId: string): Promise<TaskTemplate> => {
    if (!uid) throw new Error('User not authenticated');
    const task = tasks.find((t) => t.id === taskId);
    if (!task) throw new Error('Task not found');

    const templateId = `tt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const template: TaskTemplate = {
      id: templateId,
      title: task.title,
      estimatedMinutes: task.estimatedMinutes,
      categoryId: task.categoryId,
      priority: task.priority,
      subtasks: task.subtasks?.map((st) => ({ ...st, completed: false })),
      notes: task.notes,
      createdAt: new Date().toISOString(),
    };

    const docRef = doc(db, 'users', uid, 'taskTemplates', templateId);
    await setDoc(docRef, template);
    return template;
  };

  const addTaskFromTemplate = async (templateId: string, targetDateId?: string): Promise<void> => {
    const template = taskTemplates.find((t) => t.id === templateId);
    if (!template) return;
    await addTask({
      title: template.title,
      dateId: targetDateId || todayId,
      segmentId: '',
      segmentName: '',
      estimatedMinutes: template.estimatedMinutes,
      categoryId: template.categoryId,
      priority: template.priority,
      notes: template.notes,
      subtasks: template.subtasks?.map((st) => ({ ...st, completed: false })),
      templateId: template.id,
    });
  };

  const deleteTaskTemplate = async (templateId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const docRef = doc(db, 'users', uid, 'taskTemplates', templateId);
    await deleteDoc(docRef);
  };

  // ── Queries & Smart Lists ─────────────────────────────────────────────
  const allTasks = useMemo(() => projectRecurringTasks(storedTasks, [...new Set(tasks.map((task) => task.dateId))], todayId, false).map((task) =>
    task.isInbox || !task.dateId || task.dateId === 'inbox'
      ? { ...task, dateId: todayId, isInbox: false }
      : task
  ), [storedTasks, tasks, todayId]);

  const getTasksForDates = useCallback(
    (dateIds: string[]): SegmentTask[] => projectRecurringTasks(storedTasks, dateIds, todayId),
    [storedTasks, todayId]
  );
  const getTasksForDate = useCallback(
    (dateId: string): SegmentTask[] => getTasksForDates([dateId]),
    [getTasksForDates]
  );

  const getTasksForSegment = useCallback(
    (segmentId: string): SegmentTask[] => allTasks.filter((task) => task.segmentId === segmentId),
    [allTasks]
  );

  const todayTasks = useMemo(
    () => allTasks
      .map((task, index) => ({ task, index }))
      .filter(({ task }) => task.dateId === todayId && !task.isInbox)
      .sort((a, b) => {
        const aHasOrder = typeof a.task.order === 'number';
        const bHasOrder = typeof b.task.order === 'number';
        if (aHasOrder && bHasOrder && a.task.order !== b.task.order) return a.task.order! - b.task.order!;
        if (aHasOrder !== bHasOrder) return aHasOrder ? -1 : 1;
        return a.index - b.index;
      })
      .map(({ task }) => task),
    [allTasks, todayId]
  );

  const pastTasks = useMemo(
    () =>
      allTasks.filter(
        (task) =>
          task.status === 'pending' &&
          task.dateId &&
          task.dateId !== 'inbox' &&
          !task.isInbox &&
          task.dateId < todayId
      ),
    [allTasks, todayId]
  );

  const futureTasks = useMemo(
    () =>
      allTasks
        .filter(
          (task) =>
            task.dateId &&
            task.dateId !== 'inbox' &&
            !task.isInbox &&
            task.dateId > todayId
        )
        .sort((a, b) => a.dateId.localeCompare(b.dateId)),
    [allTasks, todayId]
  );

  const overdueTasks = useMemo(
    () =>
      allTasks.filter(
        (task) =>
          task.status === 'pending' &&
          !task.isInbox &&
          ((task.dateId && task.dateId !== 'inbox' && task.dateId < todayId) ||
            (task.dueDate && task.dueDate < todayId))
      ),
    [allTasks, todayId]
  );

  const upcomingTasks = useMemo(
    () =>
      allTasks
        .filter(
          (task) =>
            task.status === 'pending' &&
            !task.isInbox &&
            task.dateId &&
            task.dateId !== 'inbox' &&
            task.dateId > todayId
        )
        .sort((a, b) => a.dateId.localeCompare(b.dateId)),
    [allTasks, todayId]
  );

  const noEstimateTasks = useMemo(
    () =>
      allTasks.filter(
        (task) =>
          task.status === 'pending' &&
          (!task.estimatedMinutes || task.estimatedMinutes === 0)
      ),
    [allTasks]
  );

  const droppedTasks = useMemo(
    () => allTasks.filter((task) => task.status === 'dropped'),
    [allTasks]
  );

  const recentFinishedTasks = useMemo(
    () =>
      allTasks
        .filter((task) => task.status === 'finished')
        .sort((a, b) => {
          const aTime = new Date((a.completedAt as string) ?? (a.createdAt as string)).getTime();
          const bTime = new Date((b.completedAt as string) ?? (b.createdAt as string)).getTime();
          return bTime - aTime;
        })
        .slice(0, FINISHED_HISTORY_LIMIT),
    [allTasks]
  );

  // ── Resolve arrived future tasks ────────────────────────────────────
  useEffect(() => {
    if (!uid) return;

    const arrivedUnresolved = tasks.filter(
      (task) => task.linkedTemplateId && !task.resolved && task.dateId <= todayId
    );
    if (arrivedUnresolved.length === 0) return;

    let cancelled = false;

    (async () => {
      const byDate = new Map<string, SegmentTask[]>();
      arrivedUnresolved.forEach((task) => {
        const bucket = byDate.get(task.dateId) ?? [];
        bucket.push(task);
        byDate.set(task.dateId, bucket);
      });

      for (const [dateId, tasksForDate] of byDate) {
        if (cancelled) return;
        try {
          const dayRef = doc(db, 'users', uid, 'dailyHabits', dateId);
          const daySnap = await getDoc(dayRef);
          const rawSegments = (daySnap.exists() ? daySnap.data()?.segments : []) as
            | TimeSegment[]
            | undefined;
          const daySegments = Array.isArray(rawSegments)
            ? rawSegments.filter((segment): segment is TimeSegment => typeof segment?.name === 'string')
            : [];

          for (const task of tasksForDate) {
            if (cancelled) return;
            try {
              const targetName = (task.linkedTemplateName ?? '').trim().toLowerCase();
              const match = daySegments.find((segment) => segment.name.trim().toLowerCase() === targetName);
              const taskRef = doc(db, 'users', uid, 'segmentTasks', task.id);
              await updateDoc(taskRef, {
                resolved: true,
                ...(match ? { segmentId: match.id, segmentName: match.name } : {}),
              });
            } catch (taskErr) {
              console.error('[useTasks] Failed to resolve individual future task:', task.id, taskErr);
            }
          }
        } catch (err) {
          console.error('[useTasks] Failed to resolve future task segment link:', err);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tasks, todayId, uid]);

  return {
    allTasks,
    trashedTasks,
    restoreTask,
    canUndoTaskAction: undoCount > 0,
    canRedoTaskAction: redoCount > 0,
    redoLastTaskAction,
    undoLastTaskAction,
    editTaskRecurrence,
    getTasksForDate,
    getTasksForDates,
    getTasksForSegment,
    todayTasks,
    pastTasks,
    futureTasks,
    overdueTasks,
    upcomingTasks,
    noEstimateTasks,
    droppedTasks,
    recentFinishedTasks,
    taskTemplates,
    loading,
    error,
    addTask,
    editTask,
    reorderTasks,
    setTaskQuadrant,
    toggleTaskStatus,
    setTaskStatus,
    deleteTask,
    assignTaskToTodaySegment,
    toggleSubtask,
    addSubtask,
    deleteSubtask,
    skipRecurrenceOccurrence,
    bulkSetStatus,
    bulkMoveDate,
    bulkSetCategory,
    bulkLinkSegment,
    bulkDelete,
    saveTaskAsTemplate,
    addTaskFromTemplate,
    deleteTaskTemplate,
  };
}

const TasksContext = createContext<ReturnType<typeof useTasksState> | null>(null);
export function TasksProvider({ children }: { children: ReactNode }) {
  const value = useTasksState();
  return createElement(TasksContext.Provider, { value }, children);
}
export function useTasks() {
  const value = useContext(TasksContext);
  if (!value) throw new Error("useTasks requires TasksProvider");
  return value;
}
