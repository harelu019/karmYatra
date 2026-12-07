import { JournalPrompts } from '@/components/JournalPrompts';
import { DayDrilldownModal } from '@/components/analysis/DayDrilldownModal';
import { journalForEntry, journalRatingScale, parseJournal } from '@/utils/journalMethods';
import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { format, parseISO } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ReflectionEntry } from "@/hooks/useReflections";
import { DayRating } from "@/components/DayRating";
import { Clock, Star } from "lucide-react";

interface EntryDetailModalProps {
  anchorElement?: HTMLElement | null;
  entry: ReflectionEntry | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdateEntry?: (entry: ReflectionEntry) => Promise<void>;
  onOpenDayTimeline?: (dateId: string) => void;
}

const favKeyMap = {
  wrong: "favoriteWrong" as const,
  improve: "favoriteImprove" as const,
  good: "favoriteGood" as const,
};

const sections = [
  {
    key: "wrong" as const,
    emoji: "💭",
    label: "Where I Fell Short",
    textClass: "text-rose-600 dark:text-rose-400",
    bgClass: "bg-rose-50/60 dark:bg-rose-950/30",
    borderClass: "border-rose-200/60 dark:border-rose-900/50",
    borderLeft: "border-l-rose-500 dark:border-l-rose-400",
  },
  {
    key: "improve" as const,
    emoji: "🌱",
    label: "Tomorrow's Intentions",
    textClass: "text-emerald-600 dark:text-emerald-400",
    bgClass: "bg-emerald-50/60 dark:bg-emerald-950/30",
    borderClass: "border-emerald-200/60 dark:border-emerald-900/50",
    borderLeft: "border-l-emerald-500 dark:border-l-emerald-400",
  },
  {
    key: "good" as const,
    emoji: "⭐",
    label: "What I'm Proud Of",
    textClass: "text-amber-600 dark:text-amber-400",
    bgClass: "bg-amber-50/60 dark:bg-amber-950/30",
    borderClass: "border-amber-200/60 dark:border-amber-900/50",
    borderLeft: "border-l-amber-500 dark:border-l-amber-400",
  },
];

export function EntryDetailModal({
  entry: requestedEntry,
  anchorElement,
  isOpen,
  onClose,
  onUpdateEntry,
  onOpenDayTimeline,
}: EntryDetailModalProps) {
  const entry = useExitRetainedValue(isOpen ? requestedEntry : null);
  if (!entry) return null;

  // Archive entries open the canonical full-day view. Flashback keeps its
  // journal reader because it supplies an explicit timeline transition.
  if (!onOpenDayTimeline) {
    return <DayDrilldownModal dateId={isOpen ? entry.date : null} onClose={onClose} />;
  }

  const savedJournal = parseJournal(entry.journal);
  const ratingScale = journalRatingScale(entry);

  const handleToggleWholeFavorite = async () => {
    if (!entry || !onUpdateEntry) return;
    const updated = {
      ...entry,
      favorite: !entry.favorite,
    };
    await onUpdateEntry(updated);
  };

  const handleToggleSegmentFavorite = async (key: "wrong" | "improve" | "good") => {
    if (!entry || !onUpdateEntry) return;
    const favKey = favKeyMap[key];
    const updated = {
      ...entry,
      [favKey]: !entry[favKey],
    };
    await onUpdateEntry(updated);
  };

  const handleRatingChange = async (rating: number) => {
    if (!entry || !onUpdateEntry) return;
    await onUpdateEntry({ ...entry, rating });
  };

  return (
    <Dialog open={isOpen && Boolean(requestedEntry)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} anchorElement={anchorElement} className="app-popup-surface w-[92vw] max-w-lg rounded-3xl p-0 overflow-hidden border border-border/60 bg-background shadow-2xl gap-0 max-h-[88vh] flex flex-col">
        {/* Header */}
        <DialogHeader className="px-6 pt-6 pb-5 border-b border-border/50 bg-card shrink-0">
          <div className="flex items-center justify-between gap-2.5 mb-2 w-full">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-primary flex items-center justify-center shadow-sm shadow-primary/30">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 22 22"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M11 1.5 L12.8 8 L19.5 6.5 L14.8 11.2 L17.8 18 L11.5 14.8 L8 20 L7.7 13 L1 12.8 L6.2 8.8 L3.8 2.5 L9.8 6.2 Z"
                    fill="white"
                    fillOpacity="0.95"
                  />
                </svg>
              </div>
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Reflection Entry
              </span>
            </div>

            {onUpdateEntry && (
              <button
                onClick={handleToggleWholeFavorite}
                className="p-2 rounded-xl hover:bg-muted text-muted-foreground transition-colors shrink-0 ml-auto mr-8"
                title={entry.favorite ? "Remove from favourites" : "Add to favourites"}
              >
                <Star
                  className={`w-4.5 h-4.5 transition-[transform,color] ${
                    entry.favorite
                      ? "fill-amber-400 text-amber-500 scale-110"
                      : "text-muted-foreground/60 hover:text-muted-foreground"
                  }`}
                />
              </button>
            )}
          </div>
          <DialogTitle className="text-xl sm:text-2xl font-bold tracking-tight text-foreground font-serif">
            {format(parseISO(entry.date), "EEEE, MMMM d")}
            <span className="text-muted-foreground font-normal text-lg sm:text-xl">
              {" · "}
              {format(parseISO(entry.date), "yyyy")}
            </span>
          </DialogTitle>
          {onUpdateEntry && ratingScale !== 0 && (
            <div className="flex items-center justify-center pt-3">
              <DayRating max={ratingScale} value={entry.rating ?? 0} onChange={handleRatingChange} size="lg" />
            </div>
          )}
          {onOpenDayTimeline && (
            <div className="flex items-center justify-center pt-2.5">
              <button
                type="button"
                onClick={() => onOpenDayTimeline(entry.date)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/15"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Inspect Day Timeline &amp; Habits</span>
              </button>
            </div>
          )}
        </DialogHeader>

        {/* Sections */}
        <div className="overflow-y-auto flex-1 px-5 py-5 flex flex-col gap-3.5">
          {savedJournal ? <JournalPrompts content={journalForEntry(entry)} /> : sections.map((s) => {
            const text = entry[s.key];
            const isFav = !!entry[favKeyMap[s.key]];

            return (
              <div
                key={s.key}
                className={`rounded-2xl border border-l-[4px] p-4 ${s.bgClass} ${s.borderClass} ${s.borderLeft}`}
              >
                <div className="flex items-center justify-between mb-2.5 w-full">
                  <div
                    className={`flex items-center gap-2 ${s.textClass}`}
                  >
                    <span className="text-base">{s.emoji}</span>
                    <span className="text-xs font-bold uppercase tracking-[0.1em]">
                      {s.label}
                    </span>
                  </div>

                  {text && onUpdateEntry && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleSegmentFavorite(s.key);
                      }}
                      className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground transition-colors shrink-0"
                      title={isFav ? "Remove from favourites" : "Add to favourites"}
                    >
                      <Star
                        className={`w-3.5 h-3.5 transition-[transform,color] ${
                          isFav
                            ? "fill-amber-400 text-amber-500 scale-110"
                            : "text-muted-foreground/45 hover:text-muted-foreground"
                        }`}
                      />
                    </button>
                  )}
                </div>
                <p className="text-[15px] leading-relaxed text-foreground whitespace-pre-wrap">
                  {text || (
                    <span className="text-muted-foreground/55 italic text-sm">
                      Nothing logged for this.
                    </span>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
