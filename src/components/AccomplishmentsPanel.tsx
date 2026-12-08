import { journalFields } from '@/utils/journalMethods';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useSettings } from '@/context/SettingsContext';
import { totalChillSeconds } from '@/utils/chillTime';
import { getReviewDayBounds } from '@/utils/dayReviewSummary';
import { format, parseISO } from 'date-fns';
import { BookOpen, ChevronDown, Timer, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useReflections } from '@/hooks/useReflections';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useCategories } from '@/hooks/useCategories';
import { buildCategoryLookupIndex, resolveCategoryReference } from '@/utils/categoryResolution';
import { formatDurationSeconds, getFocusDateId } from '@/utils/focusTime';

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
  const { reflections, acquireFullHistory: acquireReflectionsHistory } = useReflections();
  const { sessions, acquireFullHistory: acquireFocusHistory } = useFocusSessions();
  const { allCategories } = useCategories();
  useEffect(() => {
    if (!isOpen) return;
    const leases = [acquireReflectionsHistory(), acquireFocusHistory()];
    void Promise.all(leases.map((lease) => lease.promise));
    return () => leases.forEach((lease) => lease.release());
  }, [isOpen, acquireReflectionsHistory, acquireFocusHistory]);
  const { sessions: chillSessions } = useChillSessions();
  const { settings } = useSettings();
  const chillTotal = totalChillSeconds(chillSessions, getReviewDayBounds(weekStartDate, settings.dayBoundaryHour)[0], getReviewDayBounds(weekEndDate, settings.dayBoundaryHour)[1]);
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  const entries = useMemo(
    () =>
      reflections
        .filter((entry) => entry.date >= weekStartDate && entry.date <= weekEndDate)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [reflections, weekStartDate, weekEndDate]
  );

  const weekFocusSessions = useMemo(() => {
    return sessions.filter((s) => {
      const dateId = getFocusDateId(s.startedAt, 4);
      return dateId >= weekStartDate && dateId <= weekEndDate && s.phase === 'focus';
    });
  }, [sessions, weekStartDate, weekEndDate]);

  const totalFocusSec = useMemo(
    () => weekFocusSessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0),
    [weekFocusSessions]
  );

  const subjectBreakdown = useMemo(() => {
    const categoryIndex = buildCategoryLookupIndex(allCategories);
    const map = new Map<string, { label: string; color: string; seconds: number }>();
    weekFocusSessions.forEach((s) => {
      const resolved = resolveCategoryReference(s, categoryIndex);
      const existing = map.get(resolved.key);
      if (existing) {
        existing.seconds += s.durationSeconds;
      } else {
        map.set(resolved.key, {
          label: resolved.displayLabel,
          color: resolved.color,
          seconds: s.durationSeconds,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.seconds - a.seconds);
  }, [weekFocusSessions, allCategories]);

  if (!isOpen) return null;

  return (
    <aside className="rounded-2xl border border-border/60 app-panel-fill p-3 md:sticky md:top-4 flex flex-col gap-3">
      {chillTotal > 0 && <div className="flex items-center justify-between gap-2 rounded-xl border border-teal-600/25 bg-teal-500/5 p-3 text-xs">
        <span className="font-semibold text-teal-700 dark:text-teal-300">Break Time</span><span className="tabular-nums">{chillTotal < 60 ? `${chillTotal}s` : formatDurationSeconds(chillTotal)}</span>
      </div>}
      {totalFocusSec > 0 && (
        <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold text-primary uppercase tracking-wider">
              <Timer className="h-3.5 w-3.5" />
              Focus Time
            </span>
            <span className="text-xs font-bold text-foreground tabular-nums">
              {formatDurationSeconds(totalFocusSec)}
            </span>
          </div>

          <p className="text-[11px] text-muted-foreground">
            {weekFocusSessions.length} sessions logged across this review week.
          </p>

          {subjectBreakdown.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-primary/10">
              {subjectBreakdown.map((item) => (
                <span
                  key={item.label}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-card border border-border/50 text-[10px] font-medium text-foreground"
                >
                  <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="font-bold">{item.label}:</span>
                  <span className="tabular-nums">{formatDurationSeconds(item.seconds)}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div>
        <div className="mb-3 flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary/80">
            This Week Reflections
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
            const fields = journalFields(entry);
            const preview = fields.find(field => field.text.trim())?.text || 'Nothing logged';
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
                    {fields.map((field, index) => <p key={index}><span className="font-bold text-foreground">{field.heading}</span> {field.text || 'No response'}</p>)}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
      </div>
    </aside>
  );
}

