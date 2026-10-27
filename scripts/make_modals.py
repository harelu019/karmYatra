manual_modal = """import * as React from "react";
import { X, Check, Calendar, Clock, Plus } from "lucide-react";
import { format } from "date-fns";
import { FocusMode, FocusSubject } from "@/types/focus";
import { NewFocusSessionInput } from "@/hooks/useFocusSessions";
import { useTasks } from "@/hooks/useTasks";
import { toast } from "sonner";

interface ManualSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (session: NewFocusSessionInput) => Promise<string>;
}

export function ManualSessionModal({ isOpen, onClose, onSave }: ManualSessionModalProps) {
  const { todayTasks, pastTasks } = useTasks();
  const allTasks = [...todayTasks, ...pastTasks];

  const [date, setDate] = React.useState(format(new Date(), "yyyy-MM-dd"));
  const [time, setTime] = React.useState(format(new Date(), "HH:mm"));
  const [durationMins, setDurationMins] = React.useState(45);
  const [mode, setMode] = React.useState<FocusMode>("pomodoro");
  const [subject, setSubject] = React.useState<FocusSubject>("physics");
  const [taskId, setTaskId] = React.useState<string>("");
  const [rating, setRating] = React.useState<number>(4);
  const [notes, setNotes] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (durationMins <= 0) {
      toast.error("Please enter a valid duration");
      return;
    }
    setSubmitting(true);
    try {
      const startDateTime = new Date(`${date}T${time}:00`);
      const endDateTime = new Date(startDateTime.getTime() + durationMins * 60 * 1000);
      const linked = allTasks.find((t) => t.id === taskId);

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
        subject,
        notes: notes.trim() || undefined,
        rating,
        isManual: true,
      });

      toast.success("Past session logged successfully");
      onClose();
    } catch {
      toast.error("Failed to log session");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl flex flex-col gap-4">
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
              <input
                type="date"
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
              <label className="text-xs text-muted-foreground">Subject</label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value as FocusSubject)}
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground"
              >
                <option value="physics">Physics</option>
                <option value="chemistry">Chemistry</option>
                <option value="maths">Maths</option>
                <option value="other">Other</option>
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
"""

with open("src/components/focus/ManualSessionModal.tsx", "w") as f:
    f.write(manual_modal)

print("Created ManualSessionModal.tsx")

edit_modal = """import * as React from "react";
import { X, Check, Trash2, Edit } from "lucide-react";
import { FocusMode, FocusSession, FocusSubject } from "@/types/focus";
import { useTasks } from "@/hooks/useTasks";
import { toast } from "sonner";

interface EditSessionModalProps {
  session: FocusSession | null;
  onClose: () => void;
  onSave: (sessionId: string, edits: Partial<FocusSession>) => Promise<void>;
  onDelete: (sessionId: string) => Promise<void>;
}

export function EditSessionModal({
  session,
  onClose,
  onSave,
  onDelete,
}: EditSessionModalProps) {
  const { todayTasks, pastTasks } = useTasks();
  const allTasks = [...todayTasks, ...pastTasks];

  const [durationMins, setDurationMins] = React.useState<number>(0);
  const [subject, setSubject] = React.useState<FocusSubject>("other");
  const [taskId, setTaskId] = React.useState<string>("");
  const [rating, setRating] = React.useState<number>(4);
  const [notes, setNotes] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  React.useEffect(() => {
    if (session) {
      setDurationMins(Math.round(session.durationSeconds / 60));
      setSubject((session.subject as FocusSubject) || "other");
      setTaskId(session.taskId || "");
      setRating(session.rating || 4);
      setNotes(session.notes || "");
      setConfirmDelete(false);
    }
  }, [session]);

  if (!session) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (durationMins <= 0) {
      toast.error("Please enter a valid duration");
      return;
    }
    setSubmitting(true);
    try {
      const linked = allTasks.find((t) => t.id === taskId);
      await onSave(session.id, {
        durationSeconds: durationMins * 60,
        subject,
        taskId: linked ? linked.id : null,
        taskTitle: linked ? linked.title : null,
        rating,
        notes: notes.trim(),
      });
      toast.success("Session updated");
      onClose();
    } catch {
      toast.error("Failed to update session");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    try {
      await onDelete(session.id);
      toast.success("Session deleted");
      onClose();
    } catch {
      toast.error("Failed to delete session");
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl flex flex-col gap-4">
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Edit className="w-4 h-4" />
            </div>
            <h3 className="font-semibold text-base text-foreground">Edit Focus Session</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground rounded-lg p-1 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex flex-col gap-3">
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
              <label className="text-xs text-muted-foreground">Subject</label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value as FocusSubject)}
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground"
              >
                <option value="physics">Physics</option>
                <option value="chemistry">Chemistry</option>
                <option value="maths">Maths</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Rating</label>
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
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Linked Task</label>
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
          </div>

          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Session notes..."
              className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground resize-none"
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border/40">
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-destructive font-semibold">Delete?</span>
                <button
                  type="button"
                  onClick={handleDelete}
                  className="px-2.5 py-1 rounded bg-destructive text-destructive-foreground text-xs font-semibold"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-xs text-muted-foreground"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex items-center gap-1 text-xs text-destructive hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}

            <div className="flex items-center gap-2">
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
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
"""

with open("src/components/focus/EditSessionModal.tsx", "w") as f:
    f.write(edit_modal)

print("Created EditSessionModal.tsx")
