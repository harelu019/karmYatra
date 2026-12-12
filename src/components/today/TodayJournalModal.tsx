import { useDayCycle } from '@/hooks/useDayCycle';
import * as React from "react";
import { CssPresence } from "@/components/ui/css-motion";
import { ArrowLeft, BookOpen, Check, CloudOff, LoaderCircle, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { toast } from "@/lib/toast";
import type { ReflectionEntry } from "@/hooks/useReflections";
import type { UseDraftJournalReturn } from "@/hooks/useDraftJournal";

import { useSettings } from '@/context/SettingsContext';
import { useAuth } from '@/context/AuthContext';
import { localCache } from '@/lib/localCache';
import type { ReviewDraft } from '@/lib/dayClosureDraft';
import { JournalPrompts, JournalRatingRow } from '@/components/JournalPrompts';
import { JournalMethodEditor, type JournalLossSummary } from './JournalMethodEditor';
import {
  analyzeJournalMigration,
  areJournalMethodsEqual,
  journalForEntry,
  journalPatch,
  readJournalDraft,
  type JournalContent,
  type JournalMethodApplyPayload,
} from '@/utils/journalMethods';

const AUTO_SAVE_DELAY_MS = 650;

type AutoSaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

interface TodayJournalModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateId: string;
  existingReflection?: ReflectionEntry;
  journalLoaded: boolean;
  draft: UseDraftJournalReturn;
  onSave: (entry: ReflectionEntry) => Promise<void>;
  readOnly?: boolean;
  preStart?: boolean;
  onReopenDay?: () => Promise<void> | void;
}

interface PendingSnapshot {
  dateId: string;
  content: JournalContent;
  rating: number;
  existing?: ReflectionEntry;
  revision: number;
}

