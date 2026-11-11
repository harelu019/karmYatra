import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, Check, LoaderCircle, Save, X } from "lucide-react";
import { toast } from "@/lib/toast";
import type { ReflectionEntry } from "@/hooks/useReflections";
import type { UseDraftJournalReturn } from "@/hooks/useDraftJournal";
import { DayRating } from "@/components/DayRating";

interface JournalFields {
  good: string;
  wrong: string;
  improve: string;
}

interface JournalDraft extends JournalFields {
  rating?: number;
}

interface TodayJournalModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateId: string;
  existingReflection?: ReflectionEntry;
  draft: UseDraftJournalReturn;
  onSave: (entry: ReflectionEntry) => Promise<void>;
}

const EMPTY_FIELDS: JournalFields = { good: "", wrong: "", improve: "" };

function readDraft(value: string): JournalDraft | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<JournalDraft>;
    if (typeof parsed !== "object" || parsed === null) return null;
    return {
      good: typeof parsed.good === "string" ? parsed.good : "",
      wrong: typeof parsed.wrong === "string" ? parsed.wrong : "",
      improve: typeof parsed.improve === "string" ? parsed.improve : "",
      rating: typeof parsed.rating === "number" && parsed.rating >= 1 && parsed.rating <= 5 ? parsed.rating : 0,
    };
  } catch {
    // Older drafts may be plain text; keep them in the first prompt.
    return { ...EMPTY_FIELDS, good: value, rating: 0 };
  }
}

export function TodayJournalModal({
  isOpen,
  onClose,
  dateId,
  existingReflection,
  draft,
  onSave,
}: TodayJournalModalProps) {
  const [fields, setFields] = React.useState<JournalFields>(EMPTY_FIELDS);
  const [rating, setRating] = React.useState(0);
  const [isSaving, setIsSaving] = React.useState(false);
  const initializedForDate = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) {
      initializedForDate.current = null;
      return;
    }
    if (!draft.isReady || initializedForDate.current === dateId) return;

    const restoredDraft = draft.hasDraft ? readDraft(draft.draft) : null;
    setFields(restoredDraft ? {
      good: restoredDraft.good,
      wrong: restoredDraft.wrong,
      improve: restoredDraft.improve,
    } : {
      good: existingReflection?.good ?? "",
      wrong: existingReflection?.wrong ?? "",
      improve: existingReflection?.improve ?? "",
    });
    setRating(restoredDraft?.rating ?? existingReflection?.rating ?? 0);
    initializedForDate.current = dateId;
  }, [dateId, draft.draft, draft.hasDraft, draft.isReady, existingReflection, isOpen]);

  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isSaving, onClose]);

  const updateField = (key: keyof JournalFields, value: string) => {
    const next = { ...fields, [key]: value };
    setFields(next);
    draft.setDraft(JSON.stringify({ ...next, rating }));
  };

  const updateRating = (value: number) => {
    setRating(value);
    draft.setDraft(JSON.stringify({ ...fields, rating: value }));
  };

  const hasContent = Object.values(fields).some((value) => value.trim().length > 0) || rating > 0;

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving || (!hasContent && !existingReflection)) return;
    setIsSaving(true);
    try {
      const entry: ReflectionEntry = {
        ...existingReflection,
        date: dateId,
        good: fields.good.trim(),
        wrong: fields.wrong.trim(),
        improve: fields.improve.trim(),
        createdAt: existingReflection?.createdAt ?? new Date().toISOString(),
      };
      if (rating) entry.rating = rating;
      else delete entry.rating;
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

  const draftStatus = !draft.isReady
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
              <label className="block space-y-2 rounded-2xl border border-amber-500/25 bg-amber-500/[.07] p-4">
                <span className="text-sm font-bold text-amber-700 dark:text-amber-300">What went well today?</span>
                <textarea rows={3} value={fields.good} onChange={(event) => updateField("good", event.target.value)} placeholder="A win, a moment, or something you’re glad you did…" className="w-full resize-y rounded-2xl border border-border/40 bg-transparent px-4 py-3 text-sm font-medium leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70 focus:border-primary/50 focus:ring-2 focus:ring-primary/15" />
              </label>
              <label className="block space-y-2 rounded-2xl border border-rose-500/25 bg-rose-500/[.07] p-4">
                <span className="text-sm font-bold text-rose-700 dark:text-rose-300">What felt difficult?</span>
                <textarea rows={3} value={fields.wrong} onChange={(event) => updateField("wrong", event.target.value)} placeholder="Anything that got in the way or took more energy than expected…" className="w-full resize-y rounded-2xl border border-border/40 bg-transparent px-4 py-3 text-sm font-medium leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70 focus:border-primary/50 focus:ring-2 focus:ring-primary/15" />
              </label>
              <label className="block space-y-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/[.07] p-4">
                <span className="text-sm font-bold text-emerald-700 dark:text-emerald-300">What would you like to improve?</span>
                <textarea rows={3} value={fields.improve} onChange={(event) => updateField("improve", event.target.value)} placeholder="One small adjustment or intention for next time…" className="w-full resize-y rounded-2xl border border-border/40 bg-transparent px-4 py-3 text-sm font-medium leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70 focus:border-primary/50 focus:ring-2 focus:ring-primary/15" />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/50 bg-muted/20 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">How did today feel?</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Optional rating for your journal history.</p>
                </div>
                <DayRating value={rating} onChange={updateRating} size="sm" className="items-end" />
              </div>

              <div className="flex flex-col-reverse gap-3 border-t border-border/50 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
                  {draft.savingState === "saved" && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                  {draftStatus}
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={onClose} disabled={isSaving} className="rounded-xl px-4 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50">Close</button>
                  <button type="submit" disabled={isSaving || !draft.isReady || (!hasContent && !existingReflection)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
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
