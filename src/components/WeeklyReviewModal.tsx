import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { History, Sparkles, X } from 'lucide-react';
import { ResponsivePopup } from '@/components/ui/ResponsivePopup';
import { toast } from '@/lib/toast';
import { AccomplishmentsPanel } from '@/components/AccomplishmentsPanel';
import { ReviewForm } from '@/components/ReviewForm';
import { ReviewHistoryModal } from '@/components/ReviewHistoryModal';
import {
  getWeekDates,
  type WeeklyReview,
  type WeeklyReviewResponses,
} from '@/hooks/useWeeklyReview';

interface WeeklyReviewModalProps {
  isOpen: boolean;
  weekId: string;
  initialData?: WeeklyReview | null;
  reviews: WeeklyReview[];
  onSave: (weekId: string, responses: WeeklyReviewResponses) => Promise<void>;
  onDelete: (weekId: string) => Promise<void>;
  onClose: () => void;
}

export function WeeklyReviewModal({
  isOpen,
  weekId,
  initialData,
  reviews,
  onSave,
  onDelete,
  onClose,
}: WeeklyReviewModalProps) {
  const [showAccomplishments, setShowAccomplishments] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const weekDates = useMemo(() => getWeekDates(weekId), [weekId]);
  const rangeLabel = `${format(parseISO(weekDates.start), 'MMM d')} - ${format(parseISO(weekDates.end), 'MMM d')}`;

  async function handleSave(targetWeekId: string, responses: WeeklyReviewResponses) {
    await onSave(targetWeekId, responses);
    toast.success('Weekly review saved. Keep stacking evidence.');
  }

  return (
    <>
      <ResponsivePopup.Root
        open={isOpen}
        onOpenChange={(next) => {
          if (!next && !historyOpen) onClose();
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            aria-describedby={undefined}
            onEscapeKeyDown={(event) => {
              if (historyOpen) event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if (historyOpen) event.preventDefault();
            }}
            className="z-50 items-end p-0 sm:items-center sm:p-5"
          >
            <div className="ui-presence-surface app-popup-surface flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border border-border bg-popover pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:pb-0">
              <ResponsivePopup.Header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                    <ResponsivePopup.Title className="text-base font-bold text-foreground">
                      Weekly Review
                    </ResponsivePopup.Title>
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                      {rangeLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Four prompts, all optional. Make the week visible.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setHistoryOpen(true)}
                    className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    History
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    aria-label="Close weekly review"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </ResponsivePopup.Header>

              <ResponsivePopup.Body className="p-5">
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
                  <ReviewForm
                    weekId={weekId}
                    initialResponses={initialData?.responses}
                    onSubmit={(responses) => handleSave(weekId, responses)}
                    onCancel={onClose}
                    onToggleAccomplishments={() => setShowAccomplishments((current) => !current)}
                    showAccomplishmentsPanel={showAccomplishments}
                  />
                  <AccomplishmentsPanel
                    weekStartDate={weekDates.start}
                    weekEndDate={weekDates.end}
                    isOpen={showAccomplishments}
                  />
                </div>
              </ResponsivePopup.Body>
            </div>
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>

      <ReviewHistoryModal
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        reviews={reviews}
        onSave={handleSave}
        onDelete={onDelete}
      />
    </>
  );
}

