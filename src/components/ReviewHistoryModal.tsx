import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { CheckCircle2, History, X } from 'lucide-react';
import { ResponsivePopup } from '@/components/ui/ResponsivePopup';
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
    <ResponsivePopup.Root
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <ResponsivePopup.Portal>
        <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-[60] bg-[var(--app-scrim-bg)] surface-tint" />
        <ResponsivePopup.Content
          popupLayout="stage"
          aria-describedby={undefined}
          className="z-[60] items-end p-0 sm:items-center sm:p-5"
        >
          <div className="ui-presence-surface app-popup-surface flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-border bg-popover pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:pb-0">
            <ResponsivePopup.Header className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-primary" aria-hidden="true" />
                <ResponsivePopup.Title className="text-base font-bold text-foreground">
                  Review History
                </ResponsivePopup.Title>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Close review history"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </ResponsivePopup.Header>

            <ResponsivePopup.Body className="p-5">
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
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </ResponsivePopup.Body>
          </div>
        </ResponsivePopup.Content>
      </ResponsivePopup.Portal>
    </ResponsivePopup.Root>
  );
}

