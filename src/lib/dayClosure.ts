import { assertTodayRitual } from '@/utils/goalCalendar';
import { computeDayTimingStatus } from '@/utils/dayScheduleTiming';
import type { Firestore } from 'firebase/firestore';
import { startBackgroundActivity } from './backgroundActivities';
import { commitLocalMutations, readLocalCollection } from './storage/localDatabase';
import { localCache } from './localCache';
import { closureData, DayClosureConflict, taskTriagePatch, validateClosureReplay, validateClosureTaskCount, validateClosureWriteCount, type DayReviewInput, type PendingDayClosure, type ClosureWrite } from './dayClosureIntent';
export type { PendingDayClosure, DayReviewInput } from './dayClosureIntent';

const running = new Map<string, Promise<void>>();

export const isDaySaving = (id: string): boolean => running.has(id);

/** Survives a modal closing or a route change and deduplicates repeat clicks. */
export function saveDayInBackground(id: string, save: () => Promise<void>): Promise<void> {
  const pending = running.get(id);
  if (pending) return pending;
  const activity = startBackgroundActivity({
    id: `end-day:${id}`, title: 'Saving your day',
    detail: 'Your review and task decisions are saving in the background.',
  });
  const operation = Promise.resolve().then(save).then(() => {
    activity.complete('Your review, task decisions, and day summary are saved.');
  }, (error: unknown) => {
    activity.fail(error instanceof Error ? error.message : 'Could not save your day. Retry from the review.');
    throw error;
  }).finally(() => { running.delete(id); });
  running.set(id, operation);
  return operation;
}

const queueListeners = new Set<() => void>();
export const subscribeDayClosureQueue = (listener: () => void) => { queueListeners.add(listener); return () => { queueListeners.delete(listener); }; };
const publishQueue = () => queueListeners.forEach(listener => listener());
const queueCollection = (uid: string) => `dayClosureQueue/${encodeURIComponent(uid)}/intents`;
const queuePath = (intent: Pick<PendingDayClosure, 'uid' | 'dateId'>) => `${queueCollection(intent.uid)}/${intent.dateId}`;

