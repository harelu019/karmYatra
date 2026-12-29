import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { CssCollapse } from '@/components/ui/css-motion';
import { cn } from '@/lib/utils';

export type DayReviewSectionTone = 'neutral' | 'primary' | 'sky' | 'amber' | 'rose' | 'emerald';

const ICON_TONE_CLASSES: Record<DayReviewSectionTone, string> = {
  neutral: 'bg-muted/70 text-muted-foreground border-border/60',
  primary: 'bg-primary/12 text-primary border-primary/25',
  sky: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  amber: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  rose: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  emerald: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
};

export interface DayReviewSectionProps {
  title: string;
  icon?: LucideIcon;
  /** Compact live summary displayed in the header while collapsed or open. */
  summary?: ReactNode;
  /** Optional legacy numeric count appended when no summary string is passed. */
  count?: number;
  badge?: ReactNode;
  tone?: DayReviewSectionTone;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  busy?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Collapsible Day Closure section card. Starts collapsed by default (`defaultOpen = false`)
 * so users scan live summaries quickly and expand only the areas they want to review.
 */
export function DayReviewSection({
  title,
  icon: Icon,
  summary,
  count,
  badge,
  tone = 'neutral',
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  busy = false,
  className,
  children,
}: DayReviewSectionProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;
  const contentId = useId();
  const headingId = useId();

  const toggle = () => {
    if (busy) return;
    const next = !isOpen;
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  return (
    <section
      aria-labelledby={headingId}
      data-state={isOpen ? 'open' : 'closed'}
      data-tone={tone}
      className={cn(
        'day-review-section-card neu-panel rounded-2xl border border-border/65 bg-card/70 transition-colors',
        className,
      )}
    >
      <button
        id={headingId}
        type="button"
        disabled={busy}
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={toggle}
        className="day-review-section-trigger group flex min-h-[44px] w-full items-center justify-between gap-2 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:min-h-[52px] sm:gap-3 sm:px-4 sm:py-2.5"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          {Icon && (
            <span
              aria-hidden="true"
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors sm:h-8 sm:w-8 sm:rounded-xl',
                ICON_TONE_CLASSES[tone],
              )}
            >
              <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 sm:gap-x-2">
              <span className="text-[13px] font-semibold tracking-tight text-foreground sm:text-sm">{title}</span>
              {badge}
              {summary === undefined && count !== undefined && (
                <span className="font-mono text-[11px] font-medium tabular-nums text-muted-foreground sm:text-xs">
                  {count}
                </span>
              )}
            </div>
            {summary !== undefined && (
              <p className="mt-0.5 truncate text-[11px] font-normal tabular-nums text-muted-foreground sm:text-xs">
                {summary}
              </p>
            )}
          </div>
        </div>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
            isOpen && 'rotate-180 text-foreground',
          )}
        />
      </button>

      <CssCollapse open={isOpen}>
        <div
          id={contentId}
          className="border-t border-border/45 px-2.5 pb-3 pt-2.5 sm:px-4 sm:pb-4 sm:pt-3.5"
        >
          <div className="space-y-2 sm:space-y-3">{children}</div>
        </div>
      </CssCollapse>
    </section>
  );
}
