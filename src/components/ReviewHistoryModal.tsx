import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { format, parseISO } from 'date-fns';
import { CheckCircle2, History, X } from 'lucide-react';
import { ReviewDetail } from '@/components/ReviewDetail';
import type { WeeklyReview, WeeklyReviewResponses } from '@/hooks/useWeeklyReview';

interface ReviewHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  reviews: WeeklyReview[];
  onSave: (weekId: string, responses: WeeklyReviewResponses) => Promise<void>;
  onDelete: (weekId: string) => Promise<void>;
}

function preview(review: WeeklyReview): string {
  return (
    review.responses.bigWin ||
    review.responses.goalsProgress ||
    review.responses.habitAdherence ||
    review.responses.challenges ||
    'No written responses yet.'
  );
}

export function ReviewHistoryModal({
  isOpen,
  onClose,
  reviews,
  onSave,
  onDelete,
}: ReviewHistoryModalProps) {
  const [selectedReview, setSelectedReview] = useState<WeeklyReview | null>(null);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            className="fixed inset-0 z-50 bg-black/75 surface-tint"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Weekly review history"
            className="app-popup-surface fixed inset-x-0 bottom-0 z-50 max-h-[90vh] overflow-hidden rounded-t-2xl border border-border bg-popover shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-primary" />
                <h2 className="text-base font-bold text-foreground">Review History</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Close review history"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[calc(90vh-73px)] overflow-y-auto p-5">
              {selectedReview ? (
                <ReviewDetail
                  review={selectedReview}
                  onSave={async (weekId, responses) => {
                    await onSave(weekId, responses);
                    setSelectedReview(null);
                  }}
                  onDelete={async (weekId) => {
                    await onDelete(weekId);
                    setSelectedReview(null);
                  }}
                  onClose={() => setSelectedReview(null)}
                />
              ) : reviews.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border px-4 py-12 text-center">
                  <p className="text-sm font-bold text-foreground">No reviews yet</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Your submitted weekly reviews will appear here.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {reviews.map((review) => {
                    const range = `${format(parseISO(review.weekStartDate), 'MMM d')} - ${format(parseISO(review.weekEndDate), 'MMM d')}`;
                    return (
                      <button
                        key={review.weekId}
                        type="button"
                        onClick={() => setSelectedReview(review)}
                        className="rounded-2xl border border-border bg-card/65 p-3 text-left transition-colors hover:bg-muted/35"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-foreground">{range}</p>
                            <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                              {preview(review)}
                            </p>
                          </div>
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

