import { forwardRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { TaskTriageVisualTone } from '@/utils/dayClosurePresentation';

interface DayReviewItemProps {
  title: string;
  notes?: string;
  detail?: ReactNode;
  marker?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  completed?: boolean;
  completing?: boolean;
  reopening?: boolean;
  triage?: TaskTriageVisualTone;
  flipId?: string;
  flipGroup?: string;
}

export const DayReviewGrid = forwardRef<HTMLUListElement, { children: ReactNode; className?: string }>(
  function DayReviewGrid({ children, className }, ref) {
    return (
      <ul ref={ref} className={cn('day-review-bento', className)}>
        {children}
      </ul>
    );
  },
);

export function DayReviewItem({
  title,
  notes,
  detail,
  marker,
  actions,
  children,
  className,
  completed,
  completing,
  reopening,
  triage,
  flipId,
  flipGroup,
}: DayReviewItemProps) {
  const noteText = notes?.trim();
  const textLength = title.trim().length + (noteText?.length ?? 0);
  const size = children || textLength > 200 ? 'wide' : textLength > 64 ? 'medium' : 'compact';

  return (
    <li
      data-size={size}
      data-completed={completed || undefined}
      data-completing={completing || undefined}
      data-reopening={reopening || undefined}
      data-triage={!completed && !completing ? triage : undefined}
      data-flip-id={flipId}
      data-flip-group={flipGroup}
      className={cn(
        'day-review-bento-item neu-panel min-w-0 max-w-full rounded-2xl border border-border/70 bg-muted/25 p-3.5 sm:p-4',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-2.5 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_11rem] items-start gap-2">
          {marker && <span className="mt-0.5 flex shrink-0 items-center gap-1.5">{marker}</span>}
          <span
            className={cn(
              'completion-title min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-sm font-semibold leading-snug text-foreground',
              completed && 'line-through opacity-75',
            )}
          >
            {title}
          </span>
        </div>
        {detail && <span className="ml-auto shrink-0 text-xs leading-snug text-muted-foreground">{detail}</span>}
      </div>
      {noteText && (
        <p className="mt-1.5 select-text whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
          {notes}
        </p>
      )}
      {children}
      {actions && <div className="flex min-w-0 flex-wrap gap-1.5 pt-3">{actions}</div>}
    </li>
  );
}
