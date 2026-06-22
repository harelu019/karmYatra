import { format, parseISO } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ReflectionEntry } from "@/hooks/useReflections";

interface EntryDetailModalProps {
  entry: ReflectionEntry | null;
  isOpen: boolean;
  onClose: () => void;
}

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
  entry,
  isOpen,
  onClose,
}: EntryDetailModalProps) {
  if (!entry) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[92vw] max-w-lg rounded-3xl p-0 overflow-hidden border border-border/60 bg-background shadow-2xl gap-0">
        {/* Header */}
        <DialogHeader className="px-6 pt-6 pb-5 border-b border-border/50 bg-card">
          <div className="flex items-center gap-2.5 mb-2">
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
          <DialogTitle className="text-xl sm:text-2xl font-bold tracking-tight text-foreground font-serif">
            {format(parseISO(entry.date), "EEEE, MMMM d")}
            <span className="text-muted-foreground font-normal text-lg sm:text-xl">
              {" · "}
              {format(parseISO(entry.date), "yyyy")}
            </span>
          </DialogTitle>
        </DialogHeader>

        {/* Sections */}
        <div className="overflow-y-auto max-h-[62vh] px-5 py-5 flex flex-col gap-3.5">
          {sections.map((s) => {
            const text = entry[s.key];
            return (
              <div
                key={s.key}
                className={`rounded-2xl border border-l-[4px] p-4 ${s.bgClass} ${s.borderClass} ${s.borderLeft}`}
              >
                <div
                  className={`flex items-center gap-2 mb-2.5 ${s.textClass}`}
                >
                  <span className="text-base">{s.emoji}</span>
                  <span className="text-xs font-bold uppercase tracking-[0.1em]">
                    {s.label}
                  </span>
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
