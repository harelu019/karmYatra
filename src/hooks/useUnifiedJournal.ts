import * as React from 'react';
import {
  analyzeJournalMigration,
  areJournalMethodsEqual,
  journalForEntry,
  journalPatch,
  readJournalDraft,
  type JournalContent,
  type JournalMethodApplyPayload,
} from '@/utils/journalMethods';
import {
  appendJournalSnapshot,
  createJournalUndoHistory,
  evaluateClearGuard,
  hasMeaningfulJournalData,
  loadJournalSnapshots,
  pushJournalUndoState,
  reflectionHasMeaningfulContent,
  saveJournalSnapshots,
  stepJournalRedo,
  stepJournalUndo,
  type JournalRevisionState,
  type JournalSnapshot,
  type JournalSnapshotReason,
  type JournalUndoHistory,
} from '@/lib/journalSafety';
import type { ReflectionEntry } from '@/hooks/useReflections';
import type { UseDraftJournalReturn } from '@/hooks/useDraftJournal';
import type { JournalLossSummary } from '@/components/today/JournalMethodEditor';
import type { LuminaSettings } from '@/types/settings';
import { localCache } from '@/lib/localCache';
import type { ReviewDraft } from '@/lib/dayClosureDraft';

export const UNIFIED_JOURNAL_AUTO_SAVE_DELAY_MS = 650;

export type JournalAutoSaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export interface UseUnifiedJournalOptions {
  isOpen: boolean;
  uid: string;
  dateId: string;
  existingReflection?: ReflectionEntry;
  journalLoaded: boolean;
  draft: UseDraftJournalReturn;
  settingsMethod: LuminaSettings['journalMethod'];
  onUpdateSettingMethod: (method: LuminaSettings['journalMethod']) => Promise<void>;
  onSave: (entry: ReflectionEntry) => Promise<void>;
  readOnly?: boolean;
  /** Optional queued reflection (e.g. pending day closure sync) to preserve if newer than network cache. */
  queuedReflection?: Partial<ReflectionEntry>;
}

interface PendingSnapshot {
  dateId: string;
  content: JournalContent;
  rating: number;
  existing?: ReflectionEntry;
  revision: number;
  clearConfirmed: boolean;
}

