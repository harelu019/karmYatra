import { useDayCycle } from '@/hooks/useDayCycle';
import * as React from "react";
import { ResponsivePopup } from "@/components/ui/ResponsivePopup";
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

  return (
    <ResponsivePopup.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isApplyingMethod) closeJournal();
      }}
    >
      <ResponsivePopup.Portal>
        <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-[100] bg-[var(--app-scrim-bg)] surface-tint" />
        <ResponsivePopup.Content
          popupLayout="stage"
          aria-labelledby="today-journal-title"
          aria-describedby={undefined}
          onKeyDown={handleKeyDown}
          onEscapeKeyDown={(event) => {
            if (isApplyingMethod) {
              event.preventDefault();
              return;
            }
            if (pendingMigration) {
              event.preventDefault();
              setPendingMigration(null);
              return;
            }
            if (viewMode === 'method') {
              event.preventDefault();
              setViewMode('write');
            }
          }}
          onInteractOutside={(event) => {
            if (isApplyingMethod) event.preventDefault();
          }}
          className="z-[100] items-end p-0 sm:items-center sm:p-5"
        >
          <section className="ui-presence-surface app-popup-surface today-journal-panel neu-panel flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-primary/25 bg-background/95 pb-[env(safe-area-inset-bottom)] shadow-[0_30px_100px_-25px_rgba(0,0,0,.85)] surface-tint sm:max-h-[90dvh] sm:rounded-3xl sm:pb-0">
            {/* Header */}
            <ResponsivePopup.Header className="flex items-start justify-between gap-2.5 border-b border-border/60 px-3.5 py-2.5 sm:gap-4 sm:px-7 sm:py-5">
              <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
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
                    className="neu-control mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/40 text-foreground transition-colors hover:bg-muted disabled:opacity-50 sm:h-10 sm:w-10 sm:rounded-2xl"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </button>
                ) : (
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary sm:h-10 sm:w-10 sm:rounded-2xl">
                    <BookOpen className="h-4 w-4 sm:h-5 sm:w-5" />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold uppercase tracking-[.16em] text-primary sm:text-[10px] sm:tracking-[.18em]">
                    {readOnly
                      ? `Ended day · ${dateId} · Read-only`
                      : viewMode === 'method'
                        ? 'Journal structure'
                        : preStart
                          ? 'Pre-day planning'
                          : 'A moment for today'}
                  </p>
                  <ResponsivePopup.Title id="today-journal-title" className="mt-0.5 font-serif text-lg font-semibold leading-tight text-foreground sm:mt-1 sm:text-2xl">
                    {readOnly ? 'Closed day journal' : viewMode === 'method' ? 'Choose & customize method' : 'Today’s journal'}
                  </ResponsivePopup.Title>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground sm:mt-1 sm:text-sm">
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
                className="neu-control flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50 sm:h-9 sm:w-9 sm:rounded-xl"
              >
                <X className="h-4 w-4" />
              </button>
            </ResponsivePopup.Header>

            {/* Scrollable body — keeps header and footer reachable on small screens and long entries */}
            <ResponsivePopup.Body
              ref={scrollBodyRef}
              className="today-journal-scroll"
            >
              {!readOnly && viewMode === 'method' ? (
                <div key="method-view" className="ui-enter-surface p-3 sm:p-7">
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
                <div key="write-view" className="ui-enter-surface space-y-3 p-3 sm:space-y-5 sm:p-7">
                  <div className="neu-panel flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/25 px-3 py-2 sm:rounded-2xl sm:px-4 sm:py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground sm:text-sm">{content.method.name}</p>
                      <p className="text-[11px] tabular-nums text-muted-foreground sm:text-xs">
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
                        className="neu-control inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border/70 bg-background/80 px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:border-primary/45 hover:text-primary disabled:opacity-50 sm:min-h-9 sm:rounded-xl sm:px-3 sm:py-1.5 sm:text-xs"
                      >
                        <SlidersHorizontal className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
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
            </ResponsivePopup.Body>

            {/* Pinned footer for write/read-only views (method editor provides its own Cancel/Apply footer) */}
            {(readOnly || viewMode !== 'method') && (
              <ResponsivePopup.Footer className="flex flex-row items-center justify-between gap-2 border-t border-border/60 bg-background/85 px-3.5 py-2.5 sm:px-7 sm:py-4">
                <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground sm:text-xs" aria-live="polite">
                  {readOnly ? (
                    <span className="truncate">Read-only · Closed day</span>
                  ) : (
                    <>
                      {statusInfo.icon === 'spin' && <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />}
                      {statusInfo.icon === 'saved' && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />}
                      {statusInfo.icon === 'offline' && <CloudOff className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />}
                      <span className="truncate">{statusInfo.label}</span>
                    </>
                  )}
                </p>
                <div className="flex shrink-0 flex-wrap justify-end gap-1.5 sm:gap-2">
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
                      className="neu-control inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50 sm:min-h-10 sm:gap-1.5 sm:rounded-xl sm:px-4 sm:py-2 sm:text-xs"
                    >
                      <RotateCcw className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                      <span>{reopening ? 'Reopening…' : 'Reopen Day'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={closeJournal}
                    disabled={isApplyingMethod || reopening}
                    className="neu-control min-h-8 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-50 sm:min-h-10 sm:rounded-xl sm:px-5 sm:py-2 sm:text-sm"
                  >
                    {readOnly ? 'Close' : 'Done'}
                  </button>
                </div>
              </ResponsivePopup.Footer>
            )}
          </section>
        </ResponsivePopup.Content>
      </ResponsivePopup.Portal>
    </ResponsivePopup.Root>
  );
}
