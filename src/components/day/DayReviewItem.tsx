import { Children, cloneElement, isValidElement, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface DayReviewLayoutProps {
  size?: 'compact' | 'medium' | 'wide';
  style?: CSSProperties;
}

interface DayReviewItemProps extends DayReviewLayoutProps {
  title: string;
  notes?: string;
  detail?: ReactNode;
  marker?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

function itemSize({ title = '', notes, actions, size }: Partial<DayReviewItemProps>) {
  if (size) return size;
  const noteLength = notes?.trim().length ?? 0;
  return noteLength > 400 ? 'wide' : noteLength > 100 || title.length > 65 || actions ? 'medium' : 'compact';
}

export function DayReviewGrid({ children, className }: { children: ReactNode; className?: string }) {
  const cards = Children.toArray(children).filter(isValidElement<Partial<DayReviewItemProps>>);
  const layouts: { columns: number; rows: number }[] = [];
  const weights = cards.map((card) => {
    const size = itemSize(card.props);
    return size === 'wide' ? 3 : size === 'medium' ? 2 : 1;
  });
  // Small groups form an asymmetric mosaic without dense placement, which would
  // move later interactive cards ahead of earlier ones in visual reading order.
  for (let first = 0; first < cards.length; first += 3) {
    const count = Math.min(3, cards.length - first);
    const mirrored = Math.floor(first / 3) % 2 === 1;
    if (count === 1) {
      layouts.push({ columns: 12, rows: 1 });
    } else if (count === 2) {
      const lead = weights[first] === weights[first + 1] ? !mirrored : weights[first] > weights[first + 1];
      layouts.push({ columns: lead ? 8 : 4, rows: 1 }, { columns: lead ? 4 : 8, rows: 1 });
    } else if (weights[first + 2] > Math.max(weights[first], weights[first + 1])) {
      // A substantial final note stays wide, rather than being squeezed into a side tile.
      layouts.push({ columns: 6, rows: 1 }, { columns: 6, rows: 1 }, { columns: 12, rows: 1 });
    } else {
      const lead = weights[first] === weights[first + 1] ? !mirrored : weights[first] > weights[first + 1];
      layouts.push(
        { columns: lead ? 8 : 4, rows: lead ? 2 : 1 },
        { columns: lead ? 4 : 8, rows: lead ? 1 : 2 },
        { columns: 4, rows: 1 },
      );
    }
  }
  return <ul className={cn('day-review-bento', className)}>
    {cards.map((card, index) => cloneElement(card, {
      style: { ...card.props.style, '--review-bento-span': layouts[index].columns, '--review-bento-rows': layouts[index].rows } as CSSProperties,
    }))}
  </ul>;
}

export function DayReviewItem({ title, notes, detail, marker, actions, className, style, size: requestedSize }: DayReviewItemProps) {
  const noteLength = notes?.trim().length ?? 0;
  const size = itemSize({ title, notes, actions, size: requestedSize });
  return <li data-size={size} data-notes={noteLength > 0 || undefined}
    style={style}
    className={cn('day-review-bento-item min-w-0 max-w-full rounded-2xl border border-border/70 bg-muted/25 p-4', className)}>
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        {marker}
        <span className="min-w-0 break-words text-sm font-semibold">{title}</span>
      </div>
      {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
    </div>
    {notes?.trim() && <p className="mt-1 select-text whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{notes}</p>}
    {actions && <div className="mt-auto flex flex-wrap gap-1.5 pt-3">{actions}</div>}
  </li>;
}
