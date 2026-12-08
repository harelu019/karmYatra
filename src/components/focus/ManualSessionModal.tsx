import { DateField } from '@/components/ui/date-field';
import * as React from "react";
import { X, Check, Calendar, Clock, Plus } from "lucide-react";
import { format } from "date-fns";
import { FocusMode } from "@/types/focus";
import { NewFocusSessionInput } from "@/hooks/useFocusSessions";
import { useCategories } from "@/hooks/useCategories";
import { useSettings } from "@/context/SettingsContext";
import { useTasks } from "@/hooks/useTasks";
import { resolveDefaultFocusCategory } from "@/utils/categoryResolution";
import { toast } from "@/lib/toast";

interface ManualSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (session: NewFocusSessionInput) => Promise<string>;
}

export function ManualSessionModal({ isOpen, onClose, onSave }: ManualSessionModalProps) {
  const { allTasks } = useTasks();
  const { categories } = useCategories();
  const { settings } = useSettings();

  const defaultCat = React.useMemo(
    () => resolveDefaultFocusCategory(settings.defaultSubject, categories),
    [settings.defaultSubject, categories],
  );

  const [date, setDate] = React.useState(format(new Date(), "yyyy-MM-dd"));
  const [time, setTime] = React.useState(format(new Date(), "HH:mm"));
  const [durationMins, setDurationMins] = React.useState(45);
  const [mode, setMode] = React.useState<FocusMode>("pomodoro");
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<string>(() => defaultCat?.id ?? "");
  const [taskId, setTaskId] = React.useState<string>("");
  const [rating, setRating] = React.useState<number>(4);
  const [notes, setNotes] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (isOpen) {
      setSelectedCategoryId(defaultCat?.id ?? "");
    }
  }, [isOpen, defaultCat?.id]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (durationMins <= 0) {
      toast.error("Please enter a valid duration");
      return;
    }
    setSubmitting(true);
    try {
      const [year, month, day] = date.split("-").map(Number);
      const [hours, minutes] = (time || "12:00").split(":").map(Number);

      if (!year || !month || !day || isNaN(hours) || isNaN(minutes)) {
        toast.error("Please enter a valid date and time");
        setSubmitting(false);
        return;
      }

      const startDateTime = new Date(year, month - 1, day, hours, minutes, 0, 0);
      if (isNaN(startDateTime.getTime())) {
        toast.error("Invalid date or time selected");
        setSubmitting(false);
        return;
      }

      const endDateTime = new Date(startDateTime.getTime() + durationMins * 60 * 1000);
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

      toast.success("Past session logged successfully");
      onClose();
    } catch (err: unknown) {
      console.error("[ManualSessionModal] Error logging past session:", err);
      const msg = err instanceof Error ? err.message : "Failed to log session";
      toast.error(`Failed to log session: ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 surface-tint flex items-center justify-center p-4">
      <div role="dialog" aria-modal="true" aria-label="Log Past Session" className="app-popup-surface w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl flex flex-col gap-4">
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </div>
            <h3 className="font-semibold text-base text-foreground">Log Past Session</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground rounded-lg p-1 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Date</label>
              <DateField
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Start Time</label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground font-mono"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Duration (Minutes)</label>
              <input
                type="number"
                min="1"
                max="720"
                value={durationMins}
                onChange={(e) => setDurationMins(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as FocusMode)}
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground"
              >
                <option value="pomodoro">Pomodoro</option>
                <option value="ultradian">Ultradian</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Focus category</label>
              <select
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                aria-label="Focus category"
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground"
              >
                <option value="">Uncategorized</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Focus Quality (1-5)</label>
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground"
              >
                <option value={5}>5 ★ - Peak flow</option>
                <option value={4}>4 ★ - Strong focus</option>
                <option value={3}>3 ★ - Moderate</option>
                <option value={2}>2 ★ - Distracted</option>
                <option value={1}>1 ★ - Struggled</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Linked Task (Optional)</label>
            <select
              value={taskId}
              onChange={(e) => setTaskId(e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground"
            >
              <option value="">None (Unlinked)</option>
              {allTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Session Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What did you accomplish?"
              className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/95 transition shadow-sm"
            >
              <Check className="w-3.5 h-3.5" />
              Log Session
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