export function useUnifiedJournal({
  isOpen,
  uid,
  dateId,
  existingReflection,
  journalLoaded,
  draft,
  settingsMethod,
  onUpdateSettingMethod,
  onSave,
  readOnly = false,
  queuedReflection,
}: UseUnifiedJournalOptions) {
  const [content, setContent] = React.useState<JournalContent>(() =>
    journalForEntry(existingReflection ?? queuedReflection, settingsMethod),
  );
  const [rating, setRating] = React.useState<number>(
    existingReflection?.rating ?? queuedReflection?.rating ?? 0,
  );
  const [autoSaveState, setAutoSaveState] = React.useState<JournalAutoSaveState>('idle');
  const [undoHistory, setUndoHistory] = React.useState<JournalUndoHistory>(createJournalUndoHistory);
  const [snapshots, setSnapshots] = React.useState<JournalSnapshot[]>([]);
  const [clearGuardPending, setClearGuardPending] = React.useState(false);

  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const initializedKeyRef = React.useRef<string | null>(null);
  const revisionRef = React.useRef(0);
  const committedRevisionRef = React.useRef(0);
  const dirtyRef = React.useRef(false);
  const clearConfirmedRef = React.useRef(false);
  const hadNonEmptyBaselineRef = React.useRef(false);
  const debounceTimerRef = React.useRef<number | null>(null);
  const latestAppliedDraftRef = React.useRef<string>('');
  const draftRef = React.useRef(draft);
  draftRef.current = draft;
  const latestSnapshotRef = React.useRef<PendingSnapshot>({
    dateId,
    content,
    rating,
    existing: existingReflection,
    revision: 0,
    clearConfirmed: false,
  });

  const clearAutoSaveTimer = React.useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const recordSnapshot = React.useCallback(
    (nextContent: JournalContent, nextRating: number, reason: JournalSnapshotReason) => {
      if (!uid || !dateId || !hasMeaningfulJournalData(nextContent, nextRating)) return;
      setSnapshots((prev) => {
        const next = appendJournalSnapshot(prev, { content: nextContent, rating: nextRating, reason });
        if (next !== prev) saveJournalSnapshots(uid, dateId, next);
        return next;
      });
    },
    [uid, dateId],
  );

  // Keep snapshot ref's existingReflection up-to-date across live Firestore updates.
  React.useEffect(() => {
    if (reflectionHasMeaningfulContent(existingReflection)) {
      hadNonEmptyBaselineRef.current = true;
    }
    latestSnapshotRef.current = {
      ...latestSnapshotRef.current,
      dateId,
      existing: existingReflection,
    };
  }, [dateId, existingReflection]);

  // Seed initial state when modal opens & sources finish hydrating.
  React.useEffect(() => {
    const scopeKey = `${uid}:${dateId}:${readOnly ? 'ro' : 'rw'}`;
    if (!isOpen) {
      initializedKeyRef.current = null;
      dirtyRef.current = false;
      clearConfirmedRef.current = false;
      setClearGuardPending(false);
      setAutoSaveState('idle');
      setUndoHistory((prev) =>
        prev.past.length === 0 && prev.future.length === 0 ? prev : createJournalUndoHistory(),
      );
      return;
    }
    const activeDraft = draftRef.current;
    if (!journalLoaded || !activeDraft.isReady || initializedKeyRef.current === scopeKey) return;

    // One-time lossless migration from legacy pre-unification endDayDraft journal fields, if any exist.
    let legacyClosureEntry: Partial<ReflectionEntry> | undefined;
    if (!readOnly && uid) {
      const legacy = localCache.get<ReviewDraft>(uid, `endDayDraft:${dateId}`);
      if (legacy && (legacy.good || legacy.wrong || legacy.improve || legacy.journal || legacy.rating)) {
        const legacyContent = journalForEntry(legacy, settingsMethod);
        if (hasMeaningfulJournalData(legacyContent, legacy.rating ?? 0)) {
          legacyClosureEntry = legacy;
        }
      }
    }

    const parsedDraft = activeDraft.hasDraft ? readJournalDraft(activeDraft.draft) : undefined;
    const savedRecord = queuedReflection ? { ...existingReflection, ...queuedReflection } : existingReflection;

    // Choose the richest authoritative starting point without letting an empty draft hide a saved reflection.
    const draftHasMeaningful = Boolean(parsedDraft && reflectionHasMeaningfulContent(parsedDraft));
    const savedHasMeaningful = Boolean(savedRecord && reflectionHasMeaningfulContent(savedRecord));

    let restored: Partial<ReflectionEntry> | undefined;
    let shouldSyncRestored = false;
    if (readOnly) {
      restored = savedRecord ?? (draftHasMeaningful ? parsedDraft : undefined);
    } else if (draftHasMeaningful) {
      restored = parsedDraft;
      shouldSyncRestored = true;
    } else if (savedHasMeaningful) {
      restored = savedRecord;
    } else if (legacyClosureEntry) {
      restored = legacyClosureEntry;
      shouldSyncRestored = true;
    } else {
      restored = savedRecord ?? parsedDraft;
    }

    const initialContent = journalForEntry(restored, settingsMethod);
    const initialRating = restored?.rating ?? 0;

    setContent(initialContent);
    setRating(initialRating);
    initializedKeyRef.current = scopeKey;
    revisionRef.current = 0;
    committedRevisionRef.current = 0;
    dirtyRef.current = !readOnly && shouldSyncRestored;
    clearConfirmedRef.current = false;
    setClearGuardPending(false);
    setUndoHistory((prev) =>
      prev.past.length === 0 && prev.future.length === 0 ? prev : createJournalUndoHistory(),
    );

    const storedSnapshots = uid ? loadJournalSnapshots(uid, dateId) : [];
    const seededSnapshots = hasMeaningfulJournalData(initialContent, initialRating)
      ? appendJournalSnapshot(storedSnapshots, {
          content: initialContent,
          rating: initialRating,
          reason: 'autosave',
        })
      : storedSnapshots;
    if (uid && seededSnapshots !== storedSnapshots) {
      saveJournalSnapshots(uid, dateId, seededSnapshots);
    }
    setSnapshots(seededSnapshots);

    hadNonEmptyBaselineRef.current =
      savedHasMeaningful || draftHasMeaningful || seededSnapshots.length > 0;

    latestAppliedDraftRef.current = activeDraft.draft;
    latestSnapshotRef.current = {
      dateId,
      content: initialContent,
      rating: initialRating,
      existing: existingReflection,
      revision: 0,
      clearConfirmed: false,
    };

    if (legacyClosureEntry && uid) {
      // Preserve only triage in endDayDraft so journal sync lives solely in the unified pipeline.
      const prevClosure = localCache.get<ReviewDraft>(uid, `endDayDraft:${dateId}`);
      if (prevClosure) {
        localCache.set(uid, `endDayDraft:${dateId}`, { triage: prevClosure.triage ?? {} });
      }
      if (!draftHasMeaningful) {
        activeDraft.setDraft(JSON.stringify(journalPatch(initialContent, initialRating)));
      }
    }

    setAutoSaveState(savedHasMeaningful && !shouldSyncRestored ? 'saved' : 'idle');

    if (!readOnly && shouldSyncRestored) {
      clearAutoSaveTimer();
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void persistSnapshotRef.current(latestSnapshotRef.current);
      }, UNIFIED_JOURNAL_AUTO_SAVE_DELAY_MS);
    }
  }, [
    clearAutoSaveTimer,
    dateId,
    draft.isReady,
    existingReflection,
    isOpen,
    journalLoaded,
    queuedReflection,
    readOnly,
    settingsMethod,
    uid,
  ]);

  const persistSnapshot = React.useCallback(
    async (snapshot: PendingSnapshot) => {
      if (readOnly) return;
      const hasMeaningful = hasMeaningfulJournalData(snapshot.content, snapshot.rating);
      const guard = evaluateClearGuard({
        nextContent: snapshot.content,
        nextRating: snapshot.rating,
        hadSavedNonEmptyBaseline: reflectionHasMeaningfulContent(snapshot.existing),
        clearConfirmed: snapshot.clearConfirmed,
      });

      // Do not automatically wipe an existing saved non-empty journal to blank.
      if (guard.shouldHoldAutoSave) {
        if (mountedRef.current) {
          setClearGuardPending(true);
          setAutoSaveState('idle');
        }
        return;
      }

      if (!hasMeaningful && !snapshot.existing) {
        if (revisionRef.current === snapshot.revision) {
          dirtyRef.current = false;
          committedRevisionRef.current = snapshot.revision;
          draft.clearDraft();
          if (mountedRef.current) setAutoSaveState('idle');
        }
        return;
      }

      if (hasMeaningful) {
        recordSnapshot(snapshot.content, snapshot.rating, 'autosave');
      }

      if (mountedRef.current) setAutoSaveState('saving');
      const patch = journalPatch(snapshot.content, snapshot.rating);
      const serialized = JSON.stringify(patch);
      const entry: ReflectionEntry = {
        ...snapshot.existing,
        date: snapshot.dateId,
        ...patch,
        createdAt: snapshot.existing?.createdAt ?? new Date().toISOString(),
      };

      try {
        await onSave(entry);
        if (revisionRef.current === snapshot.revision) {
          dirtyRef.current = false;
          committedRevisionRef.current = snapshot.revision;
          if (hasMeaningful) hadNonEmptyBaselineRef.current = true;
          else if (snapshot.clearConfirmed) hadNonEmptyBaselineRef.current = false;
          clearConfirmedRef.current = false;
          draft.clearDraft(serialized);
          if (mountedRef.current) {
            setClearGuardPending(false);
            setAutoSaveState(hasMeaningful ? 'saved' : 'idle');
          }
        }
      } catch {
        draft.setDraft(serialized);
        draft.flushDraft();
        if (mountedRef.current) setAutoSaveState('error');
      }
    },
    [draft, onSave, readOnly, recordSnapshot],
  );

  const persistSnapshotRef = React.useRef(persistSnapshot);
  persistSnapshotRef.current = persistSnapshot;

  // Live two-way sync if the other modal (or another tab) updates the shared draft or reflection while open.
  React.useEffect(() => {
    if (!isOpen || !initializedKeyRef.current || dirtyRef.current) return;
    if (draft.draft && draft.draft !== latestAppliedDraftRef.current) {
      latestAppliedDraftRef.current = draft.draft;
      const incoming = readJournalDraft(draft.draft);
      if (incoming) {
        const nextContent = journalForEntry(incoming, settingsMethod);
        const nextRating = incoming.rating ?? 0;
        setContent(nextContent);
        setRating(nextRating);
        latestSnapshotRef.current = {
          ...latestSnapshotRef.current,
          content: nextContent,
          rating: nextRating,
        };
      }
      return;
    }
    if (!draft.hasDraft && existingReflection) {
      const nextContent = journalForEntry(existingReflection, settingsMethod);
      const nextRating = existingReflection.rating ?? 0;
      const currentRev: JournalRevisionState = { content, rating };
      const incomingRev: JournalRevisionState = { content: nextContent, rating: nextRating };
      if (
        !areJournalMethodsEqual(currentRev.content.method, incomingRev.content.method) ||
        currentRev.rating !== incomingRev.rating ||
        currentRev.content.answers.some((val, idx) => val !== incomingRev.content.answers[idx])
      ) {
        setContent(nextContent);
        setRating(nextRating);
        latestSnapshotRef.current = {
          ...latestSnapshotRef.current,
          content: nextContent,
          rating: nextRating,
          existing: existingReflection,
        };
      }
    }
  }, [isOpen, draft.draft, draft.hasDraft, existingReflection, settingsMethod, content, rating]);

  const scheduleAutoSave = React.useCallback(
    (
      nextContent: JournalContent,
      nextRating: number,
      options?: { skipUndo?: boolean; clearConfirmed?: boolean },
    ) => {
      if (readOnly) return;

      const prevRevision: JournalRevisionState = {
        content: latestSnapshotRef.current.content,
        rating: latestSnapshotRef.current.rating,
      };
      const nextRevisionState: JournalRevisionState = {
        content: nextContent,
        rating: nextRating,
      };

      const prevMeaningful = hasMeaningfulJournalData(prevRevision.content, prevRevision.rating);
      const nextMeaningful = hasMeaningfulJournalData(nextContent, nextRating);

      // Preserve a dedicated snapshot right before text gets wiped completely!
      if (prevMeaningful && !nextMeaningful) {
        recordSnapshot(prevRevision.content, prevRevision.rating, 'before-clear');
      }

      if (!options?.skipUndo) {
        setUndoHistory((prev) => pushJournalUndoState(prev, prevRevision, nextRevisionState));
      }

      const confirmed = options?.clearConfirmed ?? false;
      clearConfirmedRef.current = confirmed;
      const guard = evaluateClearGuard({
        nextContent,
        nextRating,
        hadSavedNonEmptyBaseline:
          hadNonEmptyBaselineRef.current || reflectionHasMeaningfulContent(existingReflection),
        clearConfirmed: confirmed,
      });

      setClearGuardPending(guard.shouldHoldAutoSave);

      const nextRevision = revisionRef.current + 1;
      revisionRef.current = nextRevision;
      dirtyRef.current = true;
      latestSnapshotRef.current = {
        dateId,
        content: nextContent,
        rating: nextRating,
        existing: existingReflection,
        revision: nextRevision,
        clearConfirmed: confirmed,
      };

      const serialized = JSON.stringify(journalPatch(nextContent, nextRating));
      latestAppliedDraftRef.current = nextMeaningful ? serialized : '';
      if (nextMeaningful) {
        draft.setDraft(serialized);
      } else if (!guard.shouldHoldAutoSave) {
        draft.clearDraft();
      } else {
        // Holding overwrite: do not delete or push blank draft over the saved record.
        draft.clearDraft();
      }

      clearAutoSaveTimer();
      if (guard.shouldHoldAutoSave) {
        if (mountedRef.current) setAutoSaveState('idle');
        return;
      }

      if (mountedRef.current) setAutoSaveState('pending');
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void persistSnapshotRef.current(latestSnapshotRef.current);
      }, UNIFIED_JOURNAL_AUTO_SAVE_DELAY_MS);
    },
    [clearAutoSaveTimer, dateId, draft, existingReflection, readOnly, recordSnapshot],
  );

  const flushAutoSave = React.useCallback(() => {
    clearAutoSaveTimer();
    if (readOnly || !dirtyRef.current) return;
    if (latestSnapshotRef.current.revision <= committedRevisionRef.current && !draft.hasDraft) return;
    void persistSnapshotRef.current(latestSnapshotRef.current);
  }, [clearAutoSaveTimer, draft.hasDraft, readOnly]);

  // Flush pending writes when switching tabs or leaving the window.
  React.useEffect(() => {
    if (!isOpen || readOnly) return;
    const handlePageLeave = () => {
      draft.flushDraft();
      flushAutoSave();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') handlePageLeave();
    };
    window.addEventListener('pagehide', handlePageLeave);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', handlePageLeave);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearAutoSaveTimer();
    };
  }, [clearAutoSaveTimer, draft, flushAutoSave, isOpen, readOnly]);

  const applyRevision = React.useCallback(
    (target: JournalRevisionState) => {
      setContent(target.content);
      setRating(target.rating);
      scheduleAutoSave(target.content, target.rating, { skipUndo: true });
    },
    [scheduleAutoSave],
  );

  const undo = React.useCallback((): boolean => {
    if (readOnly) return false;
    const current: JournalRevisionState = {
      content: latestSnapshotRef.current.content,
      rating: latestSnapshotRef.current.rating,
    };
    const stepped = stepJournalUndo(undoHistory, current);
    if (!stepped) return false;
    setUndoHistory(stepped.history);
    applyRevision(stepped.state);
    return true;
  }, [applyRevision, readOnly, undoHistory]);

  const redo = React.useCallback((): boolean => {
    if (readOnly) return false;
    const current: JournalRevisionState = {
      content: latestSnapshotRef.current.content,
      rating: latestSnapshotRef.current.rating,
    };
    const stepped = stepJournalRedo(undoHistory, current);
    if (!stepped) return false;
    setUndoHistory(stepped.history);
    applyRevision(stepped.state);
    return true;
  }, [applyRevision, readOnly, undoHistory]);

  const restoreSnapshot = React.useCallback(
    (snapshot: JournalSnapshot) => {
      if (readOnly) return;
      const current: JournalRevisionState = {
        content: latestSnapshotRef.current.content,
        rating: latestSnapshotRef.current.rating,
      };
      if (hasMeaningfulJournalData(current.content, current.rating)) {
        recordSnapshot(current.content, current.rating, 'manual-restore');
      }
      const target: JournalRevisionState = {
        content: {
          method: snapshot.method,
          answers: [...snapshot.answers],
        },
        rating: snapshot.rating,
      };
      setUndoHistory((prev) => pushJournalUndoState(prev, current, target));
      applyRevision(target);
    },
    [applyRevision, readOnly, recordSnapshot],
  );

  const restoreLatestSnapshot = React.useCallback((): boolean => {
    if (readOnly) return false;
    if (undo()) return true;
    const latest = snapshots[0];
    if (latest) {
      restoreSnapshot(latest);
      return true;
    }
    if (existingReflection && reflectionHasMeaningfulContent(existingReflection)) {
      const recoveredContent = journalForEntry(existingReflection, settingsMethod);
      const recoveredRating = existingReflection.rating ?? 0;
      applyRevision({ content: recoveredContent, rating: recoveredRating });
      return true;
    }
    return false;
  }, [applyRevision, existingReflection, readOnly, restoreSnapshot, settingsMethod, snapshots, undo]);

  const confirmClearEntry = React.useCallback(() => {
    if (readOnly) return;
    if (snapshots.length === 0 && existingReflection && reflectionHasMeaningfulContent(existingReflection)) {
      recordSnapshot(
        journalForEntry(existingReflection, settingsMethod),
        existingReflection.rating ?? 0,
        'before-clear',
      );
    }
    scheduleAutoSave(latestSnapshotRef.current.content, latestSnapshotRef.current.rating, {
      skipUndo: true,
      clearConfirmed: true,
    });
    window.setTimeout(() => {
      flushAutoSave();
    }, 0);
  }, [existingReflection, flushAutoSave, readOnly, recordSnapshot, scheduleAutoSave, settingsMethod, snapshots.length]);

  const handleContentChange = React.useCallback(
    (next: JournalContent) => {
      setContent(next);
      scheduleAutoSave(next, latestSnapshotRef.current.rating);
    },
    [scheduleAutoSave],
  );

  const handleRatingChange = React.useCallback(
    (nextRating: number) => {
      setRating(nextRating);
      scheduleAutoSave(latestSnapshotRef.current.content, nextRating);
    },
    [scheduleAutoSave],
  );

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if (readOnly) return;
      const mod = event.metaKey || event.ctrlKey;
      if (!mod || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        if (undoHistory.past.length > 0) {
          event.preventDefault();
          undo();
        }
      } else if ((key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey)) {
        if (undoHistory.future.length > 0) {
          event.preventDefault();
          redo();
        }
      }
    },
    [readOnly, redo, undo, undoHistory.future.length, undoHistory.past.length],
  );

  const applyMethodWithSafety = React.useCallback(
    async (
      payload: JournalMethodApplyPayload,
      options?: {
        confirmed?: boolean;
        onPendingLoss?: (summary: Omit<JournalLossSummary, 'onDismiss' | 'onConfirm'>) => void;
      },
    ): Promise<'no-change' | 'confirm-required' | 'applied'> => {
      if (
        areJournalMethodsEqual(payload.method, content.method) &&
        areJournalMethodsEqual(payload.method, settingsMethod)
      ) {
        return 'no-change';
      }

      const activeAnalysis = analyzeJournalMigration(content, rating, payload.method, payload.originIndices);
      if (!options?.confirmed && activeAnalysis.hasContentLoss) {
        options?.onPendingLoss?.({
          droppedPrompts: activeAnalysis.droppedPrompts,
          ratingMigration: activeAnalysis.ratingMigration,
          keptCount: activeAnalysis.keptCount,
          targetName: payload.method.name,
        });
        return 'confirm-required';
      }

      clearAutoSaveTimer();
      // Always save a snapshot before switching methods so dropped prompt answers remain restorable.
      if (hasMeaningfulJournalData(content, rating)) {
        recordSnapshot(content, rating, 'before-method-change');
      }

      const migratedPatch = journalPatch(activeAnalysis.nextContent, activeAnalysis.nextRating);
      const migratedHasWriting = hasMeaningfulJournalData(activeAnalysis.nextContent, activeAnalysis.nextRating);

      if (existingReflection || migratedHasWriting) {
        const { favoriteGood: _fg, favoriteWrong: _fw, favoriteImprove: _fi, ...base } = existingReflection ?? {
          date: dateId,
          wrong: '',
          good: '',
          improve: '',
          createdAt: new Date().toISOString(),
        };
        await onSave({ ...base, ...migratedPatch });
      }
      await onUpdateSettingMethod(payload.method);

      const previousRev: JournalRevisionState = { content, rating };
      const nextRev: JournalRevisionState = {
        content: activeAnalysis.nextContent,
        rating: activeAnalysis.nextRating,
      };
      setUndoHistory((prev) => pushJournalUndoState(prev, previousRev, nextRev));

      draft.clearDraft();
      dirtyRef.current = false;
      committedRevisionRef.current = revisionRef.current;
      clearConfirmedRef.current = false;
      setClearGuardPending(false);
      hadNonEmptyBaselineRef.current = migratedHasWriting || snapshots.length > 0;
      latestAppliedDraftRef.current = '';
      latestSnapshotRef.current = {
        dateId,
        content: activeAnalysis.nextContent,
        rating: activeAnalysis.nextRating,
        existing: existingReflection,
        revision: revisionRef.current,
        clearConfirmed: false,
      };
      setContent(activeAnalysis.nextContent);
      setRating(activeAnalysis.nextRating);
      setAutoSaveState(existingReflection || migratedHasWriting ? 'saved' : 'idle');

      return 'applied';
    },
    [
      clearAutoSaveTimer,
      content,
      dateId,
      draft,
      existingReflection,
      onSave,
      onUpdateSettingMethod,
      rating,
      recordSnapshot,
      settingsMethod,
      snapshots.length,
    ],
  );

  return {
    content,
    rating,
    autoSaveState,
    canUndo: undoHistory.past.length > 0,
    canRedo: undoHistory.future.length > 0,
    snapshots,
    clearGuardPending,
    scheduleAutoSave,
    flushAutoSave,
    handleContentChange,
    handleRatingChange,
    handleKeyDown,
    undo,
    redo,
    restoreSnapshot,
    restoreLatestSnapshot,
    confirmClearEntry,
    applyMethodWithSafety,
    recordSnapshot,
  };
}
