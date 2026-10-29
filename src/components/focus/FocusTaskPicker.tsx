import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, CheckCircle2, Circle, ListTodo, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useTasks } from "@/hooks/useTasks";
import { getTodayId } from "@/hooks/useHabits";
import { formatDurationMinutes, formatDurationSeconds } from "@/utils/focusTime";

interface FocusTaskPickerProps {
  linkedTaskId?: string | null;
  compact?: boolean;
  onSelectTask: (taskId: string | null, taskTitle: string | null, segmentId?: string | null, segmentName?: string | null, categoryId?: string | null) => void;
  getTaskFocusSeconds: (taskId: string) => number;
}

const BUCKETS = ["All", "Overdue", "Today", "Upcoming", "Unscheduled", "Completed"] as const;
type Bucket = typeof BUCKETS[number];

export function FocusTaskPicker({ linkedTaskId, compact: _compact = false, onSelectTask, getTaskFocusSeconds }: FocusTaskPickerProps) {
  const { allTasks, addTask, toggleTaskStatus } = useTasks();
  const [isOpen, setIsOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [bucket, setBucket] = React.useState<Bucket>("All");
  const [isCreating, setIsCreating] = React.useState(false);
  const [newTitle, setNewTitle] = React.useState("");
  const searchRef = React.useRef<HTMLInputElement>(null);
  const dialogRef = React.useRef<HTMLElement>(null);
  const todayId = getTodayId();
  const linkedTask = allTasks.find((task) => task.id === linkedTaskId);

  React.useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ) ?? []).filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [isOpen]);

  const getBucket = (task: (typeof allTasks)[number]): Exclude<Bucket, "All"> => {
    if (task.status === "finished") return "Completed";
    if (task.isInbox || !task.dateId || task.dateId === "inbox") return "Today";
    if (task.dateId < todayId) return "Overdue";
    if (task.dateId === todayId) return "Today";
    return "Upcoming";
  };

  const filteredTasks = allTasks.filter((task) => {
    if (task.status === "dropped") return false;
    if (bucket !== "All" && getBucket(task) !== bucket) return false;
    const query = search.trim().toLowerCase();
    return !query || task.title.toLowerCase().includes(query) || task.segmentName?.toLowerCase().includes(query);
  }).sort((a, b) => a.dateId.localeCompare(b.dateId) || a.title.localeCompare(b.title));

  const selectTask = (task: (typeof allTasks)[number]) => {
    onSelectTask(task.id, task.title, task.segmentId, task.segmentName, task.categoryId);
    setIsOpen(false);
  };

  const createTask = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    try {
      const task = await addTask({ title, segmentId: "general", segmentName: "General Tasks", dateId: todayId });
      if (task) onSelectTask(task.id, task.title, task.segmentId, task.segmentName, task.categoryId);
      toast.success("Task created");
      setNewTitle("");
      setIsCreating(false);
      setIsOpen(false);
    } catch {
      toast.error("Could not create task");
    }
  };

  const markFinished = async () => {
    if (!linkedTask) return;
    if (linkedTask.status !== "finished") await toggleTaskStatus(linkedTask.id);
  };

  return (
    <>
      <div className="relative z-10 flex min-h-12 w-full max-w-2xl items-center gap-3 rounded-2xl border border-border/70 bg-card/90 px-3.5 py-2 shadow-sm sm:px-4">
        <span className="shrink-0 text-[9px] font-bold uppercase tracking-[.18em] text-primary/80">Task</span>
        <ListTodo className="h-4 w-4 shrink-0 text-primary" />
        <span className={`min-w-0 flex-1 truncate text-sm font-semibold ${linkedTask?.status === "finished" ? "text-muted-foreground line-through" : "text-foreground"}`}>
          {linkedTask?.title ?? "Choose a task for this session"}
        </span>
        {linkedTask && linkedTask.estimatedMinutes && <span className="hidden shrink-0 text-[10px] text-muted-foreground sm:inline">{formatDurationMinutes(linkedTask.estimatedMinutes)}</span>}
        {linkedTask && (
          <button type="button" onClick={() => void markFinished()} disabled={linkedTask.status === "finished"} title={linkedTask.status === "finished" ? "Task completed" : "Mark task finished"} aria-label="Mark linked task as finished" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-emerald-400 transition hover:bg-emerald-500/10 disabled:opacity-60">
            <CheckCircle2 className="h-4 w-4" />
          </button>
        )}
        <button type="button" onClick={() => setIsOpen(true)} className="shrink-0 rounded-lg border border-primary/20 bg-primary/10 px-3 py-1.5 text-[11px] font-bold text-primary transition hover:bg-primary/20">
          {linkedTask ? "Change" : "Select"}
        </button>
      </div>

      <AnimatePresence>
        {isOpen && (
          <motion.div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/60 px-4 pb-8 pt-[min(14vh,7rem)] backdrop-blur-md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) setIsOpen(false); }}>
            <motion.section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="focus-task-dialog-title" initial={{ opacity: 0, y: 18, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: .98 }} transition={{ duration: .2 }} className="w-full max-w-2xl overflow-hidden rounded-3xl border border-primary/25 bg-background/95 shadow-[0_30px_100px_-25px_rgba(0,0,0,.85)] backdrop-blur-2xl" onMouseDown={(event) => event.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-border/60 px-5 py-4 sm:px-6">
                <div><p id="focus-task-dialog-title" className="font-serif text-xl font-semibold text-foreground">Choose a focus task</p><p className="mt-1 text-xs text-muted-foreground">Browse your task list or create something new.</p></div>
                <button type="button" onClick={() => setIsOpen(false)} aria-label="Close task picker" className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground"><X className="h-4 w-4" /></button>
              </div>
              <div className="space-y-4 p-4 sm:p-5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks or categories…" className="h-11 w-full rounded-xl border border-border/60 bg-card/70 pl-10 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50 focus:ring-2 focus:ring-primary/15" /></div>
                  <button type="button" onClick={() => setIsCreating((value) => !value)} className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"><Plus className="h-4 w-4" />New task</button>
                </div>
                {isCreating && <form onSubmit={(event) => void createTask(event)} className="flex flex-col gap-2 rounded-2xl border border-primary/25 bg-primary/[.05] p-3 sm:flex-row"><input autoFocus value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="What do you need to do?" className="h-10 min-w-0 flex-1 rounded-xl border border-border/60 bg-background px-3 text-sm text-foreground outline-none focus:border-primary/50" /><button type="submit" disabled={!newTitle.trim()} className="h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">Create & link</button></form>}
                <div className="flex gap-1 overflow-x-auto rounded-xl bg-muted/50 p-1">
                  {BUCKETS.map((item) => <button key={item} type="button" onClick={() => setBucket(item)} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ${bucket === item ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{item}</button>)}
                </div>
                <div className="max-h-[min(46vh,420px)] space-y-1 overflow-y-auto pr-1">
                  {filteredTasks.length ? filteredTasks.map((task) => {
                    const selected = task.id === linkedTaskId;
                    return <button key={task.id} type="button" onClick={() => selectTask(task)} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition ${selected ? "border-primary/40 bg-primary/10" : "border-transparent bg-card/45 hover:border-border/70 hover:bg-muted/50"}`}>
                      {task.status === "finished" ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />}
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm font-semibold ${task.status === "finished" ? "text-muted-foreground line-through" : "text-foreground"}`}>
                          {task.title}
                        </span>
                        <span className="mt-1 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                          <span>{getBucket(task)}</span>
                          {task.segmentName && <span>{task.segmentName}</span>}
                          {task.estimatedMinutes && <span>{formatDurationMinutes(task.estimatedMinutes)}</span>}
                          {getTaskFocusSeconds(task.id) > 0 && <span>Focused {formatDurationSeconds(getTaskFocusSeconds(task.id))}</span>}
                        </span>
                      </span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                    </button>;
                  }) : <p className="rounded-xl border border-dashed border-border/60 px-4 py-8 text-center text-sm text-muted-foreground">No tasks in this group match your search.</p>}
                </div>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
