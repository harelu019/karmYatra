import { taskBlockPlacement } from '@/utils/taskBlockPlacement';
import { toast } from "@/lib/toast";
import { format, subDays, subMonths, subWeeks } from 'date-fns';
import { purgeTrashedTask } from '@/utils/purgeTrashedTask';
import { useSettings } from "@/context/SettingsContext";
import { taskDuplicateInput, taskDuplicateWithSubtasksInput } from '@/utils/taskDuplicate';
import { normalizeTaskTitle } from "@/utils/taskTitle";
import { HOT_DATA_WINDOW_DAYS } from '@/utils/analysisHistoryWindow';
import { blockTaskLinkPatch, type BlockTaskLinkChange } from '@/utils/blockTaskLinks';
import {
  buildActiveChildrenMap,
  buildDetachedSubtaskPatch,
  buildInlineChecklistMigrationPlan,
  canAcceptDirectSubtask,
  computeEffectiveEstimateMinutes,
} from '@/utils/taskHierarchy';
import { useActivityDay } from "./useActivityDay";
import { useOptionalDayCycle } from "./useDayCycle";
import { reportLegacyUsage, reportNonFatal } from "@/lib/diagnostics";
import { createLatestActionMap } from '@/utils/focusLatestActions';
import { createContext, createElement, useContext, type ReactNode } from "react";
import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getFullCollectionQuery,
  setDoc,
  query,
  orderBy,
  where,
  deleteField,
  writeBatch,
  runLocalAccountTransaction,
  type ApplicationTransaction,
} from '@/lib/dataStore';
import { getFirestoreNetworkPaused, isTransientNetworkError, subscribeFirestoreNetwork } from '@/lib/firebaseNetwork';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type {
  NewSegmentTask,
  SegmentTask,
  TaskStatus,
  TaskSubtask,
  TaskRecurrence,
  TaskTemplate,
  RecurrenceEditScope,
  TaskEditScope,
} from '../types/tasks';
import type { TimeSegment } from '../types/habits';
import {
  findMissingRecurringOccurrencesForToday,
  projectRecurringTasks,
  getTaskSeriesId,
  isActivelyRepeatingTask,
  isPartOfRecurrenceSeries,
} from '../utils/taskRecurrence';

import {
  assertExpectedTaskFields,
  commitBulkTaskEdits,
  commitRecurringSeriesChange,
  commitRecurringTaskEdits,
  commitTaskChanges,
  commitTaskStatuses,
  getProjectedSubtaskKey,
  getProjectedTaskKey,
  getTaskMoveFields,
  persistProjectedTask,
  replayTaskChanges,
  type TaskCommandContext,
} from '../utils/taskCommands';
import {
  assertTaskDate,
  normalizeRecurrenceRule,
  planPriorityPromotionOrder,
  reconcileTaskOrder,
  taskEditFields,
  wouldNestCreateCycle,
  type BulkTaskEdits,
  type TaskEdits,
  type TaskPatch,
} from '../utils/taskCommandRules';
import type { TaskUndoAction, TaskUndoSideEffect } from '../utils/taskRecovery';
import { compareTaskManualOrder, isUnscheduledTask, planTrashHierarchy, taskTimestamp, type ParentTrashChildStrategy } from '../utils/taskLists';
import { acquireHistoryLease, createHistoryLeaseScope, type HistoryLease, type HistoryLeaseScope } from '@/utils/historyLease';
export type { TaskEdits } from '../utils/taskCommandRules';

const FINISHED_HISTORY_LIMIT = 50;

export interface UseTasksReturn {
  allTasks: SegmentTask[];
  storedTasks: SegmentTask[];
  trashedTasks: SegmentTask[];
  canUndoTaskAction: boolean;
  canRedoTaskAction: boolean;
  redoLastTaskAction: () => Promise<void>;
  undoLastTaskAction: () => Promise<void>;
  permanentlyDeleteTask: (taskId: string) => Promise<void>;
  restoreTask: (taskId: string) => Promise<void>;
  editTaskRecurrence: (taskId: string, recurrence: TaskRecurrence | null, scope: RecurrenceEditScope) => Promise<void>;
  editRecurringSeries: (seriesId: string, rule: TaskRecurrence | null, effectiveDate: string | 'series') => Promise<void>;
  getTaskById: (taskId: string) => SegmentTask | undefined;
  prepareTaskForFocus: (taskId: string, options?: { allowFinished?: boolean }) => Promise<SegmentTask>;
  moveTaskDate: (taskId: string, dateId: string) => Promise<void>;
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
  hasFullHistory: boolean;
  loadingHistory: boolean;
  acquireFullHistory: () => HistoryLease<SegmentTask[]>;
  error: string | null;
  addTask: (task: NewSegmentTask) => Promise<SegmentTask | void>;
  addTaskWithSubtasks: (
    parent: NewSegmentTask,
    subtasks: readonly NewSegmentTask[],
  ) => Promise<{ parent: SegmentTask; subtasks: SegmentTask[] } | void>;
  duplicateTask: (taskId: string) => Promise<SegmentTask | void>;
  editTask: (taskId: string, edits: TaskEdits, expected?: Partial<SegmentTask>, scope?: TaskEditScope) => Promise<void>;
  reorderTasks: (reorderedTasks: SegmentTask[], baselineVisibleIds?: readonly string[]) => Promise<boolean>;
  reorderSubtasks: (parentId: string, orderedChildIds: readonly string[]) => Promise<boolean>;
  nestTaskAsSubtask: (childId: string, parentId: string) => Promise<boolean>;
  unnestAndReorderTask: (taskId: string, orderedRootIds?: readonly string[], targetDateId?: string) => Promise<boolean>;
  promoteTasksToTopForDate: (
    dateId: string,
    priorityIds: readonly string[],
    options?: { label?: string; recordUndo?: boolean; sideEffect?: TaskUndoSideEffect },
  ) => Promise<boolean>;
  recordUndoSideEffect: (label: string, sideEffect: TaskUndoSideEffect) => void;
  setTaskQuadrant: (taskId: string, quadrant: 'do_first' | 'schedule' | 'delegate' | 'eliminate' | null) => Promise<void>;
  toggleTaskStatus: (taskId: string) => Promise<void>;
  setTaskStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  deleteTask: (taskId: string, options?: { childStrategy?: ParentTrashChildStrategy }) => Promise<void>;
  assignTaskToTodaySegment: (taskId: string, segmentId: string, segmentName: string) => Promise<void>;
  // Subtasks
  toggleSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  addSubtask: (taskId: string, title: string) => Promise<void>;
  deleteSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  reorderChecklistItems: (taskId: string, orderedItemIds: readonly string[]) => Promise<boolean>;
  promoteChecklistItem: (taskId: string, subtaskId: string) => Promise<SegmentTask | undefined>;
  // Recurrence
  skipRecurrenceOccurrence: (taskId: string) => Promise<void>;
  // Bulk actions
  bulkEditTasks: (taskIds: string[], edits: BulkTaskEdits, scope?: RecurrenceEditScope) => Promise<number>;
  bulkSetStatus: (taskIds: string[], status: TaskStatus) => Promise<void>;
  bulkMoveDate: (taskIds: string[], targetDateId: string) => Promise<void>;
  bulkSetCategory: (taskIds: string[], categoryId: string | null) => Promise<void>;
  bulkLinkSegment: (taskIds: string[], segmentId: string, segmentName: string) => Promise<void>;
  saveBlockWithTaskLinks: (
    dateId: string,
    block: Pick<TimeSegment, 'id' | 'name' | 'sourceTemplateId'>,
    links: BlockTaskLinkChange[],
    prepareBlockWrite: (transaction: ApplicationTransaction) => Promise<() => void>,
  ) => Promise<void>;
  applyRecurringBlockSuggestion: (taskIds: string[], dateId: string, blockId: string) => Promise<void>;
  bulkDelete: (taskIds: string[], options?: { childStrategy?: ParentTrashChildStrategy }) => Promise<void>;
  // Templates
  saveTaskAsTemplate: (taskId: string) => Promise<TaskTemplate>;
  addTaskFromTemplate: (templateId: string, targetDateId?: string) => Promise<void>;
  deleteTaskTemplate: (templateId: string) => Promise<void>;
}

