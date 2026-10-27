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
import { useCategories } from '@/hooks/useCategories';
import { SegmentTask, TaskPriority } from '@/types/tasks';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';

type BoardViewMode = 'eisenhower' | 'kanban';
type MatrixQuadrant = 'do_first' | 'schedule' | 'delegate' | 'eliminate';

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
    colorClass: 'text-slate-400',
    badgeClass: 'bg-muted text-muted-foreground border-border/60',
    borderClass: 'border-border/60 bg-muted/10',
    defaultPriority: 3,
  },
];

export default function BoardsPage() {
  const { allTasks, editTask, addTask, toggleTaskStatus, setTaskQuadrant } = useTasks();
  const { categories } = useCategories();

  const [viewMode, setViewMode] = useState<BoardViewMode>('eisenhower');
  const [autoSort, setAutoSort] = useState<boolean>(true);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  // Active tasks only
  const activeTasks = useMemo(() => {
    let list = allTasks.filter((t) => t.status !== 'dropped');
    if (selectedCategoryId) {
      list = list.filter((t) => t.categoryId === selectedCategoryId);
    }
    return list;
  }, [allTasks, selectedCategoryId]);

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
        dateId: quadrant === 'do_first' ? new Date().toISOString().split('T')[0] : 'inbox',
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 select-none">
      {/* Top Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/50">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <LayoutGrid className="w-6 h-6 text-primary" />
            <span>Productivity Boards</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Prioritize high-impact work using the Eisenhower Matrix or track task flow in Kanban.
          </p>
        </div>

        {/* View Switcher & Settings */}
        <div className="flex items-center gap-3 flex-wrap">
          {/* Switcher */}
          <div className="flex rounded-xl bg-muted/60 p-1 border border-border/50 text-xs font-semibold">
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

          {/* Auto-Sort toggle (Eisenhower only) */}
          {viewMode === 'eisenhower' && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border/50 bg-card/50 text-xs">
              <Switch
                id="auto-sort"
                checked={autoSort}
                onCheckedChange={setAutoSort}
                className="scale-75"
              />
              <Label htmlFor="auto-sort" className="text-xs font-medium cursor-pointer text-muted-foreground">
                Auto-Sort by Priority
              </Label>
            </div>
          )}
        </div>
      </div>

      {/* ── VIEW 1: EISENHOWER MATRIX (4 QUADRANTS) ── */}
      {viewMode === 'eisenhower' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {QUADRANTS.map((quadrant) => {
            const tasksInQ = quadrantTasks[quadrant.id] || [];
            return (
              <div
                key={quadrant.id}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDropToQuadrant(e, quadrant.id)}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between min-h-[280px] transition-all backdrop-blur-xl ${quadrant.borderClass}`}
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
                    {tasksInQ.length === 0 ? (
                      <p className="text-xs text-muted-foreground/70 py-8 text-center italic">
                        Drop tasks here or click + to add.
                      </p>
                    ) : (
                      tasksInQ.map((task) => {
                        const cat = categories.find((c) => c.id === task.categoryId);
                        return (
                          <div
                            key={task.id}
                            draggable
                            onDragStart={(e) => handleDragStart(e, task.id)}
                            onClick={() => setInspectingTask(task)}
                            className="group flex items-center justify-between gap-2 p-2.5 rounded-xl bg-card border border-border/70 hover:border-primary/40 shadow-xs cursor-pointer hover:scale-[1.01] transition-all"
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <GripVertical className="w-3 h-3 text-muted-foreground/30 group-hover:text-muted-foreground cursor-grab shrink-0" />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleTaskStatus(task.id);
                                }}
                                className="w-3.5 h-3.5 rounded border border-border/80 hover:border-primary flex items-center justify-center shrink-0"
                              >
                                <Check className="w-2.5 h-2.5 opacity-0 group-hover:opacity-40" />
                              </button>
                              <span className="text-xs font-medium text-foreground truncate">
                                {task.title}
                              </span>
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
                          </div>
                        );
                      })
                    )}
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
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { id: 'todo', title: 'To Do', tasks: kanbanColumns.todo, color: 'text-sky-500' },
            { id: 'in_progress', title: 'In Progress (Active Today)', tasks: kanbanColumns.in_progress, color: 'text-amber-500' },
            { id: 'done', title: 'Done', tasks: kanbanColumns.done, color: 'text-emerald-500' },
          ].map((col) => (
            <div
              key={col.id}
              className="rounded-2xl border border-border/60 bg-card/60 backdrop-blur-xl p-4 flex flex-col justify-between min-h-[360px]"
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
                  {col.tasks.map((task) => {
                    const cat = categories.find((c) => c.id === task.categoryId);
                    return (
                      <div
                        key={task.id}
                        onClick={() => setInspectingTask(task)}
                        className="p-3 rounded-xl bg-card border border-border/70 hover:border-primary/40 shadow-xs cursor-pointer transition-all space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-semibold ${task.status === 'finished' ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                            {task.title}
                          </span>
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
                      </div>
                    );
                  })}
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
