import { DateField } from '@/components/ui/date-field';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import * as React from "react";
import { X, Check, Coffee, Timer, Star } from "lucide-react";
import { format } from "date-fns";
import { FocusMode } from "@/types/focus";
import type { ChillSession } from "@/types/chill";
import { NewFocusSessionInput } from "@/hooks/useFocusSessions";
import { useCategories } from "@/hooks/useCategories";
import { useSettings } from "@/context/SettingsContext";
import { useTasks } from "@/hooks/useTasks";
import { resolveDefaultFocusCategory } from "@/utils/categoryResolution";
import { makeChillRecord } from "@/utils/chillTime";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface ManualSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (session: NewFocusSessionInput) => Promise<string>;
  onSaveBreak?: (session: ChillSession) => void | Promise<void>;
  defaultDateId?: string;
  defaultTime?: string;
  defaultKind?: 'focus' | 'break';
  anchorElement?: HTMLElement | null;
}

export function ManualSessionModal({
  isOpen,
  onClose,
  onSave,
  onSaveBreak,
  defaultDateId,
  defaultTime,
  defaultKind = 'focus',
  anchorElement,
}: ManualSessionModalProps) {
  const { allTasks } = useTasks();
  const { categories } = useCategories();
  const { settings } = useSettings();

  const defaultCat = React.useMemo(
    () => resolveDefaultFocusCategory(settings.defaultSubject, categories),
    [settings.defaultSubject, categories],
  );

  const [sessionKind, setSessionKind] = React.useState<'focus' | 'break'>(defaultKind);
  const [date, setDate] = React.useState(() => defaultDateId || format(new Date(), "yyyy-MM-dd"));
  const [time, setTime] = React.useState(() => defaultTime || format(new Date(), "HH:mm"));
  const [durationMins, setDurationMins] = React.useState(45);
  const [mode, setMode] = React.useState<FocusMode>("pomodoro");
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<string>(() => defaultCat?.id ?? "");
  const [taskId, setTaskId] = React.useState<string>("");
  const [rating, setRating] = React.useState<number>(4);
  const [notes, setNotes] = React.useState<string>("");
  const [error, setError] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!isOpen) return;
    setSessionKind(onSaveBreak ? defaultKind : 'focus');
    setDate(defaultDateId || format(new Date(), "yyyy-MM-dd"));
    setTime(defaultTime || format(new Date(), "HH:mm"));
    setDurationMins(defaultKind === 'break' ? 15 : 45);
    setSelectedCategoryId(defaultCat?.id ?? "");
    setTaskId("");
    setRating(4);
    setNotes("");
    setError("");
  }, [isOpen, defaultDateId, defaultTime, defaultKind, defaultCat?.id, onSaveBreak]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!Number.isFinite(durationMins) || durationMins <= 0 || durationMins > 720) {
      setError("Enter a duration between 1 and 720 minutes.");
      return;
    }

    const [year, month, day] = date.split("-").map(Number);
    const [hours, minutes] = (time || "12:00").split(":").map(Number);

    if (!year || !month || !day || Number.isNaN(hours) || Number.isNaN(minutes)) {
      setError("Please enter a valid date and time.");
      return;
    }

    const startDateTime = new Date(year, month - 1, day, hours, minutes, 0, 0);
    if (!Number.isFinite(startDateTime.getTime())) {
      setError("Invalid date or time selected.");
      return;
    }

    const endDateTime = new Date(startDateTime.getTime() + durationMins * 60 * 1000);
    if (endDateTime.getTime() > Date.now() + 60_000) {
      setError("Manual sessions cannot end in the future.");
      return;
    }

    setSubmitting(true);
    try {
      if (sessionKind === 'break' && onSaveBreak) {
        const trimmedNotes = notes.trim();
        const record = makeChillRecord(
          `manual_break_${startDateTime.getTime()}_${Math.random().toString(36).slice(2, 6)}`,
          startDateTime.getTime(),
          endDateTime.getTime(),
          'timer',
          trimmedNotes,
          undefined,
          rating,
          trimmedNotes || undefined,
          durationMins * 60,
        );
        if (!record) {
          setError("Could not build a valid Break record for this time.");
          setSubmitting(false);
          return;
        }
        await onSaveBreak(record);
        toast.success("Break session logged to Schedule");
        onClose();
        return;
      }

      const linked = allTasks.find((t) => t.id === taskId);
      const chosenCategory = categories.find((c) => c.id === selectedCategoryId) ?? null;

      await onSave({
        mode,
        phase: "focus",
        startedAt: startDateTime.toISOString(),
        endedAt: endDateTime.toISOString(),
        durationSeconds: durationMins * 60,
        targetDurationSeconds: durationMins * 60,
        completed: true,
        taskId: linked ? linked.id : null,
        taskTitle: linked ? linked.title : null,
        segmentId: linked ? linked.segmentId : null,
        segmentName: linked ? linked.segmentName : null,
        categoryId: chosenCategory?.id ?? null,
        subject: chosenCategory?.name ?? null,
        notes: notes.trim() || undefined,
        rating,
        isManual: true,
      });

      toast.success("Focus session logged to Schedule & Stats");
      onClose();
    } catch (err: unknown) {
      console.error("[ManualSessionModal] Error logging session:", err);
      const msg = err instanceof Error ? err.message : "Failed to log session";
      setError(msg);
      toast.error(`Failed to log session: ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  const activeTasks = React.useMemo(
    () => allTasks.filter((t) => !t.deletedAt && t.status !== 'dropped'),
    [allTasks],
  );

  return (
    <Dialog open={isOpen} onOpenChange={(nextOpen) => { if (!nextOpen && !submitting) onClose(); }}>
      <DialogContent
        contextual
        hideClose
        anchorElement={anchorElement}
        style={{ '--contextual-max-width': '480px' } as React.CSSProperties}
        className="flex max-h-[calc(100dvh-2rem)] w-[min(94vw,480px)] flex-col overflow-hidden rounded-2xl border border-border/80 p-0 shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-muted/20 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
              sessionKind === 'break'
                ? "bg-teal-500/12 text-teal-600 dark:bg-teal-400/15 dark:text-teal-300"
                : "bg-primary/12 text-primary",
            )}>
              {sessionKind === 'break' ? <Coffee className="h-4 w-4" aria-hidden="true" /> : <Timer className="h-4 w-4" aria-hidden="true" />}
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-semibold leading-tight text-foreground">
                Log session
              </DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-xs text-muted-foreground">
                Add a Focus or Break session for any hour of the day.
              </DialogDescription>
            </div>
          </div>
          <DialogClose
            aria-label="Close log session dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </DialogClose>
        </header>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {onSaveBreak && (
              <div role="tablist" aria-label="Session type" className="grid grid-cols-2 gap-1 rounded-xl border border-border/60 bg-muted/40 p-1">
                {([
                  ['focus', 'Focus', Timer],
                  ['break', 'Break', Coffee],
                ] as const).map(([kind, label, Icon]) => {
                  const active = sessionKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setSessionKind(kind);
                        setDurationMins((prev) => {
                          if (kind === 'break' && prev === 45) return 15;
                          if (kind === 'focus' && prev === 15) return 45;
                          return prev;
                        });
                      }}
                      className={cn(
                        "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors",
                        active
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">Date</label>
                <DateField
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 font-mono text-xs text-foreground"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">Start time</label>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 font-mono text-xs text-foreground"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">Duration (Minutes)</label>
                <input
                  type="number"
                  min="1"
                  max="720"
                  value={durationMins}
                  onChange={(e) => setDurationMins(Number(e.target.value))}
                  className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 font-mono text-xs text-foreground"
                  required
                />
              </div>

              {sessionKind === 'focus' ? (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground">Mode</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as FocusMode)}
                    className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground"
                  >
                    <option value="pomodoro">Pomodoro</option>
                    <option value="ultradian">Ultradian</option>
                    <option value="flow">Flow</option>
                  </select>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-muted-foreground">Quality rating</span>
                  <div className="flex h-9 items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setRating(val)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-muted/60"
                        aria-label={`${val} star`}
                        aria-pressed={rating === val}
                      >
                        <Star
                          className={cn(
                            "h-4 w-4 transition-colors",
                            rating >= val ? "fill-amber-400 text-amber-500" : "text-muted-foreground/35",
                          )}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {sessionKind === 'focus' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-muted-foreground">Category</label>
                    <select
                      value={selectedCategoryId}
                      onChange={(e) => setSelectedCategoryId(e.target.value)}
                      aria-label="Focus category"
                      className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-muted-foreground">Quality (1–5)</label>
                    <select
                      value={rating}
                      onChange={(e) => setRating(Number(e.target.value))}
                      className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground"
                    >
                      <option value={5}>5 ★ · Peak flow</option>
                      <option value={4}>4 ★ · Strong focus</option>
                      <option value={3}>3 ★ · Moderate</option>
                      <option value={2}>2 ★ · Distracted</option>
                      <option value={1}>1 ★ · Struggled</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground">Linked Task (Optional)</label>
                  <select
                    value={taskId}
                    onChange={(e) => setTaskId(e.target.value)}
                    className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground"
                  >
                    <option value="">None (Unlinked)</option>
                    {activeTasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-muted-foreground">Session notes</label>
              <textarea
                rows={2}
                maxLength={5000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={sessionKind === 'break' ? "How did you unwind?" : "What did you accomplish?"}
                className="w-full resize-none rounded-xl border border-border/80 bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary"
              />
            </div>

            {error && (
              <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                {error}
              </p>
            )}
          </div>

          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border/60 bg-muted/20 px-6 py-4">
            <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={onClose} className="rounded-xl">
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting} className="gap-1.5 rounded-xl">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {submitting ? 'Saving…' : sessionKind === 'break' ? 'Log Break' : 'Log Focus'}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
