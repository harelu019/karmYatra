import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface DayReviewItemProps {
  title: string;
  notes?: string;
  detail?: ReactNode;
  marker?: ReactNode;
  actions?: ReactNode;
  className?: string;
  completed?: boolean;
}

export function DayReviewGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn('day-review-bento', className)}>{children}</ul>;
}

export function DayReviewItem({ title, notes, detail, marker, actions, className, completed }: DayReviewItemProps) {
  const noteText = notes?.trim();
  const textLength = title.trim().length + (noteText?.length ?? 0);
  const size = textLength > 200 ? 'wide' : textLength > 64 ? 'medium' : 'compact';
  return <li data-size={size} data-completed={completed || undefined}
    className={cn('day-review-bento-item min-w-0 max-w-full rounded-2xl border border-border/70 bg-muted/25 p-4', className)}>
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        {marker}
        <span className={cn("min-w-0 break-words text-sm font-semibold", completed && "line-through")}>{title}</span>
      </div>
      {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
    </div>
    {noteText && <p className="mt-1 select-text whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{notes}</p>}
    {actions && <div className="mt-auto flex min-w-0 flex-wrap gap-1.5 pt-3">{actions}</div>}
  </li>;
}
