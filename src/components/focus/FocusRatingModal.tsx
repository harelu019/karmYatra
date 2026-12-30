import type { FocusHabitWork } from '@/types/focus';
import * as React from "react";
import { Star, X, Check, Sparkles } from "lucide-react";
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import { NewFocusSessionInput } from "@/hooks/useFocusSessions";
import { formatDurationSeconds } from "@/utils/focusTime";

interface FocusRatingModalProps {
  session: NewFocusSessionInput;
  habits?: FocusHabitWork[];
  onSubmit: (rating?: number, note?: string, completedHabitIds?: string[], sessionNotes?: string) => void;
}

export function FocusRatingModal({
  session,
  habits = [],
  onSubmit,
}: FocusRatingModalProps) {
  const [rating, setRating] = React.useState<number>(session.rating ?? 5);
  const [hoverRating, setHoverRating] = React.useState<number>(0);
  const [sessionNotes, setSessionNotes] = React.useState<string>(session.notes ?? "");
  const [note, setNote] = React.useState<string>(session.ratingNote ?? "");
  const [completed, setCompleted] = React.useState(() => new Set(session.completedHabitIds));
  const submittedRef = React.useRef(false);
  const opener = React.useRef<HTMLElement | null>(null);

  const submitOnce = React.useCallback((nextRating?: number, nextNote?: string, nextSessionNotes?: string) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    onSubmit(
      nextRating,
      nextNote,
      habits.filter(habit => completed.has(habit.habitId)).map(habit => habit.habitId),
      nextSessionNotes,
    );
  }, [onSubmit, habits, completed]);

  const handleSubmit = () => submitOnce(rating, note.trim() || undefined, sessionNotes.trim());
  const handleSkip = () => submitOnce(undefined, undefined, session.alreadyPersisted ? undefined : session.notes);

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) handleSkip(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[11000] bg-[var(--app-scrim-bg)] surface-tint data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content popupLayout="standard" onOpenAutoFocus={() => {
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
        }} className="z-[11001] max-w-md overflow-hidden rounded-2xl app-popup-surface outline-none">
          <div
            className="ui-enter-surface flex min-h-0 max-h-full flex-1 flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-2xl"
          >
          {/* Header */}
          <Dialog.Header className="flex items-center justify-between border-b border-border/50 p-5 pb-3 sm:p-6 sm:pb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <Dialog.Title asChild>
                  <h3 className="font-semibold text-base text-foreground leading-snug">
                    {session.alreadyPersisted ? "Focus Session Saved" : "Session Complete!"}
                  </h3>
                </Dialog.Title>
                <Dialog.Description asChild>
                  <p className="text-xs text-muted-foreground">
                    {formatDurationSeconds(session.durationSeconds)} focused
                    {session.taskTitle ? ` on "${session.taskTitle}"` : !session.categoryId ? " · Uncategorized" : ""}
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
          </Dialog.Header>

          <Dialog.Body className="px-5 sm:px-6">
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

          {/* Session notes + optional one-liner reflection */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="focus-session-notes" className="text-xs font-medium text-foreground">
                Session notes
              </label>
              <textarea
                id="focus-session-notes"
                rows={3}
                value={sessionNotes}
                onChange={(e) => setSessionNotes(e.target.value)}
                placeholder="Capture key takeaways, progress, or next steps from this session…"
                className="w-full resize-none rounded-xl border border-border/60 bg-muted/30 px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/60"
              />
            </div>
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
          </Dialog.Body>
          {/* Action buttons */}
          <Dialog.Footer className="mt-6 flex items-center justify-end gap-2.5 border-t border-border/50 px-5 py-4 sm:px-6">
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
              {session.alreadyPersisted ? "Save Review" : "Save Record"}
            </button>
          </Dialog.Footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
