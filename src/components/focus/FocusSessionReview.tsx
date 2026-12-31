import * as React from 'react';
import { CloudOff } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useFocusSessions, type NewFocusSessionInput } from '@/hooks/useFocusSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useHabits } from '@/hooks/useHabits';
import { observePendingWrite } from '@/lib/pendingWrite';
import { toast } from '@/lib/toast';
import { habitCompletionSuggestions } from '@/utils/focusHabitWork';
const LazyFocusRatingModal = React.lazy(() => import('./FocusRatingModal').then((module) => ({ default: module.FocusRatingModal })));

type Submit = (rating?: number, note?: string, completedHabitIds?: string[], sessionNotes?: string) => void;
type FocusSessionReviewProps = { onPendingWriteChange?: (pending: boolean) => void };

function PendingFocusReview({ session, onSubmit }: { session: NewFocusSessionInput; onSubmit: Submit }) {
  const { savedHabits, historyLogs } = useHabits();
  const suggestedHabits = habitCompletionSuggestions(session?.habitAttributions).filter(work => {
    const habit = savedHabits.find(item => item.id === work.habitId);
    const status = session?.attributedDayId ? historyLogs[work.habitId]?.[session.attributedDayId]?.status : undefined;
    return habit && !habit.archivedAt && status !== 'finished';
  });

  return (
    <React.Suspense fallback={null}>
      <LazyFocusRatingModal session={session} habits={suggestedHabits} onSubmit={onSubmit} />
    </React.Suspense>
  );
}

