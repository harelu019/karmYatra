import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import { useActivityDay } from '@/hooks/useActivityDay';
import { PlanningFeedback } from '@/components/PlanningFeedback';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { addDays, endOfWeek, format, startOfWeek, subWeeks, addWeeks } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, GripVertical, Timer, Zap, RotateCcw, Check, Plus } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useTasks } from '@/hooks/useTasks';
import { useSettings } from '@/context/SettingsContext';
import { useCategories } from '@/hooks/useCategories';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { SegmentTask } from '@/types/tasks';

const weekLabelScope = (date: Date) => format(startOfWeek(date, { weekStartsOn: 1 }), 'yyyy-MM-dd');
const dateId = (date: Date) => format(date, 'yyyy-MM-dd');
const duration = (minutes: number) => minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;

export default function PlannerPage() {
  const { todayId: today } = useActivityDay();
  const activeDate = new Date(`${today}T12:00:00`);
  const [weekDate, setWeekDate] = useState(activeDate);
  const [selectedDay, setSelectedDay] = useState(() => today);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [draggedTask, setDraggedTask] = useState<string | null>(null);
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const selectedRowRef = useRef<HTMLDivElement | null>(null);
  const { allTasks, getTasksForDates, overdueTasks, editTask, toggleTaskStatus } = useTasks();
  const completion = useSmoothCompletion(weekLabelScope(weekDate));
  const { settings } = useSettings();
  const { categories } = useCategories();
  const weekStart = useMemo(() => startOfWeek(weekDate, { weekStartsOn: 1 }), [weekDate]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)), [weekStart]);
  const isCurrentWeek = dateId(weekStart) === dateId(startOfWeek(activeDate, { weekStartsOn: 1 }));
  const weekLabel = `${format(weekStart, 'MMM d')} – ${format(endOfWeek(weekStart, { weekStartsOn: 1 }), 'MMM d')}`;
  const plannedTasks = useMemo(() => getTasksForDates(days.map(dateId)).filter((task) => task.status !== 'dropped'), [getTasksForDates, days]);

  useEffect(() => {
    const timer = window.setTimeout(() => selectedRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }), 220);
    return () => window.clearTimeout(timer);
  }, [selectedDay]);

  async function moveTask(taskId: string, targetDate: Date) {
    try {
      await editTask(taskId, { dateId: dateId(targetDate), isInbox: false });
      setDraggedTask(null);
      toast.success('Task added to this day');
    } catch {
      toast.error('Could not move task');
    }
  }

  const handleDrop = (event: React.DragEvent<HTMLElement>, day: Date) => {
    event.preventDefault();
    const taskId = event.dataTransfer.getData('text/plain');
    if (taskId && [...allTasks, ...plannedTasks].some((task) => task.id === taskId)) void moveTask(taskId, day);
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1680px] flex-col gap-5 px-4 py-5 sm:px-6 sm:py-7 lg:px-10">
      <header className="flex flex-col gap-4 border-b border-border/50 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="mb-1 font-serif text-xl font-semibold tracking-tight text-foreground">What’s ahead</p><p className="max-w-2xl text-sm text-muted-foreground">Plan your week, review finished work, and move tasks between days.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          {!isCurrentWeek && <button type="button" onClick={() => { const now = activeDate; setWeekDate(now); setSelectedDay(dateId(now)); }} className="h-10 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-muted">Jump to today</button>}
          <button type="button" onClick={() => setWeekDate((current) => subWeeks(current, 1))} aria-label="Previous week" className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-transform duration-150 hover:text-foreground motion-safe:hover:scale-110 motion-safe:active:scale-95 motion-reduce:transition-none"><ChevronLeft className="h-4 w-4" /></button>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}><PopoverTrigger asChild><button type="button" className="flex h-10 min-w-36 items-center justify-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 text-sm font-semibold text-primary hover:bg-primary/10"><CalendarDays className="h-4 w-4" />{weekLabel}</button></PopoverTrigger><PopoverContent align="end" className="w-auto rounded-2xl p-2"><p className="px-3 pt-2 text-xs font-semibold text-muted-foreground">Jump to any day</p><Calendar mode="single" selected={weekDate} onSelect={(day) => { if (!day) return; setWeekDate(day); setSelectedDay(dateId(day)); setCalendarOpen(false); }} captionLayout="dropdown" startMonth={new Date(2020, 0)} endMonth={new Date(2035, 11)} /></PopoverContent></Popover>
          <button type="button" onClick={() => setWeekDate((current) => addWeeks(current, 1))} aria-label="Next week" className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-transform duration-150 hover:text-foreground motion-safe:hover:scale-110 motion-safe:active:scale-95 motion-reduce:transition-none"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </header>

      <div className="min-w-0">
        <div className="min-w-0 space-y-4">
          {overdueTasks.length > 0 && <section className="flex flex-col gap-3 rounded-2xl border border-rose-400/25 bg-rose-400/[.06] p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-3"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-400/10 text-rose-300"><Zap className="h-4 w-4" /></div><div><p className="text-xs font-bold text-foreground">{overdueTasks.length} overdue {overdueTasks.length === 1 ? 'task' : 'tasks'}</p><p className="text-xs text-muted-foreground">Bring one forward to keep your week clear.</p></div></div><div className="flex flex-wrap gap-2">{overdueTasks.slice(0, 2).map((task) => <button key={task.id} type="button" onClick={() => void moveTask(task.id, activeDate)} className="rounded-lg border border-rose-400/20 bg-background/50 px-3 py-2 text-xs font-semibold text-foreground hover:border-rose-300/60">{task.title} · Move to today</button>)}</div></section>}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={weekLabel} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="flex flex-col gap-3">
              {days.map((day) => {
                const id = dateId(day);
                const tasks = plannedTasks.filter((task) => task.dateId === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
                // This is the total study time scheduled for the day, so keep
                // completed tasks in the total instead of dropping back to 0.
                const planned = tasks.filter((task) => task.status !== 'dropped').reduce((sum, task) => sum + (task.estimatedMinutes ?? 0), 0);
                const capacity = settings.dailyFocusGoalMinutes;
                const progress = Math.min(100, planned / capacity * 100);
                const isToday = id === today;
                const isPast = id < today;
                const isFuture = id > today;
                return <section key={id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => handleDrop(event, day)} className={`overflow-hidden rounded-2xl border transition-all duration-300 ${isToday ? 'border-primary/50 bg-card/80 shadow-[0_0_30px_-8px_hsl(var(--primary)/.42)] ring-1 ring-primary/20' : isPast ? 'border-border/40 bg-card/35 opacity-60 grayscale-[.12]' : 'border-sky-400/15 app-panel-fill shadow-sm'} ${draggedTask ? 'border-dashed hover:border-primary/70 hover:bg-primary/[.04]' : ''}`}>
                  <div ref={id === selectedDay ? selectedRowRef : undefined} className={`flex flex-wrap items-center gap-3 border-b px-4 py-3 sm:px-5 ${id === selectedDay ? 'border-primary/40 bg-primary/[.07]' : 'border-border/50'}`}>
                    <div className={`flex h-10 w-10 flex-col items-center justify-center rounded-xl ${isToday ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}><span className="text-[9px] font-bold uppercase">{format(day, 'EEE')}</span><span className="text-sm font-bold leading-none">{format(day, 'd')}</span></div>
                    <div className="min-w-28"><p className="text-sm font-semibold text-foreground">{isToday ? 'Today' : format(day, 'EEEE')}</p><p className="text-[11px] text-muted-foreground">{format(day, 'MMMM d')}</p></div>
                    <div className="ml-auto flex min-w-40 flex-1 items-center gap-3 sm:max-w-sm"><span className="whitespace-nowrap text-[11px] font-medium text-muted-foreground">{duration(planned)} / {duration(capacity)}</span><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${planned > capacity ? 'bg-rose-400' : 'bg-primary'}`} style={{ width: `${progress}%` }} /></div></div>
                    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('lumina_open_quick_add', { detail: { defaultDateId: id } }))} className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/5 px-2.5 text-xs font-semibold text-primary transition hover:bg-primary/10"><Plus className="h-3.5 w-3.5" />Add</button>
                  </div>
                  <div className="px-3 pt-3 sm:px-4"><PlanningFeedback tasks={tasks} dateId={id} /></div>
                  <div className="grid gap-2 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-3">
                    <AnimatePresence initial={false}>
                    {[...tasks].sort((a, b) => Number(a.status === 'finished') - Number(b.status === 'finished')).map((task) => {
                      const category = categories.find((item) => item.id === task.categoryId);
                      const completed = task.status === 'finished' || completion.isCompleting(task.id);
                      return <motion.article {...completionMotion()} data-completing={completion.isCompleting(task.id)} key={`${task.id}-${task.status === 'finished' ? 'done' : 'active'}`} draggable onDragStartCapture={(event) => { event.dataTransfer.setData('text/plain', task.id); setDraggedTask(task.id); }} onDragEndCapture={() => setDraggedTask(null)} onClick={() => setInspectingTask(task)} className={`group flex cursor-pointer items-center gap-2.5 rounded-xl border p-3 transition hover:border-primary/35 hover:bg-card ${completed ? 'border-emerald-500/25 bg-emerald-500/[.04]' : 'border-border/60 bg-background/60'}`}>
                        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground/50" />
                        <button type="button" role="checkbox" aria-checked={completed} disabled={completion.isSaving(task.id)} aria-label={completed ? `Reopen ${task.title}` : `Complete ${task.title}`} onClick={(event) => { event.stopPropagation(); completion.toggleCompletion(task.id, task.status === 'finished', event.currentTarget, () => toggleTaskStatus(task.id));  }} className={`completion-checkbox flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${completed ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-border text-transparent hover:border-primary'}`}>{completed ? <Check className="h-3.5 w-3.5" /> : ''}</button>
                        <div className="min-w-0 flex-1"><p className={`task-title completion-title text-xs font-semibold ${task.status === 'finished' ? 'text-muted-foreground line-through' : completed ? 'text-muted-foreground' : 'text-foreground'}`}>{task.title}</p><div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">{category && <span className="truncate">{category.name}</span>}{task.estimatedMinutes ? <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{duration(task.estimatedMinutes)}</span> : null}{task.scheduledTime && <span className="flex items-center gap-1"><Timer className="h-3 w-3" />{task.scheduledTime}</span>}{task.recurrence && <span className="text-primary/80">↻ Repeats</span>}{completed && <span>Completed</span>}</div></div>
                        {completed && <RotateCcw className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition group-hover:opacity-100" />}
                      </motion.article>;
                    })}
                    </AnimatePresence>
                    {tasks.length === 0 && <div className="flex min-h-14 items-center justify-center rounded-xl border border-dashed border-border/60 text-xs text-muted-foreground sm:col-span-2 lg:col-span-3"><CalendarDays className="mr-2 h-3.5 w-3.5" /> Nothing planned for this day yet</div>}
                  </div>
                </section>;
              })}
            </motion.div>
          </AnimatePresence>
        </div>

      </div>
      <TaskInspectorDrawer task={inspectingTask} isOpen={Boolean(inspectingTask)} onClose={() => setInspectingTask(null)} />
    </div>
  );
}
