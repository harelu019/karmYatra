import { useDayCycle } from '@/hooks/useDayCycle';
import * as React from "react";
import { createPortal } from "react-dom";
import { CssPresence } from "@/components/ui/css-motion";
import { ArrowLeft, BookOpen, Check, CloudOff, LoaderCircle, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { toast } from "@/lib/toast";
import type { ReflectionEntry } from "@/hooks/useReflections";
import type { UseDraftJournalReturn } from "@/hooks/useDraftJournal";

import { useSettings } from '@/context/SettingsContext';
import { useAuth } from '@/context/AuthContext';
import { JournalPrompts, JournalRatingRow } from '@/components/JournalPrompts';
import { JournalMethodEditor, type JournalLossSummary } from './JournalMethodEditor';
import { JournalRecoveryToolbar } from '@/components/journal/JournalRecoveryToolbar';
import {
  UNIFIED_JOURNAL_AUTO_SAVE_DELAY_MS,
  useUnifiedJournal,
} from '@/hooks/useUnifiedJournal';
import type { JournalMethodApplyPayload } from '@/utils/journalMethods';

const AUTO_SAVE_DELAY_MS = UNIFIED_JOURNAL_AUTO_SAVE_DELAY_MS;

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
  const [viewMode, setViewMode] = React.useState<'write' | 'method'>('write');
  const [pendingMigration, setPendingMigration] = React.useState<{
    payload: JournalMethodApplyPayload;
    summary: Omit<JournalLossSummary, 'onDismiss' | 'onConfirm'>;
  } | null>(null);
  const [isApplyingMethod, setIsApplyingMethod] = React.useState(false);
  const [reopening, setReopening] = React.useState(false);

  const mountedRef = React.useRef(true);
  const scrollBodyRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const queuedReview = pendingReviews.find((review) => review.uid === user?.uid && review.dateId === dateId);
  const queuedReflection = queuedReview?.writes.find((write) => write.collection === 'reflections')?.patch as
    | Partial<ReflectionEntry>
    | undefined;

  const {
    content,
    rating,
    autoSaveState,
    canUndo,
    canRedo,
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
  } = useUnifiedJournal({
    isOpen,
    uid: user?.uid ?? '',
    dateId,
    existingReflection,
    journalLoaded,
    draft,
    settingsMethod: settings.journalMethod,
    onUpdateSettingMethod: async (method) => {
      await updateSetting('journalMethod', method);
    },
    onSave,
    readOnly,
    queuedReflection,
  });

  React.useEffect(() => {
    if (!isOpen) {
      setViewMode('write');
      setPendingMigration(null);
    }
  }, [isOpen]);

  // Reset scroll position when toggling between writing and method customization so the new panel starts at its header.
  React.useEffect(() => {
    if (isOpen && scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [isOpen, viewMode]);

  // Ensure visibilitychange / pagehide flushes immediately even during rapid modal switches.
  React.useEffect(() => {
    if (!isOpen || readOnly) return;
    const handleLeave = () => {
      draft.flushDraft();
      flushAutoSave();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') handleLeave();
    };
    window.addEventListener('pagehide', handleLeave);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', handleLeave);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [draft, flushAutoSave, isOpen, readOnly]);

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

  const applyMethod = async (payload: JournalMethodApplyPayload, confirmed = false) => {
    if (pendingReviews.some((review) => review.dateId === dateId && review.uid === user?.uid)) {
      toast.error('Wait for today’s pending day review to finish saving before changing its journal method.');
      return;
    }

    setIsApplyingMethod(true);
    try {
      const outcome = await applyMethodWithSafety(payload, {
        confirmed,
        onPendingLoss: (summary) => {
          setPendingMigration({ payload, summary });
        },
      });
      if (outcome === 'no-change') {
        setPendingMigration(null);
        setViewMode('write');
        return;
      }
      if (outcome === 'confirm-required') return;

      setPendingMigration(null);
      setViewMode('write');
      const hasWriting = content.answers.some((a) => a.trim()) || rating > 0;
      toast.success(
        hasWriting
          ? 'Journal method updated · your writing was kept'
          : `Switched to ${payload.method.name}`,
      );
    } catch {
      toast.error('Could not change your journal method. Try again.');
    } finally {
      if (mountedRef.current) setIsApplyingMethod(false);
    }
  };

  const renderStatus = () => {
    if (!journalLoaded || !draft.isReady) {
      return { icon: 'spin' as const, label: 'Loading journal…' };
    }
    if (clearGuardPending) {
      return { icon: 'offline' as const, label: 'Saved writing protected · undo or confirm clear' };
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
    return { icon: 'idle' as const, label: `Saves automatically as you write (${Math.round(AUTO_SAVE_DELAY_MS / 100) / 10}s)` };
  };

  const statusInfo = renderStatus();
  const promptCountLabel =
    content.method.prompts.length === 1 ? '1 prompt' : `${content.method.prompts.length} prompts`;

  const modalNode = (
    <CssPresence open={isOpen}>
      {(presenceState) => (
        <div
          data-state={presenceState}
          className="ui-presence-fade fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-black/60 p-3 surface-tint sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isApplyingMethod) closeJournal();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="today-journal-title"
            data-state={presenceState}
            onKeyDown={handleKeyDown}
            className="ui-presence-surface app-popup-surface today-journal-panel neu-panel w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden rounded-3xl border border-primary/25 bg-background/95 shadow-[0_30px_100px_-25px_rgba(0,0,0,.85)] surface-tint"
            onMouseDown={(event) => event.stopPropagation()}
          >
            {/* Header */}
            <div className="shrink-0 flex items-start justify-between gap-4 border-b border-border/60 px-5 py-4 sm:px-7 sm:py-5">
              <div className="flex items-start gap-3">
                {viewMode === 'method' ? (
                  <button
                    type="button"
                    disabled={isApplyingMethod}
                    aria-label="Back to journal"
                    onClick={() => {
                      setPendingMigration(null);
                      setViewMode('write');
                      flushAutoSave();
                    }}
                    className="neu-control mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-border/70 bg-muted/40 text-foreground transition-colors hover:bg-muted disabled:opacity-50"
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
                          : 'Shared directly with Day Closure — every edit saves automatically.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeJournal}
                disabled={isApplyingMethod}
                aria-label="Close journal"
                className="neu-control flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50 sm:h-9 sm:w-9"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable body — keeps header and footer reachable on small screens and long entries */}
            <div
              ref={scrollBodyRef}
              className="today-journal-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {!readOnly && viewMode === 'method' ? (
                <div key="method-view" className="ui-enter-surface p-4 sm:p-7">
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
                <div key="write-view" className="ui-enter-surface space-y-5 p-4 sm:p-7">
                  <div className="neu-panel flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-muted/25 px-4 py-2.5">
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
                          flushAutoSave();
                          setPendingMigration(null);
                          setViewMode('method');
                        }}
                        className="neu-control inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border/70 bg-background/80 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:text-primary disabled:opacity-50"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Change method</span>
                      </button>
                    )}
                  </div>

                  {!readOnly && (
                    <JournalRecoveryToolbar
                      canUndo={canUndo}
                      canRedo={canRedo}
                      snapshots={snapshots}
                      clearGuardPending={clearGuardPending}
                      disabled={!journalLoaded || !draft.isReady || isApplyingMethod}
                      onUndo={() => {
                        if (undo()) toast.info('Reverted last journal change.');
                      }}
                      onRedo={() => {
                        if (redo()) toast.info('Restored undone change.');
                      }}
                      onRestoreSnapshot={(snapshot) => {
                        restoreSnapshot(snapshot);
                        toast.success('Snapshot restored to journal.');
                      }}
                      onRestoreLatest={() => {
                        if (restoreLatestSnapshot()) toast.success('Previous journal writing restored.');
                      }}
                      onConfirmClear={() => {
                        confirmClearEntry();
                        toast.info('Journal cleared. Earlier text stays available in History.');
                      }}
                    />
                  )}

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
                        onChange={handleContentChange}
                      />
                      {content.method.stars !== 0 && (
                        <JournalRatingRow
                          value={rating}
                          max={content.method.stars}
                          onChange={handleRatingChange}
                        />
                      )}
                    </fieldset>
                  )}
                </div>
              )}
            </div>

            {/* Pinned footer for write/read-only views (method editor provides its own Cancel/Apply footer) */}
            {(readOnly || viewMode !== 'method') && (
              <div className="shrink-0 flex flex-col-reverse gap-3 border-t border-border/60 bg-background/85 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-7 sm:py-4">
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
                      className="neu-control inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background/70 px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{reopening ? 'Reopening…' : 'Reopen Day'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={closeJournal}
                    disabled={isApplyingMethod || reopening}
                    className="neu-control min-h-10 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-50"
                  >
                    {readOnly ? 'Close' : 'Done'}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </CssPresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : null;
}
