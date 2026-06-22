import { format, parseISO } from "date-fns";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReflectionEntry } from "@/hooks/useReflections";

interface EntryDetailModalProps {
  entry: ReflectionEntry | null;
  isOpen: boolean;
  onClose: () => void;
}

const sections = [
  {
    key: "wrong" as const,
    icon: "⚠️",
    label: "What Went Wrong",
    textClass: "text-rose-600 dark:text-rose-400",
    bgClass: "bg-rose-50/60 dark:bg-rose-950/30",
    borderClass: "border-rose-200/60 dark:border-rose-900/50",
    borderLeft: "border-l-rose-500 dark:border-l-rose-400",
  },
  {
    key: "good" as const,
    icon: "✨",
    label: "What Went Good",
    textClass: "text-amber-600 dark:text-amber-400",
    bgClass: "bg-amber-50/60 dark:bg-amber-950/30",
    borderClass: "border-amber-200/60 dark:border-amber-900/50",
    borderLeft: "border-l-amber-500 dark:border-l-amber-400",
  },
  {
    key: "improve" as const,
    icon: "🚀",
    label: "What to Improve",
    textClass: "text-emerald-600 dark:text-emerald-400",
    bgClass: "bg-emerald-50/60 dark:bg-emerald-950/30",
    borderClass: "border-emerald-200/60 dark:border-emerald-900/50",
    borderLeft: "border-l-emerald-500 dark:border-l-emerald-400",
  },
];

export function EntryDetailModal({ entry, isOpen, onClose }: EntryDetailModalProps) {
  if (!entry) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[92vw] max-w-xl rounded-2xl p-0 overflow-hidden border bg-background shadow-2xl gap-0">
        {/* Header */}
        <DialogHeader className="px-6 pt-6 pb-5 border-b border-border/50">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xl">🌙</span>
            <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Journal Entry
            </span>
          </div>
          <DialogTitle className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            {format(parseISO(entry.date), "EEEE, MMMM d, yyyy")}
          </DialogTitle>
        </DialogHeader>

        {/* Sections */}
        <div className="overflow-y-auto max-h-[60vh] px-6 py-6 flex flex-col gap-4">
          {sections.map((s) => {
            const text = entry[s.key];
            return (
              <div
                key={s.key}
                className={`rounded-xl border border-l-4 p-4 ${s.bgClass} ${s.borderClass} ${s.borderLeft}`}
              >
                <div className={`flex items-center gap-2 mb-3 text-sm font-bold uppercase tracking-wider ${s.textClass}`}>
                  <span>{s.icon}</span>
                  <span>{s.label}</span>
                </div>
                <p className="text-[15px] leading-relaxed text-foreground whitespace-pre-wrap">
                  {text || (
                    <span className="text-muted-foreground/60 italic text-sm">Nothing logged.</span>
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
