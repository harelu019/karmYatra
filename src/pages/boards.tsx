import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import { useActivityDay } from '@/hooks/useActivityDay';
import * as React from 'react';
import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutGrid,
  Kanban,
  Check,
  Plus,
  Clock,
  Sparkles,
  GripVertical,
  SlidersHorizontal,
  Tag,
  ArrowRight,
  Flame,
  Calendar,
  Layers,
  Trash2,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { getLocalTodayId } from '@/utils/localDate';
import { useCategories } from '@/hooks/useCategories';
import { SegmentTask, TaskPriority } from '@/types/tasks';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/lib/toast';
import { endOfWeek, format, startOfWeek } from 'date-fns';

type BoardViewMode = 'eisenhower' | 'kanban';
type MatrixQuadrant = 'do_first' | 'schedule' | 'delegate' | 'eliminate';
type MatrixRange = 'week' | 'today' | 'all';

const QUADRANTS: {
  id: MatrixQuadrant;
  title: string;
  subtitle: string;
  colorClass: string;
  badgeClass: string;
  borderClass: string;
  defaultPriority: TaskPriority;
}[] = [
  {
    id: 'do_first',
    title: 'Do First',
    subtitle: 'Urgent & Important',
    colorClass: 'text-rose-500',
    badgeClass: 'bg-rose-500/15 text-rose-500 border-rose-500/30',
    borderClass: 'border-rose-500/30 bg-rose-500/5',
    defaultPriority: 1,
  },
  {
    id: 'schedule',
    title: 'Schedule',
    subtitle: 'Not Urgent but Important',
    colorClass: 'text-sky-500',
    badgeClass: 'bg-sky-500/15 text-sky-500 border-sky-500/30',
    borderClass: 'border-sky-500/30 bg-sky-500/5',
    defaultPriority: 2,
  },
  {
    id: 'delegate',
    title: 'Delegate / Batch',
    subtitle: 'Urgent but Not Important',
    colorClass: 'text-amber-500',
    badgeClass: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
    borderClass: 'border-amber-500/30 bg-amber-500/5',
    defaultPriority: 3,
  },
  {
    id: 'eliminate',
    title: 'Don\'t Do / Backlog',
    subtitle: 'Neither Urgent nor Important',
    colorClass: 'text-muted-foreground',
    badgeClass: 'bg-muted text-muted-foreground border-border/60',
    borderClass: 'border-border/60 bg-muted/10',
    defaultPriority: 3,
  },
];

