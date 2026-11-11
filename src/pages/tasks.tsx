import { Skeleton } from '@/components/ui/skeleton';
import { useActivityDay } from '@/hooks/useActivityDay';
import { PlanningFeedback } from '@/components/PlanningFeedback';
import { Link } from 'wouter';
import { useEffect, useState, useMemo, useRef, type ReactNode } from 'react';
import { motion, AnimatePresence, Reorder, useDragControls } from 'framer-motion';
import { toast } from '@/lib/toast';
import {
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Clock3,
  Timer,
  History,
  Link2,
  ListChecks,
  Loader2,
  Pencil,
  Trash2,
  Tag,
  AlertCircle,
  Repeat,
  FolderGit2,
  GripVertical,
  MoreVertical,
  Plus,
  Save,
  CheckSquare,
  Square,
  XCircle,
  Filter,
  Sparkles,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useHabits, getTodayId } from '@/hooks/useHabits';
import { useCategories } from '@/hooks/useCategories';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import { getSegmentCapacity } from '@/utils/taskCapacity';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { DurationInput } from '@/components/DurationInput';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import type { SegmentTask, TaskPriority, TaskStatus, TaskSubtask } from '@/types/tasks';
import type { TimeSegment } from '@/types/habits';

function formatTaskDate(dateId: string): string {
  if (!dateId || dateId === 'inbox') return 'Today';
  const [year, month, day] = dateId.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatCompletedAt(value: SegmentTask['completedAt']): string {
  if (!value) return '';
  const date = typeof value === 'string' ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getTomorrowId(todayId: string): string {
  const [year, month, day] = todayId.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function clearTaskListFiltersFromUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete('search');
  url.searchParams.delete('goalId');
  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, '', nextUrl);
}

function DraggableTaskCard({ task, onReorderEnd, children }: {
  task: SegmentTask;
  onReorderEnd: () => void;
  children: ReactNode;
}) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      {...completionMotion()}
      value={task}
      id={task.id}
      dragListener={false}
      dragControls={dragControls}
      dragElastic={0.08}
      dragSnapToOrigin
      onDragEnd={onReorderEnd}
      whileDrag={{ scale: 1.015, zIndex: 2, boxShadow: '0 18px 36px -18px hsl(var(--foreground) / .35)' }}
      transition={{ layout: { type: 'spring', stiffness: 520, damping: 38, mass: 0.8 } }}
      className="relative rounded-2xl"
    >
      <button
        type="button"
        aria-label={`Drag to reorder ${task.title}`}
        title="Drag to reorder"
        className="absolute left-2 top-3 z-10 flex h-8 w-7 touch-none cursor-grab items-center justify-center rounded-lg text-muted-foreground/45 transition-colors hover:bg-muted/70 hover:text-foreground active:cursor-grabbing sm:opacity-60 sm:hover:opacity-100"
        onPointerDown={(event) => { event.stopPropagation(); dragControls.start(event); }}
        onClick={(event) => event.stopPropagation()}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      {children}
    </Reorder.Item>
  );
}

