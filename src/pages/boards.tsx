import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import * as React from 'react';
import { useState, useMemo } from 'react';
import {
  LayoutGrid,
  Kanban,
  Plus,
  GripVertical,
} from 'lucide-react';
import { CompletionCheckbox, CompletionTitle } from '@/components/ui/CompletionControls';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { SegmentTask, TaskPriority } from '@/types/tasks';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/lib/toast';
import { endOfWeek, format, startOfWeek } from 'date-fns';
import { useLocation } from 'wouter';
import { stepBoardFocus, type BoardArrowDirection } from '@/utils/boardKeyboardNav';
import { buildActiveChildrenMap, computeEffectiveEstimateMinutes } from '@/utils/taskHierarchy';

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
  const [, setLocation] = useLocation();
  const completion = useSmoothCompletion();
  const { allTasks, editTask, addTask, toggleTaskStatus } = useTasks();
  const { categories } = useCategories();

  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const activityTodayId = dayCycle?.activeDayId ?? clockTodayId;
  const [viewMode, setViewMode] = useState<BoardViewMode>('eisenhower');
  const [autoSort, setAutoSort] = useState<boolean>(true);
  const [range, setRange] = useState<MatrixRange>('week');
  const [includeScheduled, setIncludeScheduled] = useState(true);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const boardContainerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const clear = () => {
      setRange('week');
      setIncludeScheduled(true);
      setSelectedCategoryId(null);
      toast.success('Board filters reset');
    };
    const openCreate = () => {
      window.dispatchEvent(new Event('lumina_open_quick_add'));
    };
    window.addEventListener('karmyatra:clear-filters', clear);
    window.addEventListener('karmyatra:new-item', openCreate);
    return () => {
      window.removeEventListener('karmyatra:clear-filters', clear);
      window.removeEventListener('karmyatra:new-item', openCreate);
    };
  }, []);

  const handleBoardGridKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;
      const itemBtn = target?.closest<HTMLElement>('[data-keyboard-item]');
      if (!itemBtn) return;

      if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const root = boardContainerRef.current;
        if (!root) return;
        const zoneEls = Array.from(root.querySelectorAll<HTMLElement>('[data-board-zone]'));
        const currentZoneEl = itemBtn.closest<HTMLElement>('[data-board-zone]');
        if (!currentZoneEl) return;
        const zoneIndex = zoneEls.indexOf(currentZoneEl);
        const zoneItems = zoneEls.map(zoneEl =>
          Array.from(zoneEl.querySelectorAll<HTMLElement>('[data-keyboard-item]')),
        );
        const itemIndex = zoneItems[zoneIndex]?.indexOf(itemBtn) ?? -1;
        if (zoneIndex < 0 || itemIndex < 0) return;

        const isDesktop = typeof window !== 'undefined' ? window.innerWidth >= 768 : true;
        const columnsPerRow = isDesktop ? (viewMode === 'eisenhower' ? 2 : 3) : 1;
        const nextPos = stepBoardFocus(
          zoneItems.map(items => items.length),
          columnsPerRow,
          { zoneIndex, itemIndex },
          event.key as BoardArrowDirection,
        );
        if (nextPos) {
          event.preventDefault();
          event.stopPropagation();
          zoneItems[nextPos.zoneIndex]?.[nextPos.itemIndex]?.focus();
        }
        return;
      }

      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'Enter') {
        const taskId = itemBtn.dataset.keyboardItem;
        if (!taskId) return;
        event.preventDefault();
        event.stopPropagation();
        setLocation(`/focus?taskId=${taskId}`);
      } else if (!event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'Space') {
        const checkbox = itemBtn.closest('[data-board-card]')?.querySelector<HTMLButtonElement>('[role="checkbox"]:not(:disabled)');
        if (checkbox) {
          event.preventDefault();
          event.stopPropagation();
          checkbox.click();
        }
      }
    },
    [setLocation, viewMode],
  );

  const taskById = useMemo(() => new Map(allTasks.map((t) => [t.id, t])), [allTasks]);
  const childrenByParentId = useMemo(() => buildActiveChildrenMap(allTasks), [allTasks]);
  const effectiveCategoryId = React.useCallback((task: SegmentTask) => {
    if (task.parentTaskId) {
      const parent = taskById.get(task.parentTaskId);
      if (parent) return parent.categoryId;
    }
    return task.categoryId;
  }, [taskById]);
  const effectivePriority = React.useCallback((task: SegmentTask) => {
    if (task.parentTaskId) {
      const parent = taskById.get(task.parentTaskId);
      if (parent) return parent.priority;
    }
    return task.priority;
  }, [taskById]);

  // Active tasks only
  const activeTasks = useMemo(() => {
    const todayId = format(new Date(), 'yyyy-MM-dd');
    const weekStart = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const weekEnd = format(endOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    let list = allTasks.filter((t) => t.status !== 'dropped' &&
      (includeScheduled || !t.scheduledTime) &&
      (range === 'all' || (range === 'today' ? t.dateId === todayId : Boolean(t.dateId && t.dateId >= weekStart && t.dateId <= weekEnd))));
    if (selectedCategoryId) {
      list = list.filter((t) => effectiveCategoryId(t) === selectedCategoryId);
    }
    return list;
  }, [allTasks, effectiveCategoryId, selectedCategoryId, range, includeScheduled]);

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

      // Auto-Sort Logic based on inherited Priority
      const priority = effectivePriority(task);
      if (priority === 1) {
        map.do_first.push(task);
      } else if (priority === 2) {
        map.schedule.push(task);
      } else if (priority === 3) {
        map.delegate.push(task);
      } else {
        // No priority assigned: default to eliminate/backlog
        map.eliminate.push(task);
      }
    });

    return map;
  }, [activeTasks, autoSort, effectivePriority]);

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

  const [addingQuadrant, setAddingQuadrant] = useState<MatrixQuadrant | null>(null);
  const [newQuadrantTitle, setNewQuadrantTitle] = useState('');

  const handleOpenQuadrantAdd = (quadrant: MatrixQuadrant) => {
    setAddingQuadrant(quadrant);
    setNewQuadrantTitle('');
  };

  const handleAddQuadrantTask = async (quadrant: MatrixQuadrant, rawTitle: string) => {
    const trimmed = rawTitle.trim();
    if (!trimmed) return;

    const qConfig = QUADRANTS.find((q) => q.id === quadrant);
    try {
      await addTask({
        title: trimmed,
        dateId: activityTodayId,
        segmentId: '',
        segmentName: '',
        priority: qConfig?.defaultPriority,
        matrixQuadrant: quadrant,
      });
      setNewQuadrantTitle('');
      setAddingQuadrant(null);
      toast.success('Task created');
    } catch {
      toast.error('Failed to create task');
    }
  };

  return (
    <div className="workspace-page flex min-h-full w-full flex-col gap-3 sm:gap-5">
      {/* Matrix range and view controls share a single compact row. */}
      <div
        data-keyboard-filter-bar
        className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 rounded-xl sm:rounded-2xl border border-border/60 app-panel-fill p-2 sm:p-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div data-keyboard-tabs className="app-glass-surface flex flex-wrap gap-1 rounded-xl bg-background/50 p-1" role="group" aria-label="Matrix task range">
            {(['week', 'today', 'all'] as MatrixRange[]).map((item) => <button key={item} type="button" aria-pressed={range === item} onClick={() => setRange(item)} className={`rounded-lg px-3 py-2 text-xs font-semibold capitalize transition ${range === item ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{item === 'all' ? 'All open' : item === 'week' ? 'This week' : 'Today'}</button>)}
          </div>
          <div role="tablist" data-keyboard-tabs data-keyboard-tabs-primary aria-label="Board view" className="app-glass-surface flex rounded-xl bg-muted/60 p-1 border border-border/50 text-xs font-semibold">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'eisenhower'}
              onClick={() => setViewMode('eisenhower')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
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
              role="tab"
              aria-selected={viewMode === 'kanban'}
              onClick={() => setViewMode('kanban')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                viewMode === 'kanban'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              <span>Kanban</span>
            </button>
          </div>
          {categories.length > 0 && (
            <select
              aria-label="Filter by category"
              value={selectedCategoryId ?? ''}
              onChange={(event) => setSelectedCategoryId(event.target.value || null)}
              className="h-9 rounded-xl border border-border/50 bg-background/70 px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="">All categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          )}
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
        <div
          ref={boardContainerRef}
          data-keyboard-primary
          data-keyboard-grid-2d
          tabIndex={-1}
          onKeyDown={handleBoardGridKeyDown}
          key={`${viewMode}-${range}`}
          className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in slide-in-from-bottom-1 duration-200"
        >
          {QUADRANTS.map((quadrant, quadrantIndex) => {
            const tasksInQ = quadrantTasks[quadrant.id] || [];
            return (
              <div
                key={quadrant.id}
                data-board-zone={quadrantIndex}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDropToQuadrant(e, quadrant.id)}
                className={`rounded-xl sm:rounded-2xl border p-3 sm:p-5 flex flex-col justify-between min-h-[200px] sm:min-h-[280px] transition-colors surface-tint ${quadrant.borderClass}`}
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
                      onClick={() => handleOpenQuadrantAdd(quadrant.id)}
                      className="p-1.5 rounded-lg bg-card text-muted-foreground hover:text-foreground border border-border/50 transition-colors shadow-2xs"
                      aria-label={`Add task to ${quadrant.title}`}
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
                    {tasksInQ.map((task) => {
                        const cat = categories.find((c) => c.id === effectiveCategoryId(task));
                        const parent = task.parentTaskId ? taskById.get(task.parentTaskId) : undefined;
                        const effMinutes = computeEffectiveEstimateMinutes(task, childrenByParentId.get(task.id) ?? []).effectiveEstimatedMinutes;
                        return (
                          <div
                            data-board-card
                            data-completing={completion.isCompleting(task.id)}
                            key={task.id}
                            draggable
                            onDragStartCapture={(e) => handleDragStart(e, task.id)}
                            className="ui-enter-surface app-glass-surface group flex items-center justify-between gap-2 p-2.5 rounded-xl bg-card border border-border/70 hover:border-primary/40 has-[[data-keyboard-item]:focus-visible]:border-primary/40 shadow-xs hover:scale-[1.01] has-[[data-keyboard-item]:focus-visible]:scale-[1.01] transition-[transform,border-color,background-color]"
                          >
                            <div className="flex items-center gap-[0.8625rem] min-w-0 flex-1">
                              <GripVertical className="w-3 h-3 text-muted-foreground/30 group-hover:text-muted-foreground shrink-0 cursor-grab" />
                              <CompletionCheckbox
                                checked={completion.isCompleting(task.id)}
                                completing={completion.isCompleting(task.id)}
                                fixedSizeClass="size-3.5"
                                label={`Complete ${task.title}`}
                                disabled={completion.isSaving(task.id)}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  completion.toggleCompletion(task.id, false, e.currentTarget, () => toggleTaskStatus(task.id));
                                }}
                              />
                              <div className="min-w-0 flex-1">
                                <CompletionTitle
                                  as="button"
                                  interactive
                                  completing={completion.isCompleting(task.id)}
                                  data-keyboard-item={task.id}
                                  data-focused-delete-task={task.id}
                                  onClick={() => setInspectingTask(task)}
                                  className="block max-w-full text-left text-xs font-medium truncate"
                                >
                                  {task.title}
                                </CompletionTitle>
                                {parent && !parent.deletedAt && (
                                  <span className="block truncate text-[10px] text-muted-foreground">Subtask of “{parent.title}”</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {cat && (
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: cat.color || '#6366f1' }}
                                  title={cat.name}
                                />
                              )}
                              {effMinutes > 0 && (
                                <span className="text-[10px] font-mono text-muted-foreground">
                                  {effMinutes}m
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>

                {/* Bottom Quick Add Anchor */}
                {addingQuadrant === quadrant.id ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleAddQuadrantTask(quadrant.id, newQuadrantTitle);
                    }}
                    className="mt-3 flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={newQuadrantTitle}
                      onChange={(event) => setNewQuadrantTitle(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          setAddingQuadrant(null);
                          setNewQuadrantTitle('');
                        }
                      }}
                      placeholder={`Add to ${quadrant.title}…`}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background/80 px-2.5 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                    <button
                      type="submit"
                      disabled={!newQuadrantTitle.trim()}
                      className="h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-45"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingQuadrant(null);
                        setNewQuadrantTitle('');
                      }}
                      className="h-9 rounded-lg border border-border px-2.5 text-xs text-muted-foreground hover:text-foreground"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleOpenQuadrantAdd(quadrant.id)}
                    className="w-full mt-3 py-1.5 rounded-lg border border-dashed border-border/60 hover:border-border text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add task</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── VIEW 2: KANBAN BOARD ── */}
      {viewMode === 'kanban' && (
        <div
          ref={boardContainerRef}
          data-keyboard-primary
          data-keyboard-grid-2d
          tabIndex={-1}
          onKeyDown={handleBoardGridKeyDown}
          key={`${viewMode}-${range}`}
          className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-in fade-in slide-in-from-bottom-1 duration-200"
        >
          {[
            { id: 'todo', title: 'To Do', tasks: kanbanColumns.todo, color: 'text-sky-500' },
            { id: 'in_progress', title: 'In Progress (Active Today)', tasks: kanbanColumns.in_progress, color: 'text-amber-500' },
            { id: 'done', title: 'Done', tasks: kanbanColumns.done, color: 'text-emerald-500' },
          ].map((col, colIndex) => (
            <div
              key={col.id}
              data-board-zone={colIndex}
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
                  {col.tasks.map((task) => {
                    const cat = categories.find((c) => c.id === effectiveCategoryId(task));
                    const parent = task.parentTaskId ? taskById.get(task.parentTaskId) : undefined;
                    const effMinutes = computeEffectiveEstimateMinutes(task, childrenByParentId.get(task.id) ?? []).effectiveEstimatedMinutes;
                    return (
                      <div
                        data-board-card
                        data-completing={completion.isCompleting(task.id)}
                        key={task.id}
                        className="ui-enter-surface app-glass-surface p-3 rounded-xl bg-card border border-border/70 hover:border-primary/40 has-[[data-keyboard-item]:focus-visible]:border-primary/40 shadow-xs transition-[border-color,background-color,opacity] duration-[420ms] ease-[cubic-bezier(.22,1,.36,1)] space-y-1.5"
                      >
                        <div className="flex items-center gap-[0.8625rem]">
                          <CompletionCheckbox
                            checked={(task.status === 'finished' && !completion.isReopening(task.id)) || completion.isCompleting(task.id)}
                            completing={completion.isCompleting(task.id)}
                            size="sm"
                            label={`${task.status === 'finished' ? 'Reopen' : 'Complete'} ${task.title}`}
                            disabled={completion.isSaving(task.id)}
                            onClick={(event) => {
                              event.stopPropagation();
                              completion.toggleCompletion(task.id, task.status === 'finished', event.currentTarget, () => toggleTaskStatus(task.id));
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <CompletionTitle
                              as="button"
                              interactive
                              completed={task.status === 'finished' && !completion.isReopening(task.id)}
                              completing={completion.isCompleting(task.id)}
                              data-keyboard-item={task.id}
                              data-focused-delete-task={task.id}
                              onClick={() => setInspectingTask(task)}
                              className="block max-w-full truncate text-left text-xs font-semibold"
                            >
                              {task.title}
                            </CompletionTitle>
                            {parent && !parent.deletedAt && (
                              <span className="block truncate text-[10px] text-muted-foreground">Subtask of “{parent.title}”</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                          {cat && (
                            <span className="flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: cat.color }} />
                              {cat.name}
                            </span>
                          )}
                          {effMinutes > 0 && (
                            <span className="font-mono">{effMinutes}m est</span>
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
