import * as React from "react";
import { useTasks } from "@/hooks/useTasks";
import { SegmentTask } from "@/types/tasks";
import { formatDurationMinutes, formatDurationSeconds } from "@/utils/focusTime";
import {
  CheckCircle2,
  Circle,
  Plus,
  Search,
  Check,
  X,
  Edit2,
  Trash2,
  ListTodo,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { getTodayId } from "@/hooks/useHabits";

interface FocusTaskPickerProps {
  linkedTaskId?: string | null;
  onSelectTask: (
    taskId: string | null,
    taskTitle: string | null,
    segmentId?: string | null,
    segmentName?: string | null,
    categoryId?: string | null
  ) => void;
  getTaskFocusSeconds: (taskId: string) => number;
}

export function FocusTaskPicker({
  linkedTaskId,
  onSelectTask,
  getTaskFocusSeconds,
}: FocusTaskPickerProps) {
  const { todayTasks, pastTasks, futureTasks, addTask, editTask, toggleTaskStatus, deleteTask } =
    useTasks();

  const [isOpen, setIsOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [isQuickAdding, setIsQuickAdding] = React.useState(false);
  const [quickTitle, setQuickTitle] = React.useState("");
  const [quickEstimate, setQuickEstimate] = React.useState<number>(30);
  const [editingTask, setEditingTask] = React.useState<SegmentTask | null>(null);

  const allAvailableTasks = React.useMemo(() => {
    return [...todayTasks, ...pastTasks, ...futureTasks];
  }, [todayTasks, pastTasks, futureTasks]);

  const linkedTask = allAvailableTasks.find((t) => t.id === linkedTaskId);

  const filteredTasks = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allAvailableTasks;
    return allAvailableTasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.segmentName && t.segmentName.toLowerCase().includes(q))
    );
  }, [allAvailableTasks, search]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;

    try {
      await addTask({
        title: quickTitle.trim(),
        segmentId: "general",
        segmentName: "General Tasks",
        dateId: getTodayId(),
        estimatedMinutes: quickEstimate > 0 ? quickEstimate : undefined,
      });
      toast.success("Task created and ready to focus!");
      setQuickTitle("");
      setIsQuickAdding(false);
    } catch {
      toast.error("Failed to add task");
    }
  };

  const handleSaveEdit = async () => {
    if (!editingTask) return;
    try {
      await editTask(editingTask.id, {
        title: editingTask.title,
        estimatedMinutes: editingTask.estimatedMinutes,
        notes: editingTask.notes,
      });
      toast.success("Task updated");
      setEditingTask(null);
    } catch {
      toast.error("Failed to update task");
    }
  };

  return (
    <div className="rounded-2xl border border-border/60 bg-card/70 backdrop-blur-md p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
            <ListTodo className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
            Linked Task
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="text-xs font-semibold text-primary hover:text-primary/80 transition"
        >
          {isOpen ? "Close" : linkedTask ? "Change" : "Select Task"}
        </button>
      </div>

      {linkedTask ? (
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-primary/20 bg-primary/5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => toggleTaskStatus(linkedTask.id)}
              className="text-primary hover:text-primary/70 transition shrink-0"
              title="Toggle task completion"
            >
              {linkedTask.status === "finished" ? (
                <CheckCircle2 className="w-4 h-4 fill-primary text-primary-foreground" />
              ) : (
                <Circle className="w-4 h-4" />
              )}
            </button>
            <div className="min-w-0">
              <p
                className={`text-xs font-semibold text-foreground truncate ${
                  linkedTask.status === "finished" ? "line-through text-muted-foreground" : ""
                }`}
              >
                {linkedTask.title}
              </p>
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span>
                  Focused: {formatDurationSeconds(getTaskFocusSeconds(linkedTask.id))}
                </span>
                {linkedTask.estimatedMinutes && (
                  <span>
                    / Est: {formatDurationMinutes(linkedTask.estimatedMinutes)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setEditingTask(linkedTask)}
              className="p-1 text-muted-foreground hover:text-foreground transition rounded-md"
              title="Edit Task"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onSelectTask(null, null)}
              className="p-1 text-muted-foreground hover:text-destructive transition rounded-md"
              title="Unlink task"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between p-3 rounded-xl border border-dashed border-border/70 text-xs text-muted-foreground">
          <span>No task linked (focusing unlinked)</span>
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="text-primary font-medium hover:underline"
          >
            Attach task
          </button>
        </div>
      )}

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="flex flex-col gap-2.5 pt-2 border-t border-border/40 overflow-hidden"
          >
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search tasks..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-border/60 bg-muted/30 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/60"
                />
              </div>
              <button
                type="button"
                onClick={() => setIsQuickAdding((prev) => !prev)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Quick Task
              </button>
            </div>

            {isQuickAdding && (
              <form
                onSubmit={handleQuickAdd}
                className="p-3 rounded-xl border border-primary/25 bg-muted/30 flex flex-col gap-2"
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                  New Task for Today
                </p>
                <input
                  type="text"
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  placeholder="Task title..."
                  className="px-3 py-1.5 rounded-lg border border-border/60 bg-background text-xs text-foreground focus:outline-none"
                  autoFocus
                />
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span>Est:</span>
                    <input
                      type="number"
                      min="5"
                      max="300"
                      step="5"
                      value={quickEstimate}
                      onChange={(e) => setQuickEstimate(Number(e.target.value))}
                      className="w-16 px-2 py-0.5 rounded border border-border/60 bg-background text-xs text-foreground font-mono"
                    />
                    <span>mins</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setIsQuickAdding(false)}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!quickTitle.trim()}
                      className="px-3 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/95 transition disabled:opacity-40"
                    >
                      Add & Select
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="flex flex-col gap-1 max-h-52 overflow-y-auto pr-1">
              {filteredTasks.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">
                  No matching tasks found.
                </p>
              ) : (
                filteredTasks.map((t) => {
                  const isSelected = t.id === linkedTaskId;
                  const taskSpent = getTaskFocusSeconds(t.id);
                  return (
                    <div
                      key={t.id}
                      className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                        isSelected
                          ? "bg-primary/15 text-primary border border-primary/30"
                          : "hover:bg-muted/50 text-foreground border border-transparent"
                      }`}
                      onClick={() => {
                        onSelectTask(t.id, t.title, t.segmentId, t.segmentName, t.categoryId);
                        setIsOpen(false);
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`truncate font-medium ${
                            t.status === "finished" ? "line-through text-muted-foreground" : ""
                          }`}
                        >
                          {t.title}
                        </span>
                        {t.segmentName && (
                          <span className="text-[10px] text-muted-foreground shrink-0 px-1.5 py-0.5 rounded bg-muted/60">
                            {t.segmentName}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {taskSpent > 0 && (
                          <span className="text-[11px] font-mono text-muted-foreground">
                            {formatDurationSeconds(taskSpent)}
                          </span>
                        )}
                        {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {editingTask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-2xl flex flex-col gap-3">
            <h4 className="font-semibold text-sm text-foreground">Edit Task</h4>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Title</label>
              <input
                type="text"
                value={editingTask.title}
                onChange={(e) =>
                  setEditingTask({ ...editingTask, title: e.target.value })
                }
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Estimate (minutes)</label>
              <input
                type="number"
                min="0"
                max="600"
                value={editingTask.estimatedMinutes ?? ""}
                onChange={(e) =>
                  setEditingTask({
                    ...editingTask,
                    estimatedMinutes: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Task Notes</label>
              <textarea
                rows={3}
                value={editingTask.notes || ""}
                onChange={(e) =>
                  setEditingTask({ ...editingTask, notes: e.target.value })
                }
                placeholder="Add task specific notes or checklist..."
                className="w-full px-3 py-1.5 rounded-xl border border-border bg-muted/30 text-xs text-foreground resize-none"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={async () => {
                  await deleteTask(editingTask.id);
                  if (linkedTaskId === editingTask.id) onSelectTask(null, null);
                  setEditingTask(null);
                  toast.success("Task deleted");
                }}
                className="text-xs text-destructive hover:underline flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="px-4 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/95 transition"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