export function TodayJournalModal({
  isOpen,
  onClose,
  dateId,
  existingReflection,
  journalLoaded,
  draft,
  onSave,
  readOnly = false,
  preStart = false,
  onReopenDay,
}: TodayJournalModalProps) {
  const { settings, updateSetting } = useSettings();
  const { user } = useAuth();
  const { pendingReviews } = useDayCycle();
  const [content, setContent] = React.useState(() => journalForEntry(existingReflection, settings.journalMethod));
  const [viewMode, setViewMode] = React.useState<'write' | 'method'>('write');
  const [pendingMigration, setPendingMigration] = React.useState<{
    payload: JournalMethodApplyPayload;
    summary: Omit<JournalLossSummary, 'onDismiss' | 'onConfirm'>;
  } | null>(null);
  const [rating, setRating] = React.useState(0);
  const [isApplyingMethod, setIsApplyingMethod] = React.useState(false);
  const [reopening, setReopening] = React.useState(false);
  const [autoSaveState, setAutoSaveState] = React.useState<AutoSaveState>('idle');

  const initializedForDate = React.useRef<string | null>(null);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const revisionRef = React.useRef(0);
  const committedRevisionRef = React.useRef(0);
  const dirtyRef = React.useRef(false);
  const latestSnapshotRef = React.useRef<PendingSnapshot>({
    dateId,
    content,
    rating,
    existing: existingReflection,
    revision: 0,
  });
  const debounceTimerRef = React.useRef<number | null>(null);
  const savedBadgeTimerRef = React.useRef<number | null>(null);

  const clearAutoSaveTimer = React.useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const persistSnapshot = React.useCallback(async (snapshot: PendingSnapshot) => {
    if (readOnly) return;
    const hasMeaningful = snapshot.content.answers.some((value) => value.trim()) || snapshot.rating > 0;
    if (!hasMeaningful && !snapshot.existing) {
      if (revisionRef.current === snapshot.revision) {
        dirtyRef.current = false;
        committedRevisionRef.current = snapshot.revision;
        draft.clearDraft();
        if (mountedRef.current) setAutoSaveState('idle');
      }
      return;
    }

    if (mountedRef.current) setAutoSaveState('saving');
    const serialized = JSON.stringify(journalPatch(snapshot.content, snapshot.rating));
    const entry: ReflectionEntry = {
      ...snapshot.existing,
      date: snapshot.dateId,
      ...journalPatch(snapshot.content, snapshot.rating),
      createdAt: snapshot.existing?.createdAt ?? new Date().toISOString(),
    };

    try {
      await onSave(entry);
      if (revisionRef.current === snapshot.revision) {
        dirtyRef.current = false;
        committedRevisionRef.current = snapshot.revision;
        draft.clearDraft();
        if (mountedRef.current) setAutoSaveState('saved');
      }
    } catch {
      // Preserve local device draft as a safe fallback until connectivity recovers.
      draft.setDraft(serialized);
      draft.flushDraft();
      if (mountedRef.current) setAutoSaveState('error');
    }
  }, [draft, onSave]);

  React.useEffect(() => {
    latestSnapshotRef.current = {
      ...latestSnapshotRef.current,
      dateId,
      existing: existingReflection,
    };
  }, [dateId, existingReflection]);

  React.useEffect(() => {
    if (!isOpen) {
      initializedForDate.current = null;
      setViewMode('write');
      setPendingMigration(null);
      setAutoSaveState('idle');
      return;
    }
    if (!journalLoaded || !draft.isReady || initializedForDate.current === dateId) return;

    const restored = readOnly
      ? (existingReflection ?? (draft.hasDraft ? readJournalDraft(draft.draft) : undefined))
      : (draft.hasDraft ? readJournalDraft(draft.draft) : existingReflection);
    const initialContent = journalForEntry(restored, settings.journalMethod);
    const initialRating = restored?.rating ?? 0;
    setContent(initialContent);
    setRating(initialRating);
    initializedForDate.current = dateId;
    revisionRef.current = 0;
    committedRevisionRef.current = 0;
    dirtyRef.current = !readOnly && Boolean(draft.hasDraft);
    const initialSnapshot: PendingSnapshot = {
      dateId,
      content: initialContent,
      rating: initialRating,
      existing: existingReflection,
      revision: 0,
    };
    latestSnapshotRef.current = initialSnapshot;
    setAutoSaveState(existingReflection && !draft.hasDraft ? 'saved' : 'idle');

    // Sync any recovered local draft cleanly into the store right after restore when editable.
    if (!readOnly && draft.hasDraft) {
      clearAutoSaveTimer();
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void persistSnapshot(latestSnapshotRef.current);
      }, AUTO_SAVE_DELAY_MS);
    }
  }, [clearAutoSaveTimer, dateId, draft.draft, draft.hasDraft, draft.isReady, existingReflection, isOpen, persistSnapshot, readOnly, settings.journalMethod, journalLoaded]);

  const flushAutoSave = React.useCallback(() => {
    clearAutoSaveTimer();
    if (readOnly || !dirtyRef.current) return;
    if (latestSnapshotRef.current.revision <= committedRevisionRef.current && !draft.hasDraft) return;
    void persistSnapshot(latestSnapshotRef.current);
  }, [clearAutoSaveTimer, draft.hasDraft, persistSnapshot, readOnly]);

  const scheduleAutoSave = React.useCallback((nextContent: JournalContent, nextRating: number) => {
    if (readOnly) return;
    const nextRevision = revisionRef.current + 1;
    revisionRef.current = nextRevision;
    dirtyRef.current = true;
    latestSnapshotRef.current = {
      dateId,
      content: nextContent,
      rating: nextRating,
      existing: existingReflection,
      revision: nextRevision,
    };

    const hasMeaningful = nextContent.answers.some((value) => value.trim()) || nextRating > 0;
    if (hasMeaningful || existingReflection) {
      draft.setDraft(JSON.stringify(journalPatch(nextContent, nextRating)));
    } else {
      draft.clearDraft();
    }

    if (mountedRef.current) setAutoSaveState('pending');
    clearAutoSaveTimer();
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void persistSnapshot(latestSnapshotRef.current);
    }, AUTO_SAVE_DELAY_MS);
  }, [clearAutoSaveTimer, dateId, draft, existingReflection, persistSnapshot, readOnly]);

  // Flush any pending auto-save on tab hide or browser unload while modal is open.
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
      if (savedBadgeTimerRef.current !== null) {
        window.clearTimeout(savedBadgeTimerRef.current);
        savedBadgeTimerRef.current = null;
      }
    };
  }, [clearAutoSaveTimer, draft, flushAutoSave, isOpen, readOnly]);

  const closeJournal = React.useCallback(() => {
    if (!readOnly) {
      draft.flushDraft();
      flushAutoSave();
    }
    onClose();
  }, [draft, flushAutoSave, onClose, readOnly]);

  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isApplyingMethod) return;
      if (pendingMigration) {
        setPendingMigration(null);
        return;
      }
      if (viewMode === 'method') {
        setViewMode('write');
        return;
      }
      closeJournal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isApplyingMethod, closeJournal, viewMode, pendingMigration]);

  const closureKey = `endDayDraft:${dateId}` as const;

  const applyMethod = async (payload: JournalMethodApplyPayload, confirmed = false) => {
    if (pendingReviews.some(review => review.dateId === dateId && review.uid === user?.uid)) {
      toast.error('Wait for today’s pending day review to finish saving before changing its journal method.');
      return;
    }
    if (
      areJournalMethodsEqual(payload.method, content.method) &&
      areJournalMethodsEqual(payload.method, settings.journalMethod)
    ) {
      setPendingMigration(null);
      setViewMode('write');
      return;
    }

    const activeAnalysis = analyzeJournalMigration(content, rating, payload.method, payload.originIndices);
    const oldReview = user?.uid ? localCache.get<ReviewDraft>(user.uid, closureKey) : null;
    const oldReviewHasContent = Boolean(
      oldReview &&
      (journalForEntry(oldReview, content.method).answers.some(text => text.trim()) || (oldReview.rating ?? 0) > 0),
    );
    const reviewAnalysis = oldReview && oldReviewHasContent
      ? analyzeJournalMigration(
          journalForEntry(oldReview, content.method),
          oldReview.rating ?? 0,
          payload.method,
          payload.originIndices,
        )
      : null;

    const mergedDropped = [...activeAnalysis.droppedPrompts];
    if (reviewAnalysis) {
      for (const item of reviewAnalysis.droppedPrompts) {
        const duplicate = mergedDropped.some(
          existing => existing.index === item.index && existing.answer === item.answer,
        );
        if (!duplicate) mergedDropped.push(item);
      }
    }

    const effectiveRatingMigration =
      activeAnalysis.ratingMigration.kind === 'cleared' || activeAnalysis.ratingMigration.kind === 'clamped'
        ? activeAnalysis.ratingMigration
        : reviewAnalysis?.ratingMigration ?? activeAnalysis.ratingMigration;

    const hasContentLoss = activeAnalysis.hasContentLoss || Boolean(reviewAnalysis?.hasContentLoss);

    if (!confirmed && hasContentLoss) {
      setPendingMigration({
        payload,
        summary: {
          droppedPrompts: mergedDropped,
          ratingMigration: effectiveRatingMigration,
          keptCount: activeAnalysis.keptCount,
          targetName: payload.method.name,
        },
      });
      return;
    }

    clearAutoSaveTimer();
    setIsApplyingMethod(true);
    try {
      const migratedPatch = journalPatch(activeAnalysis.nextContent, activeAnalysis.nextRating);
      const migratedHasWriting =
        activeAnalysis.nextContent.answers.some(answer => Boolean(answer.trim())) ||
        activeAnalysis.nextRating > 0;

      if (existingReflection || migratedHasWriting) {
        const { favoriteGood, favoriteWrong, favoriteImprove, ...base } = existingReflection ?? {
          date: dateId,
          wrong: '',
          good: '',
          improve: '',
          createdAt: new Date().toISOString(),
        };
        await onSave({ ...base, ...migratedPatch });
      }
      if (user?.uid && oldReview) {
        const reviewPatch = reviewAnalysis
          ? journalPatch(reviewAnalysis.nextContent, reviewAnalysis.nextRating)
          : migratedPatch;
        const { triage } = oldReview;
        localCache.set(user.uid, closureKey, { ...reviewPatch, triage, dirty: {} });
      }
      await updateSetting('journalMethod', payload.method);

      draft.clearDraft();
      dirtyRef.current = false;
      committedRevisionRef.current = revisionRef.current;
      latestSnapshotRef.current = {
        dateId,
        content: activeAnalysis.nextContent,
        rating: activeAnalysis.nextRating,
        existing: existingReflection,
        revision: revisionRef.current,
      };
      setContent(activeAnalysis.nextContent);
      setRating(activeAnalysis.nextRating);
      setPendingMigration(null);
      setViewMode('write');
      setAutoSaveState(existingReflection || migratedHasWriting ? 'saved' : 'idle');

      toast.success(
        migratedHasWriting
          ? 'Journal method updated · your writing was kept'
          : `Switched to ${payload.method.name}`,
      );
    } catch {
      toast.error('Could not change your journal method. Try again.');
    } finally {
      setIsApplyingMethod(false);
    }
  };

  const renderStatus = () => {
    if (!journalLoaded || !draft.isReady) {
      return { icon: 'spin' as const, label: 'Loading journal…' };
    }
    if (autoSaveState === 'pending' || autoSaveState === 'saving') {
      return { icon: 'spin' as const, label: 'Saving…' };
    }
    if (autoSaveState === 'error') {
      return { icon: 'offline' as const, label: 'Saved on this device · waiting to sync' };
    }
    if (autoSaveState === 'saved' || existingReflection) {
      return { icon: 'saved' as const, label: 'Saved automatically' };
    }
    return { icon: 'idle' as const, label: 'Saves automatically as you write' };
  };

  const statusInfo = renderStatus();
  const promptCountLabel =
    content.method.prompts.length === 1 ? '1 prompt' : `${content.method.prompts.length} prompts`;

  return (
    <CssPresence open={isOpen}>
      {(presenceState) => (
        <div
          data-state={presenceState}
          className="ui-presence-fade fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/60 px-4 pb-8 pt-[min(10vh,5rem)] surface-tint"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isApplyingMethod) closeJournal();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="today-journal-title"
            data-state={presenceState}
            className="ui-presence-surface app-popup-surface w-full max-w-2xl overflow-hidden rounded-3xl border border-primary/25 bg-background/95 shadow-[0_30px_100px_-25px_rgba(0,0,0,.85)] surface-tint"
            onMouseDown={(event) => event.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-border/60 px-5 py-5 sm:px-7">
              <div className="flex items-start gap-3">
                {viewMode === 'method' ? (
                  <button
                    type="button"
                    disabled={isApplyingMethod}
                    aria-label="Back to journal"
                    onClick={() => {
                      setPendingMigration(null);
                      setViewMode('write');
                      if (dirtyRef.current) flushAutoSave();
                    }}
                    className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-border/70 bg-muted/40 text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                ) : (
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                    <BookOpen className="h-5 w-5" />
                  </span>
                )}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">
                    {readOnly
                      ? `Ended day · ${dateId} · Read-only`
                      : viewMode === 'method'
                        ? 'Journal structure'
                        : preStart
                          ? 'Pre-day planning'
                          : 'A moment for today'}
                  </p>
                  <h2 id="today-journal-title" className="mt-1 font-serif text-2xl font-semibold text-foreground">
                    {readOnly ? 'Closed day journal' : viewMode === 'method' ? 'Choose & customize method' : 'Today’s journal'}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {readOnly
                      ? 'This day has been closed. Reopen the day if you want to edit this reflection.'
                      : viewMode === 'method'
                        ? 'Safe changes preserve your writing automatically.'
                        : preStart
                          ? 'Capture intentions or thoughts before starting today.'
                          : 'Capture a few thoughts while they’re still fresh.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeJournal}
                disabled={isApplyingMethod}
                aria-label="Close journal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            {!readOnly && viewMode === 'method' ? (
              <div key="method-view" className="ui-enter-surface p-5 sm:p-7">
                <JournalMethodEditor
                  mode="modal"
                  current={content.method}
                  disabled={isApplyingMethod}
                  pendingLossSummary={
                    pendingMigration
                      ? {
                          ...pendingMigration.summary,
                          onDismiss: () => setPendingMigration(null),
                          onConfirm: () => void applyMethod(pendingMigration.payload, true),
                        }
                      : null
                  }
                  onMethodDraftChange={() => {
                    if (pendingMigration) setPendingMigration(null);
                  }}
                  onCancel={() => {
                    setPendingMigration(null);
                    setViewMode('write');
                  }}
                  onApply={(payload) => void applyMethod(payload)}
                />
              </div>
            ) : (
              <div key="write-view" className="ui-enter-surface space-y-5 p-5 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-muted/25 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{content.method.name}</p>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {promptCountLabel} · {content.method.stars === 0 ? 'No rating' : `${content.method.stars}-star rating`}
                    </p>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      disabled={!journalLoaded || !draft.isReady || isApplyingMethod}
                      onClick={() => {
                        clearAutoSaveTimer();
                        setPendingMigration(null);
                        setViewMode('method');
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border/70 bg-background/80 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:text-primary disabled:opacity-50"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>Change method</span>
                    </button>
                  )}
                </div>

                {readOnly ? (
                  <div className="space-y-4">
                    {!existingReflection && content.answers.every((answer) => !answer.trim()) && rating === 0 ? (
                      <p className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-sm text-muted-foreground">
                        No journal entry was recorded on {dateId}.
                      </p>
                    ) : (
                      <>
                        <JournalPrompts content={content} />
                        {content.method.stars !== 0 && rating > 0 && (
                          <JournalRatingRow value={rating} max={content.method.stars} />
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <fieldset className="space-y-4" disabled={!journalLoaded || !draft.isReady || isApplyingMethod}>
                    <JournalPrompts
                      content={content}
                      onChange={next => {
                        setContent(next);
                        scheduleAutoSave(next, rating);
                      }}
                    />
                    {content.method.stars !== 0 && (
                      <JournalRatingRow
                        value={rating}
                        max={content.method.stars}
                        onChange={value => {
                          setRating(value);
                          scheduleAutoSave(content, value);
                        }}
                      />
                    )}
                  </fieldset>
                )}

                <div className="flex flex-col-reverse gap-3 border-t border-border/50 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
                    {readOnly ? (
                      <span>Read-only · Closed day</span>
                    ) : (
                      <>
                        {statusInfo.icon === 'spin' && <LoaderCircle className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />}
                        {statusInfo.icon === 'saved' && <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />}
                        {statusInfo.icon === 'offline' && <CloudOff className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />}
                        <span>{statusInfo.label}</span>
                      </>
                    )}
                  </p>
                  <div className="flex flex-wrap justify-end gap-2">
                    {readOnly && onReopenDay && (
                      <button
                        type="button"
                        disabled={reopening}
                        onClick={async () => {
                          setReopening(true);
                          try {
                            await onReopenDay();
                            onClose();
                          } finally {
                            if (mountedRef.current) setReopening(false);
                          }
                        }}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background/70 px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{reopening ? 'Reopening…' : 'Reopen Day'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={closeJournal}
                      disabled={isApplyingMethod || reopening}
                      className="min-h-10 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-50"
                    >
                      {readOnly ? 'Close' : 'Done'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </CssPresence>
  );
}