export default function BoardsPage() {
  const completion = useSmoothCompletion();
  const { allTasks, editTask, addTask, toggleTaskStatus, setTaskQuadrant } = useTasks();
  const { categories } = useCategories();

  const { todayId: activityTodayId } = useActivityDay();
  const [viewMode, setViewMode] = useState<BoardViewMode>('eisenhower');
  const [autoSort, setAutoSort] = useState<boolean>(true);
  const [range, setRange] = useState<MatrixRange>('week');
  const [includeScheduled, setIncludeScheduled] = useState(true);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  // Active tasks only
  const activeTasks = useMemo(() => {
    const todayId = format(new Date(), 'yyyy-MM-dd');
    const weekStart = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const weekEnd = format(endOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    let list = allTasks.filter((t) => t.status !== 'dropped' &&
      (includeScheduled || !t.scheduledTime) &&
      (range === 'all' || (range === 'today' ? t.dateId === todayId : Boolean(t.dateId && t.dateId >= weekStart && t.dateId <= weekEnd))));
    if (selectedCategoryId) {
      list = list.filter((t) => t.categoryId === selectedCategoryId);
    }
    return list;
  }, [allTasks, selectedCategoryId, range, includeScheduled]);

  // Eisenhower categorization
  const quadrantTasks = useMemo(() => {
    const map: Record<MatrixQuadrant, SegmentTask[]> = {
      do_first: [],
      schedule: [],
      delegate: [],
      eliminate: [],
    };

    activeTasks.forEach((task) => {
      if (task.status === 'finished') return;

      // If task has manual quadrant override and auto-sort is OFF, respect manual
      if (!autoSort && task.matrixQuadrant && map[task.matrixQuadrant]) {
        map[task.matrixQuadrant].push(task);
        return;
      }

      // Auto-Sort Logic based on Priority and Urgency
      if (task.priority === 1) {
        map.do_first.push(task);
      } else if (task.priority === 2) {
        map.schedule.push(task);
      } else if (task.priority === 3) {
        map.delegate.push(task);
      } else {
        // No priority assigned: default to eliminate/backlog
        map.eliminate.push(task);
      }
    });

    return map;
  }, [activeTasks, autoSort]);

  // Kanban categorization
  const kanbanColumns = useMemo(() => {
    return {
      todo: activeTasks.filter((t) => t.status === 'pending' && (!t.actualMinutes || t.actualMinutes === 0)),
      in_progress: activeTasks.filter((t) => t.status === 'pending' && (t.actualMinutes || 0) > 0),
      done: allTasks.filter((t) => t.status === 'finished'),
    };
  }, [activeTasks, allTasks]);

  // Drag and Drop handlers for quadrants
  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    e.dataTransfer.setData('text/plain', taskId);
    setDraggedTaskId(taskId);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDropToQuadrant = async (e: React.DragEvent, targetQuadrant: MatrixQuadrant) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData('text/plain') || draggedTaskId;
    setDraggedTaskId(null);

    if (!taskId) return;

    try {
      const qConfig = QUADRANTS.find((q) => q.id === targetQuadrant);
      await editTask(taskId, {
        matrixQuadrant: targetQuadrant,
        priority: qConfig?.defaultPriority,
      });
      toast.success(`Moved to ${qConfig?.title}`);
    } catch {
      toast.error('Failed to move task');
    }
  };

  const handleAddQuadrantTask = async (quadrant: MatrixQuadrant) => {
    const title = prompt(`Add task to "${QUADRANTS.find((q) => q.id === quadrant)?.title}":`);
    if (!title?.trim()) return;

    const qConfig = QUADRANTS.find((q) => q.id === quadrant);
    try {
      await addTask({
        title: title.trim(),
        dateId: activityTodayId,
        segmentId: '',
        segmentName: '',
        priority: qConfig?.defaultPriority,
        matrixQuadrant: quadrant,
      });
      toast.success('Task created');
    } catch {
      toast.error('Failed to create task');
    }
  };

  return (
    <div className="workspace-page flex min-h-full w-full flex-col gap-5">
      {/* Matrix range and view controls share a single compact row. */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 app-panel-fill p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="app-glass-surface flex flex-wrap gap-1 rounded-xl bg-background/50 p-1" aria-label="Matrix task range">
            {(['week', 'today', 'all'] as MatrixRange[]).map((item) => <button key={item} type="button" aria-pressed={range === item} onClick={() => setRange(item)} className={`rounded-lg px-3 py-2 text-xs font-semibold capitalize transition ${range === item ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{item === 'all' ? 'All open' : item === 'week' ? 'This week' : 'Today'}</button>)}
          </div>
          <div className="app-glass-surface flex rounded-xl bg-muted/60 p-1 border border-border/50 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('eisenhower')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                viewMode === 'eisenhower'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Eisenhower Matrix</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                viewMode === 'kanban'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              <span>Kanban</span>
            </button>
          </div>
          {viewMode === 'eisenhower' && (
            <label className="app-glass-surface flex items-center gap-2 rounded-xl border border-border/50 bg-card/50 px-3 py-1.5 text-xs font-medium text-muted-foreground">
              <Switch checked={autoSort} onCheckedChange={setAutoSort} aria-label="Auto-sort by priority" className="scale-75" />
              Auto-Sort by Priority
            </label>
          )}
        </div>
        <label className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/50">
          <Switch checked={includeScheduled} onCheckedChange={setIncludeScheduled} aria-label="Include scheduled tasks" className="scale-75" />
          Include scheduled
        </label>
      </div>

      {/* ── VIEW 1: EISENHOWER MATRIX (4 QUADRANTS) ── */}
      {viewMode === 'eisenhower' && (
        <div key={`${viewMode}-${range}`} className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in slide-in-from-bottom-1 duration-200">
          {QUADRANTS.map((quadrant) => {
            const tasksInQ = quadrantTasks[quadrant.id] || [];
            return (
              <div
                key={quadrant.id}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDropToQuadrant(e, quadrant.id)}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between min-h-[280px] transition-all surface-tint ${quadrant.borderClass}`}
              >
                <div>
                  {/* Quadrant Title Header */}
                  <div className="flex items-center justify-between pb-3 border-b border-border/40 mb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`text-sm font-bold ${quadrant.colorClass}`}>
                          {quadrant.title}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${quadrant.badgeClass}`}>
                          {tasksInQ.length}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 font-medium">
                        {quadrant.subtitle}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAddQuadrantTask(quadrant.id)}
                      className="p-1.5 rounded-lg bg-card text-muted-foreground hover:text-foreground border border-border/50 transition-colors shadow-2xs"
                      title={`Add task to ${quadrant.title}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Tasks List inside Quadrant */}
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {tasksInQ.length === 0 && (
                      <p className="text-xs text-muted-foreground/70 py-8 text-center italic">
                        Drop tasks here or click + to add.
                      </p>
                    )}
                    <AnimatePresence initial={false}>
                    {tasksInQ.map((task) => {
                        const cat = categories.find((c) => c.id === task.categoryId);
                        return (
                          <motion.div
                            {...completionMotion()}
                            data-completing={completion.isCompleting(task.id)}
                            key={task.id}
                            draggable
                            onDragStartCapture={(e) => handleDragStart(e, task.id)}
                            className="app-glass-surface group flex items-center justify-between gap-2 p-2.5 rounded-xl bg-card border border-border/70 hover:border-primary/40 shadow-xs hover:scale-[1.01] transition-all"
                          >
                            <div className="flex items-center gap-[0.8625rem] min-w-0 flex-1">
                              <GripVertical className="w-3 h-3 text-muted-foreground/30 group-hover:text-muted-foreground cursor-grab shrink-0" />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  completion.toggleCompletion(task.id, false, e.currentTarget, () => toggleTaskStatus(task.id));
                                }}
                                role="checkbox" aria-checked={completion.isCompleting(task.id)} aria-label={`Complete ${task.title}`} disabled={completion.isSaving(task.id)}
                                className="completion-checkbox task-completion-checkbox size-3.5"
                              >
                                <Check aria-hidden="true" />
                              </button>
                              <button data-keyboard-item={task.id} type="button" onClick={() => setInspectingTask(task)} className="task-detail-trigger completion-title min-w-0 text-left text-xs font-medium text-foreground truncate hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                                {task.title}
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {cat && (
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: cat.color || '#6366f1' }}
                                  title={cat.name}
                                />
                              )}
                              {task.estimatedMinutes && (
                                <span className="text-[10px] font-mono text-muted-foreground">
                                  {task.estimatedMinutes}m
                                </span>
                              )}
                            </div>
                          </motion.div>
                        );
                      })}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Bottom Quick Add Anchor */}
                <button
                  type="button"
                  onClick={() => handleAddQuadrantTask(quadrant.id)}
                  className="w-full mt-3 py-1.5 rounded-lg border border-dashed border-border/60 hover:border-border text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add task</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ── VIEW 2: KANBAN BOARD ── */}
      {viewMode === 'kanban' && (
        <div key={`${viewMode}-${range}`} className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-in fade-in slide-in-from-bottom-1 duration-200">
          {[
            { id: 'todo', title: 'To Do', tasks: kanbanColumns.todo, color: 'text-sky-500' },
            { id: 'in_progress', title: 'In Progress (Active Today)', tasks: kanbanColumns.in_progress, color: 'text-amber-500' },
            { id: 'done', title: 'Done', tasks: kanbanColumns.done, color: 'text-emerald-500' },
          ].map((col) => (
            <div
              key={col.id}
              className="rounded-2xl border border-border/60 app-panel-fill p-4 flex flex-col justify-between min-h-[360px]"
            >
              <div>
                <div className="flex items-center justify-between pb-3 border-b border-border/40 mb-3">
                  <span className={`text-xs font-bold uppercase tracking-wider ${col.color}`}>
                    {col.title}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">
                    {col.tasks.length}
                  </span>
                </div>

                <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                  <AnimatePresence initial={false}>
                  {col.tasks.map((task) => {
                    const cat = categories.find((c) => c.id === task.categoryId);
                    return (
                      <motion.div
                        {...completionMotion()} data-completing={completion.isCompleting(task.id)}
                        key={task.id}
                        className="app-glass-surface p-3 rounded-xl bg-card border border-border/70 hover:border-primary/40 shadow-xs transition-all space-y-1.5"
                      >
                        <div className="flex items-center gap-[0.8625rem]">
                          <button type="button" role="checkbox" aria-checked={(task.status === 'finished' && !completion.isReopening(task.id)) || completion.isCompleting(task.id)} aria-label={`${task.status === 'finished' ? 'Reopen' : 'Complete'} ${task.title}`} disabled={completion.isSaving(task.id)} onClick={(event) => { event.stopPropagation(); completion.toggleCompletion(task.id, task.status === 'finished', event.currentTarget, () => toggleTaskStatus(task.id)); }} className="completion-checkbox task-completion-checkbox size-4"><Check aria-hidden="true" /></button>
                          <button data-keyboard-item={task.id} type="button" onClick={() => setInspectingTask(task)} className={`task-detail-trigger completion-title min-w-0 text-left text-xs font-semibold hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${task.status === 'finished' ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                            {task.title}
                          </button>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                          {cat && (
                            <span className="flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: cat.color }} />
                              {cat.name}
                            </span>
                          )}
                          {task.actualMinutes ? (
                            <span className="font-mono text-emerald-500 font-bold">
                              {task.actualMinutes}m logged
                            </span>
                          ) : null}
                        </div>
                      </motion.div>
                    );
                  })}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Task Inspector Drawer */}
      <TaskInspectorDrawer
        task={inspectingTask}
        isOpen={Boolean(inspectingTask)}
        onClose={() => setInspectingTask(null)}
      />
    </div>
  );
}