function useTasksState(): UseTasksReturn {
  const { settings, refreshing } = useSettings();
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cached = useMemo(() => uid ? localCache.get<SegmentTask[]>(uid, 'segmentTasks') : null, [uid]);
  const cachedTemplates = useMemo(() => uid ? localCache.get<TaskTemplate[]>(uid, 'taskTemplates') ?? [] : [], [uid]);

  const activeUid = useRef(uid);
  activeUid.current = uid;
  const [taskSnapshot, setTaskSnapshot] = useState({ uid, tasks: cached ?? [] });
  const workspaceFallback = useMemo<SegmentTask[]>(() => cached ?? [], [uid, cached]);
  const storedTasks = taskSnapshot.uid === uid ? taskSnapshot.tasks : workspaceFallback;
  const storedById = useMemo(() => new Map(storedTasks.map((task) => [task.id, task])), [storedTasks]);
  const setTasks = (next: SegmentTask[] | ((previous: SegmentTask[]) => SegmentTask[])) => {
    if (activeUid.current !== uid) return;
    setTaskSnapshot((previous) => ({
      uid,
      tasks: typeof next === 'function' ? next(previous.uid === uid ? previous.tasks : workspaceFallback) : next,
    }));
  };
  const latestTasks = useRef(storedTasks);
  latestTasks.current = storedTasks;
  const tasks = useMemo(() => storedTasks.filter((task) => !task.deletedAt), [storedTasks]);
  const trashedTasks = useMemo(() => storedTasks.filter(task => task.deletedAt && !task.purged), [storedTasks]);
  const undoStack = useRef<TaskUndoAction[]>([]);
  const redoStack = useRef<TaskUndoAction[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const historyBusy = useRef(false);
  const bulkEditInProgress = useRef(false);
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const commandContext: TaskCommandContext = {
    database: db, workspaceUid: uid, todayId,
    isCurrentWorkspace: () => activeUid.current === uid,
    getStoredTasks: () => latestTasks.current,
  };
  useEffect(() => { undoStack.current = []; redoStack.current = []; setUndoCount(0); setRedoCount(0); }, [uid]);

  async function travelTaskHistory(direction: 'undo' | 'redo'): Promise<void> {
    if (historyBusy.current || bulkEditInProgress.current) return;
    const source = direction === 'undo' ? undoStack : redoStack;
    const destination = direction === 'undo' ? redoStack : undoStack;
    const action = source.current.at(-1);
    if (!action || action.uid !== uid) return;
    historyBusy.current = true;
    try {
      const inverse = action.changes.length
        ? await replayTaskChanges(commandContext, action)
        : { uid: action.uid, label: action.label, changes: [] };
      if (action.sideEffect) {
        await (direction === 'undo' ? action.sideEffect.undo : action.sideEffect.redo)();
        inverse.sideEffect = action.sideEffect;
      }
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
    if (activeUid.current !== action.uid || (!action.changes.length && !action.sideEffect)) return;
    undoStack.current = [...undoStack.current.slice(-19), action];
    redoStack.current = [];
    setUndoCount(undoStack.current.length);
    setRedoCount(0);
  }
  const recordUndoSideEffect = (label: string, sideEffect: TaskUndoSideEffect) => {
    if (!uid || activeUid.current !== uid) return;
    rememberUndo({ uid, label, changes: [], sideEffect });
  };
  const [templateSnapshot, setTemplateSnapshot] = useState({ uid, templates: cachedTemplates });
  const taskTemplates = templateSnapshot.uid === uid ? templateSnapshot.templates : cachedTemplates;
  const [loading, setLoading] = useState(cached === null);
  const [hasFullHistory, setHasFullHistory] = useState(false);
  const hasFullHistoryRef = useRef(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const archiveTasksRef = useRef<SegmentTask[]>([]);
  const hotSlicesRef = useRef<Map<string, SegmentTask[]>>(new Map());
  const historyScopeRef = useRef<HistoryLeaseScope>(createHistoryLeaseScope(uid));
  if (historyScopeRef.current.uid !== uid) historyScopeRef.current = createHistoryLeaseScope(uid);
  const loadedHistoryScopeRef = useRef<HistoryLeaseScope | null>(null);
  const historyPromiseRef = useRef<{ scope: HistoryLeaseScope; promise: Promise<SegmentTask[]> } | null>(null);

  const createdAtIso = (value: SegmentTask['createdAt']): string =>
    typeof value === 'string'
      ? value
      : value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function'
        ? value.toDate().toISOString()
        : '';

  const buildHotUnion = useCallback((): SegmentTask[] => {
    const byId = new Map<string, SegmentTask>();
    for (const list of hotSlicesRef.current.values()) {
      for (const item of list) byId.set(item.id, item);
    }
    return [...byId.values()].sort((a, b) => createdAtIso(b.createdAt).localeCompare(createdAtIso(a.createdAt)));
  }, []);

  const buildMergedTasks = useCallback((hotUnion: SegmentTask[]): SegmentTask[] => {
    if (!archiveTasksRef.current.length) return hotUnion;
    const byId = new Map<string, SegmentTask>();
    for (const item of archiveTasksRef.current) byId.set(item.id, item);
    for (const item of hotUnion) byId.set(item.id, item);
    return [...byId.values()].sort((a, b) => createdAtIso(b.createdAt).localeCompare(createdAtIso(a.createdAt)));
  }, []);

  useEffect(() => {
    hasFullHistoryRef.current = false;
    setHasFullHistory(false);
    const pendingCurrentUidHistory = historyPromiseRef.current?.scope.uid === uid;
    setLoadingHistory(pendingCurrentUidHistory);
    archiveTasksRef.current = [];
    loadedHistoryScopeRef.current = null;
    hotSlicesRef.current = new Map();
    if (historyPromiseRef.current?.scope.uid !== uid) historyPromiseRef.current = null;

    if (!uid) {
      setTasks([]);
      setTemplateSnapshot({ uid, templates: [] });
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<SegmentTask[]>(uid, 'segmentTasks');
    if (freshCached !== null) {
      hotSlicesRef.current.set('cached', freshCached);
      setTasks(freshCached);
      setLoading(false);
    } else {
      setTasks([]);
      setLoading(true);
    }

    const tasksRef = collection(db, 'users', uid, 'segmentTasks');
    const hotWindowStartDate = format(subDays(new Date(), HOT_DATA_WINDOW_DAYS), 'yyyy-MM-dd');
    const hotQueries: Array<[string, ReturnType<typeof query>]> = [
      ['recent', query(tasksRef, where('dateId', '>=', hotWindowStartDate), orderBy('dateId', 'desc'))],
      ['pending', query(tasksRef, where('status', '==', 'pending'))],
      ['recurringLegacy', query(tasksRef, where('recurrence', '!=', null))],
      ['recurringRules', query(tasksRef, where('recurrenceRules', '!=', null))],
    ];
    const readySlices = new Set<string>();
    const mapDocs = (docs: Array<{ id: string; data: () => unknown }>): SegmentTask[] =>
      docs.map((docSnap) => ({
        id: docSnap.id,
        ...(docSnap.data() as Omit<SegmentTask, 'id'>),
      }));

    let disposed = false;
    let flushScheduled = false;
    const applyHotSlices = () => {
      flushScheduled = false;
      if (disposed || activeUid.current !== uid) return;
      const hotUnion = buildHotUnion();
      setTasks(buildMergedTasks(hotUnion));
      if (readySlices.size === hotQueries.length) {
        localCache.set(uid, 'segmentTasks', hotUnion);
        setLoading(false);
        setError(null);
      } else if (freshCached !== null || hotUnion.length > 0) {
        setLoading(false);
        setError(null);
      }
    };
    const scheduleSliceFlush = () => {
      if (flushScheduled) return;
      flushScheduled = true;
      queueMicrotask(applyHotSlices);
    };

    let reportedLegacySlice = false;
    const unsubscribers = hotQueries.map(([sliceName, sliceQuery]) =>
      onSnapshot(
        sliceQuery,
        (snapshot) => {
          if (disposed || activeUid.current !== uid) return;
          if (sliceName === 'recurringLegacy' && snapshot.docs.length > 0 && !reportedLegacySlice) {
            reportedLegacySlice = true;
            reportLegacyUsage('segmentTasks.recurringLegacy', snapshot.docs.length);
          }
          hotSlicesRef.current.delete('cached');
          hotSlicesRef.current.set(sliceName, mapDocs(snapshot.docs));
          readySlices.add(sliceName);
          scheduleSliceFlush();
        },
        (err) => {
          if (disposed || activeUid.current !== uid) return;
          if (isTransientNetworkError(err) && latestTasks.current.length > 0) {
            console.warn('[useTasks] Transient network pause while using cached tasks.');
          } else {
            reportNonFatal('useTasks.listener', err);
            setError('Failed to load tasks. Please try again.');
          }
          setLoading(false);
        }
      )
    );

    // Templates listener
    const templatesRef = collection(db, 'users', uid, 'taskTemplates');
    const qTemplates = query(templatesRef, orderBy('createdAt', 'desc'));
    const unsubscribeTemplates = onSnapshot(
      qTemplates,
      (snapshot) => {
        if (disposed || activeUid.current !== uid) return;
        const fetched: TaskTemplate[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TaskTemplate, 'id'>),
        }));
        setTemplateSnapshot({ uid, templates: fetched });
        localCache.set(uid, 'taskTemplates', fetched);
      },
      (err) => {
        reportNonFatal('useTasks.templatesListener', err);
      }
    );

    return () => {
      disposed = true;
      for (const unsub of unsubscribers) unsub();
      unsubscribeTemplates();
    };
  }, [uid, buildHotUnion, buildMergedTasks]);

  const loadFullHistory = useCallback(async (scope: HistoryLeaseScope): Promise<SegmentTask[]> => {
    if (!uid) return [];
    if (loadedHistoryScopeRef.current === scope && hasFullHistoryRef.current) {
      return buildMergedTasks(buildHotUnion());
    }
    if (historyPromiseRef.current?.scope === scope) {
      setLoadingHistory(true);
      return historyPromiseRef.current.promise;
    }
    const targetUid = uid;
    setLoadingHistory(true);
    let promise!: Promise<SegmentTask[]>;
    promise = (async () => {
      try {
        const tasksRef = collection(db, 'users', targetUid, 'segmentTasks');
        const fullSnap = await getFullCollectionQuery(query(tasksRef, orderBy('createdAt', 'desc')));
        if (activeUid.current !== targetUid || historyScopeRef.current !== scope || scope.consumers === 0) return [];
        const all: SegmentTask[] = fullSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SegmentTask, 'id'>),
        }));
        archiveTasksRef.current = all;
        const merged = buildMergedTasks(buildHotUnion());
        hasFullHistoryRef.current = true;
        loadedHistoryScopeRef.current = scope;
        setHasFullHistory(true);
        latestTasks.current = merged;
        setTasks(merged);
        return merged;
      } catch (err) {
        reportNonFatal('useTasks.loadFullHistory', err);
        return latestTasks.current;
      } finally {
        if (activeUid.current === targetUid && historyScopeRef.current === scope) setLoadingHistory(false);
        if (historyPromiseRef.current?.promise === promise) historyPromiseRef.current = null;
      }
    })();
    historyPromiseRef.current = { scope, promise };
    return promise;
  }, [uid, buildHotUnion, buildMergedTasks]);

  const acquireFullHistory = useCallback((): HistoryLease<SegmentTask[]> => {
    const scope = historyScopeRef.current;
    return acquireHistoryLease(scope, () => loadFullHistory(scope), () => {
      if (historyScopeRef.current !== scope || activeUid.current !== scope.uid) return;
      archiveTasksRef.current = [];
      loadedHistoryScopeRef.current = null;
      hasFullHistoryRef.current = false;
      setHasFullHistory(false);
      setLoadingHistory(false);
      const hot = buildHotUnion();
      latestTasks.current = hot;
      setTasks(hot);
    });
  }, [buildHotUnion, loadFullHistory]);

  // Today's materialization is independent of browsing and uses the same
  // canonical validation as explicit Focus. The deterministic ID handles races.
  const syncingOccurrences = useRef(new Set<string>());
  useEffect(() => {
    if (!uid || loading) return;
    const missing = findMissingRecurringOccurrencesForToday(storedTasks, todayId);
    if (!missing.length) return;
    let cancelled = false;
    const syncToday = async () => {
      for (const plan of missing) {
        if (cancelled) return;
        const key = `${uid}:${plan.occurrenceId}`;
        if (syncingOccurrences.current.has(key)) continue;
        syncingOccurrences.current.add(key);
        try {
          await persistProjectedTask(commandContext, plan.occurrenceId);
        } catch (error) {
          if (!cancelled) console.warn('[useTasks] Could not save today’s repeat occurrence', error);
        } finally {
          syncingOccurrences.current.delete(key);
        }
      }
    };
    void syncToday();
    window.addEventListener('online', syncToday);
    return () => {
      cancelled = true;
      window.removeEventListener('online', syncToday);
    };
  }, [uid, loading, storedTasks, todayId]);

  const buildTaskDataPayload = (task: NewSegmentTask, fallbackOrder?: number): Record<string, unknown> => {
    const title = normalizeTaskTitle(task.title, settings.autoCapitalizeTasks);
    if (!title) throw new Error('Enter a task title.');
    const isInbox = Boolean(task.isInbox || task.dateId === 'inbox');
    const dateId = isInbox ? 'inbox' : (task.dateId || todayId);
    if (!isInbox) assertTaskDate(dateId);
    taskEditFields({ dueDate: task.dueDate, scheduledTime: isInbox ? undefined : task.scheduledTime }, false);
    const isSubtask = Boolean(task.parentTaskId);
    // Subtasks strictly mirror their parent task's repeat schedule and never store independent recurrence rules.
    // Root Inbox tasks keep their recurrence rule so users can jot repeating items down before choosing a start date.
    const recurrence = !isSubtask && task.recurrence ? normalizeRecurrenceRule(task.recurrence) : undefined;
    const computedOrder = typeof task.order === 'number'
      ? task.order
      : typeof fallbackOrder === 'number'
        ? fallbackOrder
        : (() => {
            const dateTasks = tasks.filter((existing) =>
              isInbox ? (existing.isInbox || existing.dateId === 'inbox') : (existing.dateId === dateId && !existing.isInbox),
            );
            return dateTasks.reduce(
              (lowest, existing) => typeof existing.order === 'number' ? Math.min(lowest, existing.order) : lowest,
              0,
            ) - 1;
          })();
    return {
      segmentId: isInbox ? '' : (task.segmentId || ''),
      segmentName: isInbox ? '' : (task.segmentName || ''),
      dateId,
      ...(isInbox ? { isInbox: true } : { isInbox: false }),
      title,
      status: 'pending',
      createdAt: new Date().toISOString(),
      ...(typeof task.estimatedMinutes === 'number' ? { estimatedMinutes: task.estimatedMinutes } : {}),
      ...(!isSubtask && task.estimateMode ? { estimateMode: task.estimateMode } : {}),
      ...(task.notes ? { notes: task.notes.trim() } : {}),
      // Subtasks inherit category and priority live from their parent task.
      ...(!isSubtask && task.categoryId ? { categoryId: task.categoryId } : {}),
      ...(task.goalId ? { goalId: task.goalId } : {}),
      ...(!isSubtask && task.priority ? { priority: task.priority } : {}),
      ...(task.dueDate ? { dueDate: task.dueDate } : {}),
      ...(task.parentTaskId ? { parentTaskId: task.parentTaskId } : {}),
      ...(Array.isArray(task.tags) ? { tags: task.tags } : {}),
      ...(recurrence ? { recurrence } : {}),
      ...(task.templateId ? { templateId: task.templateId } : {}),
      order: computedOrder,
      ...(task.matrixQuadrant ? { matrixQuadrant: task.matrixQuadrant } : {}),
      ...(task.attributedDayId ? { attributedDayId: task.attributedDayId } : {}),
      ...(!isInbox && task.scheduledTime ? { scheduledTime: task.scheduledTime } : {}),
      ...(typeof task.reminderEnabled === 'boolean' ? { reminderEnabled: task.reminderEnabled } : {}),
      ...(task.reminderMinutesBefore ? { reminderMinutesBefore: task.reminderMinutesBefore } : {}),
      ...(task.alertPolicy ? { alertPolicy: task.alertPolicy } : {}),
      ...(task.linkedTemplateId
        ? { linkedTemplateId: task.linkedTemplateId, linkedTemplateName: task.linkedTemplateName ?? '', resolved: false }
        : {}),
    };
  };

  const addTask = async (task: NewSegmentTask): Promise<SegmentTask | void> => {
    if (!uid || activeUid.current !== uid) throw new Error('Your workspace changed. Open the current workspace to retry.');
    const tasksRef = collection(db, 'users', uid, 'segmentTasks');
    // Materialize a projected repeating occurrence parent so linked subtasks never become orphans in allTasks/Tasks List.
    let materializedParent: SegmentTask | undefined;
    if (task.parentTaskId && getProjectedTaskKey(task.parentTaskId) && !latestTasks.current.some((item) => item.id === task.parentTaskId)) {
      materializedParent = await persistProjectedTask(commandContext, task.parentTaskId);
    }
    const data = buildTaskDataPayload(task);

    const docRef = await addDoc(tasksRef, data);
    const newTask: SegmentTask = {
      id: docRef.id,
      ...data,
    } as SegmentTask;

    setTasks((prev) => {
      let updated = prev;
      if (materializedParent && !updated.some((existing) => existing.id === materializedParent!.id)) {
        updated = [materializedParent, ...updated];
      }
      if (!updated.some((existing) => existing.id === newTask.id)) {
        updated = [newTask, ...updated];
      }
      if (updated !== prev && uid) localCache.set(uid, 'segmentTasks', updated);
      return updated;
    });

    return newTask;
  };

  const addTaskWithSubtasks = async (
    parentInput: NewSegmentTask,
    subtaskInputs: readonly NewSegmentTask[],
  ): Promise<{ parent: SegmentTask; subtasks: SegmentTask[] } | void> => {
    if (!uid || activeUid.current !== uid) throw new Error('Your workspace changed. Open the current workspace to retry.');
    if (!subtaskInputs.length) {
      const parent = await addTask(parentInput);
      return parent ? { parent, subtasks: [] } : undefined;
    }

    const tasksRef = collection(db, 'users', uid, 'segmentTasks');
    const parentRef = doc(tasksRef);
    const parentData = buildTaskDataPayload(parentInput);
    const parentTask = { id: parentRef.id, ...parentData } as SegmentTask;

    const entries: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown>; task: SegmentTask }> = [
      { ref: parentRef, data: parentData, task: parentTask },
    ];
    const childTasks: SegmentTask[] = [];
    for (let index = 0; index < subtaskInputs.length; index++) {
      const childRef = doc(tasksRef);
      const childData = buildTaskDataPayload(
        { ...subtaskInputs[index], parentTaskId: parentRef.id },
        index,
      );
      const childTask = { id: childRef.id, ...childData } as SegmentTask;
      childTasks.push(childTask);
      entries.push({ ref: childRef, data: childData, task: childTask });
    }

    for (let offset = 0; offset < entries.length; offset += 450) {
      const batch = writeBatch(db);
      for (const entry of entries.slice(offset, offset + 450)) {
        batch.set(entry.ref, entry.data);
      }
      await batch.commit();
    }

    const createdTasks = entries.map((entry) => entry.task);
    const createdIds = createdTasks.map((item) => item.id);
    setTasks((prev) => {
      const existingIds = new Set(prev.map((item) => item.id));
      const additions = createdTasks.filter((item) => !existingIds.has(item.id));
      if (!additions.length) return prev;
      const updated = [...additions, ...prev];
      if (uid) localCache.set(uid, 'segmentTasks', updated);
      return updated;
    });

    const createdIdSet = new Set(createdIds);
    const workspaceId = uid;
    rememberUndo({
      uid: workspaceId,
      label: `Added task with ${childTasks.length} ${childTasks.length === 1 ? 'subtask' : 'subtasks'}`,
      changes: [],
      sideEffect: {
        undo: async () => {
          if (activeUid.current !== workspaceId) return;
          const deletedAt = new Date().toISOString();
          const targetIds = createdIds.filter((id) => {
            const current = latestTasks.current.find((item) => item.id === id);
            return Boolean(current && !current.purged);
          });
          for (let offset = 0; offset < targetIds.length; offset += 450) {
            const batch = writeBatch(db);
            for (const id of targetIds.slice(offset, offset + 450)) {
              batch.update(doc(db, 'users', workspaceId, 'segmentTasks', id), { deletedAt });
            }
            await batch.commit();
          }
          setTasks((prev) => {
            const updated = prev.map((item) =>
              createdIdSet.has(item.id) && !item.purged ? { ...item, deletedAt } : item,
            );
            localCache.set(workspaceId, 'segmentTasks', updated);
            return updated;
          });
        },
        redo: async () => {
          if (activeUid.current !== workspaceId) return;
          const targetIds = createdIds.filter((id) => {
            const current = latestTasks.current.find((item) => item.id === id);
            return Boolean(current && !current.purged);
          });
          for (let offset = 0; offset < targetIds.length; offset += 450) {
            const batch = writeBatch(db);
            for (const id of targetIds.slice(offset, offset + 450)) {
              batch.update(doc(db, 'users', workspaceId, 'segmentTasks', id), { deletedAt: deleteField() });
            }
            await batch.commit();
          }
          setTasks((prev) => {
            const updated = prev.map((item) => {
              if (!createdIdSet.has(item.id) || item.purged) return item;
              const { deletedAt: _removed, ...rest } = item;
              return rest as SegmentTask;
            });
            localCache.set(workspaceId, 'segmentTasks', updated);
            return updated;
          });
        },
      },
    });

    return { parent: parentTask, subtasks: childTasks };
  };

  const getTaskById = useCallback((taskId: string): SegmentTask | undefined => {
    const existing = storedById.get(taskId);
    if (existing?.deletedAt) return undefined;
    if (existing) {
      if (isPartOfRecurrenceSeries(existing)) {
        return projectRecurringTasks(storedTasks, [existing.dateId], todayId, false)
          .find((task) => task.id === taskId) ?? existing;
      }
      return existing;
    }
    const subProjection = getProjectedSubtaskKey(taskId);
    if (subProjection) {
      return projectRecurringTasks(storedTasks, [subProjection.dateId], todayId).find((task) => task.id === taskId);
    }
    const projection = getProjectedTaskKey(taskId);
    return projection
      ? projectRecurringTasks(storedTasks, [projection.dateId], todayId).find((task) => task.id === taskId)
      : undefined;
  }, [storedById, storedTasks, todayId]);

  const duplicateTask = async (taskId: string): Promise<SegmentTask | void> => {
    if (!uid || activeUid.current !== uid) throw new Error('Your workspace changed. Open the current workspace to retry.');
    const task = getTaskById(taskId);
    if (!task) throw new Error('This task is no longer available.');
    if (task.parentTaskId) {
      return addTask(taskDuplicateInput(task, { preserveParentTaskId: true }));
    }
    const childTasks = tasks
      .filter((item) => !item.deletedAt && item.parentTaskId === task.id)
      .sort(compareTaskManualOrder);
    if (childTasks.length > 0) {
      const { parent, subtasks } = taskDuplicateWithSubtasksInput(task, childTasks);
      const created = await addTaskWithSubtasks(parent, subtasks);
      return created?.parent;
    }
    return addTask(taskDuplicateInput(task));
  };

  const prepareTaskForFocus = async (taskId: string, options?: { allowFinished?: boolean }): Promise<SegmentTask> => {
    if (activeUid.current !== uid) throw new Error('Your workspace changed. Open the task again.');
    const task = getTaskById(taskId);
    if (!task || (!options?.allowFinished && task.status !== 'pending') || (options?.allowFinished && task.deletedAt)) {
      throw new Error(options?.allowFinished ? 'This task is no longer available.' : 'This task is no longer pending.');
    }
    const stored = storedById.get(taskId);
    if (stored && isPartOfRecurrenceSeries(stored)
      && !projectRecurringTasks(storedTasks, [stored.dateId], todayId, false).some((item) => item.id === taskId)) {
      throw new Error('This occurrence is no longer part of the active schedule.');
    }
    return stored ?? persistProjectedTask(commandContext, taskId);
  };

  const editRecurringSeries = async (seriesId: string, rule: TaskRecurrence | null, effectiveDate: string | 'series') => {
    rememberUndo(await commitRecurringSeriesChange(commandContext, seriesId, rule, effectiveDate));
  };

  const editTaskRecurrence = async (taskId: string, rule: TaskRecurrence | null, scope: RecurrenceEditScope) => {
    const task = getTaskById(taskId);
    if (!task) throw new Error('This occurrence is no longer available.');
    rememberUndo(await commitRecurringSeriesChange(commandContext, getTaskSeriesId(task), rule, 'series', { taskId, scope }));
  };

  const changeTaskFields = async (
    taskIds: readonly string[],
    edits: TaskEdits,
    label: string,
    expected?: Partial<SegmentTask>,
    clearTemplateLink = false,
  ) => {
    const toInbox = edits.isInbox === true || edits.dateId === 'inbox';
    const date = toInbox ? 'inbox' : edits.dateId;
    if (date !== undefined && date !== 'inbox') assertTaskDate(date);
    const patch = taskEditFields(edits, settings.autoCapitalizeTasks);
    const relinkByTime = !toInbox && date !== 'inbox' && edits.scheduledTime !== undefined && edits.segmentId === undefined && !edits.isInbox;
    if (date !== undefined) {
      delete patch.dateId;
      delete patch.isInbox;
    }
    if (clearTemplateLink) Object.assign(patch, { linkedTemplateId: undefined, linkedTemplateName: undefined, resolved: undefined });
    if (!Object.keys(patch).length && date === undefined) return;

    const primarySet = new Set(taskIds);
    // Keep pending child subtasks attached to a rescheduled parent, and un-nest if moved alone away from its parent.
    const movedChildIds = date !== undefined
      ? tasks.filter((item) => item.status === 'pending' && item.parentTaskId && primarySet.has(item.parentTaskId) && !primarySet.has(item.id)).map((item) => item.id)
      : [];
    const targetIds = [...new Set([...taskIds, ...movedChildIds])];

    const shouldPromotePriority = Boolean(
      settings.prioritizeTopTasksOnTop
      && !expected
      && date === undefined
      && patch.priority !== undefined,
    );
    let commitIds = targetIds;
    let promotionDateId = '';
    if (shouldPromotePriority) {
      const sample = targetIds.map((id) => getTaskById(id)).find((task): task is SegmentTask =>
        Boolean(task && task.status === 'pending' && !task.parentTaskId && task.priority !== patch.priority),
      );
      if (sample) {
        promotionDateId = isUnscheduledTask(sample) ? 'inbox' : sample.dateId;
        const peerIds = (promotionDateId === 'inbox'
          ? tasks.filter((task) => isUnscheduledTask(task))
          : projectRecurringTasks(latestTasks.current, [promotionDateId], todayId)
        )
          .filter((task) => task.status === 'pending' && !task.deletedAt && !task.parentTaskId)
          .map((task) => task.id);
        commitIds = [...new Set([...targetIds, ...peerIds])];
      }
    }

    const targetIdSet = new Set(targetIds);
    const options = {
      captureOccurrenceEdits: true,
      skipUnavailable: shouldPromotePriority && commitIds.length > targetIds.length,
    };
    const action = await commitTaskChanges(commandContext, commitIds, label, async (current, _now, transaction) => {
      const primaryCurrent = current.filter((task) => targetIdSet.has(task.id));
      primaryCurrent.forEach((task) => {
        if (primarySet.has(task.id)) assertExpectedTaskFields(task, expected);
      });
      const moves = date === undefined ? undefined : await getTaskMoveFields(
        commandContext, transaction, primaryCurrent, date, edits.segmentId !== undefined,
      );
      const days = new Map<string, TimeSegment[]>();
      const dateForSchedule = (task: SegmentTask) => date ?? (task.isInbox ? todayId : task.dateId);
      if (relinkByTime && edits.scheduledTime) {
        const dated = [...new Set(primaryCurrent.map(dateForSchedule))].filter((dayId) => dayId && dayId !== 'inbox');
        await Promise.all(dated.map(async dayId => {
          const snapshot = await transaction.get(doc(db, 'users', uid, 'dailyHabits', dayId));
          const blocks = snapshot.data()?.segments;
          days.set(dayId, Array.isArray(blocks) ? blocks : []);
        }));
      }
      const patchMap = new Map<string, TaskPatch>();
      for (const task of primaryCurrent) {
        const unlinkChildMovedAlone = Boolean(
          date !== undefined
          && task.parentTaskId
          && !targetIdSet.has(task.parentTaskId)
          && task.dateId !== date,
        );
        const parentForDetach = unlinkChildMovedAlone && task.parentTaskId
          ? current.find((item) => item.id === task.parentTaskId) ?? storedById.get(task.parentTaskId)
          : undefined;
        const effectivePatch: TaskPatch = { ...patch };
        // Linked subtasks inherit priority and category live from their parent task.
        if (task.parentTaskId && !unlinkChildMovedAlone) {
          delete effectivePatch.priority;
          delete effectivePatch.categoryId;
        }
        if (unlinkChildMovedAlone && effectivePatch.estimateMode !== undefined) {
          delete effectivePatch.estimateMode;
        }
        patchMap.set(task.id, {
          ...moves?.get(task.id),
          ...effectivePatch,
          ...(unlinkChildMovedAlone ? buildDetachedSubtaskPatch(task, parentForDetach) : {}),
          ...(relinkByTime ? taskBlockPlacement(days.get(dateForSchedule(task)) ?? [], edits.scheduledTime, task.segmentId) : {}),
        });
      }
      if (shouldPromotePriority && promotionDateId) {
        const sameDayRoots = current.filter((task) =>
          task.status === 'pending'
          && !task.deletedAt
          && !task.parentTaskId
          && (promotionDateId === 'inbox' ? isUnscheduledTask(task) : !isUnscheduledTask(task) && task.dateId === promotionDateId),
        );
        const newlyPromoted = targetIds.filter((id) => {
          const task = sameDayRoots.find((item) => item.id === id);
          return Boolean(task && task.priority !== patch.priority);
        });
        for (const [id, orderPatch] of planPriorityPromotionOrder(sameDayRoots, newlyPromoted)) {
          patchMap.set(id, { ...patchMap.get(id), ...orderPatch });
        }
      }
      return patchMap;
    }, options);
    rememberUndo(action);
  };

  const editTask = async (taskId: string, edits: TaskEdits, expected?: Partial<SegmentTask>, scope?: TaskEditScope) => {
    if (scope && !(scope === 'occurrence' && edits.scheduledTime !== undefined) && edits.dateId === undefined && edits.segmentId === undefined && edits.recurrence === undefined) {
      const target = getTaskById(taskId);
      const isRepeating = Boolean(target && isActivelyRepeatingTask(target)) || Boolean(getProjectedTaskKey(taskId));
      if (isRepeating) {
        const patch = taskEditFields(edits, settings.autoCapitalizeTasks);
        if (!Object.keys(patch).length) return;
        const label = scope === 'series'
          ? 'All occurrences updated'
          : scope === 'future'
            ? 'Future occurrences updated'
            : scope === 'others'
              ? 'Other occurrences updated'
              : 'Task updated';
        rememberUndo(await commitRecurringTaskEdits(commandContext, taskId, patch, scope, expected, label));
        return;
      }
    }
    await changeTaskFields([taskId], edits, edits.dateId ? 'Task moved' : 'Task updated', expected);
  };

  const moveTaskDate = async (taskId: string, dateId: string) => {
    await changeTaskFields([taskId], { dateId }, 'Task moved');
  };

  const reorderTasks = async (reorderedTasks: SegmentTask[], baselineVisibleIds?: readonly string[]): Promise<boolean> => {
    if (reorderedTasks.length < 2) return false;
    const date = reorderedTasks[0].dateId;
    const visible = baselineVisibleIds && new Set(baselineVisibleIds);
    const requested = reorderedTasks.filter((task) => task.dateId === date && !task.parentTaskId && (!visible || visible.has(task.id)))
      .map((task) => task.id);
    const current = projectRecurringTasks(latestTasks.current, [date], todayId);
    const candidates = [...new Set([...current.filter((task) => task.status === 'pending' && !task.parentTaskId).map((task) => task.id), ...requested])];
    const action = await commitTaskChanges(commandContext, candidates, 'Tasks reordered', (tasks) =>
      reconcileTaskOrder(tasks.filter((task) => task.status === 'pending' && !task.parentTaskId && task.dateId === date), requested),
    { skipUnavailable: true });
    rememberUndo(action);
    return action.changes.length > 0;
  };

  const reorderSubtasks = async (parentId: string, orderedChildIds: readonly string[]): Promise<boolean> => {
    if (orderedChildIds.length < 2) return false;
    const siblings = latestTasks.current.filter(
      (task) => !task.deletedAt && task.parentTaskId === parentId,
    );
    if (siblings.length < 2) return false;
    const siblingIds = siblings.map((task) => task.id);
    const requested = orderedChildIds.filter((id) => siblingIds.includes(id));
    if (requested.length < 2) return false;
    const action = await commitTaskChanges(
      commandContext,
      siblingIds,
      'Subtasks reordered',
      (current) => reconcileTaskOrder(
        current.filter((task) => !task.deletedAt && task.parentTaskId === parentId),
        requested,
      ),
      { skipUnavailable: true },
    );
    rememberUndo(action);
    return action.changes.length > 0;
  };

  const nestTaskAsSubtask = async (childId: string, parentId: string): Promise<boolean> => {
    if (wouldNestCreateCycle(latestTasks.current, childId, parentId)) return false;
    const parent = getTaskById(parentId);
    const child = getTaskById(childId);
    if (!parent || !child || !canAcceptDirectSubtask(parent) || child.deletedAt) return false;
    // Materialize a projected repeating parent occurrence first so the nested child always points to a saved parent document.
    let materializedParent: SegmentTask | undefined;
    if (getProjectedTaskKey(parentId) && !latestTasks.current.some((item) => item.id === parentId)) {
      materializedParent = await persistProjectedTask(commandContext, parentId);
    }
    const childProjection = getProjectedTaskKey(childId);
    const sourceRootId = childProjection && childProjection.seriesId !== parentId && childProjection.seriesId !== childId
      ? childProjection.seriesId
      : undefined;
    // Flatten any existing children of `childId` onto `parentId` in the same undoable batch so nothing stays buried.
    const grandChildIds = latestTasks.current
      .filter((item) => !item.deletedAt && item.parentTaskId === childId && item.id !== parentId && item.id !== childId)
      .map((item) => item.id);
    const alignDate = !parent.isInbox && parent.dateId && parent.dateId !== 'inbox'
      && (child.isInbox || child.dateId !== parent.dateId);
    const action = await commitTaskChanges(
      commandContext,
      [childId, parentId, ...grandChildIds, ...(sourceRootId ? [sourceRootId] : [])],
      'Added task as subtask',
      async (current, _now, transaction) => {
        const currentParent = current.find((item) => item.id === parentId);
        const currentChild = current.find((item) => item.id === childId);
        if (!currentParent || !currentChild || currentParent.parentTaskId) return new Map();
        const patchMap = new Map<string, TaskPatch>();
        const grandChildren = current.filter(
          (item) => item.id !== childId && item.id !== parentId && item.parentTaskId === childId,
        );
        const moveTargets = !currentParent.isInbox && currentParent.dateId !== 'inbox'
          ? [currentChild, ...grandChildren].filter((item) => item.isInbox || item.dateId !== currentParent.dateId)
          : [];
        const moves = (alignDate || moveTargets.length > 0) && !currentParent.isInbox && currentParent.dateId !== 'inbox'
          ? await getTaskMoveFields(commandContext, transaction, moveTargets, currentParent.dateId, Boolean(currentParent.segmentId))
          : new Map<string, TaskPatch>();
        const segmentPatch: TaskPatch = currentParent.segmentId
          ? { segmentId: currentParent.segmentId, segmentName: currentParent.segmentName }
          : {};
        const childMovePatch: TaskPatch = moves.has(childId)
          ? { ...moves.get(childId), ...segmentPatch }
          : {};
        const clearedRecurrence: TaskPatch = {
          recurrence: undefined,
          recurrenceSeriesId: undefined,
          recurrenceRules: undefined,
          recurrenceFieldChanges: undefined,
          recurrenceFieldOverrides: undefined,
          recurrenceException: undefined,
          recurrenceDateId: undefined,
          recurrenceCarry: undefined,
        };
        patchMap.set(childId, { ...childMovePatch, ...clearedRecurrence, parentTaskId: parentId, estimateMode: undefined });
        for (const grandChild of grandChildren) {
          const grandChildMovePatch: TaskPatch = moves.has(grandChild.id)
            ? { ...moves.get(grandChild.id), ...segmentPatch }
            : {};
          patchMap.set(grandChild.id, { ...grandChildMovePatch, ...clearedRecurrence, parentTaskId: parentId, estimateMode: undefined });
        }
        // Record the detached occurrence slot on its source series root so undo restores both atomically and no ghost respawns.
        if (sourceRootId && childProjection) {
          const sourceRoot = current.find((item) => item.id === sourceRootId);
          if (sourceRoot) {
            const existingPurged = sourceRoot.recurrencePurgedDates ?? [];
            if (!existingPurged.includes(childProjection.dateId)) {
              patchMap.set(sourceRoot.id, {
                ...patchMap.get(sourceRoot.id),
                recurrencePurgedDates: [...existingPurged, childProjection.dateId].sort(),
              });
            }
          }
        }
        return patchMap;
      },
      { captureOccurrenceEdits: false, skipUnavailable: grandChildIds.length > 0 || Boolean(sourceRootId) },
    );
    if (materializedParent) {
      setTasks((prev) => {
        if (prev.some((existing) => existing.id === materializedParent!.id)) return prev;
        const updated = [materializedParent!, ...prev];
        if (uid) localCache.set(uid, 'segmentTasks', updated);
        return updated;
      });
    }
    rememberUndo(action);
    return action.changes.length > 0;
  };

  const unnestAndReorderTask = async (
    taskId: string,
    orderedRootIds?: readonly string[],
    targetDateId?: string,
  ): Promise<boolean> => {
    const target = getTaskById(taskId);
    if (!target || !target.parentTaskId) return false;
    const date = targetDateId ?? (target.isInbox ? 'inbox' : target.dateId);
    const peerTasks = date === 'inbox'
      ? latestTasks.current.filter((item) => isUnscheduledTask(item))
      : projectRecurringTasks(latestTasks.current, [date], todayId);
    const peerIds = peerTasks
      .filter((item) => item.status === 'pending' && !item.deletedAt && (!item.parentTaskId || item.id === taskId))
      .map((item) => item.id);
    const parentIdForSnapshot = target.parentTaskId;
    const candidateIds = [...new Set([taskId, parentIdForSnapshot, ...peerIds, ...(orderedRootIds ?? [])])];
    const action = await commitTaskChanges(commandContext, candidateIds, 'Moved subtask to main list', (current) => {
      const currentChild = current.find((item) => item.id === taskId) ?? target;
      const currentParent = current.find((item) => item.id === parentIdForSnapshot) ?? storedById.get(parentIdForSnapshot);
      const patches = new Map<string, TaskPatch>([
        [taskId, buildDetachedSubtaskPatch(currentChild, currentParent)],
      ]);
      if (orderedRootIds?.length) {
        const simulated = current
          .filter((item) =>
            item.status === 'pending'
            && !item.deletedAt
            && (!item.parentTaskId || item.id === taskId)
            && (date === 'inbox' ? isUnscheduledTask(item) : item.dateId === date),
          )
          .map((item) => item.id === taskId ? { ...item, parentTaskId: undefined } : item);
        for (const [id, orderPatch] of reconcileTaskOrder(simulated, orderedRootIds)) {
          patches.set(id, { ...patches.get(id), ...orderPatch });
        }
      }
      return patches;
    }, { skipUnavailable: true });
    rememberUndo(action);
    return action.changes.length > 0;
  };

  const promoteTasksToTopForDate = async (
    dateId: string,
    priorityIds: readonly string[],
    options?: { label?: string; recordUndo?: boolean; sideEffect?: TaskUndoSideEffect },
  ): Promise<boolean> => {
    const targetDate = dateId || todayId;
    const shouldPromote = Boolean(settings.prioritizeTopTasksOnTop && priorityIds.length);
    const peerTasks = shouldPromote
      ? (targetDate === 'inbox'
        ? tasks.filter((item) => isUnscheduledTask(item))
        : projectRecurringTasks(latestTasks.current, [targetDate], todayId))
        .filter((item) => item.status === 'pending' && !item.deletedAt && !item.parentTaskId)
      : [];
    const candidateIds = [...new Set([...priorityIds, ...peerTasks.map((item) => item.id)])];
    const action = shouldPromote && candidateIds.length
      ? await commitTaskChanges(
        commandContext,
        candidateIds,
        options?.label ?? 'Priority task moved to top',
        (current) => planPriorityPromotionOrder(
          current.filter((item) =>
            item.status === 'pending'
            && !item.deletedAt
            && !item.parentTaskId
            && (targetDate === 'inbox' ? isUnscheduledTask(item) : item.dateId === targetDate),
          ),
          priorityIds,
        ),
        { skipUnavailable: true },
      )
      : { uid, label: options?.label ?? 'Day priority updated', changes: [] };
    if (options?.sideEffect) action.sideEffect = options.sideEffect;
    if (options?.recordUndo !== false) rememberUndo(action);
    return action.changes.length > 0 || Boolean(options?.sideEffect);
  };
  const promoteTasksToTopRef = useRef(promoteTasksToTopForDate);
  promoteTasksToTopRef.current = promoteTasksToTopForDate;
  const registerTaskPriorityPromoter = dayCycle?.registerTaskPriorityPromoter;
  useEffect(() => {
    if (!registerTaskPriorityPromoter) return;
    return registerTaskPriorityPromoter((dateId, priorityIds, options) =>
      promoteTasksToTopRef.current(dateId, priorityIds, options));
  }, [registerTaskPriorityPromoter]);

  const setTaskQuadrant = async (taskId: string, quadrant: SegmentTask['matrixQuadrant'] | null) => {
    await editTask(taskId, { matrixQuadrant: quadrant });
  };

  const changeStatuses = async (taskIds: string[], status: TaskStatus, label: string) => {
    rememberUndo(await commitTaskStatuses(commandContext, taskIds, status, label));
  };

  const setTaskStatus = (taskId: string, status: TaskStatus) =>
    changeStatuses([taskId], status, status === 'finished' ? 'Task completed' : 'Task status updated');

  const toggleTaskStatus = async (taskId: string) => {
    const task = getTaskById(taskId);
    if (!task) throw new Error('This task is no longer available.');
    await setTaskStatus(taskId, task.status === 'finished' ? 'pending' : 'finished');
  };

  const skipRecurrenceOccurrence = (taskId: string) => changeStatuses([taskId], 'dropped', 'Occurrence skipped');

  const trashTasks = async (
    taskIds: string[],
    label: string,
    options?: { childStrategy?: ParentTrashChildStrategy },
  ) => {
    const strategy = options?.childStrategy ?? 'orphan';
    const { deletingIds, linkedChildIds, allAffectedIds } = planTrashHierarchy(tasks, taskIds, strategy);
    rememberUndo(await commitTaskChanges(commandContext, allAffectedIds, label, (current, now) => {
      const patches = new Map<string, TaskPatch>();
      for (const task of current) {
        if (deletingIds.has(task.id)) {
          if (!task.deletedAt) patches.set(task.id, { deletedAt: now });
        } else if (strategy === 'orphan' && task.parentTaskId && deletingIds.has(task.parentTaskId)) {
          patches.set(task.id, { parentTaskId: undefined });
        }
      }
      return patches;
    }, { allowTrashed: true, skipUnavailable: linkedChildIds.length > 0 }));
  };
  const deleteTask = (taskId: string, options?: { childStrategy?: ParentTrashChildStrategy }) =>
    trashTasks([taskId], 'Task moved to Trash', options);
  const restoreTask = async (taskId: string) => {
    rememberUndo(await commitTaskChanges(commandContext, [taskId], 'Task restored', (tasks) =>
      new Map(tasks.map((task) => [task.id, task.deletedAt && !task.purged ? {
        deletedAt: undefined, ...(task.recurrenceSeriesId ? { recurrenceException: true } : {}),
      } : {}])), { allowTrashed: true }));
  };

  const purging = useRef(new Set<string>());
  const permanentlyDeleteTask = useCallback(async (taskId: string) => {
    const task = latestTasks.current.find(item => item.id === taskId);
    if (!uid || !task?.deletedAt || task.purged || purging.current.has(taskId)) return;
    purging.current.add(taskId);
    try {
      await purgeTrashedTask(uid, taskId, task.deletedAt);
      if (activeUid.current !== uid) return;
      for (const stack of [undoStack, redoStack]) {
        stack.current = stack.current.flatMap(action => {
          const changes = action.changes.filter(change => change.id !== taskId);
          return changes.length ? [{ ...action, changes }] : [];
        });
      }
      setUndoCount(undoStack.current.length);
      setRedoCount(redoStack.current.length);
    } finally {
      purging.current.delete(taskId);
    }
  }, [uid]);

  useEffect(() => {
    const policy = settings.trashRetention;
    if (policy === 'off' || refreshing || loading) return;
    let stopped = false;
    let running = false;
    let lastCheckedAt = 0;
    const CLEAN_INTERVAL_MS = 60 * 60 * 1000;
    const clean = async () => {
      if (running || document.visibilityState === 'hidden' || activeUid.current !== uid || (uid !== LOCAL_WORKSPACE_UID && (!navigator.onLine || getFirestoreNetworkPaused()))) return;
      if (!latestTasks.current.some(task => Boolean(task.deletedAt && !task.purged))) {
        lastCheckedAt = Date.now();
        return;
      }
      running = true;
      lastCheckedAt = Date.now();
      try {
        const now = new Date();
        const cutoff = (policy === 'week' ? subWeeks(now, 1) : subMonths(now, policy === 'month' ? 1 : 3)).getTime();
        for (const task of latestTasks.current) {
          if (stopped) break;
          if (!task.deletedAt || task.purged || !(Date.parse(task.deletedAt) <= cutoff)) continue;
          try { await permanentlyDeleteTask(task.id); } catch { /* Retry on the next cleanup interval. */ }
        }
      } finally {
        running = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckedAt >= CLEAN_INTERVAL_MS) {
        void clean();
      }
    };
    void clean();
    const interval = window.setInterval(() => void clean(), CLEAN_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loading, refreshing, settings.trashRetention, permanentlyDeleteTask, uid]);

  const assignTaskToTodaySegment = (taskId: string, segmentId: string, segmentName: string) =>
    changeTaskFields([taskId], { dateId: todayId, segmentId, segmentName }, 'Task linked to a time block', undefined, true);

  const changeChecklist = async (taskId: string, update: (items: TaskSubtask[]) => TaskSubtask[]) => {
    rememberUndo(await commitTaskChanges(commandContext, [taskId], 'Checklist updated', ([task]) => {
      const items = task.subtasks ?? [];
      const updated = update(items);
      return new Map([[task.id, { subtasks: updated.length || items.length ? updated : task.subtasks }]]);
    }));
  };
  const toggleSubtask = (taskId: string, subtaskId: string) => changeChecklist(taskId, (items) =>
    items.map((item) => item.id === subtaskId ? { ...item, completed: !item.completed } : item));
  const addSubtask = async (taskId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) throw new Error('Enter a checklist item.');
    const item = { id: crypto.randomUUID(), title: trimmed, completed: false };
    await changeChecklist(taskId, (items) => [...items, item]);
  };
  const deleteSubtask = (taskId: string, subtaskId: string) =>
    changeChecklist(taskId, (items) => items.filter((item) => item.id !== subtaskId));
  const reorderChecklistItems = async (taskId: string, orderedItemIds: readonly string[]): Promise<boolean> => {
    if (orderedItemIds.length < 2) return false;
    const parent = getTaskById(taskId);
    const items = parent?.subtasks ?? [];
    if (items.length < 2) return false;
    const byId = new Map(items.map((item) => [item.id, item] as const));
    const reordered: TaskSubtask[] = [];
    for (const id of orderedItemIds) {
      const match = byId.get(id);
      if (match) {
        reordered.push(match);
        byId.delete(id);
      }
    }
    // Preserve any items not included in the caller's list at the end.
    for (const remaining of byId.values()) reordered.push(remaining);
    if (reordered.every((item, index) => item.id === items[index]?.id)) return false;
    await changeChecklist(taskId, () => reordered);
    return true;
  };
  const promoteChecklistItem = async (taskId: string, subtaskId: string): Promise<SegmentTask | undefined> => {
    if (!uid || activeUid.current !== uid) throw new Error('Your workspace changed. Open the current workspace to retry.');
    const parent = getTaskById(taskId);
    if (!parent || parent.deletedAt) return undefined;
    const items = parent.subtasks ?? [];
    const targetItem = items.find((item) => item.id === subtaskId);
    if (!targetItem) return undefined;

    const existingChildren = latestTasks.current.filter(
      (task) => !task.deletedAt && task.parentTaskId === taskId,
    );
    const nextOrder = existingChildren.reduce(
      (highest, child) => (typeof child.order === 'number' ? Math.max(highest, child.order + 1) : highest),
      0,
    );
    const childRef = doc(collection(db, 'users', uid, 'segmentTasks'));
    const nowIso = new Date().toISOString();
    const childPayload = buildTaskDataPayload(
      {
        title: targetItem.title,
        dateId: parent.dateId,
        isInbox: parent.isInbox,
        categoryId: parent.categoryId,
        parentTaskId: parent.id,
        segmentId: parent.segmentId,
        segmentName: parent.segmentName,
      },
      nextOrder,
    );
    if (targetItem.completed) {
      childPayload.status = 'finished';
      childPayload.completedAt = nowIso;
    }
    const createdChild = { id: childRef.id, ...childPayload } as SegmentTask;
    const remainingItems = items.filter((item) => item.id !== subtaskId);
    const previousItems = items;
    const workspaceId = uid;
    const parentRef = doc(db, 'users', workspaceId, 'segmentTasks', parent.id);

    const batch = writeBatch(db);
    batch.set(childRef, childPayload);
    batch.update(parentRef, { subtasks: remainingItems });
    await batch.commit();

    setTasks((prev) => {
      const updated = [
        createdChild,
        ...prev.map((task) => (task.id === parent.id ? { ...task, subtasks: remainingItems } : task)),
      ];
      localCache.set(workspaceId, 'segmentTasks', updated);
      return updated;
    });

    rememberUndo({
      uid: workspaceId,
      label: 'Opened checklist item as subtask',
      changes: [],
      sideEffect: {
        undo: async () => {
          if (activeUid.current !== workspaceId) return;
          const deletedAt = new Date().toISOString();
          const undoBatch = writeBatch(db);
          undoBatch.update(doc(db, 'users', workspaceId, 'segmentTasks', createdChild.id), { deletedAt });
          undoBatch.update(parentRef, { subtasks: previousItems });
          await undoBatch.commit();
          setTasks((prev) => {
            const updated = prev.map((task) => {
              if (task.id === createdChild.id) return { ...task, deletedAt };
              if (task.id === parent.id) return { ...task, subtasks: previousItems };
              return task;
            });
            localCache.set(workspaceId, 'segmentTasks', updated);
            return updated;
          });
        },
        redo: async () => {
          if (activeUid.current !== workspaceId) return;
          const redoBatch = writeBatch(db);
          redoBatch.update(doc(db, 'users', workspaceId, 'segmentTasks', createdChild.id), { deletedAt: deleteField() });
          redoBatch.update(parentRef, { subtasks: remainingItems });
          await redoBatch.commit();
          setTasks((prev) => {
            const updated = prev.map((task) => {
              if (task.id === createdChild.id) {
                const { deletedAt: _removed, ...rest } = task;
                return rest as SegmentTask;
              }
              if (task.id === parent.id) return { ...task, subtasks: remainingItems };
              return task;
            });
            localCache.set(workspaceId, 'segmentTasks', updated);
            return updated;
          });
        },
      },
    });

    return createdChild;
  };

  const bulkEditTasks = async (taskIds: string[], edits: BulkTaskEdits, scope?: RecurrenceEditScope) => {
    if (historyBusy.current || bulkEditInProgress.current) throw new Error('Wait for the current task edit to finish, then try again.');
    bulkEditInProgress.current = true;
    try {
      const action = await commitBulkTaskEdits(commandContext, taskIds, edits, scope);
      rememberUndo(action);
      return action.changes.length;
    } finally {
      bulkEditInProgress.current = false;
    }
  };
  const bulkSetStatus = (taskIds: string[], status: TaskStatus) =>
    changeStatuses(taskIds, status, status === 'finished' ? 'Tasks completed' : 'Task statuses updated');
  const bulkMoveDate = (taskIds: string[], dateId: string) => changeTaskFields(taskIds, { dateId }, 'Tasks moved');
  const bulkSetCategory = (taskIds: string[], categoryId: string | null) =>
    changeTaskFields(taskIds, { categoryId }, 'Task categories updated');
  const bulkLinkSegment = (taskIds: string[], segmentId: string, segmentName: string) =>
    changeTaskFields(taskIds, { segmentId, segmentName }, 'Tasks linked to a time block', undefined, true);
  const saveBlockWithTaskLinks: UseTasksReturn['saveBlockWithTaskLinks'] = async (dateId, block, links, prepareBlockWrite) => {
    const linksByTask = new Map(links.map(link => [link.taskId, link]));
    let writeBlock: (() => void) | undefined;
    await commitTaskChanges(commandContext, [...linksByTask.keys()], 'Daily block saved', async (tasks, _now, transaction) => {
      const patches = new Map(tasks.map(task => [task.id, blockTaskLinkPatch(task, linksByTask.get(task.id)!, dateId, block)]));
      writeBlock = await prepareBlockWrite(transaction);
      return patches;
    }, { captureOccurrenceEdits: true, writeRelated: () => writeBlock?.() });
  };

  const applyRecurringBlockSuggestion = async (taskIds: string[], dateId: string, blockId: string) => {
    if (dateId < todayId) throw new Error('Past assignments are kept as history.');
    const action = await commitTaskChanges(commandContext, taskIds, 'Recurring tasks linked to a block', async (current, _now, transaction) => {
      const day = await transaction.get(doc(db, 'users', uid, 'dailyHabits', dateId));
      const segments = day.data()?.segments;
      const block = Array.isArray(segments) ? (segments as TimeSegment[]).find(item => item.id === blockId && !item.isLogged) : undefined;
      if (!block) throw new Error('That block is no longer available.');
      return new Map(current.flatMap(task => {
        if (task.dateId !== dateId || task.isInbox || task.segmentId || task.status !== 'pending'
          || !isActivelyRepeatingTask(task)) return [];
        return [[task.id, blockTaskLinkPatch(task, { taskId: task.id, previousBlockId: '', linked: true }, dateId, block)]];
      }));
    }, { skipUnavailable: true, requireSaved: true });
    if (!action.changes.length) throw new Error('These tasks are no longer available to link.');
    rememberUndo(action);
    toast(`Linked ${action.changes.length} ${action.changes.length === 1 ? 'task' : 'tasks'} to a block`, {
      action: { label: 'Undo', onClick: () => {
        if (undoStack.current[undoStack.current.length - 1] !== action) { toast.error('Undo more recent task changes first.'); return; }
        void undoLastTaskAction().catch(() => toast.error('Could not undo this assignment.'));
      } },
    });
  };
  const bulkDelete = (taskIds: string[], options?: { childStrategy?: ParentTrashChildStrategy }) =>
    trashTasks(taskIds, 'Tasks moved to Trash', options);

  // ── Task Templates ────────────────────────────────────────────────────
  const saveTaskAsTemplate = async (taskId: string): Promise<TaskTemplate> => {
    if (!uid || activeUid.current !== uid) throw new Error('Your workspace changed. Open the current workspace to retry.');
    const task = getTaskById(taskId);
    if (!task) throw new Error('Task not found');

    const childTasks = !task.parentTaskId
      ? tasks.filter((item) => !item.deletedAt && item.parentTaskId === task.id).sort(compareTaskManualOrder)
      : [];
    const linkedSubtasks = childTasks.map((child) => ({
      title: child.title,
      ...(child.estimatedMinutes !== undefined ? { estimatedMinutes: child.estimatedMinutes } : {}),
      ...(child.notes ? { notes: child.notes } : {}),
    }));
    const legacyChecklistSubtasks = (task.subtasks ?? [])
      .map((item) => item.title.trim())
      .filter(Boolean)
      .map((title) => ({ title }));
    const allLinkedSubtasks = [...linkedSubtasks, ...legacyChecklistSubtasks];

    const templateId = `tt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const template: TaskTemplate = {
      id: templateId,
      title: task.title,
      ...(task.estimatedMinutes !== undefined ? { estimatedMinutes: task.estimatedMinutes } : {}),
      ...(!task.parentTaskId && task.estimateMode ? { estimateMode: task.estimateMode } : {}),
      ...(task.categoryId ? { categoryId: task.categoryId } : {}),
      ...(task.priority ? { priority: task.priority } : {}),
      ...(allLinkedSubtasks.length ? { linkedSubtasks: allLinkedSubtasks } : {}),
      ...(task.notes ? { notes: task.notes } : {}),
      createdAt: new Date().toISOString(),
    };

    const docRef = doc(db, 'users', uid, 'taskTemplates', templateId);
    await setDoc(docRef, template);
    return template;
  };

  const addTaskFromTemplate = async (templateId: string, targetDateId?: string): Promise<void> => {
    const template = taskTemplates.find((t) => t.id === templateId);
    if (!template) return;
    const resolvedDateId = targetDateId || todayId;
    const isInbox = resolvedDateId === 'inbox';
    const parentInput: NewSegmentTask = {
      title: template.title,
      dateId: resolvedDateId,
      ...(isInbox ? { isInbox: true } : {}),
      segmentId: '',
      segmentName: '',
      estimatedMinutes: template.estimatedMinutes,
      ...(template.estimateMode ? { estimateMode: template.estimateMode } : {}),
      categoryId: template.categoryId,
      priority: template.priority,
      notes: template.notes,
      templateId: template.id,
    };
    // Convert both linkedSubtasks and any legacy template.subtasks[] into 1-level linked children.
    const childInputs: NewSegmentTask[] = [
      ...(template.linkedSubtasks ?? []).map((child) => ({
        title: child.title,
        dateId: resolvedDateId,
        ...(isInbox ? { isInbox: true } : {}),
        segmentId: '',
        segmentName: '',
        estimatedMinutes: child.estimatedMinutes,
        notes: child.notes,
      })),
      ...(template.subtasks ?? [])
        .map((st) => st.title.trim())
        .filter(Boolean)
        .map((title) => ({
          title,
          dateId: resolvedDateId,
          ...(isInbox ? { isInbox: true } : {}),
          segmentId: '',
          segmentName: '',
        })),
      ...(template.linkedSubtasks ?? []).flatMap((child) =>
        (child.subtasks ?? [])
          .map((st) => st.title.trim())
          .filter(Boolean)
          .map((title) => ({
            title,
            dateId: resolvedDateId,
            ...(isInbox ? { isInbox: true } : {}),
            segmentId: '',
            segmentName: '',
          })),
      ),
    ];
    if (childInputs.length > 0) {
      await addTaskWithSubtasks(parentInput, childInputs);
      return;
    }
    await addTask(parentInput);
  };

  const deleteTaskTemplate = async (templateId: string): Promise<void> => {
    if (!uid || activeUid.current !== uid) throw new Error('Your workspace changed. Open the current workspace to retry.');
    const docRef = doc(db, 'users', uid, 'taskTemplates', templateId);
    await deleteDoc(docRef);
  };

  // ── Queries & Smart Lists ─────────────────────────────────────────────
  const allTasks = useMemo(() => projectRecurringTasks(
    storedTasks,
    [...new Set(tasks.map((task) => task.dateId).filter((id) => Boolean(id) && id !== 'inbox'))],
    todayId,
    false,
  ).map((task) =>
    task.isInbox || !task.dateId || task.dateId === 'inbox'
      ? { ...task, dateId: 'inbox', isInbox: true }
      : task
  ).sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b)), [storedTasks, tasks, todayId]);

  const getTasksForDates = useCallback(
    (dateIds: string[]): SegmentTask[] => [...projectRecurringTasks(storedTasks, dateIds, todayId)]
      .sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b)),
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

  const todayTasks = useMemo(() => {
    const byId = new Map(allTasks
      .filter(task => task.dateId === todayId && !task.isInbox)
      .map(task => [task.id, task]));
    for (const task of getTasksForDate(todayId)) {
      if (!task.isInbox && task.dateId === todayId) byId.set(task.id, task);
    }
    return [...byId.values()].sort(compareTaskManualOrder);
  }, [allTasks, getTasksForDate, todayId]);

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
        .sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b)),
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
        .sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b)),
    [allTasks, todayId]
  );

  const noEstimateTasks = useMemo(() => {
    const childrenByParentId = buildActiveChildrenMap(allTasks);
    return allTasks.filter((task) => {
      if (task.status !== 'pending') return false;
      const estimate = computeEffectiveEstimateMinutes(task, childrenByParentId.get(task.id) ?? []);
      return estimate.effectiveEstimatedMinutes === 0;
    });
  }, [allTasks]);

  const droppedTasks = useMemo(
    () => allTasks.filter((task) => task.status === 'dropped'),
    [allTasks]
  );

  const recentFinishedTasks = useMemo(
    () =>
      allTasks
        .filter((task) => task.status === 'finished')
        .sort((a, b) => taskTimestamp(b.completedAt ?? b.createdAt) - taskTimestamp(a.completedAt ?? a.createdAt))
        .slice(0, FINISHED_HISTORY_LIMIT),
    [allTasks]
  );

  // Resolve template links on arrival. Re-read the task in the same
  // transaction so a concurrent move cannot attach the previous day's block.
  useEffect(() => {
    if (!uid) return;
    const byDate = new Map<string, string[]>();
    for (const task of tasks) {
      if (!task.linkedTemplateId || task.resolved || task.dateId > todayId || isPartOfRecurrenceSeries(task)) continue;
      const ids = byDate.get(task.dateId);
      if (ids) ids.push(task.id);
      else byDate.set(task.dateId, [task.id]);
    }
    if (!byDate.size) return;

    let cancelled = false;
    const resolveArrived = async () => {
      const isCloudOffline =
        uid !== LOCAL_WORKSPACE_UID
        && ((typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused());

      for (const [dateId, ids] of byDate) {
        const dayRef = doc(db, 'users', uid, 'dailyHabits', dateId);
        if (isCloudOffline) {
          const cachedDay = localCache.get<Record<string, unknown>>(uid, `habits:${dateId}`)
            ?? (await getDocFromCache(dayRef).then((snap) => snap.data()).catch(() => undefined));
          const raw = cachedDay?.segments;
          const segments: TimeSegment[] = Array.isArray(raw)
            ? raw.filter((segment) => typeof segment?.id === 'string' && typeof segment?.name === 'string')
            : [];
          const storedById = new Map(tasks.map((item) => [item.id, item]));
          for (let start = 0; start < ids.length; start += 450) {
            if (cancelled || activeUid.current !== uid) return;
            const batch = writeBatch(db);
            let count = 0;
            for (const taskId of ids.slice(start, start + 450)) {
              const task = storedById.get(taskId);
              if (!task || task.dateId !== dateId || task.deletedAt || task.resolved || !task.linkedTemplateId || isPartOfRecurrenceSeries(task)) continue;
              const name = task.linkedTemplateName?.trim().toLowerCase();
              const segment = name && segments.find((item) => item.name.trim().toLowerCase() === name);
              batch.update(doc(db, 'users', uid, 'segmentTasks', taskId), {
                resolved: true,
                ...(segment ? { segmentId: segment.id, segmentName: segment.name } : {}),
              });
              count += 1;
            }
            if (count > 0) await batch.commit().catch((err) => reportNonFatal('useTasks.resolveTemplatesOffline', err));
          }
          continue;
        }

        for (let start = 0; start < ids.length; start += 450) {
          if (cancelled || activeUid.current !== uid) return;
          const refs = ids.slice(start, start + 450).map((id) => doc(db, 'users', uid, 'segmentTasks', id));
          try {
            await runLocalAccountTransaction(db, async (transaction) => {
              const [day, saved] = await Promise.all([
                transaction.get(dayRef), Promise.all(refs.map((ref) => transaction.get(ref))),
              ]);
              if (cancelled || activeUid.current !== uid) return;
              const raw = day.data()?.segments;
              const segments: TimeSegment[] = Array.isArray(raw)
                ? raw.filter((segment) => typeof segment?.id === 'string' && typeof segment?.name === 'string') : [];
              saved.forEach((snapshot, index) => {
                const task = snapshot.data() as SegmentTask | undefined;
                if (!task || task.dateId !== dateId || task.deletedAt || task.resolved || !task.linkedTemplateId || isPartOfRecurrenceSeries(task)) return;
                const name = task.linkedTemplateName?.trim().toLowerCase();
                const segment = name && segments.find((item) => item.name.trim().toLowerCase() === name);
                transaction.update(refs[index], {
                  resolved: true, ...(segment ? { segmentId: segment.id, segmentName: segment.name } : {}),
                });
              });
            }, { workspaceUid: uid, guardedReads: 'read-only' });
          } catch (error) {
            if (!isTransientNetworkError(error)) {
              console.warn('[useTasks] Could not resolve task time blocks', error);
            }
          }
        }
      }
    };

    void resolveArrived();
    const stopFirestore = subscribeFirestoreNetwork((paused) => {
      if (!paused) void resolveArrived();
    });
    window.addEventListener('online', resolveArrived);
    return () => {
      cancelled = true;
      stopFirestore();
      window.removeEventListener('online', resolveArrived);
    };
  }, [tasks, todayId, uid]);

  // Automatically and idempotently migrate legacy inline `task.subtasks[]` checklist items
  // into real 1-level linked SegmentTask children using deterministic IDs and create-if-missing transactions.
  const migratingChecklistsRef = useRef<string | null>(null);
  const skippedMigrationIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!uid || loading || activeUid.current !== uid) return;
    const eligibleTasks = storedTasks.filter(
      (task) => !skippedMigrationIdsRef.current.has(`${uid}:${task.id}`),
    );
    const hasLegacyChecklists = eligibleTasks.some(
      (task) => !task.deletedAt && !task.purged && Array.isArray(task.subtasks) && task.subtasks.length > 0,
    );
    if (!hasLegacyChecklists) return;
    const plan = buildInlineChecklistMigrationPlan(eligibleTasks);
    if (!plan.creates.length && !plan.clearedSourceTaskIds.length) return;
    const runKey = `${uid}:${plan.clearedSourceTaskIds.join(',')}:${plan.creates.length}`;
    if (migratingChecklistsRef.current === runKey) return;
    migratingChecklistsRef.current = runKey;

    let cancelled = false;
    const migrate = async () => {
      try {
        const nowIso = new Date().toISOString();
        const tasksRef = collection(db, 'users', uid, 'segmentTasks');
        type Op =
          | { kind: 'set'; id: string; data: Record<string, unknown>; task: SegmentTask }
          | { kind: 'clear'; id: string };
        const ops: Op[] = [];
        const skippedSources = new Set<string>();

        for (const item of plan.creates) {
          try {
            const payload = buildTaskDataPayload(item.payload, item.order);
            if (item.completed) {
              payload.status = 'finished';
              payload.completedAt = nowIso;
              payload.completionDates = [nowIso];
            }
            ops.push({ kind: 'set', id: item.id, data: payload, task: { id: item.id, ...payload } as SegmentTask });
          } catch (err) {
            skippedSources.add(item.parentTaskId);
            const skipKey = `${uid}:${item.parentTaskId}`;
            if (!skippedMigrationIdsRef.current.has(skipKey)) {
              skippedMigrationIdsRef.current.add(skipKey);
              reportNonFatal('useTasks.migrateInlineChecklists.invalidTask', err);
            }
          }
        }
        for (const sourceId of plan.clearedSourceTaskIds) {
          if (skippedSources.has(sourceId)) continue;
          ops.push({ kind: 'clear', id: sourceId });
        }

        const createdTasks: SegmentTask[] = [];
        const clearedIds: string[] = [];

        for (let offset = 0; offset < ops.length; offset += 100) {
          if (cancelled || activeUid.current !== uid) return;
          const chunk = ops.slice(offset, offset + 100);
          await runLocalAccountTransaction(db, async (transaction) => {
            const snaps = await Promise.all(chunk.map((op) => transaction.get(doc(tasksRef, op.id))));
            if (cancelled || activeUid.current !== uid) return;
            chunk.forEach((op, index) => {
              const snap = snaps[index];
              if (op.kind === 'set') {
                // Create-if-missing prevents overwriting edits already made on another device.
                if (!snap.exists()) {
                  transaction.set(doc(tasksRef, op.id), op.data);
                  createdTasks.push(op.task);
                }
              } else if (snap.exists()) {
                const raw = snap.data() as { subtasks?: unknown } | undefined;
                if (Array.isArray(raw?.subtasks) && raw.subtasks.length > 0) {
                  transaction.update(doc(tasksRef, op.id), { subtasks: deleteField() });
                }
                clearedIds.push(op.id);
              }
            });
          }, { workspaceUid: uid });
        }

        if (cancelled || activeUid.current !== uid) return;
        const clearedSet = new Set(clearedIds);
        if (createdTasks.length > 0 || clearedSet.size > 0) {
          setTasks((prev) => {
            const existingIds = new Set(prev.map((task) => task.id));
            const additions = createdTasks.filter((task) => !existingIds.has(task.id));
            const updated = [
              ...additions,
              ...prev.map((task) => {
                if (!clearedSet.has(task.id)) return task;
                const { subtasks: _cleared, ...rest } = task;
                return rest as SegmentTask;
              }),
            ];
            localCache.set(uid, 'segmentTasks', updated);
            return updated;
          });
        }
      } catch (err) {
        if (migratingChecklistsRef.current === runKey) migratingChecklistsRef.current = null;
        if (!isTransientNetworkError(err)) {
          reportNonFatal('useTasks.migrateInlineChecklists', err);
          console.warn('[useTasks] Could not migrate legacy inline checklists', err);
        }
      } finally {
        if (cancelled && migratingChecklistsRef.current === runKey) {
          migratingChecklistsRef.current = null;
        }
      }
    };
    void migrate();
    return () => {
      cancelled = true;
      if (migratingChecklistsRef.current === runKey) {
        migratingChecklistsRef.current = null;
      }
    };
  }, [loading, storedTasks, uid]);

  const actionsRef = useRef<Record<string, unknown>>({});
  actionsRef.current = {
    getTaskById,
    prepareTaskForFocus,
    editRecurringSeries,
    moveTaskDate,
    restoreTask,
    permanentlyDeleteTask,
    redoLastTaskAction,
    undoLastTaskAction,
    editTaskRecurrence,
    getTasksForDate,
    getTasksForDates,
    getTasksForSegment,
    acquireFullHistory,
    addTask,
    addTaskWithSubtasks,
    duplicateTask,
    editTask,
    reorderTasks,
    reorderSubtasks,
    nestTaskAsSubtask,
    unnestAndReorderTask,
    promoteTasksToTopForDate,
    recordUndoSideEffect,
    setTaskQuadrant,
    toggleTaskStatus,
    setTaskStatus,
    deleteTask,
    assignTaskToTodaySegment,
    toggleSubtask,
    addSubtask,
    deleteSubtask,
    reorderChecklistItems,
    promoteChecklistItem,
    skipRecurrenceOccurrence,
    bulkEditTasks,
    bulkSetStatus,
    bulkMoveDate,
    bulkSetCategory,
    bulkLinkSegment,
    saveBlockWithTaskLinks,
    bulkDelete,
    applyRecurringBlockSuggestion,
    saveTaskAsTemplate,
    addTaskFromTemplate,
    deleteTaskTemplate,
  };
  const [getAction] = useState(() => createLatestActionMap(() => actionsRef.current));

  const canUndoTaskAction = undoCount > 0;
  const canRedoTaskAction = redoCount > 0;

  return useMemo(() => ({
    allTasks,
    storedTasks,
    trashedTasks,
    getTaskById: getAction('getTaskById') as typeof getTaskById,
    prepareTaskForFocus: getAction('prepareTaskForFocus') as typeof prepareTaskForFocus,
    editRecurringSeries: getAction('editRecurringSeries') as typeof editRecurringSeries,
    moveTaskDate: getAction('moveTaskDate') as typeof moveTaskDate,
    restoreTask: getAction('restoreTask') as typeof restoreTask,
    permanentlyDeleteTask: getAction('permanentlyDeleteTask') as typeof permanentlyDeleteTask,
    canUndoTaskAction,
    canRedoTaskAction,
    redoLastTaskAction: getAction('redoLastTaskAction') as typeof redoLastTaskAction,
    undoLastTaskAction: getAction('undoLastTaskAction') as typeof undoLastTaskAction,
    editTaskRecurrence: getAction('editTaskRecurrence') as typeof editTaskRecurrence,
    getTasksForDate: getAction('getTasksForDate') as typeof getTasksForDate,
    getTasksForDates: getAction('getTasksForDates') as typeof getTasksForDates,
    getTasksForSegment: getAction('getTasksForSegment') as typeof getTasksForSegment,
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
    hasFullHistory,
    loadingHistory,
    acquireFullHistory: getAction('acquireFullHistory') as typeof acquireFullHistory,
    error,
    addTask: getAction('addTask') as typeof addTask,
    addTaskWithSubtasks: getAction('addTaskWithSubtasks') as typeof addTaskWithSubtasks,
    duplicateTask: getAction('duplicateTask') as typeof duplicateTask,
    editTask: getAction('editTask') as typeof editTask,
    reorderTasks: getAction('reorderTasks') as typeof reorderTasks,
    reorderSubtasks: getAction('reorderSubtasks') as typeof reorderSubtasks,
    nestTaskAsSubtask: getAction('nestTaskAsSubtask') as typeof nestTaskAsSubtask,
    unnestAndReorderTask: getAction('unnestAndReorderTask') as typeof unnestAndReorderTask,
    promoteTasksToTopForDate: getAction('promoteTasksToTopForDate') as typeof promoteTasksToTopForDate,
    recordUndoSideEffect: getAction('recordUndoSideEffect') as typeof recordUndoSideEffect,
    setTaskQuadrant: getAction('setTaskQuadrant') as typeof setTaskQuadrant,
    toggleTaskStatus: getAction('toggleTaskStatus') as typeof toggleTaskStatus,
    setTaskStatus: getAction('setTaskStatus') as typeof setTaskStatus,
    deleteTask: getAction('deleteTask') as typeof deleteTask,
    assignTaskToTodaySegment: getAction('assignTaskToTodaySegment') as typeof assignTaskToTodaySegment,
    toggleSubtask: getAction('toggleSubtask') as typeof toggleSubtask,
    addSubtask: getAction('addSubtask') as typeof addSubtask,
    deleteSubtask: getAction('deleteSubtask') as typeof deleteSubtask,
    reorderChecklistItems: getAction('reorderChecklistItems') as typeof reorderChecklistItems,
    promoteChecklistItem: getAction('promoteChecklistItem') as typeof promoteChecklistItem,
    skipRecurrenceOccurrence: getAction('skipRecurrenceOccurrence') as typeof skipRecurrenceOccurrence,
    bulkEditTasks: getAction('bulkEditTasks') as typeof bulkEditTasks,
    bulkSetStatus: getAction('bulkSetStatus') as typeof bulkSetStatus,
    bulkMoveDate: getAction('bulkMoveDate') as typeof bulkMoveDate,
    bulkSetCategory: getAction('bulkSetCategory') as typeof bulkSetCategory,
    bulkLinkSegment: getAction('bulkLinkSegment') as typeof bulkLinkSegment,
    saveBlockWithTaskLinks: getAction('saveBlockWithTaskLinks') as typeof saveBlockWithTaskLinks,
    bulkDelete: getAction('bulkDelete') as typeof bulkDelete,
    applyRecurringBlockSuggestion: getAction('applyRecurringBlockSuggestion') as typeof applyRecurringBlockSuggestion,
    saveTaskAsTemplate: getAction('saveTaskAsTemplate') as typeof saveTaskAsTemplate,
    addTaskFromTemplate: getAction('addTaskFromTemplate') as typeof addTaskFromTemplate,
    deleteTaskTemplate: getAction('deleteTaskTemplate') as typeof deleteTaskTemplate,
  }), [
    allTasks,
    storedTasks,
    trashedTasks,
    canUndoTaskAction,
    canRedoTaskAction,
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
    hasFullHistory,
    loadingHistory,
    error,
    getAction,
  ]);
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