export function FocusSessionReview({ onPendingWriteChange }: FocusSessionReviewProps) {
  const { isLocalWorkspace } = useAuth();
  const { addSession, editSession } = useFocusSessions();
  const timer = useFocusTimer();
  const [sessionSync, setSessionSync] = React.useState<{ id: string; status: "saving" | "queued" | "synced" | "error"; attempt: number } | null>(null);
  const inFlightSessionSaves = React.useRef(new Map<string, Promise<void>>());
  const persistedSessionIds = React.useRef(new Set<string>());
  const dismissedSyncNotices = React.useRef(new Set<string>());
  const queuedSyncNotices = React.useRef(new Set<string>());
  const currentSyncId = React.useRef<string | null>(null);

  React.useEffect(() => () => { toast.dismiss('focus-session-sync'); }, []);


  React.useEffect(() => {
    if (sessionSync?.status !== "synced") return;
    const syncedId = sessionSync.id;
    const timeout = window.setTimeout(() => {
      setSessionSync((current) => current?.id === syncedId && current.status === "synced" ? null : current);
    }, 3_000);
    return () => window.clearTimeout(timeout);
  }, [sessionSync]);

  React.useEffect(() => {
    if (!sessionSync) onPendingWriteChange?.(false);
  }, [sessionSync, onPendingWriteChange]);

  const pendingSession = timer.pendingRatingSession;
  const persistSessionInBackground = React.useCallback((session: NonNullable<typeof pendingSession>) => {
    const sessionId = session.recordId ?? `${session.startedAt}:${session.endedAt}`;
    if (persistedSessionIds.current.has(sessionId) && !session.alreadyPersisted) return Promise.resolve();
    const existing = inFlightSessionSaves.current.get(sessionId);
    if (existing) return existing;

    currentSyncId.current = sessionId;
    const report = (status: NonNullable<typeof sessionSync>['status'], attempt: number) => {
      // An older queued write can settle after a more recent focus session.
      if (currentSyncId.current === sessionId) {
        setSessionSync({ id: sessionId, status, attempt });
        onPendingWriteChange?.(true);
      }
    };
    const save = (async () => {
      let lastError: unknown;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        report("saving", attempt);
        try {
          const write = session.alreadyPersisted
            ? editSession(sessionId, {
                rating: session.rating,
                ratingNote: session.ratingNote,
                notes: session.notes,
                ...(session.completedHabitIds ? { completedHabitIds: session.completedHabitIds } : {}),
                ...(session.habitDecisionAt ? { habitDecisionAt: session.habitDecisionAt } : {}),
              })
            : addSession({ ...session, recordId: sessionId }).then(() => undefined);
          await observePendingWrite(write, () => report("queued", attempt));
          persistedSessionIds.current.add(sessionId);
          report("synced", attempt);
          return;
        } catch (error) {
          lastError = error;
          if (attempt < 3) await new Promise((resolve) => window.setTimeout(resolve, 700 * 2 ** (attempt - 1)));
        }
      }
      report("error", 3);
      throw lastError instanceof Error ? lastError : new Error("Session sync failed");
    })().finally(() => {
      inFlightSessionSaves.current.delete(sessionId);
    });
    inFlightSessionSaves.current.set(sessionId, save);
    return save;
  }, [addSession, editSession, onPendingWriteChange]);

  const handleRatingSubmit = (rating?: number, note?: string, completedHabitIds?: string[], sessionNotes?: string) => {
    const session = timer.pendingRatingSession;
    if (!session) return;
    const hasMetadataUpdate =
      rating !== undefined ||
      note !== undefined ||
      sessionNotes !== undefined ||
      Boolean(completedHabitIds?.length);
    // An auto-saved Day Closure session is already durable; skipping with no edits just closes the sheet.
    if (session.alreadyPersisted && !hasMetadataUpdate) {
      timer.setPendingRatingSession(null, session.recordId);
      return;
    }
    const nextNotes = sessionNotes !== undefined
      ? sessionNotes
      : (session.notes ?? (note && note.trim() ? note.trim() : undefined));
    const completedSession = {
      ...session,
      rating,
      ratingNote: note,
      notes: nextNotes,
      completedHabitIds: completedHabitIds ?? session.completedHabitIds,
      habitDecisionAt: completedHabitIds ? new Date().toISOString() : session.habitDecisionAt,
    };
    const recordId = session.recordId ?? `${session.startedAt}:${session.endedAt}`;

    // Invoke the durable write before dismissing the locally persisted prompt,
    // but never hold the modal hostage to a server acknowledgement. Firestore's
    // persistent cache (and the device workspace) can queue this while offline.
    const save = persistSessionInBackground(completedSession);
    timer.setPendingRatingSession(null, session.recordId);
    toast.success(
      session.alreadyPersisted
        ? "Focus session notes and review saved"
        : navigator.onLine
          ? "Focus session saved"
          : "Focus session saved offline and queued to sync",
    );
    void save.catch(() => {
      // Restore the complete record, including the chosen rating/reflection, so
      // a rejected permission/write cannot silently lose completed focus time.
      timer.setPendingRatingSession(completedSession);
      if (currentSyncId.current === recordId) setSessionSync({ id: recordId, status: "error", attempt: 3 });
    });
  };

  const handleRatingSubmitRef = React.useRef(handleRatingSubmit);
  handleRatingSubmitRef.current = handleRatingSubmit;

  React.useEffect(() => {
    const id = 'focus-session-sync';
    if (!sessionSync) { toast.dismiss(id); return; }
    if (dismissedSyncNotices.current.has(sessionSync.id)) return;
    const onDismiss = () => { dismissedSyncNotices.current.add(sessionSync.id); };
    if (sessionSync.status === 'saving') toast.loading('Saving your focus session', { id, onDismiss, description: `Your session is saved on this device. Sync attempt ${sessionSync.attempt} of 3.`, duration: Infinity });
    else if (sessionSync.status === 'queued') {
      if (queuedSyncNotices.current.has(sessionSync.id)) return;
      queuedSyncNotices.current.add(sessionSync.id);
      toast.warning(isLocalWorkspace ? 'Focus session still saving' : 'Focus session waiting to sync', { id, onDismiss, icon: <CloudOff className="h-4 w-4" />, description: isLocalWorkspace ? 'Saving on this device is taking longer than expected. Keep this window open until it finishes.' : 'Cloud sync is taking longer than expected. Your session is queued on this device and will sync automatically when the connection is available.', duration: 7000 });
    }
    else if (sessionSync.status === 'synced') toast.success(isLocalWorkspace ? 'Focus session saved' : 'Focus session synced', { id, description: 'Your focus time and task breakdown are up to date.', duration: 4000 });
    else toast.error('Focus sync needs attention', { id, onDismiss, icon: undefined, description: 'Your session is kept on this device. Retry when you are ready.', duration: Infinity,
      ...(pendingSession ? { action: { label: 'Retry', onClick: () => handleRatingSubmitRef.current(pendingSession.rating, pendingSession.ratingNote) } } : {}) });
  }, [sessionSync, pendingSession, isLocalWorkspace]);

  return pendingSession ? <PendingFocusReview key={pendingSession.recordId ?? pendingSession.startedAt} session={pendingSession} onSubmit={handleRatingSubmit} /> : null;
}
