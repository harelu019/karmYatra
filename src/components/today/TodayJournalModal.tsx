import { useDayCycle } from '@/hooks/useDayCycle';
import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, Check, LoaderCircle, Save, X } from "lucide-react";
import { toast } from "@/lib/toast";
import type { ReflectionEntry } from "@/hooks/useReflections";
import type { UseDraftJournalReturn } from "@/hooks/useDraftJournal";
import { DayRating } from "@/components/DayRating";

import { useSettings } from '@/context/SettingsContext';
import { useAuth } from '@/context/AuthContext';
import { localCache } from '@/lib/localCache';
import type { ReviewDraft } from '@/lib/dayClosureDraft';
import { JournalPrompts } from '@/components/JournalPrompts';
import { JournalMethodEditor } from './JournalMethodEditor';
import { journalForEntry, journalPatch, type JournalMethod } from '@/utils/journalMethods';

interface TodayJournalModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateId: string;
  existingReflection?: ReflectionEntry;
  journalLoaded: boolean;
  draft: UseDraftJournalReturn;
  onSave: (entry: ReflectionEntry) => Promise<void>;
}

function restoreDraft(value: string): Partial<ReflectionEntry> {
  try {
    const result = JSON.parse(value);
    if (result && typeof result === 'object') return result;
  } catch { /* Older drafts were plain text. */ }
  return { good: value };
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
  const [editingMethod, setEditingMethod] = React.useState(false);
  const [pendingMethod, setPendingMethod] = React.useState<JournalMethod | null>(null);
  const [rating, setRating] = React.useState(0);
  const [isSaving, setIsSaving] = React.useState(false);
  const initializedForDate = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) {
      initializedForDate.current = null;
      setEditingMethod(false);
      setPendingMethod(null);
      return;
    }
    if (!journalLoaded || !draft.isReady || initializedForDate.current === dateId) return;

    const restored = draft.hasDraft ? restoreDraft(draft.draft) : existingReflection;
    setContent(journalForEntry(restored, settings.journalMethod));
    setRating(restored?.rating ?? 0);
    initializedForDate.current = dateId;
  }, [dateId, draft.draft, draft.hasDraft, draft.isReady, existingReflection, isOpen, settings.journalMethod, journalLoaded]);

  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isSaving, onClose]);

  const hasContent = content.answers.some(value => value.trim()) || rating > 0;
  const closureKey = `endDayDraft:${dateId}` as const;
  const applyMethod = async (method: JournalMethod, confirmed = false) => {
    if (pendingReviews.some(review => review.dateId === dateId && review.uid === user?.uid)) {
      toast.error('Wait for today’s pending day review to finish saving before changing its journal method.');
      return;
    }
    if (JSON.stringify(method) === JSON.stringify(content.method) && JSON.stringify(method) === JSON.stringify(settings.journalMethod)) {
      setEditingMethod(false);
      return;
    }
    const oldReview = user?.uid ? localCache.get<ReviewDraft>(user.uid, closureKey) : null;
    const reviewHasText = oldReview && (journalForEntry(oldReview).answers.some(text => text.trim()) || oldReview.dirty?.rating);
    const savedHasText = existingReflection && (journalForEntry(existingReflection).answers.some(text => text.trim()) || existingReflection.rating);
    if (!confirmed && (hasContent || savedHasText || reviewHasText)) {
      setPendingMethod(method);
      return;
    }
    setIsSaving(true);
    try {
      const next = journalForEntry(undefined, method);
      const patch = journalPatch(next, 0);
      if (existingReflection) {
        const { favoriteGood, favoriteWrong, favoriteImprove, ...entry } = existingReflection;
        await onSave({ ...entry, ...patch });
      }
      if (user?.uid && oldReview) {
        const { triage } = oldReview;
        localCache.set(user.uid, closureKey, { ...patch, triage, dirty: {} });
      }
      await updateSetting('journalMethod', method);
      draft.clearDraft();
      setContent(next);
      setRating(0);
      setPendingMethod(null);
      setEditingMethod(false);
    } catch {
      toast.error('Could not change your journal method. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving || editingMethod || (!hasContent && !existingReflection)) return;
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

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/60 px-4 pb-8 pt-[min(12vh,6rem)] surface-tint"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSaving) onClose();
          }}
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="today-journal-title"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="app-popup-surface w-full max-w-2xl overflow-hidden rounded-3xl border border-primary/25 bg-background/95 shadow-[0_30px_100px_-25px_rgba(0,0,0,.85)] surface-tint"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border/60 px-5 py-5 sm:px-7">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                  <BookOpen className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">A moment for today</p>
                  <h2 id="today-journal-title" className="mt-1 font-serif text-2xl font-semibold text-foreground">Today’s journal</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Capture a few thoughts while they’re still fresh.</p>
                </div>
              </div>
              <button type="button" onClick={onClose} disabled={isSaving} aria-label="Close journal" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(event) => void handleSave(event)} className="space-y-5 p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">{content.method.name}</p>
                <button type="button" disabled={!journalLoaded || !draft.isReady || isSaving} className="text-xs font-medium text-primary underline"
                  onClick={() => setEditingMethod(value => !value)}>Change method</button>
              </div>
              {editingMethod && <JournalMethodEditor current={content.method} disabled={isSaving || Boolean(pendingMethod)}
                onCancel={() => setEditingMethod(false)} onApply={method => void applyMethod(method)} />}
              {pendingMethod && <div className="space-y-3 rounded-xl border border-destructive/40 p-4" role="group" aria-label="Confirm journal method change">
                <p className="text-sm">Clear today’s journal responses, rating and drafts to switch to <strong>{pendingMethod.name}</strong>?</p>
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={isSaving} className="rounded-lg px-3 py-2 text-sm" onClick={() => setPendingMethod(null)}>Cancel</button>
                  <button type="button" disabled={isSaving} className="rounded-lg bg-destructive px-3 py-2 text-sm text-destructive-foreground"
                    onClick={() => void applyMethod(pendingMethod, true)}>Clear today and switch</button>
                </div>
              </div>}
              <fieldset className="space-y-4" disabled={!journalLoaded || !draft.isReady || isSaving || editingMethod}>
                <JournalPrompts content={content} onChange={next => {
                  setContent(next); draft.setDraft(JSON.stringify(journalPatch(next, rating)));
                }} />
                {content.method.stars !== 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
                  <p className="text-sm font-medium">How did today feel?</p>
                  <DayRating value={rating} max={content.method.stars} onChange={value => {
                    setRating(value); draft.setDraft(JSON.stringify(journalPatch(content, value)));
                  }} size="sm" />
                </div>}
              </fieldset>

              <div className="flex flex-col-reverse gap-3 border-t border-border/50 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
                  {draft.savingState === "saved" && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                  {draftStatus}
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={onClose} disabled={isSaving} className="rounded-xl px-4 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50">Close</button>
                  <button type="submit" disabled={isSaving || editingMethod || !journalLoaded || !draft.isReady || (!hasContent && !existingReflection)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
                    {isSaving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {isSaving ? "Saving…" : existingReflection ? "Save changes" : "Save journal"}
                  </button>
                </div>
              </div>
            </form>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
