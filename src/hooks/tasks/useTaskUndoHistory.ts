// Manages bounded per-workspace task undo/redo stacks and history guards.

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { toast } from '@/lib/toast';
import { replayTaskChanges, type TaskCommandContext } from '@/utils/taskCommands';
import type { TaskUndoAction, TaskUndoSideEffect } from '@/utils/taskRecovery';

const MAX_UNDO_HISTORY = 30;

export interface UseTaskUndoHistoryOptions {
  uid: string;
  activeUidRef: MutableRefObject<string>;
  commandContext: TaskCommandContext;
}

export function useTaskUndoHistory({
  uid,
  activeUidRef,
  commandContext,
}: UseTaskUndoHistoryOptions) {
  const undoStack = useRef<TaskUndoAction[]>([]);
  const redoStack = useRef<TaskUndoAction[]>([]);
  const historyBusy = useRef(false);
  const bulkEditInProgress = useRef(false);
  const [historyCounts, setHistoryCounts] = useState({ uid, undo: 0, redo: 0 });

  const syncCounts = useCallback(() => {
    if (activeUidRef.current !== uid) return;
    setHistoryCounts({ uid, undo: undoStack.current.length, redo: redoStack.current.length });
  }, [activeUidRef, uid]);

  useEffect(() => {
    undoStack.current = [];
    redoStack.current = [];
    historyBusy.current = false;
    bulkEditInProgress.current = false;
    setHistoryCounts({ uid, undo: 0, redo: 0 });
  }, [uid]);

  const rememberUndo = useCallback((action: TaskUndoAction) => {
    if (!uid || activeUidRef.current !== uid) return;
    if (!action.changes.length && !action.sideEffect) return;
    undoStack.current = [...undoStack.current.slice(-(MAX_UNDO_HISTORY - 1)), action];
    redoStack.current = [];
    syncCounts();
  }, [activeUidRef, syncCounts, uid]);

  const recordUndoSideEffect = useCallback((label: string, sideEffect: TaskUndoSideEffect) => {
    rememberUndo({ uid, label, changes: [], sideEffect });
  }, [rememberUndo, uid]);

  const purgeTaskFromHistory = useCallback((taskId: string) => {
    const filterAction = (action: TaskUndoAction) => !action.changes.some((change) => change.id === taskId);
    const nextUndo = undoStack.current.filter(filterAction);
    const nextRedo = redoStack.current.filter(filterAction);
    if (nextUndo.length !== undoStack.current.length || nextRedo.length !== redoStack.current.length) {
      undoStack.current = nextUndo;
      redoStack.current = nextRedo;
      syncCounts();
    }
  }, [syncCounts]);

  const undoLastTaskAction = useCallback(async () => {
    if (!uid || activeUidRef.current !== uid) return;
    if (historyBusy.current || bulkEditInProgress.current) {
      throw new Error('Wait for the current task edit to finish, then try again.');
    }
    const action = undoStack.current[undoStack.current.length - 1];
    if (!action) {
      toast.info('Nothing to undo');
      return;
    }
    historyBusy.current = true;
    try {
      const reversed = action.changes.length ? await replayTaskChanges(commandContext, action) : action;
      if (action.sideEffect) await action.sideEffect.undo();
      if (activeUidRef.current !== uid) return;
      undoStack.current = undoStack.current.slice(0, -1);
      redoStack.current = [...redoStack.current.slice(-(MAX_UNDO_HISTORY - 1)), reversed];
      syncCounts();
      toast.success(`Undid: ${action.label}`);
    } finally {
      historyBusy.current = false;
    }
  }, [activeUidRef, commandContext, syncCounts, uid]);

  const redoLastTaskAction = useCallback(async () => {
    if (!uid || activeUidRef.current !== uid) return;
    if (historyBusy.current || bulkEditInProgress.current) {
      throw new Error('Wait for the current task edit to finish, then try again.');
    }
    const action = redoStack.current[redoStack.current.length - 1];
    if (!action) {
      toast.info('Nothing to redo');
      return;
    }
    historyBusy.current = true;
    try {
      const reversed = action.changes.length ? await replayTaskChanges(commandContext, action) : action;
      if (action.sideEffect) await action.sideEffect.redo();
      if (activeUidRef.current !== uid) return;
      redoStack.current = redoStack.current.slice(0, -1);
      undoStack.current = [...undoStack.current.slice(-(MAX_UNDO_HISTORY - 1)), reversed];
      syncCounts();
      toast.success(`Redid: ${action.label}`);
    } finally {
      historyBusy.current = false;
    }
  }, [activeUidRef, commandContext, syncCounts, uid]);

  return {
    undoStack,
    canUndoTaskAction: historyCounts.uid === uid && historyCounts.undo > 0,
    canRedoTaskAction: historyCounts.uid === uid && historyCounts.redo > 0,
    historyBusy,
    bulkEditInProgress,
    undoLastTaskAction,
    redoLastTaskAction,
    rememberUndo,
    recordUndoSideEffect,
    purgeTaskFromHistory,
  };
}
