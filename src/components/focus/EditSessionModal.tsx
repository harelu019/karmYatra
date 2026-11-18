import { DateField } from '@/components/ui/date-field';
import * as React from "react";
import { X, Check, Trash2, Edit } from "lucide-react";
import { FocusMode, FocusSession, FocusSubject } from "@/types/focus";
import { useTasks } from "@/hooks/useTasks";
import { toast } from "@/lib/toast";

interface EditSessionModalProps {
  session: FocusSession | null;
  onClose: () => void;
  onSave: (sessionId: string, edits: Partial<FocusSession>) => Promise<void>;
  onDelete: (sessionId: string) => Promise<void>;
}

function toLocalDateTimeInput(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function SessionDateTime({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [date = '', time = ''] = value.split('T');
  const fieldClass = 'w-full rounded-lg border border-border bg-muted/30 px-2 py-1.5 text-xs';
  return <div role="group" aria-label={label} className="space-y-1">
    <span className="text-xs text-muted-foreground">{label}</span>
    <DateField aria-label={label + ' date'} value={date} onChange={(event) => onChange(event.target.value + 'T' + time)} className={fieldClass} required />
    <input type="time" aria-label={label + ' time'} value={time} onChange={(event) => onChange(date + 'T' + event.target.value)} className={fieldClass} required />
  </div>;
}

export function EditSessionModal({
  session,
  onClose,
  onSave,
  onDelete,
}: EditSessionModalProps) {
  const { allTasks } = useTasks();

  const [startedAt, setStartedAt] = React.useState('');
  const [endedAt, setEndedAt] = React.useState('');
  const [subject, setSubject] = React.useState<FocusSubject>("other");
  const [taskId, setTaskId] = React.useState<string>("");
  const [rating, setRating] = React.useState<number>(4);
  const [notes, setNotes] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  React.useEffect(() => {
    if (session) {
      setStartedAt(toLocalDateTimeInput(session.startedAt));
      setEndedAt(toLocalDateTimeInput(session.endedAt));
      setSubject((session.subject as FocusSubject) || "other");
      setTaskId(session.taskId || "");
      setRating(session.rating || 4);
      setNotes(session.notes || session.ratingNote || "");
      setConfirmDelete(false);
    }
  }, [session]);

  if (!session) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const oldStart = Date.parse(session.startedAt), oldEnd = Date.parse(session.endedAt);
    const startMs = startedAt === toLocalDateTimeInput(session.startedAt) ? oldStart : Date.parse(startedAt);
    const endMs = endedAt === toLocalDateTimeInput(session.endedAt) ? oldEnd : Date.parse(endedAt);
    const changedTime = startMs !== oldStart || endMs !== oldEnd;
    const scale = (endMs - startMs) / (oldEnd - oldStart);
    const durationSeconds = changedTime ? Math.round(session.activeIntervals?.length && Number.isFinite(scale)
      ? session.durationSeconds * scale : (endMs - startMs) / 1000) : session.durationSeconds;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      toast.error("End time must be after start time");
      return;
    }
    setSubmitting(true);
    try {
      const linked = allTasks.find((t) => t.id === taskId);
      await onSave(session.id, {
        startedAt: new Date(startMs).toISOString(),
        endedAt: new Date(endMs).toISOString(),
        durationSeconds,
        ...(changedTime && session.activeIntervals?.length && Number.isFinite(scale) ? {
          activeIntervals: session.activeIntervals.map(interval => ({
            start: startMs + (interval.start - oldStart) * scale,
            end: startMs + (interval.end - oldStart) * scale,
          })),
        } : {}),
        subject,
        taskId: linked ? linked.id : null,
        taskTitle: linked ? linked.title : null,
        rating,
        notes: notes.trim(),
        ratingNote: notes.trim() || undefined,
      });
      toast.success("Session updated");
      onClose();
    } catch (err: unknown) {
      console.error("[EditSessionModal] Error updating session:", err);
      const msg = err instanceof Error ? err.message : "Failed to update session";
      toast.error(`Failed to update session: ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    try {
      await onDelete(session.id);
      toast.success("Session deleted");
      onClose();
    } catch (err: unknown) {
      console.error("[EditSessionModal] Error deleting session:", err);
      const msg = err instanceof Error ? err.message : "Failed to delete session";
      toast.error(`Failed to delete session: ${msg}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 surface-tint flex items-center justify-center p-4">
      <div role="dialog" aria-modal="true" aria-label="Edit Focus Session" className="app-popup-surface w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl flex flex-col gap-4">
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
            <SessionDateTime value={startedAt} onChange={setStartedAt} label="Started" />
            <SessionDateTime value={endedAt} onChange={setEndedAt} label="Ended" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Duration (derived)</label>
              <p className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs font-mono text-foreground">{Math.max(0, Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 60000))} minutes</p>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Focus category</label>
              <input
                type="text"
                value={subject === 'other' ? '' : subject}
                onChange={(e) => setSubject(e.target.value.trimStart() || 'other')}
                placeholder="General, work, learning..."
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground"
              />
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
              </select>{Boolean(session?.taskAttributions?.length) && <p className="mt-1 text-[10px] text-muted-foreground">Time is split across {session?.taskAttributions?.length} tasks. Changing this task replaces that breakdown; changing duration keeps the same proportions.</p>}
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
