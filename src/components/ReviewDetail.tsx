import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Edit3, Trash2, X } from 'lucide-react';
import { ReviewForm } from '@/components/ReviewForm';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { WeeklyReview, WeeklyReviewResponses } from '@/hooks/useWeeklyReview';

interface ReviewDetailProps {
  review: WeeklyReview;
  onSave: (weekId: string, responses: WeeklyReviewResponses) => Promise<void>;
  onDelete: (weekId: string) => Promise<void>;
  onClose: () => void;
}

const RESPONSE_LABELS: Array<{ key: keyof WeeklyReviewResponses; label: string }> = [
  { key: 'goalsProgress', label: 'Goals progressed' },
  { key: 'habitAdherence', label: 'Habits kept' },
  { key: 'challenges', label: 'Challenges' },
  { key: 'bigWin', label: 'Biggest win' },
];

export function ReviewDetail({ review, onSave, onDelete, onClose }: ReviewDetailProps) {
  const [editing, setEditing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const range = `${format(parseISO(review.weekStartDate), 'MMM d')} - ${format(parseISO(review.weekEndDate), 'MMM d')}`;

  if (editing) {
    return (
      <div className="space-y-4">
        <ReviewForm
          weekId={review.weekId}
          initialResponses={review.responses}
          onSubmit={async (responses) => {
            await onSave(review.weekId, responses);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-foreground">{range}</h3>
          <p className="text-xs text-muted-foreground">{review.weekId}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Close review detail"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3">
        {RESPONSE_LABELS.map((field) => (
          <section key={field.key} className="app-glass-surface rounded-xl border border-border bg-muted/25 p-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              {field.label}
            </p>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {review.responses[field.key]?.trim() || 'Nothing written.'}
            </p>
          </section>
        ))}
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary text-xs font-bold text-primary-foreground"
        >
          <Edit3 className="h-3.5 w-3.5" />
          Edit
        </button>
        <button
          type="button"
          onClick={() => setConfirmDeleteOpen(true)}
          className="flex h-11 w-12 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/5 text-rose-500"
          aria-label="Delete review"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete this weekly review?"
        description="This review entry will be permanently removed."
        confirmLabel="Delete review"
        destructive
        onConfirm={() => onDelete(review.weekId)}
      />
    </div>
  );
}