export default function TasksPage() {
  const completion = useSmoothCompletion();
  const { todayId } = useActivityDay();
  const {
    allTasks,
    todayTasks,
    pastTasks,
    futureTasks,
    overdueTasks,
    droppedTasks,
    recentFinishedTasks,
    taskTemplates,
    loading,
    error,
    addTask,
    editTask,
    toggleTaskStatus,
    setTaskStatus,
    deleteTask,
    reorderTasks,
    assignTaskToTodaySegment,
    toggleSubtask,
    addSubtask,
    deleteSubtask,
    skipRecurrenceOccurrence,
    bulkSetStatus,
    bulkMoveDate,
    bulkSetCategory,
    bulkLinkSegment,
    bulkDelete,
    saveTaskAsTemplate,
    addTaskFromTemplate,
    deleteTaskTemplate,
  } = useTasks();

  const { segments: todaySegments } = useHabits();
  const { categories, getCategory } = useCategories();
  const { sessions } = useFocusSessions();

  type TabType = 'today' | 'overdue' | 'future' | 'dropped';
  const [activeTab, setActiveTab] = useState<TabType>('today');
  const [taskSearch, setTaskSearch] = useState(() => new URLSearchParams(window.location.search).get('search') ?? '');
  const [goalFilter, setGoalFilter] = useState(() => new URLSearchParams(window.location.search).get('goalId') ?? '');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [inspectingTaskId, setInspectingTaskId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const inspectingTask = allTasks.find((task) => task.id === inspectingTaskId) ?? null;
  const [finishedExpanded, setFinishedExpanded] = useState(false);
  const [templatesExpanded, setTemplatesExpanded] = useState(false);
  const [newSubtaskInputs, setNewSubtaskInputs] = useState<Record<string, string>>({});
  const [reorderedPendingTasks, setReorderedPendingTasks] = useState<SegmentTask[] | null>(null);
  const reorderedPendingTasksRef = useRef<SegmentTask[] | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('search') || new URLSearchParams(window.location.search).has('goalId')) clearTaskListFiltersFromUrl();
    const handleSearch = (event: Event) => {
      const detail = (event as CustomEvent<{ query?: string; goalId?: string }>).detail;
      setTaskSearch(detail?.query ?? '');
      setGoalFilter(detail?.goalId ?? '');
      clearTaskListFiltersFromUrl();
    };
    window.addEventListener('lumina_tasks_search', handleSearch);
    return () => window.removeEventListener('lumina_tasks_search', handleSearch);
  }, []);

  useEffect(() => {
    const requestedTaskId = new URLSearchParams(window.location.search).get('taskId');
    if (!requestedTaskId) return;
    const requestedTask = allTasks.find((task) => task.id === requestedTaskId);
    if (requestedTask) {
      setInspectingTaskId(requestedTask.id);
      setInspectorOpen(true);
      const url = new URL(window.location.href);
      url.searchParams.delete('taskId');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } else if (!loading) {
      const url = new URL(window.location.href);
      url.searchParams.delete('taskId');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [allTasks, loading]);

  // Compute focus minutes per task
  const taskFocusMinutes = useMemo(() => {
    const map: Record<string, number> = {};
    sessions.forEach((s) => {
      if (s.taskId) {
        map[s.taskId] = (map[s.taskId] || 0) + Math.round(s.durationSeconds / 60);
      }
    });
    return map;
  }, [sessions]);

  // Filter tasks based on tab & category
  const activeTaskList = useMemo(() => {
    let list: SegmentTask[] = [];
    if (goalFilter) {
      list = allTasks.filter((task) => task.goalId === goalFilter);
    } else if (taskSearch.trim()) {
      const term = taskSearch.trim().toLocaleLowerCase();
      list = allTasks.filter((task) => `${task.title} ${task.notes ?? ''} ${(task.tags ?? []).join(' ')}`.toLocaleLowerCase().includes(term));
    } else if (activeTab === 'today') list = todayTasks;
    else if (activeTab === 'overdue') list = overdueTasks;
    else if (activeTab === 'future') list = futureTasks;
    else if (activeTab === 'dropped') list = droppedTasks;

    if (selectedCategoryFilter !== 'all') {
      list = list.filter((t) => t.categoryId === selectedCategoryFilter);
    }
    return list.filter((task) => task.status !== 'finished');
  }, [activeTab, allTasks, todayTasks, overdueTasks, futureTasks, droppedTasks, selectedCategoryFilter, taskSearch, goalFilter]);

  const canReorderToday = activeTab === 'today' && !taskSearch.trim() && !goalFilter;
  const pendingTodayTasks = useMemo(() => todayTasks.filter((task) => task.status === 'pending'), [todayTasks]);
  const visiblePendingTasks = activeTaskList.filter((task) => task.status === 'pending');
  const orderedVisiblePendingTasks = reorderedPendingTasks
    ? reorderedPendingTasks.filter((task) => selectedCategoryFilter === 'all' || task.categoryId === selectedCategoryFilter)
    : visiblePendingTasks;
  const displayedTasks = canReorderToday
    ? [...orderedVisiblePendingTasks, ...activeTaskList.filter((task) => task.status !== 'pending')]
    : activeTaskList;

  useEffect(() => {
    reorderedPendingTasksRef.current = null;
    setReorderedPendingTasks(null);
  }, [activeTab, selectedCategoryFilter, taskSearch, goalFilter]);

  const handleTodayReorder = (newVisibleOrder: SegmentTask[]) => {
    const nextOrder = (reorderedPendingTasksRef.current ?? pendingTodayTasks).slice();
    const visibleIds = new Set(visiblePendingTasks.map((task) => task.id));
    let visibleIndex = 0;
    for (let index = 0; index < nextOrder.length; index += 1) {
      if (visibleIds.has(nextOrder[index].id) && visibleIndex < newVisibleOrder.length) {
        nextOrder[index] = newVisibleOrder[visibleIndex++];
      }
    }
    reorderedPendingTasksRef.current = nextOrder;
    setReorderedPendingTasks(nextOrder);
  };

  const handleTodayReorderEnd = async () => {
    const finalOrder = reorderedPendingTasksRef.current;
    if (!finalOrder) return;
    await reorderTasks(finalOrder);
    reorderedPendingTasksRef.current = null;
    setReorderedPendingTasks(null);
  };

  // Bulk selection toggles
  const toggleSelectTask = (id: string) => {
    setSelectedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const selectAllActive = () => {
    if (selectedTaskIds.length === activeTaskList.length) {
      setSelectedTaskIds([]);
    } else {
      setSelectedTaskIds(activeTaskList.map((t) => t.id));
    }
  };

  return (
    <div className="app-glass-canvas flex min-h-0 flex-col bg-background lumina-mesh-bg pb-24">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full flex flex-col gap-5">
          {/* Header */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                  Natural capture, structured categories, subtasks, and smart lists.
                </p>
              </div>

              {/* Template Drawer Toggle */}
              {taskTemplates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTemplatesExpanded(!templatesExpanded)}
                  className="px-3 py-1.5 rounded-xl border border-border/70 bg-card/60 hover:bg-card text-xs font-semibold text-foreground transition flex items-center gap-1.5 shadow-sm"
                >
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  <span>Templates ({taskTemplates.length})</span>
                </button>
              )}
            </div>
          </div>

          <PlanningFeedback tasks={todayTasks} dateId={todayId} />

          {/* Task Templates Drawer (if open) */}
          <AnimatePresence>
            {templatesExpanded && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Reusable Task Templates
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Click to add to Today
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {taskTemplates.map((template) => (
                    <div
                      key={template.id}
                      className="app-glass-surface flex items-center justify-between p-2.5 rounded-xl bg-card border border-border/60 text-xs shadow-sm"
                    >
                      <div className="min-w-0 pr-2">
                        <span className="font-semibold text-foreground truncate block">
                          {template.title}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {template.estimatedMinutes ? `~${template.estimatedMinutes}m` : 'No estimate'}
                          {template.subtasks?.length ? ` · ${template.subtasks.length} subtasks` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await addTaskFromTemplate(template.id);
                            toast.success(`Created task from "${template.title}"`);
                          }}
                          className="px-2 py-1 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold hover:bg-primary/90 transition"
                        >
                          Use
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTaskTemplate(template.id)}
                          className="p-1 rounded-lg text-muted-foreground hover:text-rose-500 transition"
                          title="Delete template"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Smart Capture Input Card */}
          <SmartCaptureInput
            placeholder="Quick capture: e.g. Prepare project outline @today ~1h30m #work !1 // add context"
            onAddTask={async (t) => {
              await addTask(t);
              toast.success('Task created');
            }}
          />

          {(taskSearch || goalFilter) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-xs">
              <span className="min-w-0 truncate text-muted-foreground">{goalFilter ? 'Supporting tasks across all task lists' : <>Search results across all task lists for <strong className="font-semibold text-foreground">{taskSearch}</strong></>}</span>
              <button type="button" onClick={() => { setTaskSearch(''); setGoalFilter(''); clearTaskListFiltersFromUrl(); }} className="shrink-0 rounded-lg px-2 py-1 font-semibold text-primary transition hover:bg-primary/10">Clear filter</button>
            </div>
          )}

          {/* Smart Lists Filter Tabs */}
          <div className={`flex flex-wrap items-center justify-between gap-2 pt-1 border-b border-border/50 pb-3 ${taskSearch || goalFilter ? 'opacity-55' : ''}`}>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'today' as TabType, label: 'Today', count: todayTasks.length, icon: Calendar },
                { id: 'overdue' as TabType, label: 'Overdue', count: overdueTasks.length, icon: AlertCircle },
                { id: 'future' as TabType, label: 'Upcoming', count: futureTasks.length, icon: Clock3 },
                { id: 'dropped' as TabType, label: 'Dropped', count: droppedTasks.length, icon: XCircle },
              ].map(({ id, label, count, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveTab(id);
                    setTaskSearch('');
                    setGoalFilter('');
                    clearTaskListFiltersFromUrl();
                    setSelectedTaskIds([]);
                    setSelectionMode(false);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    activeTab === id
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                  {count > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                        activeTab === id
                          ? 'bg-white/20 text-primary-foreground'
                          : 'bg-background/80 text-muted-foreground'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Category Filter Dropdown */}
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Filter className="w-3.5 h-3.5" />
              <select
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="rounded-xl border border-border/60 bg-muted/40 px-2.5 py-1 text-xs text-foreground focus:outline-none"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Active Tasks List */}
          <motion.div key={activeTab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="space-y-2">
            {activeTaskList.length > 0 && (
              <div className="flex items-center justify-between px-1 text-xs text-muted-foreground font-semibold">
                <div className="flex items-center gap-3">
                  <button type="button" aria-pressed={selectionMode} onClick={() => { setSelectionMode((value) => !value); setSelectedTaskIds([]); }} className="hover:text-foreground transition">{selectionMode ? 'Done selecting' : 'Select tasks'}</button>
                  {selectionMode && <button type="button" onClick={selectAllActive} className="hover:text-foreground transition flex items-center gap-1.5">{selectedTaskIds.length === activeTaskList.length ? <CheckSquare className="w-3.5 h-3.5 text-primary" /> : <Square className="w-3.5 h-3.5" />}<span>Select All ({activeTaskList.length})</span></button>}
                </div>
                <span>{activeTaskList.length} items</span>
              </div>
            )}

            {loading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-16 rounded-2xl bg-muted/40 border border-border/50" />
                ))}
              </div>
            ) : activeTaskList.length === 0 ? (
              <motion.div initial={{ height: 0, opacity: 0, paddingTop: 0, paddingBottom: 0 }} animate={{ height: 'auto', opacity: 1, paddingTop: 48, paddingBottom: 48 }} transition={{ delay: .32, duration: .18 }} className="overflow-hidden py-12 rounded-3xl border border-dashed border-border text-center text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">No tasks in this list</p>
                <p>Type above to capture a task with natural grammar.</p>
              </motion.div>
            ) : null}
              <Reorder.Group as="div" axis="y" values={canReorderToday ? orderedVisiblePendingTasks : []} onReorder={handleTodayReorder} className="space-y-2 overflow-x-clip">
                <AnimatePresence initial={false}>
                {displayedTasks.map((task) => {
                  const isDraggable = canReorderToday && task.status === 'pending';
                  const isSelected = selectedTaskIds.includes(task.id);
                  const isDone = task.status === 'finished' || completion.isCompleting(task.id);
                  const isDropped = task.status === 'dropped';
                  const cat = getCategory(task.categoryId);
                  const focusMin = taskFocusMinutes[task.id] || 0;
                  const subtasks = task.subtasks || [];
                  const subtasksDone = subtasks.filter((st) => st.completed).length;

                  const card = (
                    <motion.div
                      {...(!isDraggable ? completionMotion() : {})}
                      data-completing={completion.isCompleting(task.id)}
                      key={task.id}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('button, a, input, select, textarea, label, [role="menuitem"]')) return;
                        if (selectionMode) toggleSelectTask(task.id);
                        else { setInspectingTaskId(task.id); setInspectorOpen(true); }
                      }}
                      className={`app-glass-surface cursor-pointer rounded-2xl border p-3.5 transition shadow-sm space-y-2 ${isDraggable ? 'pl-11' : ''} ${
                        isDone
                          ? 'border-emerald-500/25 bg-emerald-500/5'
                          : isDropped
                          ? 'border-border/40 bg-muted/30 opacity-70'
                          : isSelected
                          ? 'border-primary/50 bg-primary/5'
                          : 'border-border/70 app-panel-fill hover:border-border'
                      }`}
                    >
                      {/* Top Row: Checkbox, Title, Badges, Action dropdown */}
                      <div className="flex items-start gap-2.5">
                        {/* Select checkbox for bulk */}
                        {selectionMode && <button
                          type="button"
                          onClick={() => toggleSelectTask(task.id)}
                          className="mt-0.5 p-0.5 text-muted-foreground hover:text-foreground transition"
                          title="Select for bulk action"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-primary" />
                          ) : (
                            <Square className="w-4 h-4 text-muted-foreground/50" />
                          )}
                        </button>}

                        {/* Status Checkbox */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            completion.toggleCompletion(task.id, task.status === 'finished', e.currentTarget, () => toggleTaskStatus(task.id));
                          }}
                          role="checkbox" aria-checked={isDone} aria-label={`Complete ${task.title}`} disabled={completion.isSaving(task.id)}
                          className={`completion-checkbox mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-lg border transition ${
                            isDone
                              ? 'border-emerald-500 bg-emerald-500 text-white'
                              : isDropped
                              ? 'border-muted-foreground bg-muted text-muted-foreground'
                              : 'border-border bg-background/80 hover:border-primary/60 text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>

                        {/* Title & Metadata */}
                        <div className="min-w-0 flex-1">
                          <p
                            className={`task-title completion-title text-sm font-bold leading-relaxed ${
                              task.status === 'finished'
                                ? 'line-through text-muted-foreground'
                                : isDropped
                                ? 'line-through text-muted-foreground/70'
                                : 'text-foreground'
                            }`}
                          >
                            {task.title}
                          </p>

                          {/* Metadata row */}
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] text-muted-foreground">
                            {/* Category badge */}
                            {cat && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium text-[10px]"
                                style={{
                                  backgroundColor: `${cat.color}15`,
                                  color: cat.color,
                                  borderColor: `${cat.color}30`,
                                }}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: cat.color }}
                                />
                                {cat.name}
                              </span>
                            )}

                            {/* Priority badge */}
                            {task.priority && (
                              <span
                                className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                                  task.priority === 1
                                    ? 'bg-rose-500/15 text-rose-400'
                                    : task.priority === 2
                                    ? 'bg-amber-500/15 text-amber-400'
                                    : 'bg-sky-500/15 text-sky-400'
                                }`}
                              >
                                !{task.priority}
                              </span>
                            )}

                            {/* Segment Link */}
                            {task.segmentName && (
                              <span className="flex items-center gap-0.5 text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded-md text-[10px]">
                                <FolderGit2 className="w-2.5 h-2.5" />
                                {task.segmentName}
                              </span>
                            )}

                            {/* Recurrence */}
                            {task.recurrence && (
                              <span className="flex items-center gap-0.5 text-indigo-400 bg-indigo-500/10 px-1.5 py-0.5 rounded-md text-[10px]">
                                <Repeat className="w-2.5 h-2.5" />
                                {task.recurrence.type}
                              </span>
                            )}

                            {/* Date info */}
                            <span>· {formatTaskDate(task.dateId)}</span>

                            {/* Due date */}
                            {task.dueDate && (
                              <span className="text-amber-400 font-medium">
                                due {task.dueDate}
                              </span>
                            )}

                            {/* Focus / estimate */}
                            {task.estimatedMinutes || focusMin > 0 ? (
                              <span className="flex items-center gap-1 font-mono text-[10px] bg-muted/60 px-1.5 py-0.5 rounded">
                                <Timer className="w-2.5 h-2.5 text-primary" />
                                {focusMin > 0 ? `${focusMin}m` : '0m'}
                                {task.estimatedMinutes ? ` / ${task.estimatedMinutes}m` : ''}
                              </span>
                            ) : null}
                          </div>

                          {/* Notes (if any) */}
                          {task.notes && (
                            <p className="mt-1 text-xs text-muted-foreground/90 italic bg-muted/30 p-1.5 rounded-lg border border-border/40">
                              {task.notes}
                            </p>
                          )}

                          {/* Subtasks Checklist */}
                          {subtasks.length > 0 && (
                            <div className="mt-2 space-y-1 pl-1 border-l-2 border-border/60">
                              <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-1">
                                Subtasks ({subtasksDone}/{subtasks.length})
                              </span>
                              {subtasks.map((st) => (
                                <div
                                  key={st.id}
                                  className="flex items-center justify-between text-xs py-0.5"
                                >
                                  <label className="flex items-center gap-2 cursor-pointer truncate">
                                    <input
                                      type="checkbox"
                                      checked={st.completed}
                                      onChange={() => toggleSubtask(task.id, st.id)}
                                      className="h-3.5 w-3.5 accent-primary rounded"
                                    />
                                    <span
                                      className={`task-title ${
                                        st.completed
                                          ? 'line-through text-muted-foreground'
                                          : 'text-foreground font-medium'
                                      }`}
                                    >
                                      {st.title}
                                    </span>
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => deleteSubtask(task.id, st.id)}
                                    className="text-muted-foreground hover:text-rose-400 p-0.5 transition"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Inline add subtask */}
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <input
                              type="text"
                              value={newSubtaskInputs[task.id] || ''}
                              onChange={(e) =>
                                setNewSubtaskInputs((p) => ({
                                  ...p,
                                  [task.id]: e.target.value,
                                }))
                              }
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter') {
                                  const val = newSubtaskInputs[task.id]?.trim();
                                  if (val) {
                                    await addSubtask(task.id, val);
                                    setNewSubtaskInputs((p) => ({ ...p, [task.id]: '' }));
                                  }
                                }
                              }}
                              placeholder="+ Add subtask (press Enter)"
                              className="w-48 bg-transparent text-[11px] text-foreground placeholder:text-muted-foreground/60 outline-none border-b border-border/40 focus:border-primary/60 pb-0.5"
                            />
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          {/* Focus Button */}
                          {!isDone && !isDropped && (
                            <Link
                              href={`/focus?taskId=${task.id}`}
                              title="Start Focus Session"
                              className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition"
                            >
                              <Timer className="w-4 h-4" />
                            </Link>
                          )}

                          {/* 3-dots Menu */}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48 rounded-2xl">
                              <DropdownMenuItem
                                onClick={async () => {
                                  await saveTaskAsTemplate(task.id);
                                  toast.success('Saved task as reusable template');
                                }}
                                className="gap-2 cursor-pointer rounded-xl text-xs"
                              >
                                <Save className="w-3.5 h-3.5" />
                                Save as Template
                              </DropdownMenuItem>

                              {task.recurrence && (
                                <DropdownMenuItem
                                  onClick={async () => {
                                    await skipRecurrenceOccurrence(task.id);
                                    toast.success('Occurrence skipped');
                                  }}
                                  className="gap-2 cursor-pointer rounded-xl text-xs"
                                >
                                  <Repeat className="w-3.5 h-3.5 text-indigo-400" />
                                  Skip Occurrence
                                </DropdownMenuItem>
                              )}

                              <DropdownMenuItem
                                onClick={() => setTaskStatus(task.id, 'dropped')}
                                className="gap-2 cursor-pointer rounded-xl text-xs text-amber-500"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Mark Dropped
                              </DropdownMenuItem>

                              <DropdownMenuSeparator />

                              <DropdownMenuItem
                                onClick={() => {
                                  if (confirm(`Delete "${task.title}"?`)) {
                                    deleteTask(task.id);
                                    toast.success('Task moved to Trash');
                                  }
                                }}
                                className="gap-2 cursor-pointer rounded-xl text-xs text-rose-500 focus:text-rose-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete Task
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </motion.div>
                  );
                  return isDraggable
                    ? <DraggableTaskCard key={task.id} task={task} onReorderEnd={handleTodayReorderEnd}>{card}</DraggableTaskCard>
                    : card;
                })}
                </AnimatePresence>
              </Reorder.Group>
          </motion.div>

          {/* Finished Tasks Drawer */}
          <section className="overflow-hidden rounded-2xl border border-border app-panel-fill mt-4">
            <button
              type="button"
              onClick={() => setFinishedExpanded((c) => !c)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
                  <History className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-primary/80">
                    Finished History
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {recentFinishedTasks.length} completed tasks
                  </p>
                </div>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-muted-foreground transition-transform ${
                  finishedExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence>
              {finishedExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden border-t border-border/40 p-4 space-y-2"
                >
                  {recentFinishedTasks.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-3">
                      No finished tasks yet.
                    </p>
                  ) : (
                    recentFinishedTasks.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between p-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 text-xs text-muted-foreground"
                      >
                        <button type="button" role="checkbox" aria-checked="true" aria-label={`Reopen ${t.title}`} disabled={completion.isSaving(t.id)} onClick={(event) => completion.toggleCompletion(t.id, true, event.currentTarget, () => toggleTaskStatus(t.id))} className="completion-checkbox mr-2 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-emerald-500 text-emerald-500">
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <span className="line-through task-title pr-2 font-medium flex-1">
                          {t.title}
                        </span>
                        <span className="text-[10px] font-mono shrink-0">
                          {formatTaskDate(t.dateId)}
                        </span>
                      </div>
                    ))
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        </div>
      </main>

      {/* Floating Bulk Action Bar (appears when items are selected) */}
      <AnimatePresence>
        {selectionMode && selectedTaskIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 30 }}
            className="app-popup-surface fixed bottom-6 inset-x-4 max-w-2xl mx-auto z-50 rounded-2xl border border-primary/40 p-3 shadow-2xl flex flex-wrap items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <span className="w-2 h-2 rounded-full bg-primary" />
              <span>{selectedTaskIds.length} tasks selected</span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Move to Tomorrow */}
              <button
                type="button"
                onClick={async () => {
                  await bulkMoveDate(selectedTaskIds, getTomorrowId(todayId));
                  toast.success(`Moved ${selectedTaskIds.length} tasks to tomorrow`);
                  setSelectedTaskIds([]);
                }}
                className="px-2.5 py-1 rounded-xl bg-muted hover:bg-muted/80 text-foreground text-xs font-semibold transition"
              >
                To Tomorrow
              </button>

              {/* Mark Completed */}
              <button
                type="button"
                onClick={async () => {
                  await bulkSetStatus(selectedTaskIds, 'finished');
                  toast.success(`Marked ${selectedTaskIds.length} tasks complete`);
                  setSelectedTaskIds([]);
                }}
                className="px-2.5 py-1 rounded-xl bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 text-xs font-bold transition"
              >
                Complete
              </button>

              {/* Mark Dropped */}
              <button
                type="button"
                onClick={async () => {
                  await bulkSetStatus(selectedTaskIds, 'dropped');
                  toast.success(`Marked ${selectedTaskIds.length} tasks dropped`);
                  setSelectedTaskIds([]);
                }}
                className="px-2.5 py-1 rounded-xl bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 text-xs font-bold transition"
              >
                Drop
              </button>

              {/* Delete */}
              <button
                type="button"
                onClick={async () => {
                  if (confirm(`Delete ${selectedTaskIds.length} tasks?`)) {
                    await bulkDelete(selectedTaskIds);
                    toast.success(`Deleted ${selectedTaskIds.length} tasks`);
                    setSelectedTaskIds([]);
                  }
                }}
                className="p-1.5 rounded-xl text-rose-500 hover:bg-rose-500/20 transition"
                title="Delete selected"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <TaskInspectorDrawer task={inspectingTask} isOpen={inspectorOpen && Boolean(inspectingTask)} onClose={() => setInspectorOpen(false)} />
    </div>
  );
}