export async function getPendingDayClosures(uid: string): Promise<PendingDayClosure[]> {
  if (!uid) return [];
  const documents = await readLocalCollection(queueCollection(uid));
  return documents.map(document => document.data as unknown as PendingDayClosure)
    .filter(intent => intent.version === 1 && intent.uid === uid)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Resolution means the entire intent is durable; callers may now dismiss the review. */
export async function persistDayClosure(intent: PendingDayClosure): Promise<void> {
  if (!intent.uid) throw new Error('Sign in before saving your review.');
  validateClosureTaskCount(intent.writes.filter(write => write.collection === 'segmentTasks' && !write.guard).length);
  validateClosureWriteCount(intent);
  await commitLocalMutations([{ path: queuePath(intent), apply: () => closureData(intent) }]);
  publishQueue();
}

async function updateQueuedIntent(intent: PendingDayClosure, replacement: PendingDayClosure | null): Promise<boolean> {
  let matched = false;
  await commitLocalMutations([{ path: queuePath(intent), apply: previous => {
    matched = previous?.id === intent.id;
    return matched ? replacement ? closureData(replacement) : undefined : previous;
  } }]);
  publishQueue();
  return matched;
}

/** Capture durable preconditions while the dialog is still open. */
export async function prepareDayClosure(uid: string, input: DayReviewInput, isCurrentUser: () => boolean): Promise<PendingDayClosure> {
  if (!uid || !isCurrentUser()) throw new Error('Your workspace changed. Open the review again.');
  if (input.ritual) {
    if (input.ritual.dateId !== input.dateId) throw new Error('The ritual must belong to the day being reviewed.');
    assertTodayRitual(input.ritual.dateId, new Date(), input.dayBoundaryHour ?? 4);
  }
  const [{ doc, getDocFromCache }, { db }] = await Promise.all([import('./dataStore'), import('./firebase')]);
  // Never wait for a cloud round trip before preserving and dismissing a review.
  // Missing cache entries become strict preconditions checked on replay.
  const cached = async (collection: string, document: string) => {
    try { return await getDocFromCache(doc(db, 'users', uid, collection, document)); }
    catch { return { exists: () => false, data: () => undefined }; }
  };
  const now = new Date().toISOString();
  const id = `closure_${crypto.randomUUID()}`;
  const [year, month, day] = input.dateId.split('-').map(Number);
  const next = new Date(year, month - 1, day + 1);
  const tomorrowId = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
  const taskSnapshots = await Promise.all(input.tasks.map(task => cached('segmentTasks', task.id)));
  const [daySnapshot, reflectionSnapshot] = await Promise.all([
    cached('dayRecords', input.dateId),
    cached('reflections', input.dateId),
  ]);
  if (!isCurrentUser()) throw new Error('Your workspace changed. Open the review again.');
  const writes: ClosureWrite[] = [];
  const projectedTasks = new Map<string, typeof input.tasks[number]>();
  input.tasks.forEach((task, index) => {
    const action = input.triage[task.id] || 'carry';
    const { id: _ignoredId, ...fallback } = task;
    const saved = taskSnapshots[index].data() ?? (!task.id.startsWith('rec_') ? fallback : undefined);
    if (action === 'keep' && saved) return;
    // A projected task can be newly materialized in another window. Never copy
    // its stale pending status over a saved completion, move, or deletion.
    if (saved && (saved.status !== 'pending' || saved.dateId !== input.dateId || saved.deletedAt)) throw new DayClosureConflict();
    if (!saved && !task.id.startsWith('rec_')) throw new DayClosureConflict();
    const currentTask = saved ? { ...saved, id: task.id } as typeof task : task;
    const { id: taskId, ...projected } = currentTask;
    writes.push({
      collection: 'segmentTasks', id: taskId, before: saved ? closureData(saved) : null,
      patch: { ...taskTriagePatch(currentTask, action, tomorrowId, now), lastTaskMutationId: id },
      ...(!saved ? { create: closureData(projected) } : {}),
    });
    if (!saved) projectedTasks.set(taskId, currentTask);
  });
  validateClosureTaskCount(writes.length, input.pausedFocus ? 1 : 0);
  const guarded = new Set(writes.map(write => write.id));
  for (const task of projectedTasks.values()) {
    const seriesId = task.recurrenceSeriesId || task.recurrence?.parentSeriesId;
    if (!seriesId || guarded.has(seriesId)) continue;
    guarded.add(seriesId);
    const root = await cached('segmentTasks', seriesId);
    writes.push({ collection: 'segmentTasks', id: seriesId, before: root.exists() ? closureData(root.data()) : null, patch: {}, guard: true });
  }
  if (input.pausedFocus) {
    const record = input.pausedFocus;
    if (record.uid !== uid || record.phase !== 'focus' || record.durationSeconds <= 0) throw new Error('This paused session does not belong to the current review.');
    const saved = await cached('focusSessions', record.id);
    const previous = saved.data();
    if (previous && (previous.durationSeconds !== record.durationSeconds || previous.startedAt !== record.startedAt)) throw new DayClosureConflict();
    const { id: recordId, ...data } = record;
    writes.push({ collection: 'focusSessions', id: recordId, before: previous ? closureData(previous) : null, patch: closureData(data), ...(previous ? { guard: true } : {}) });
    const timer = await cached('focusActive', 'current');
    const active = timer.data();
    if (active && active.sessionId === record.focusRunId && active.startedAt === Date.parse(record.startedAt)) {
      if (!input.allowRunningFocus) {
        if (active.status === 'running' || Math.floor(active.elapsedSeconds) !== record.durationSeconds) throw new DayClosureConflict();
        writes.push({ collection: 'focusActive', id: 'current', before: closureData(active), patch: {}, guard: true });
      }
    }
  }
  writes.push({
    collection: 'reflections', id: input.dateId,
    before: reflectionSnapshot.exists() ? closureData(reflectionSnapshot.data()) : null,
    patch: { ...input.reflection, date: input.dateId, createdAt: reflectionSnapshot.data()?.createdAt || input.reflection.createdAt || now },
  });
  const endTiming = computeDayTimingStatus({
    dateId: input.dateId,
    timestampIso: now,
    expectedTime: input.dayEndTime ?? '23:00',
    dayStartTime: input.dayStartTime ?? '07:00',
    graceMinutes: input.dayScheduleGraceMinutes ?? 30,
    kind: 'end',
  });
  writes.push({
    collection: 'dayRecords', id: input.dateId,
    before: daySnapshot.exists() ? closureData(daySnapshot.data()) : null,
    patch: {
      id: input.dateId, dateId: input.dateId, status: 'closed', endedAt: now, updatedAt: now,
      expectedEndTime: endTiming.expectedTime,
      graceMinutesApplied: endTiming.graceMinutes,
      endVarianceMinutes: endTiming.varianceMinutes,
      endStatus: endTiming.status,
      ...(!daySnapshot.exists() ? { createdAt: now } : {}),
      // Clear an earlier gesture when a reopened review is saved without opting in.
      // Keep the stored discriminator stable so older app versions still render saved crosses.
      closureRitual: input.ritual ? { kind: 'kaalchakra', acknowledgedAt: now } : null,
      intentionsForTomorrow: input.reflection.improve, summarySnapshot: closureData(input.snapshot), lastClosureId: id,
      keptTaskIds: input.tasks.filter(task => input.triage[task.id] === 'keep').map(task => task.id),
      savedFocusQueue: input.savedFocusQueue ? closureData(input.savedFocusQueue) : null,
    },
  });
  if (writes.filter(write => !write.guard).length > 450) throw new Error('This review has too many changes to save together on this device. Move or drop some tasks first; a review can safely include up to 450 changes.');
  return { version: 1, id, uid, dateId: input.dateId, createdAt: now, state: 'pending', triage: input.triage, writes };
}

export async function commitDayClosure(intent: PendingDayClosure, database: Firestore, isCurrentUser: () => boolean): Promise<void> {
  validateClosureWriteCount(intent);
  validateClosureTaskCount(intent.writes.filter(write => write.collection === 'segmentTasks' && !write.guard).length);
  const { doc, runTransaction, runLocalAccountTransaction, deleteField } = await import('./dataStore');
  // Older saved queues may exceed the durable account journal's 450-write limit.
  // Keep their original server transaction path until they can be confirmed.
  const execute = intent.writes.filter(write => !write.guard).length > 450 ? runTransaction : runLocalAccountTransaction;
  await execute(database, async transaction => {
    if (!isCurrentUser()) throw new Error('Your workspace changed; this review is kept for its owner.');
    const references = intent.writes.map(write => doc(database, 'users', intent.uid, write.collection, write.id));
    const snapshots = await Promise.all(references.map(reference => transaction.get(reference)));
    if (!isCurrentUser()) throw new Error('Your workspace changed; this review is kept for its owner.');
    if (validateClosureReplay(intent, snapshots.map(snapshot => snapshot.exists() ? snapshot.data() : null)) === 'already-saved') return;
    intent.writes.forEach((write, index) => {
      if (write.guard) return;
      const patch = { ...write.patch };
      // A carry clears the old day's scheduled start as well as its block.
      if (write.collection === 'segmentTasks' && patch.scheduledTime === null) {
        if (write.before) patch.scheduledTime = deleteField();
        else delete patch.scheduledTime;
      }
      if (write.before && write.collection === 'segmentTasks') transaction.update(references[index], patch);
      else if (write.create) {
        const create = { ...write.create, ...patch };
        if (write.patch.scheduledTime === null) delete create.scheduledTime;
        transaction.set(references[index], create);
      } else transaction.set(references[index], patch, { merge: true });
    });
  }, { workspaceUid: intent.uid, guardedReads: true });
}

/** A transaction confirms preconditions and commits triage + reflection + day together. */
export function retryDayClosure(intent: PendingDayClosure, isCurrentUser: () => boolean): Promise<void> {
  return saveDayInBackground(`${intent.uid}:${intent.dateId}`, async () => {
    try {
      if (!isCurrentUser()) throw new Error('Sign back into this workspace to finish saving its review.');
      const { db } = await import('./firebase');
      await commitDayClosure(intent, db, isCurrentUser);
      // If the app stops here, the day marker makes the next replay harmless.
      if (await updateQueuedIntent(intent, null)) localCache.set(intent.uid, `endDayDraft:${intent.dateId}`, null);
    } catch (error) {
      await updateQueuedIntent(intent, { ...intent, state: error instanceof DayClosureConflict ? 'conflict' : 'failed', error: error instanceof Error ? error.message : 'Your review could not be saved. Retry when the connection is available.' });
      throw error;
    }
  });
}
