import { useLocalDateId } from "./useWallClock";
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
} from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import { getTodayId } from './useHabits';
import type {
  NewSegmentTask,
  SegmentTask,
  TaskStatus,
  TaskPriority,
  TaskSubtask,
  TaskRecurrence,
  TaskTemplate,
} from '../types/tasks';
import type { TimeSegment } from '../types/habits';
import {
  getNextRecurrenceDate,
  getRecurrenceOccurrenceId,
  findMissingRecurringOccurrencesForToday,
  isRecurrenceEnded,
} from '../utils/taskRecurrence';

import { deleteTasksWithGoalTrace } from '../utils/goalWorkHistory';

const FINISHED_HISTORY_LIMIT = 50;
const migratedInboxUsers = new Set<string>();

async function migrateLegacyInboxTasks(uid: string, legacyTasks: SegmentTask[]): Promise<void> {
  if (!legacyTasks.length || migratedInboxUsers.has(uid)) return;
  migratedInboxUsers.add(uid);
  try {
    const todayId = getTodayId();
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

/** Large selections may span batches; propagate failures instead of claiming success. */
async function commitTaskUpdates(uid: string, updates: Array<{ id: string; data: Record<string, unknown> }>): Promise<void> {
  for (let index = 0; index < updates.length; index += 400) {
    const batch = writeBatch(db);
    for (const update of updates.slice(index, index + 400)) {
      batch.update(doc(db, 'users', uid, 'segmentTasks', update.id), update.data);
    }
    await batch.commit();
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
  getTasksForDate: (dateId: string) => SegmentTask[];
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
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cached = uid ? localCache.get<SegmentTask[]>(uid, 'segmentTasks') : null;
  const cachedTemplates = uid ? localCache.get<TaskTemplate[]>(uid, 'taskTemplates') : null;

  const [tasks, setTasks] = useState<SegmentTask[]>(cached ?? []);
  const [taskTemplates, setTaskTemplates] = useState<TaskTemplate[]>(cachedTemplates ?? []);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);
  const todayId = useLocalDateId();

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
        void migrateLegacyInboxTasks(uid, fetched.filter((task) => task.isInbox || !task.dateId || task.dateId === 'inbox'));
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
    const syncKey = `${uid}_${todayId}`;
    if (hasSyncedRecurrenceRef.current === syncKey) return;

    const missingPlans = findMissingRecurringOccurrencesForToday(tasks, todayId);
    if (missingPlans.length === 0) {
      hasSyncedRecurrenceRef.current = syncKey;
      return;
    }

    hasSyncedRecurrenceRef.current = syncKey;
    const now = new Date().toISOString();
    const batch = writeBatch(db);
    const newItems: SegmentTask[] = [];

    for (const plan of missingPlans) {
      const task = plan.sourceTask;
      const nextDateTasks = tasks.filter((item) => item.dateId === todayId && !item.isInbox);
      const nextOrder = nextDateTasks.reduce(
        (lowest, item) => typeof item.order === 'number' ? Math.min(lowest, item.order) : lowest,
        0
      ) - 1;

      const nextTask: Omit<SegmentTask, 'id'> = {
        segmentId: task.segmentId || '',
        segmentName: task.segmentName || '',
        dateId: todayId,
        title: task.title,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
        ...(typeof task.estimatedMinutes === 'number' ? { estimatedMinutes: task.estimatedMinutes } : {}),
        ...(task.notes ? { notes: task.notes } : {}),
        ...(task.categoryId ? { categoryId: task.categoryId } : {}),
        ...(task.goalId ? { goalId: task.goalId } : {}),
        ...(task.priority ? { priority: task.priority } : {}),
        ...(task.dueDate ? { dueDate: todayId } : {}),
        ...(task.subtasks ? { subtasks: task.subtasks.map((subtask) => ({ ...subtask, completed: false })) } : {}),
        ...(task.tags ? { tags: task.tags } : {}),
        recurrence: { ...task.recurrence!, parentSeriesId: plan.seriesId },
        ...(task.matrixQuadrant ? { matrixQuadrant: task.matrixQuadrant } : {}),
        ...(task.scheduledTime ? { scheduledTime: task.scheduledTime } : {}),
        ...(task.reminderEnabled ? { reminderEnabled: true } : {}),
        ...(task.reminderMinutesBefore ? { reminderMinutesBefore: task.reminderMinutesBefore } : {}),
        order: nextOrder,
      };

      batch.set(doc(db, 'users', uid, 'segmentTasks', plan.occurrenceId), nextTask, { merge: true });
      newItems.push({ id: plan.occurrenceId, ...nextTask });
    }

    batch.commit().catch((err) => {
      console.warn('[useTasks] Error syncing recurring tasks for today:', err);
    });

    if (newItems.length > 0) {
      setTasks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const toAdd = newItems.filter((item) => !existingIds.has(item.id));
        return [...toAdd, ...prev];
      });
    }
  }, [uid, loading, tasks, todayId]);

  const addTask = async (task: NewSegmentTask): Promise<SegmentTask | void> => {
    if (!uid) throw new Error('User not authenticated');
    const title = task.title.trim();
    if (!title) return;
    const tasksRef = collection(db, 'users', uid, 'segmentTasks');

    const dateId = task.dateId && task.dateId !== 'inbox' ? task.dateId : getTodayId();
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

  const editTask = async (taskId: string, edits: TaskEdits): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    if (edits.isInbox || edits.dateId === 'inbox') {
      edits = { ...edits, dateId: getTodayId(), isInbox: false };
    }
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    const payload: Record<string, unknown> = { updatedAt: new Date().toISOString() };

    if (edits.title !== undefined) {
      const trimmed = edits.title.trim();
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

    await updateDoc(taskRef, payload);
  };

  const reorderTasks = async (reorderedTasks: SegmentTask[]): Promise<void> => {
    if (!uid || reorderedTasks.length === 0) return;

    // Firestore snapshots provide immediate local feedback and rollback on rejection.
    await commitTaskUpdates(uid, reorderedTasks.map((task, order) => ({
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
    const task = tasks.find((item) => item.id === taskId);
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

    // Complete a recurring task and create its next occurrence in one batch.
    // A stable document ID makes duplicate clicks and multiple tabs idempotent.
    if (status === 'finished' && task.recurrence) {
      const baseDate = task.dateId && task.dateId !== 'inbox' ? task.dateId : getTodayId();
      const nextDate = getNextRecurrenceDate(baseDate, task.recurrence);
      const seriesId = task.recurrence.parentSeriesId || task.id;
      const occurrenceId = getRecurrenceOccurrenceId(seriesId, nextDate);
      const occurrenceExists = tasks.some((item) => item.id === occurrenceId);
      const batch = writeBatch(db);
      batch.update(taskRef, payload);
      const totalSeriesOccurrences = tasks.filter((item) => (item.recurrence?.parentSeriesId || item.id) === seriesId).length;
      const isEnded = isRecurrenceEnded(nextDate, task.recurrence, totalSeriesOccurrences);
      if (!occurrenceExists && !isEnded) {
        const nextDateTasks = tasks.filter((item) => item.dateId === nextDate && !item.isInbox);
        const nextOrder = nextDateTasks.reduce(
          (lowest, item) => typeof item.order === 'number' ? Math.min(lowest, item.order) : lowest,
          0,
        ) - 1;
        const nextTask = {
          segmentId: task.segmentId || '',
          segmentName: task.segmentName || '',
          dateId: nextDate,
          title: task.title,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
          ...(typeof task.estimatedMinutes === 'number' ? { estimatedMinutes: task.estimatedMinutes } : {}),
          ...(task.notes ? { notes: task.notes } : {}),
          ...(task.categoryId ? { categoryId: task.categoryId } : {}),
          ...(task.goalId ? { goalId: task.goalId } : {}),
          ...(task.priority ? { priority: task.priority } : {}),
          ...(task.dueDate ? { dueDate: nextDate } : {}),
          ...(task.subtasks ? { subtasks: task.subtasks.map((subtask) => ({ ...subtask, completed: false })) } : {}),
          ...(task.tags ? { tags: task.tags } : {}),
          recurrence: { ...task.recurrence, parentSeriesId: seriesId },
          ...(task.matrixQuadrant ? { matrixQuadrant: task.matrixQuadrant } : {}),
          ...(task.scheduledTime ? { scheduledTime: task.scheduledTime } : {}),
          ...(task.reminderEnabled ? { reminderEnabled: true } : {}),
          ...(task.reminderMinutesBefore ? { reminderMinutesBefore: task.reminderMinutesBefore } : {}),
          order: nextOrder,
        };
        batch.set(doc(db, 'users', uid, 'segmentTasks', occurrenceId), nextTask, { merge: true });
      }
      await batch.commit();
    } else {
      await updateDoc(taskRef, payload);
    }
  };

  const toggleTaskStatus = async (taskId: string): Promise<void> => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    const nextStatus: TaskStatus = task.status === 'finished' ? 'pending' : 'finished';
    await setTaskStatus(taskId, nextStatus);
  };

  const skipRecurrenceOccurrence = async (taskId: string): Promise<void> => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task || !task.recurrence) return;

    const baseDate = task.dateId && task.dateId !== 'inbox' ? task.dateId : getTodayId();
    const nextDate = getNextRecurrenceDate(baseDate, task.recurrence);
    await editTask(taskId, { dateId: nextDate });
  };

  const deleteTask = async (taskId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    await deleteTasksWithGoalTrace(uid, [taskId]);
    setTasks(prev => {
      const updated = prev.filter(task => task.id !== taskId);
      localCache.set(uid, 'segmentTasks', updated);
      return updated;
    });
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
      dateId: getTodayId(),
      isInbox: false,
      updatedAt: new Date().toISOString(),
      linkedTemplateId: deleteField(),
      linkedTemplateName: deleteField(),
      resolved: deleteField(),
    });
  };

  // ── Subtasks ──────────────────────────────────────────────────────────
  const toggleSubtask = async (taskId: string, subtaskId: string): Promise<void> => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || !task.subtasks) return;
    const updatedSubtasks = task.subtasks.map((st) =>
      st.id === subtaskId ? { ...st, completed: !st.completed } : st
    );
    await editTask(taskId, { subtasks: updatedSubtasks });
  };

  const addSubtask = async (taskId: string, title: string): Promise<void> => {
    const task = tasks.find((t) => t.id === taskId);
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
    const task = tasks.find((t) => t.id === taskId);
    if (!task || !task.subtasks) return;
    const updatedSubtasks = task.subtasks.filter((st) => st.id !== subtaskId);
    await editTask(taskId, { subtasks: updatedSubtasks });
  };

  // ── Bulk Actions ──────────────────────────────────────────────────────
  const bulkSetStatus = async (taskIds: string[], status: TaskStatus): Promise<void> => {
    if (!uid || taskIds.length === 0) return;
    const now = new Date().toISOString();
    await commitTaskUpdates(uid, [...new Set(taskIds)].map(id => ({ id, data: {
        status,
        updatedAt: now,
        completedAt: status === 'finished' ? now : null,
      ...(status === 'finished' ? { completionDates: arrayUnion(now) } : {}),
      } })));
  };

  const bulkMoveDate = async (taskIds: string[], targetDateId: string): Promise<void> => {
    if (!uid || taskIds.length === 0) return;
    const now = new Date().toISOString();
    const dateId = targetDateId && targetDateId !== 'inbox' ? targetDateId : getTodayId();
    await commitTaskUpdates(uid, [...new Set(taskIds)].map(id => ({ id, data: {
        dateId,
        isInbox: false,
        updatedAt: now,
      } })));
  };

  const bulkSetCategory = async (taskIds: string[], categoryId: string | null): Promise<void> => {
    if (!uid || taskIds.length === 0) return;
    const now = new Date().toISOString();
    await commitTaskUpdates(uid, [...new Set(taskIds)].map(id => ({ id, data: {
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
    await commitTaskUpdates(uid, [...new Set(taskIds)].map(id => ({ id, data: {
        segmentId,
        segmentName,
        updatedAt: now,
      } })));
  };

  const bulkDelete = async (taskIds: string[]): Promise<void> => {
    if (!uid || taskIds.length === 0) return;
    await deleteTasksWithGoalTrace(uid, taskIds);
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
      dateId: targetDateId || getTodayId(),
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
  const allTasks = useMemo(() => tasks.map((task) =>
    task.isInbox || !task.dateId || task.dateId === 'inbox'
      ? { ...task, dateId: todayId, isInbox: false }
      : task
  ), [tasks, todayId]);

  const getTasksForDate = useCallback(
    (dateId: string): SegmentTask[] => allTasks.filter((task) => task.dateId === dateId),
    [allTasks]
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
      tasks.filter(
        (task) =>
          task.status === 'pending' &&
          task.dateId &&
          task.dateId !== 'inbox' &&
          !task.isInbox &&
          task.dateId < todayId
      ),
    [tasks, todayId]
  );

  const futureTasks = useMemo(
    () =>
      tasks
        .filter(
          (task) =>
            task.dateId &&
            task.dateId !== 'inbox' &&
            !task.isInbox &&
            task.dateId > todayId
        )
        .sort((a, b) => a.dateId.localeCompare(b.dateId)),
    [tasks, todayId]
  );

  const overdueTasks = useMemo(
    () =>
      tasks.filter(
        (task) =>
          task.status === 'pending' &&
          !task.isInbox &&
          ((task.dateId && task.dateId !== 'inbox' && task.dateId < todayId) ||
            (task.dueDate && task.dueDate < todayId))
      ),
    [tasks, todayId]
  );

  const upcomingTasks = useMemo(
    () =>
      tasks
        .filter(
          (task) =>
            task.status === 'pending' &&
            !task.isInbox &&
            task.dateId &&
            task.dateId !== 'inbox' &&
            task.dateId > todayId
        )
        .sort((a, b) => a.dateId.localeCompare(b.dateId)),
    [tasks, todayId]
  );

  const noEstimateTasks = useMemo(
    () =>
      tasks.filter(
        (task) =>
          task.status === 'pending' &&
          (!task.estimatedMinutes || task.estimatedMinutes === 0)
      ),
    [tasks]
  );

  const droppedTasks = useMemo(
    () => tasks.filter((task) => task.status === 'dropped'),
    [tasks]
  );

  const recentFinishedTasks = useMemo(
    () =>
      tasks
        .filter((task) => task.status === 'finished')
        .sort((a, b) => {
          const aTime = new Date((a.completedAt as string) ?? (a.createdAt as string)).getTime();
          const bTime = new Date((b.completedAt as string) ?? (b.createdAt as string)).getTime();
          return bTime - aTime;
        })
        .slice(0, FINISHED_HISTORY_LIMIT),
    [tasks]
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
    getTasksForDate,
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
