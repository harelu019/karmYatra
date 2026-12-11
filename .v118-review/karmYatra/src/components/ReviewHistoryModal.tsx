import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { CheckCircle2 } from 'lucide-react';
import { ReviewDetail } from '@/components/ReviewDetail';
import { ResponsivePopup } from '@/components/ui/responsive-popup';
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

/**
 * Past weekly reviews. The shared popup shell handles the header, close button, scrolling body,
 * and phone sheet layout. The list and detail views are one column by design.
 */
export function ReviewHistoryModal({
  isOpen,
  onClose,
  reviews,
  onSave,
  onDelete,
}: ReviewHistoryModalProps) {
  const [selectedReview, setSelectedReview] = useState<WeeklyReview | null>(null);

  return (
    <ResponsivePopup
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Review History"
    >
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
    </ResponsivePopup>
  );
}
