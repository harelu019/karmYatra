import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { History } from 'lucide-react';
import { toast } from '@/lib/toast';
import { AccomplishmentsPanel } from '@/components/AccomplishmentsPanel';
import { ReviewForm } from '@/components/ReviewForm';
import { ReviewHistoryModal } from '@/components/ReviewHistoryModal';
import { ResponsivePopup } from '@/components/ui/responsive-popup';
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

/**
 * Weekly review. The form and accomplishments panel sit side by side on wide screens and
 * stack on phones. The shared popup shell chooses the layout.
 */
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
      <ResponsivePopup
        open={isOpen}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        eyebrow={rangeLabel}
        title="Weekly Review"
        description="Four prompts, all optional. Make the week visible."
        columns={2}
        size="xl"
        headerActions={(
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <History className="h-3.5 w-3.5" />
            History
          </button>
        )}
      >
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
      </ResponsivePopup>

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
