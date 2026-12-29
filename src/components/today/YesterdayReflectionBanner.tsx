import { JournalPrompts, JournalRatingRow } from '@/components/JournalPrompts';
import { journalForEntry, journalRatingScale } from '@/utils/journalMethods';
import { useId, useState, useMemo } from 'react';
import { CssCollapse } from '@/components/ui/css-motion';
import { format, subDays, parseISO } from 'date-fns';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Star,
} from 'lucide-react';
import { useReflections, ReflectionEntry } from '@/hooks/useReflections';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';

const STORAGE_COLLAPSED_KEY = 'lumina_yesterday_collapsed';

export function YesterdayReflectionBanner({ todayId: requestedTodayId }: { todayId?: string } = {}) {
  const briefId = useId();
  const { reflections, isLoaded } = useReflections();
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = requestedTodayId ?? dayCycle?.activeDayId ?? clockTodayId;

  // Remember collapsed/expanded state in localStorage. Default is EXPANDED (false) on first login.
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const stored = localStorage.getItem(STORAGE_COLLAPSED_KEY);
      return stored === 'true'; // false if not set (meaning expanded on first open)
    } catch {
      return false;
    }
  });

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem(STORAGE_COLLAPSED_KEY, String(next)); } catch {}
      return next;
    });
  };

  const yesterdayDateId = format(subDays(new Date(`${todayId}T12:00:00`), 1), 'yyyy-MM-dd');
  const yesterdayEntry: ReflectionEntry | undefined = useMemo(() => reflections
    .filter(entry => /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && entry.date < todayId)
    .sort((a, b) => b.date.localeCompare(a.date))[0], [reflections, todayId]);
  const ratingScale = journalRatingScale(yesterdayEntry);
  const isYesterday = yesterdayEntry?.date === yesterdayDateId;

  const journal = yesterdayEntry ? journalForEntry(yesterdayEntry) : null;
  const preview = journal?.answers.find(answer => answer.trim());

  if (!isLoaded && !yesterdayEntry) return null;

  const formattedDate = yesterdayEntry
    ? (() => {
        try {
          return format(parseISO(yesterdayEntry.date), 'EEEE, MMMM d');
        } catch {
          return yesterdayEntry.date;
        }
      })()
    : format(subDays(new Date(), 1), 'EEEE, MMMM d');

  const rating = yesterdayEntry?.rating || 0;

  return (
    <div className="w-full">
      <div className="overflow-hidden rounded-xl border border-border/70 app-panel-fill shadow-sm transition-all sm:rounded-2xl">
        {/* Header Ribbon (always visible) */}
        <button type="button" aria-expanded={!isCollapsed} aria-controls={briefId}
          onClick={toggleCollapse}
          className="flex w-full cursor-pointer select-none items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/30 sm:px-5 sm:py-3"
        >
          <span className="flex min-w-0 items-center gap-2 overflow-hidden sm:gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary sm:h-7 sm:w-7 sm:rounded-xl">
              <BookOpen className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </span>
            <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <span className="whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-muted-foreground sm:text-xs">
                {isYesterday ? "Yesterday's Brief" : 'Last Brief'}
              </span>
              <span className="hidden text-xs text-muted-foreground sm:inline">•</span>
              <span className="hidden truncate text-xs font-semibold text-foreground sm:inline">
                {formattedDate}
              </span>
            </span>
          </span>

          <span className="flex shrink-0 items-center gap-2">
            {isCollapsed && rating > 0 && (
              <span className="flex shrink-0 items-center gap-0.5" aria-label={`Rated ${rating} of ${ratingScale}`}>
                {Array.from({ length: ratingScale }).map((_, i) => (
                  <Star
                    key={i}
                    className={`h-3 w-3 ${
                      i < rating
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-muted-foreground/30'
                    }`}
                  />
                ))}
              </span>
            )}
            {isCollapsed && preview && (
              <span className="hidden max-w-[200px] truncate text-xs italic text-muted-foreground sm:max-w-xs md:inline">
                "{preview}"
              </span>
            )}
            <span className="flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] font-semibold text-primary/90 sm:gap-1 sm:text-xs">
              <span>{isCollapsed ? 'Expand' : 'Collapse'}</span>
              {isCollapsed ? <ChevronDown className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <ChevronUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
            </span>
          </span>
        </button>

        {/* Collapsible Content */}
        <CssCollapse open={!isCollapsed}>
          <div id={briefId} className="border-t border-border/50">
            {journal ? (
              <div className="space-y-2 p-2.5 sm:space-y-3 sm:p-5">
                <JournalPrompts content={journal} />
                {rating > 0 && ratingScale !== 0 && <JournalRatingRow value={rating} max={ratingScale} />}
              </div>
            ) : (
              <div className="p-4 text-center text-xs text-muted-foreground sm:p-6">
                No earlier journal entries yet. Your latest previous brief will appear here.
              </div>
            )}
          </div>
        </CssCollapse>
      </div>
    </div>
  );
}
