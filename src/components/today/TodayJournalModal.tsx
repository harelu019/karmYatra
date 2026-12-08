import { useDayCycle } from '@/hooks/useDayCycle';
import * as React from "react";
import { CssPresence } from "@/components/ui/css-motion";
import { ArrowLeft, BookOpen, Check, LoaderCircle, Save, SlidersHorizontal, X } from "lucide-react";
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
  type JournalMethodApplyPayload,
} from '@/utils/journalMethods';

interface TodayJournalModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateId: string;
  existingReflection?: ReflectionEntry;
  journalLoaded: boolean;
  draft: UseDraftJournalReturn;
  onSave: (entry: ReflectionEntry) => Promise<void>;
}

export function TodayJournalModal({
  isOpen,
  onClose,
  dateId,
  existingReflection,
  journalLoaded,
  draft,
  onSave,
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
  const [isSaving, setIsSaving] = React.useState(false);
  const initializedForDate = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) {
      initializedForDate.current = null;
      setViewMode('write');
      setPendingMigration(null);
      return;
    }
    if (!journalLoaded || !draft.isReady || initializedForDate.current === dateId) return;

    const restored = draft.hasDraft ? readJournalDraft(draft.draft) : existingReflection;
    setContent(journalForEntry(restored, settings.journalMethod));
    setRating(restored?.rating ?? 0);
    initializedForDate.current = dateId;
  }, [dateId, draft.draft, draft.hasDraft, draft.isReady, existingReflection, isOpen, settings.journalMethod, journalLoaded]);

  const closeJournal = React.useCallback(() => {
    draft.flushDraft();
    onClose();
  }, [draft.flushDraft, onClose]);

  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isSaving) return;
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
  }, [isOpen, isSaving, closeJournal, viewMode, pendingMigration]);

  const hasContent = content.answers.some(value => value.trim()) || rating > 0;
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

    setIsSaving(true);
    try {
      const migratedPatch = journalPatch(activeAnalysis.nextContent, activeAnalysis.nextRating);
      if (existingReflection) {
        const { favoriteGood, favoriteWrong, favoriteImprove, ...entry } = existingReflection;
        await onSave({ ...entry, ...migratedPatch });
      }
      if (user?.uid && oldReview) {
        const reviewPatch = reviewAnalysis
          ? journalPatch(reviewAnalysis.nextContent, reviewAnalysis.nextRating)
          : migratedPatch;
        const { triage } = oldReview;
        localCache.set(user.uid, closureKey, { ...reviewPatch, triage, dirty: {} });
      }
      await updateSetting('journalMethod', payload.method);

      const migratedHasWriting =
        activeAnalysis.nextContent.answers.some(answer => Boolean(answer.trim())) ||
        activeAnalysis.nextRating > 0;
      if (!existingReflection && migratedHasWriting) {
        draft.setDraft(JSON.stringify(migratedPatch));
        draft.flushDraft();
      } else {
        draft.clearDraft();
      }

      setContent(activeAnalysis.nextContent);
      setRating(activeAnalysis.nextRating);
      setPendingMigration(null);
      setViewMode('write');

      toast.success(
        migratedHasWriting
          ? 'Journal method updated · your writing was kept'
          : `Switched to ${payload.method.name}`,
      );
    } catch {
      toast.error('Could not change your journal method. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving || viewMode === 'method' || (!hasContent && !existingReflection)) return;
    setIsSaving(true);
    try {
      const entry: ReflectionEntry = {
        ...existingReflection,
        date: dateId,
        ...journalPatch(content, rating),
        createdAt: existingReflection?.createdAt ?? new Date().toISOString(),
      };
      await onSave(entry);
      draft.clearDraft();
      toast.success("Today’s journal saved");
      onClose();
    } catch {
      toast.error("Could not save today’s journal. Your draft is still here.");
    } finally {
      setIsSaving(false);
    }
  };

  const draftStatus = !journalLoaded || !draft.isReady
    ? "Loading your draft…"
    : draft.savingState === "saving"
      ? "Saving draft on this device…"
      : draft.savingState === "saved"
        ? "Draft saved on this device"
        : draft.hasDraft
          ? "Draft saved on this device"
          : "Your unfinished writing is saved on this device";

  const promptCountLabel =
    content.method.prompts.length === 1 ? '1 prompt' : `${content.method.prompts.length} prompts`;

  return (
    <CssPresence open={isOpen}>
      {(presenceState) => (
        <div
          data-state={presenceState}
          className="ui-presence-fade fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/60 px-4 pb-8 pt-[min(10vh,5rem)] surface-tint"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSaving) closeJournal();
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
                    disabled={isSaving}
                    aria-label="Back to journal"
                    onClick={() => {
                      setPendingMigration(null);
                      setViewMode('write');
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
                    {viewMode === 'method' ? 'Journal structure' : 'A moment for today'}
                  </p>
                  <h2 id="today-journal-title" className="mt-1 font-serif text-2xl font-semibold text-foreground">
                    {viewMode === 'method' ? 'Choose & customize method' : 'Today’s journal'}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {viewMode === 'method'
                      ? 'Safe changes preserve your writing automatically.'
                      : 'Capture a few thoughts while they’re still fresh.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeJournal}
                disabled={isSaving}
                aria-label="Close journal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            {viewMode === 'method' ? (
              <div key="method-view" className="ui-enter-surface p-5 sm:p-7">
                <JournalMethodEditor
                  mode="modal"
                  current={content.method}
                  disabled={isSaving}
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
              <form key="write-view" onSubmit={(event) => void handleSave(event)} className="ui-enter-surface space-y-5 p-5 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-muted/25 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{content.method.name}</p>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {promptCountLabel} · {content.method.stars === 0 ? 'No rating' : `${content.method.stars}-star rating`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!journalLoaded || !draft.isReady || isSaving}
                    onClick={() => {
                      setPendingMigration(null);
                      setViewMode('method');
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border/70 bg-background/80 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:text-primary disabled:opacity-50"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Change method</span>
                  </button>
                </div>

                <fieldset className="space-y-4" disabled={!journalLoaded || !draft.isReady || isSaving}>
                  <JournalPrompts
                    content={content}
                    onChange={next => {
                      setContent(next);
                      draft.setDraft(JSON.stringify(journalPatch(next, rating)));
                    }}
                  />
                  {content.method.stars !== 0 && (
                    <JournalRatingRow
                      value={rating}
                      max={content.method.stars}
                      onChange={value => {
                        setRating(value);
                        draft.setDraft(JSON.stringify(journalPatch(content, value)));
                      }}
                    />
                  )}
                </fieldset>

                <div className="flex flex-col-reverse gap-3 border-t border-border/50 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
                    {draft.savingState === "saved" && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                    {draftStatus}
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeJournal}
                      disabled={isSaving}
                      className="rounded-xl px-4 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
                    >
                      Close
                    </button>
                    <button
                      type="submit"
                      disabled={isSaving || !journalLoaded || !draft.isReady || (!hasContent && !existingReflection)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSaving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      {isSaving ? "Saving…" : existingReflection ? "Save changes" : "Save journal"}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </CssPresence>
  );
}
