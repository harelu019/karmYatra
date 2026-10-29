import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Star, X, Check, Sparkles } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { NewFocusSessionInput } from "@/hooks/useFocusSessions";
import { formatDurationSeconds } from "@/utils/focusTime";

interface FocusRatingModalProps {
  session: NewFocusSessionInput;
  onSubmit: (rating?: number, note?: string) => Promise<void>;
}

export function FocusRatingModal({
  session,
  onSubmit,
}: FocusRatingModalProps) {
  const [rating, setRating] = React.useState<number>(5);
  const [hoverRating, setHoverRating] = React.useState<number>(0);
  const [note, setNote] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);
  const [saveError, setSaveError] = React.useState("");

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSaveError("");
    try {
      await onSubmit(rating, note.trim() || undefined);
    } catch {
      setSaveError("This session is still queued on this device. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSaveError("");
    try {
      await onSubmit(undefined, undefined);
    } catch {
      setSaveError("This session is still queued on this device. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) void handleSkip(); }}>
      <AnimatePresence>
        <Dialog.Portal>
          <Dialog.Overlay asChild>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm" />
          </Dialog.Overlay>
          <Dialog.Content asChild>
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ duration: 0.2 }}
              className="fixed left-1/2 top-1/2 z-[10001] max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-border/60 bg-card p-6 shadow-2xl [pointer-events:auto]"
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

          {saveError && <p role="alert" className="mt-3 text-xs text-destructive">{saveError}</p>}

          {/* Action buttons */}
          <div className="mt-6 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleSkip}
              disabled={submitting}
              className="px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shadow-sm shadow-primary/25 hover:bg-primary/95 transition-all disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              Save Record
            </button>
          </div>
            </motion.div>
          </Dialog.Content>
        </Dialog.Portal>
      </AnimatePresence>
    </Dialog.Root>
  );
}
