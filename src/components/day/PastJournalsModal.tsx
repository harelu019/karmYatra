import { useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { BookOpen, ChevronRight, LoaderCircle, Star } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import { JournalPrompts, JournalRatingRow } from '@/components/JournalPrompts';
import { useReflections, type ReflectionEntry } from '@/hooks/useReflections';
import { journalFields, journalForEntry, journalRatingScale } from '@/utils/journalMethods';
import { cn } from '@/lib/utils';

interface PastJournalsModalProps {
  isOpen: boolean;
  onClose: () => void;
  todayId: string;
  initialDateId?: string | null;
}

function formatEntryDate(dateId: string, pattern: string): string {
  try {
    return format(parseISO(dateId), pattern);
  } catch {
    return dateId;
  }
}

export function PastJournalsModal({
  isOpen,
  onClose,
  todayId,
  initialDateId,
}: PastJournalsModalProps) {
  const {
    reflections,
    isLoaded,
    hasOlderEntries,
    loadingOlderEntries,
    loadOlderEntries,
  } = useReflections();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDateId, setSelectedDateId] = useState<string | null>(initialDateId ?? null);

  const pastEntries = useMemo<ReflectionEntry[]>(() => {
    return reflections
      .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && entry.date < todayId)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [reflections, todayId]);

  const filteredEntries = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return pastEntries;
    return pastEntries.filter((entry) => {
      const longDate = formatEntryDate(entry.date, 'EEEE, MMMM d, yyyy').toLowerCase();
      if (entry.date.toLowerCase().includes(query) || longDate.includes(query)) return true;
      const fields = journalFields(entry);
      return fields.some(
        (field) =>
          field.heading.toLowerCase().includes(query) ||
          field.text.toLowerCase().includes(query),
      );
    });
  }, [pastEntries, searchQuery]);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      return;
    }
    if (initialDateId && pastEntries.some((entry) => entry.date === initialDateId)) {
      setSelectedDateId(initialDateId);
    } else {
      setSelectedDateId(pastEntries[0]?.date ?? null);
    }
  }, [isOpen, initialDateId, pastEntries]);

  useEffect(() => {
    if (!isOpen) return;
    if (filteredEntries.length === 0) {
      setSelectedDateId(null);
      return;
    }
    if (!selectedDateId || !filteredEntries.some((entry) => entry.date === selectedDateId)) {
      setSelectedDateId(filteredEntries[0].date);
    }
  }, [isOpen, filteredEntries, selectedDateId]);

  const activeEntry = useMemo(
    () => filteredEntries.find((entry) => entry.date === selectedDateId) ?? filteredEntries[0] ?? null,
    [filteredEntries, selectedDateId],
  );
  const activeJournal = activeEntry ? journalForEntry(activeEntry) : null;
  const activeRating = activeEntry?.rating ?? 0;
  const activeRatingScale = activeEntry ? journalRatingScale(activeEntry) : 0;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-4xl flex-col gap-0 overflow-hidden rounded-3xl border border-border/80 bg-card/95 p-0 shadow-2xl">
        <DialogHeader className="shrink-0 border-b border-border/60 px-3.5 py-3 pr-10 text-left sm:px-6 sm:py-4 sm:pr-12">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary sm:h-10 sm:w-10 sm:rounded-2xl">
                <BookOpen className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
              </span>
              <div>
                <DialogTitle className="font-serif text-base font-semibold text-foreground sm:text-xl">
                  Past Journals
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-[11px] text-muted-foreground tabular-nums sm:text-xs">
                  {pastEntries.length === 0
                    ? 'Reflections from previous days appear here'
                    : `${pastEntries.length} past ${pastEntries.length === 1 ? 'entry' : 'entries'} loaded`}
                </DialogDescription>
              </div>
            </div>
            <WorkspaceSearchInput
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder="Search past entries or dates…"
              aria-label="Search past journals"
              variant="compact"
              containerClassName="w-full sm:w-64"
            />
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[270px_minmax(0,1fr)]">
          {/* Date navigation rail */}
          <div className="flex max-h-52 flex-col border-b border-border/60 md:max-h-none md:border-b-0 md:border-r">
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
              {!isLoaded && pastEntries.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Loading entries…</span>
                </div>
              ) : filteredEntries.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                  {searchQuery.trim()
                    ? 'No past journals match your search.'
                    : 'No earlier journal entries saved yet.'}
                </p>
              ) : (
                filteredEntries.map((entry) => {
                  const selected = activeEntry?.date === entry.date;
                  const snippet = journalFields(entry).find((f) => f.text.trim())?.text.trim() ?? '';
                  const scale = journalRatingScale(entry);
                  const rating = entry.rating ?? 0;

                  return (
                    <button
                      key={entry.date}
                      type="button"
                      onClick={() => setSelectedDateId(entry.date)}
                      aria-current={selected ? 'date' : undefined}
                      className={cn(
                        'w-full rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        selected
                          ? 'border-primary/40 bg-primary/10 text-foreground'
                          : 'border-transparent hover:bg-muted/50 text-foreground',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold tabular-nums truncate">
                          {formatEntryDate(entry.date, 'EEE, MMM d, yyyy')}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {rating > 0 && scale > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                              <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                              {rating}/{scale}
                            </span>
                          )}
                          {selected && <ChevronRight className="h-3.5 w-3.5 text-primary" aria-hidden="true" />}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {snippet || 'Rated reflection'}
                      </p>
                    </button>
                  );
                })
              )}
            </div>

            {hasOlderEntries && (
              <div className="shrink-0 border-t border-border/60 p-2.5">
                <button
                  type="button"
                  disabled={loadingOlderEntries}
                  onClick={() => void loadOlderEntries()}
                  className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-border/70 bg-background/60 px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                >
                  {loadingOlderEntries && <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  <span>{loadingOlderEntries ? 'Loading older…' : 'Load older entries'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Reading pane */}
          <div className="min-h-0 overflow-y-auto p-3 sm:p-6">
            {activeEntry && activeJournal ? (
              <article className="space-y-3 sm:space-y-5">
                <header className="border-b border-border/50 pb-2.5 sm:pb-4">
                  <h3 className="font-serif text-sm font-semibold text-foreground sm:text-lg">
                    {formatEntryDate(activeEntry.date, 'EEEE, MMMM d, yyyy')}
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                    {activeJournal.method.name}
                    <span aria-hidden="true"> · </span>
                    <span>{activeJournal.answers.filter((a) => a.trim()).length} of {activeJournal.method.prompts.length} answered</span>
                    {activeRating > 0 && activeRatingScale > 0 && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-medium text-amber-600 dark:text-amber-400">
                          {activeRating}/{activeRatingScale} stars
                        </span>
                      </>
                    )}
                  </p>
                </header>

                <JournalPrompts content={activeJournal} />

                {activeRating > 0 && activeRatingScale !== 0 && (
                  <div className="border-t border-border/50 pt-4">
                    <JournalRatingRow value={activeRating} max={activeRatingScale} />
                  </div>
                )}
              </article>
            ) : (
              <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center">
                <BookOpen className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">
                  {searchQuery.trim() ? 'No matching journal entry' : 'Select a day to read'}
                </p>
                <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                  {hasOlderEntries
                    ? 'Try clearing your search or load older entries from the archive rail.'
                    : 'Your saved evening and daily journals will appear here.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
