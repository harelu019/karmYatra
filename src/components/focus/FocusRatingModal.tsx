import type { FocusHabitWork } from '@/types/focus';
import { surfaceMotion } from '@/lib/uiMotion';
import * as React from "react";
import { motion } from "framer-motion";
import { Star, X, Check, Sparkles } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { NewFocusSessionInput } from "@/hooks/useFocusSessions";
import { formatDurationSeconds } from "@/utils/focusTime";
import { useSettings } from '@/context/SettingsContext';
import { prefersReducedMotion } from '@/lib/confetti';

interface FocusRatingModalProps {
  session: NewFocusSessionInput;
  habits?: FocusHabitWork[];
  onSubmit: (rating?: number, note?: string, completedHabitIds?: string[]) => void;
}

export function FocusRatingModal({
  session,
  habits = [],
  onSubmit,
}: FocusRatingModalProps) {
  const [rating, setRating] = React.useState<number>(session.rating ?? 5);
  const [hoverRating, setHoverRating] = React.useState<number>(0);
  const [note, setNote] = React.useState<string>(session.ratingNote ?? session.notes ?? "");
  const [completed, setCompleted] = React.useState(() => new Set(session.completedHabitIds));
  const submittedRef = React.useRef(false);
  const opener = React.useRef<HTMLElement | null>(null);
  const { settings } = useSettings();

  const submitOnce = React.useCallback((nextRating?: number, nextNote?: string) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    onSubmit(nextRating, nextNote, habits.filter(habit => completed.has(habit.habitId)).map(habit => habit.habitId));
  }, [onSubmit, habits, completed]);

  const handleSubmit = () => submitOnce(rating, note.trim() || undefined);
  const handleSkip = () => submitOnce(undefined, undefined);

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) handleSkip(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[11000] bg-black/60 surface-tint data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content onOpenAutoFocus={() => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }} onCloseAutoFocus={event => {
          event.preventDefault();
          if (document.querySelector('[role="dialog"][data-state="open"]')) return;
          const previous = opener.current;
          if (previous?.isConnected && previous !== document.body && !previous.matches(':disabled') && previous.checkVisibility?.() !== false) {
            previous.focus({ preventScroll: true });
          } else {
            const fallback = document.querySelector<HTMLElement>('[data-timer-primary]:not(:disabled), #workspace-main');
            fallback?.focus({ preventScroll: true });
          }
        }} className="fixed left-1/2 top-1/2 z-[11001] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl app-popup-surface outline-none">
          <motion.div
            {...surfaceMotion(settings.performanceMode || settings.reduceMotion || prefersReducedMotion())}
            className="rounded-2xl border border-border/60 bg-card p-6 shadow-2xl"
          >
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-border/50">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <Dialog.Title asChild>
                  <h3 className="font-semibold text-base text-foreground leading-snug">Session Complete!</h3>
                </Dialog.Title>
                <Dialog.Description asChild>
                  <p className="text-xs text-muted-foreground">
                    {formatDurationSeconds(session.durationSeconds)} focused
                    {session.taskTitle ? ` on "${session.taskTitle}"` : ""}
                  </p>
                </Dialog.Description>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSkip}
              aria-label="Skip rating and save session"
              className="text-muted-foreground hover:text-foreground rounded-lg p-1.5 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Rating stars */}
          <div className="py-5 text-center">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">
              How was your focus quality?
            </p>
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((val) => {
                const active = (hoverRating || rating) >= val;
                return (
                  <button
                    key={val}
                    type="button"
                    onMouseEnter={() => setHoverRating(val)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setRating(val)}
                    className="p-1 text-2xl transition-transform hover:scale-110 focus:outline-none"
                    aria-label={`${val} star`}
                  >
                    <Star
                      className={`w-7 h-7 ${
                        active
                          ? "fill-amber-400 text-amber-400"
                          : "text-muted-foreground/30 hover:text-muted-foreground/50"
                      } transition-colors`}
                    />
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {rating === 5 && "Flawless deep flow"}
              {rating === 4 && "Solid focused session"}
              {rating === 3 && "Decent with some drift"}
              {rating === 2 && "Struggled with distractions"}
              {rating === 1 && "Hard to focus"}
            </p>
          </div>

          {/* Optional one-liner note */}
          <div className="space-y-1.5">
            <label htmlFor="focus-rating-note" className="text-xs font-medium text-foreground">
              Quick Reflection (Optional)
            </label>
            <input
              id="focus-rating-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What went well? Any breakthroughs or roadblocks?"
              className="w-full px-3 py-2 rounded-xl border border-border/60 bg-muted/30 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/60"
            />
          </div>

          {habits.length > 0 && <fieldset className="mt-5 space-y-2">
            <legend className="mb-2 text-xs font-semibold text-foreground">Habit completion</legend>
            {habits.map(habit => <div key={habit.habitId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/65 bg-muted/20 p-3">
              <div className="min-w-0"><p className="break-words text-sm font-semibold">{habit.name}</p>
                <p className="text-xs text-muted-foreground">{formatDurationSeconds(habit.durationSeconds)} focused · {formatDurationSeconds(habit.expectedSeconds ?? 0)} expected</p></div>
              <div role="group" aria-label={`Status for ${habit.name}`} className="flex gap-1">
                {[{ done: false, label: 'Leave as is' }, { done: true, label: 'Complete' }].map(({ done, label }) => <button key={label} type="button" aria-pressed={completed.has(habit.habitId) === done}
                  onClick={() => setCompleted(previous => { const next = new Set(previous); if (done) next.add(habit.habitId); else next.delete(habit.habitId); return next; })}
                  className={`rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${completed.has(habit.habitId) === done ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{label}</button>)}
              </div>
            </div>)}
          </fieldset>}
          {/* Action buttons */}
          <div className="mt-6 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleSkip}
              className="px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              Skip rating
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shadow-sm shadow-primary/25 hover:bg-primary/95 transition-all"
            >
              <Check className="w-3.5 h-3.5" />
              Save Record
            </button>
          </div>
          </motion.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
