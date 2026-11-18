import * as React from "react";
import { motion } from "framer-motion";
import { Star, X, Check, Coffee } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { surfaceMotion } from '@/lib/uiMotion';
import { formatDurationSeconds } from "@/utils/focusTime";
import type { ChillSession } from "@/types/chill";

interface BreakRatingModalProps {
  session: ChillSession;
  onSubmit: (rating?: number, note?: string) => void;
  onSkip: () => void;
}

export function BreakRatingModal({
  session,
  onSubmit,
  onSkip,
}: BreakRatingModalProps) {
  const [rating, setRating] = React.useState<number>(session.rating ?? 5);
  const [hoverRating, setHoverRating] = React.useState<number>(0);
  const [note, setNote] = React.useState<string>(session.ratingNote ?? session.notes ?? "");
  const submittedRef = React.useRef(false);

  const submitOnce = React.useCallback((nextRating?: number, nextNote?: string) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    onSubmit(nextRating, nextNote);
  }, [onSubmit]);

  const handleSubmit = () => submitOnce(rating, note.trim() || undefined);
  const handleSkip = () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    onSkip();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) handleSkip(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[11000] bg-black/60 surface-tint data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[11001] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl app-popup-surface outline-none">
          <motion.div
            {...surfaceMotion()}
            className="rounded-2xl border border-border/60 bg-card p-6 shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-border/50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-teal-500/15 text-teal-700 dark:text-teal-300 flex items-center justify-center">
                  <Coffee className="w-4 h-4" />
                </div>
                <div>
                  <Dialog.Title asChild>
                    <h3 className="font-semibold text-base text-foreground leading-snug">Break Complete!</h3>
                  </Dialog.Title>
                  <Dialog.Description asChild>
                    <p className="text-xs text-muted-foreground">
                      {formatDurationSeconds(session.durationSeconds)} break taken · Time to recharge
                    </p>
                  </Dialog.Description>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSkip}
                aria-label="Skip rating and save break"
                className="text-muted-foreground hover:text-foreground rounded-lg p-1.5 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Rating stars */}
            <div className="py-5 text-center">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">
                How restorative was your break?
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
                {rating === 5 && "Deeply restorative & energized"}
                {rating === 4 && "Great restful pause"}
                {rating === 3 && "Decent break"}
                {rating === 2 && "Somewhat restless"}
                {rating === 1 && "Hard to unwind"}
              </p>
            </div>

            {/* Session Notes & Remarks */}
            <div className="space-y-1.5">
              <label htmlFor="chill-rating-note" className="text-xs font-medium text-foreground">
                Session Notes &amp; Remarks
              </label>
              <textarea
                id="chill-rating-note"
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Any insights, reflections, or notes to carry into your next focus block?"
                className="w-full px-3 py-2 rounded-xl border border-border/60 bg-muted/30 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/60 resize-y"
              />
            </div>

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
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold shadow-sm hover:bg-teal-700 transition-all dark:bg-teal-500 dark:text-zinc-950 dark:hover:bg-teal-400"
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
