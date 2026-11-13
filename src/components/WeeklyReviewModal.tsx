import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { format, parseISO } from 'date-fns';
import { History, Sparkles, X } from 'lucide-react';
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
              aria-label="Weekly review"
              className="app-popup-surface fixed inset-0 z-50 flex flex-col overflow-hidden bg-popover shadow-2xl sm:inset-x-4 sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[92vh] sm:w-full sm:max-w-4xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-border"
              initial={{ opacity: 0, scale: 0.97, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 12 }}
              transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            >
              <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary" />
                    <h2 className="text-base font-bold text-foreground">Weekly Review</h2>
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
                    <History className="h-3.5 w-3.5" />
                    History
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    aria-label="Close weekly review"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-5">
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
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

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

