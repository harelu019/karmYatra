import { format, parseISO } from 'date-fns';
import { BookOpen, ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useReflections } from '@/hooks/useReflections';

interface AccomplishmentsPanelProps {
  weekStartDate: string;
  weekEndDate: string;
  isOpen: boolean;
}

export function AccomplishmentsPanel({
  weekStartDate,
  weekEndDate,
  isOpen,
}: AccomplishmentsPanelProps) {
  const { reflections } = useReflections();
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  const entries = useMemo(
    () =>
      reflections
        .filter((entry) => entry.date >= weekStartDate && entry.date <= weekEndDate)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [reflections, weekStartDate, weekEndDate]
  );

  if (!isOpen) return null;

  return (
    <aside className="rounded-2xl border border-border/60 bg-background/45 p-3 backdrop-blur-xl md:sticky md:top-4">
      <div className="mb-3 flex items-center gap-2">
        <BookOpen className="h-4 w-4 text-primary" />
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary/80">
          This Week
        </p>
      </div>

      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">
          No accomplishments this week.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {entries.map((entry) => {
            const isExpanded = expandedDate === entry.date;
            const preview = entry.good || entry.improve || entry.wrong || 'Nothing logged';
            return (
              <button
                key={entry.date}
                type="button"
                onClick={() => setExpandedDate(isExpanded ? null : entry.date)}
                className="rounded-xl border border-border/50 bg-card/55 p-3 text-left transition-colors hover:bg-muted/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-foreground">
                    {format(parseISO(entry.date), 'EEE, MMM d')}
                  </p>
                  <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {preview}
                </p>
                {isExpanded && (
                  <div className="mt-2 space-y-1.5 border-t border-border/40 pt-2 text-xs text-muted-foreground">
                    <p><span className="font-bold text-foreground">Proud:</span> {entry.good || 'Nothing logged'}</p>
                    <p><span className="font-bold text-foreground">Improve:</span> {entry.improve || 'Nothing logged'}</p>
                    <p><span className="font-bold text-foreground">Wrong:</span> {entry.wrong || 'Nothing logged'}</p>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}

