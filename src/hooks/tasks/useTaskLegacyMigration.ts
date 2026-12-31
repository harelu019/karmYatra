// Idempotent one-time migration converting legacy inline `task.subtasks[]` checklists
// into real 1-level linked SegmentTask child records.

import { useEffect, useRef, type MutableRefObject } from 'react';
import { collection, deleteField, doc, writeBatch } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { reportNonFatal } from '@/lib/diagnostics';
import { getFirestoreNetworkPaused } from '@/lib/firebaseNetwork';
import { localCache } from '@/lib/localCache';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import type { SegmentTask } from '@/types/tasks';
import { buildInlineChecklistMigrationPlan } from '@/utils/taskHierarchy';
import { buildTaskDataPayload } from '@/utils/taskPayload';

export interface UseTaskLegacyMigrationOptions {
  uid: string;
  loading: boolean;
  storedTasks: SegmentTask[];
  todayId: string;
  autoCapitalizeTasks: boolean;
  activeUidRef: MutableRefObject<string>;
  setTasks: (next: SegmentTask[] | ((previous: SegmentTask[]) => SegmentTask[])) => void;
}

export function useTaskLegacyMigration({
  uid,
  loading,
  storedTasks,
  todayId,
  autoCapitalizeTasks,
  activeUidRef,
  setTasks,
}: UseTaskLegacyMigrationOptions): void {
  const runningForUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!uid || loading || runningForUidRef.current === uid) return;
    if (uid !== LOCAL_WORKSPACE_UID && ((typeof navigator !== 'undefined' && !navigator.onLine) || getFirestoreNetworkPaused())) {
      return;
    }

    const plan = buildInlineChecklistMigrationPlan(storedTasks);
    if (!plan.creates.length && !plan.clearedSourceTaskIds.length) return;

    runningForUidRef.current = uid;
    const workspaceId = uid;
    let cancelled = false;

    const run = async () => {
      try {
        const nowIso = new Date().toISOString();
        const tasksCol = collection(db, 'users', workspaceId, 'segmentTasks');
        const createdRecords: SegmentTask[] = [];
        const batchWrites: Array<{ apply: (batch: ReturnType<typeof writeBatch>) => void }> = [];

        for (const item of plan.creates) {
          const payload = buildTaskDataPayload(item.payload, {
            todayId,
            autoCapitalizeTasks,
            existingTasks: storedTasks,
            fallbackOrder: item.order,
          });
          if (item.completed) {
            payload.status = 'finished';
            payload.completedAt = nowIso;
          }
          const ref = doc(tasksCol, item.id);
          createdRecords.push({ id: item.id, ...payload } as SegmentTask);
          batchWrites.push({ apply: (batch) => batch.set(ref, payload) });
        }

        for (const sourceId of plan.clearedSourceTaskIds) {
          const ref = doc(tasksCol, sourceId);
          batchWrites.push({ apply: (batch) => batch.update(ref, { subtasks: deleteField(), updatedAt: nowIso }) });
        }

        for (let offset = 0; offset < batchWrites.length; offset += 450) {
          if (cancelled || activeUidRef.current !== workspaceId) return;
          const batch = writeBatch(db);
          for (const op of batchWrites.slice(offset, offset + 450)) op.apply(batch);
          await batch.commit();
        }

        if (cancelled || activeUidRef.current !== workspaceId) return;
        const clearedSet = new Set(plan.clearedSourceTaskIds);
        setTasks((prev) => {
          const existingIds = new Set(prev.map((task) => task.id));
          const additions = createdRecords.filter((record) => !existingIds.has(record.id));
          const mapped = prev.map((task) => {
            if (!clearedSet.has(task.id)) return task;
            const { subtasks: _legacy, ...rest } = task;
            return { ...rest, updatedAt: nowIso } as SegmentTask;
          });
          const updated = additions.length ? [...additions, ...mapped] : mapped;
          localCache.set(workspaceId, 'segmentTasks', updated);
          return updated;
        });
      } catch (error) {
        reportNonFatal('tasks.legacyChecklistMigration', error);
      } finally {
        if (runningForUidRef.current === workspaceId) runningForUidRef.current = null;
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [activeUidRef, autoCapitalizeTasks, loading, setTasks, storedTasks, todayId, uid]);
}
