import { DateField } from '@/components/ui/date-field';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useState } from 'react';
import { Calendar, Link2, Loader2, Plus } from 'lucide-react';
import { DurationInput } from './DurationInput';
import { getSegmentCapacity } from '../utils/taskCapacity';
import type { SegmentTask } from '../types/tasks';

export interface SegmentOption {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
}

interface AddTaskFormProps {
  /** Segments the user can pick from. Either omit this entirely or pass an empty array to hide
   *  the picker outright — treat "provided but empty" exactly the same as "omitted". */
  segmentOptions?: SegmentOption[];
  /** When set, the segment picker is hidden and every submission uses this fixed segment. */
  fixedSegment?: SegmentOption;
  /** Existing tasks already allocated against a given segment id (and optional dateId for
   *  future-tab filtering). Provide whenever a segment is in play for overbooking checks. */
  getExistingTasksForSegment?: (segmentId: string, dateId?: string) => SegmentTask[];
  /** Only shown when true — the Future-tab form needs a date picker. */
  showDatePicker?: boolean;
  minDateId?: string;
  defaultDateId?: string;
  submitLabel: string;
  onSubmit: (values: {
    title: string;
    estimatedMinutes?: number;
    segment?: SegmentOption;
    dateId?: string;
  }) => Promise<void>;
}

export function AddTaskForm({
  segmentOptions,
  fixedSegment,
  getExistingTasksForSegment,
  showDatePicker = false,
  minDateId,
  defaultDateId,
  submitLabel,
  onSubmit,
}: AddTaskFormProps) {
  const [title, setTitle] = useState('');
  const [estimatedMinutes, setEstimatedMinutes] = useState<number | undefined>(undefined);
  const [selectedSegmentId, setSelectedSegmentId] = useState('');
  const [dateId, setDateId] = useState(defaultDateId ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [overbookPrompt, setOverbookPrompt] = useState<{
    segmentName: string;
    overMinutes: number;
    payload: {
      title: string;
      estimatedMinutes?: number;
      segment?: SegmentOption;
      dateId?: string;
    };
  } | null>(null);

  // Decide whether to show the segment picker
  const showPicker =
    !fixedSegment &&
    Array.isArray(segmentOptions) &&
    segmentOptions.length > 0;

  async function commitSubmission(payload: {
    title: string;
    estimatedMinutes?: number;
    segment?: SegmentOption;
    dateId?: string;
  }) {
    setSubmitting(true);
    try {
      await onSubmit(payload);
      setTitle('');
      setEstimatedMinutes(undefined);
      setSelectedSegmentId('');
      if (showDatePicker && defaultDateId) setDateId(defaultDateId);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || submitting) return;
    if (showDatePicker && !dateId) return;

    // Resolve the effective segment
    let effectiveSegment: SegmentOption | undefined;
    if (fixedSegment) {
      effectiveSegment = fixedSegment;
    } else if (showPicker && selectedSegmentId) {
      effectiveSegment = segmentOptions?.find((s) => s.id === selectedSegmentId);
    }

    const payload = {
      title: trimmed,
      estimatedMinutes,
      segment: effectiveSegment,
      ...(showDatePicker ? { dateId } : {}),
    };

    // Overbooking check — only when there's a segment AND an estimate AND a getter
    if (effectiveSegment && estimatedMinutes !== undefined && getExistingTasksForSegment) {
      const existing = getExistingTasksForSegment(effectiveSegment.id, dateId || undefined);
      const hypothetical = [
        ...existing,
        { estimatedMinutes } as SegmentTask,
      ];
      const capacity = getSegmentCapacity(effectiveSegment, hypothetical);
      if (capacity.isOverbooked) {
        setOverbookPrompt({
          segmentName: effectiveSegment.name,
          overMinutes: Math.abs(capacity.differenceMinutes),
          payload,
        });
        return;
      }
    }

    await commitSubmission(payload);
  }

  return (
    <>
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-2.5 rounded-2xl border border-border app-panel-fill p-3 shadow-sm"
      >
        {/* Title */}
        <input
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What do you want to get done?"
          className="h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
        />

        {/* Duration */}
        <DurationInput value={estimatedMinutes} onChange={setEstimatedMinutes} />

        {/* Secondary row: segment picker and/or date picker */}
        {(showPicker || showDatePicker) && (
          <div className="flex flex-col gap-2 sm:flex-row">
            {showDatePicker && (
              <div className="relative flex-1">
                <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <DateField
                  value={dateId}
                  min={minDateId}
                  onChange={(event) => setDateId(event.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background/70 pl-9 pr-3 text-sm text-foreground outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
                />
              </div>
            )}

            {showPicker && (
              <div className="relative flex-1">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <select
                  value={selectedSegmentId}
                  onChange={(event) => setSelectedSegmentId(event.target.value)}
                  className="h-10 w-full appearance-none rounded-xl border border-border bg-background/70 pl-9 pr-3 text-sm text-foreground outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
                >
                  <option value="">None — general task</option>
                  {segmentOptions?.map((seg) => (
                    <option key={seg.id} value={seg.id}>
                      {seg.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Submit */}
        <button
          type="submit"
          disabled={!title.trim() || (showDatePicker && !dateId) || submitting}
          className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-primary text-sm font-bold text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {submitLabel}
        </button>
      </form>

      <ConfirmDialog
        open={Boolean(overbookPrompt)}
        onOpenChange={(open) => { if (!open) setOverbookPrompt(null); }}
        title="Overbook time block?"
        description={
          overbookPrompt
            ? `This will overbook "${overbookPrompt.segmentName}" by ${overbookPrompt.overMinutes}m. Add the task anyway?`
            : undefined
        }
        confirmLabel="Add task anyway"
        onConfirm={() => {
          if (!overbookPrompt) return;
          const payload = overbookPrompt.payload;
          setOverbookPrompt(null);
          return commitSubmission(payload);
        }}
      />
    </>
  );
}
