import * as React from 'react';
import { addDays, endOfWeek, format, parseISO, startOfWeek } from 'date-fns';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useSettings } from '@/context/SettingsContext';
import { sortTasksWithTopPriorities } from '@/utils/taskLists';
import type { SegmentTask } from '@/types/tasks';

const INFINITE_WINDOW_DAYS = 35;
const INFINITE_WINDOW_SHIFT_DAYS = 7;
const INFINITE_WINDOW_LEAD_DAYS = 14;

export interface TaskWeekNavigationProps {
  todayId: string;
  weekDate: Date;
  infiniteScroll: boolean;
  onInfiniteScrollChange: (enabled: boolean) => void;
  onWeekChange: (date: Date) => void;
  onSelectedDayChange: (dateId: string) => void;
}

export function TaskWeekNavigation({
  todayId,
  weekDate,
  infiniteScroll,
  onInfiniteScrollChange,
  onWeekChange,
  onSelectedDayChange,
}: TaskWeekNavigationProps) {
  const weekStart = startOfWeek(weekDate, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(weekDate, { weekStartsOn: 1 });

  const handlePrev = () => {
    const nextDate = addDays(weekDate, -7);
    onWeekChange(nextDate);
    onSelectedDayChange(format(startOfWeek(nextDate, { weekStartsOn: 1 }), 'yyyy-MM-dd'));
  };

  const handleNext = () => {
    const nextDate = addDays(weekDate, 7);
    onWeekChange(nextDate);
    onSelectedDayChange(format(startOfWeek(nextDate, { weekStartsOn: 1 }), 'yyyy-MM-dd'));
  };

  const handleToday = () => {
    const now = new Date();
    onWeekChange(now);
    onSelectedDayChange(todayId);
  };

  return (
    <div className="flex items-center gap-1.5 text-sm">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" className="size-8 rounded-lg" aria-label="Grid options" title="Grid options">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel>Grid browsing</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={infiniteScroll}
            onCheckedChange={(checked) => onInfiniteScrollChange(checked === true)}
          >
            Infinite day scroll
          </DropdownMenuCheckboxItem>
          <p className="px-2 pb-1.5 text-xs text-muted-foreground">Browse adjacent days in both directions.</p>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="outline"
        size="sm"
        onClick={handleToday}
        className="h-8 rounded-lg px-2.5 text-xs font-medium"
      >
        <CalendarDays className="mr-1.5 size-3.5" />
        This week
      </Button>

      <div className="flex items-center rounded-lg border border-border/80 bg-background/80 p-0.5">
        <Button
          variant="ghost"
          size="icon"
          onClick={handlePrev}
          aria-label="Previous week"
          className="size-7 rounded-md"
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="min-w-[130px] px-2 text-center text-xs font-medium text-foreground tabular-nums">
          {format(weekStart, 'MMM d')} – {format(weekEnd, 'MMM d')}
        </span>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleNext}
          aria-label="Next week"
          className="size-7 rounded-md"
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export interface TaskWeeklyGridProps {
  weekDate: Date;
  todayId: string;
  infiniteScroll: boolean;
  selectedDay: string;
  onSelectedDayChange: (dateId: string) => void;
  onOpenDate: (dateId: string) => void;
  onInspectTask: (task: SegmentTask) => void;
  filterTask?: (task: SegmentTask) => boolean;
}

export function TaskWeeklyGrid({
  weekDate,
  todayId,
  infiniteScroll,
  selectedDay,
  onSelectedDayChange,
  onOpenDate,
  onInspectTask,
  filterTask,
}: TaskWeeklyGridProps) {
  const { getTasksForDates, todayTasks, toggleTaskStatus, moveTaskDate } = useTasks();
  const { categories } = useCategories();
  const { dayRecords } = useDayCycle();
  const { settings } = useSettings();
  const topPrioritiesByDate = React.useMemo(() => {
    const map = new Map<string, readonly string[]>();
    for (const record of dayRecords) {
      if (record.topPriorities?.length) map.set(record.dateId, record.topPriorities);
    }
    return map;
  }, [dayRecords]);
  const categoryMap = React.useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const weekStartId = format(startOfWeek(weekDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
  const [infiniteStartId, setInfiniteStartId] = React.useState(() =>
    format(addDays(startOfWeek(weekDate, { weekStartsOn: 1 }), -INFINITE_WINDOW_LEAD_DAYS), 'yyyy-MM-dd'),
  );
  const gridRef = React.useRef<HTMLDivElement>(null);
  const pendingScrollAnchor = React.useRef<{ dateId: string; left: number } | null>(null);
  const windowShiftLocked = React.useRef(false);
  const recenterOnWeek = React.useRef(false);

  const days = React.useMemo(() => {
    const start = infiniteScroll
      ? parseISO(infiniteStartId)
      : startOfWeek(weekDate, { weekStartsOn: 1 });
    return Array.from({ length: infiniteScroll ? INFINITE_WINDOW_DAYS : 7 }, (_, i) => addDays(start, i));
  }, [infiniteScroll, infiniteStartId, weekDate]);
  const visibleDateIds = React.useMemo(() => days.map((day) => format(day, 'yyyy-MM-dd')), [days]);
  const visibleDateSet = React.useMemo(() => new Set(visibleDateIds), [visibleDateIds]);

  React.useLayoutEffect(() => {
    if (!infiniteScroll) {
      recenterOnWeek.current = false;
      pendingScrollAnchor.current = null;
      windowShiftLocked.current = false;
      if (gridRef.current) gridRef.current.scrollLeft = 0;
      return;
    }

    recenterOnWeek.current = true;
    const desiredStartId = format(addDays(parseISO(weekStartId), -INFINITE_WINDOW_LEAD_DAYS), 'yyyy-MM-dd');
    if (infiniteStartId !== desiredStartId) setInfiniteStartId(desiredStartId);
  }, [infiniteScroll, weekDate, weekStartId]);

  React.useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !infiniteScroll) return;

    const anchor = pendingScrollAnchor.current;
    if (anchor) {
      const target = Array.from(grid.querySelectorAll<HTMLElement>('[data-task-week-date]'))
        .find((column) => column.dataset.taskWeekDate === anchor.dateId);
      if (target) {
        const gridLeft = grid.getBoundingClientRect().left;
        grid.scrollLeft += target.getBoundingClientRect().left - gridLeft - anchor.left;
      }
      pendingScrollAnchor.current = null;
      windowShiftLocked.current = false;
      return;
    }

    if (!recenterOnWeek.current) return;
    const desiredStartId = format(addDays(parseISO(weekStartId), -INFINITE_WINDOW_LEAD_DAYS), 'yyyy-MM-dd');
    if (infiniteStartId !== desiredStartId) return;
    const weekColumn = Array.from(grid.querySelectorAll<HTMLElement>('[data-task-week-date]'))
      .find((column) => column.dataset.taskWeekDate === weekStartId);
    if (weekColumn) {
      grid.scrollLeft += weekColumn.getBoundingClientRect().left - grid.getBoundingClientRect().left;
      recenterOnWeek.current = false;
    }
  }, [days, infiniteScroll, infiniteStartId, weekStartId]);

  const handleGridScroll = (event: React.UIEvent<HTMLDivElement>) => {
    if (!infiniteScroll || windowShiftLocked.current) return;
    const grid = event.currentTarget;
    const columns = Array.from(grid.querySelectorAll<HTMLElement>('[data-task-week-date]'));
    const firstColumn = columns[0];
    if (!firstColumn) return;

    const threshold = (firstColumn.getBoundingClientRect().width + 12) * 1.5;
    const maxScroll = grid.scrollWidth - grid.clientWidth;
    const direction = grid.scrollLeft <= threshold
      ? -1
      : maxScroll - grid.scrollLeft <= threshold
        ? 1
        : 0;
    if (!direction) return;

    const gridLeft = grid.getBoundingClientRect().left;
    const visibleColumn = columns.find((column) => column.getBoundingClientRect().right > gridLeft + 1) ?? firstColumn;
    pendingScrollAnchor.current = {
      dateId: visibleColumn.dataset.taskWeekDate ?? '',
      left: visibleColumn.getBoundingClientRect().left - gridLeft,
    };
    windowShiftLocked.current = true;
    setInfiniteStartId((current) => format(addDays(parseISO(current), direction * INFINITE_WINDOW_SHIFT_DAYS), 'yyyy-MM-dd'));
  };

  const todayStr = todayId;
  const [draggedTaskId, setDraggedTaskId] = React.useState<string | null>(null);
  const [dropTargetDateId, setDropTargetDateId] = React.useState<string | null>(null);
  const [moveAnnouncement, setMoveAnnouncement] = React.useState('');
  const [keyboardMove, setKeyboardMove] = React.useState<{ task: SegmentTask; targetDateId: string } | null>(null);
  const draggedTaskRef = React.useRef<SegmentTask | null>(null);
  const dragPointerX = React.useRef<number | null>(null);
  const autoScrollFrame = React.useRef<number | null>(null);
  const lastAutoScrollTime = React.useRef(0);
  const infiniteScrollRef = React.useRef(infiniteScroll);
  infiniteScrollRef.current = infiniteScroll;

  const stopAutoScroll = () => {
    if (autoScrollFrame.current !== null) cancelAnimationFrame(autoScrollFrame.current);
    autoScrollFrame.current = null;
    lastAutoScrollTime.current = 0;
    dragPointerX.current = null;
  };

  const runAutoScroll = (time: number) => {
    const grid = gridRef.current;
    const pointerX = dragPointerX.current;
    if (!grid || pointerX === null || !draggedTaskRef.current) {
      stopAutoScroll();
      return;
    }

    const bounds = grid.getBoundingClientRect();
    const edgeZone = Math.min(96, Math.max(48, bounds.width * 0.1));
    let direction = 0;
    let pressure = 0;
    if (pointerX < bounds.left + edgeZone) {
      direction = -1;
      pressure = Math.min(1, (bounds.left + edgeZone - pointerX) / edgeZone);
    } else if (pointerX > bounds.right - edgeZone) {
      direction = 1;
      pressure = Math.min(1, (pointerX - (bounds.right - edgeZone)) / edgeZone);
    }

    if (!direction) {
      autoScrollFrame.current = null;
      lastAutoScrollTime.current = 0;
      return;
    }

    const maxScroll = grid.scrollWidth - grid.clientWidth;
    const elapsed = lastAutoScrollTime.current ? Math.min(time - lastAutoScrollTime.current, 32) : 16;
    const distance = direction * (180 + pressure * 520) * elapsed / 1000;
    const nextScroll = Math.max(0, Math.min(maxScroll, grid.scrollLeft + distance));
    if (nextScroll === grid.scrollLeft && !infiniteScrollRef.current) {
      autoScrollFrame.current = null;
      lastAutoScrollTime.current = 0;
      return;
    }

    grid.scrollLeft = nextScroll;
    lastAutoScrollTime.current = time;
    autoScrollFrame.current = requestAnimationFrame(runAutoScroll);
  };

  const keepDragScrolling = (clientX: number) => {
    dragPointerX.current = clientX;
    if (autoScrollFrame.current === null) autoScrollFrame.current = requestAnimationFrame(runAutoScroll);
  };

  React.useEffect(() => () => {
    if (autoScrollFrame.current !== null) cancelAnimationFrame(autoScrollFrame.current);
  }, []);

  const focusTaskCard = (taskId: string) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const card = Array.from(gridRef.current?.querySelectorAll<HTMLElement>('[data-task-card-id]') ?? [])
        .find((element) => element.dataset.taskCardId === taskId);
      card?.focus();
    }));
  };

  const reallocateTask = async (task: SegmentTask, dateId: string) => {
    if (task.dateId === dateId) return;
    try {
      await moveTaskDate(task.id, dateId);
      setMoveAnnouncement(`${task.title} moved to ${format(parseISO(dateId), 'EEEE, MMMM d')}.`);
      focusTaskCard(task.id);
    } catch (error) {
      const message = error instanceof Error ? ` ${error.message}` : '';
      setMoveAnnouncement(`Could not move ${task.title}.${message}`);
    }
  };

  const handleTaskKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, task: SegmentTask) => {
    if (event.target !== event.currentTarget) return;
    const move = keyboardMove?.task.id === task.id ? keyboardMove : null;

    if (!move && event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      setKeyboardMove({ task, targetDateId: task.dateId });
      setMoveAnnouncement(`Picked up ${task.title}. Use Left and Right arrows to choose a day, Enter to move, Escape to cancel.`);
      return;
    }
    if (!move) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setKeyboardMove(null);
      setMoveAnnouncement(`Move cancelled for ${task.title}.`);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      const offset = event.key === 'ArrowLeft' ? -1 : 1;
      const targetDateId = format(addDays(parseISO(move.targetDateId), offset), 'yyyy-MM-dd');
      if (!infiniteScroll && !visibleDateIds.includes(targetDateId)) {
        setMoveAnnouncement('You are at the edge of this week. Turn on infinite day scroll to move farther.');
        return;
      }
      if (infiniteScroll) {
        const start = parseISO(infiniteStartId);
        const end = addDays(start, INFINITE_WINDOW_DAYS - 1);
        if (targetDateId < format(start, 'yyyy-MM-dd')) setInfiniteStartId(targetDateId);
        else if (targetDateId > format(end, 'yyyy-MM-dd')) setInfiniteStartId(format(addDays(parseISO(targetDateId), -(INFINITE_WINDOW_DAYS - 1)), 'yyyy-MM-dd'));
      }
      setKeyboardMove({ ...move, targetDateId });
      setMoveAnnouncement(`${task.title} will move to ${format(parseISO(targetDateId), 'EEEE, MMMM d')}. Press Enter to confirm or Escape to cancel.`);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (move.targetDateId === task.dateId) {
        setKeyboardMove(null);
        setMoveAnnouncement(`Move cancelled for ${task.title}; its day was unchanged.`);
        return;
      }
      setKeyboardMove(null);
      void reallocateTask(task, move.targetDateId);
    }
  };

  React.useEffect(() => {
    if (!keyboardMove) return;
    const target = Array.from(gridRef.current?.querySelectorAll<HTMLElement>('[data-task-week-date]') ?? [])
      .find((column) => column.dataset.taskWeekDate === keyboardMove.targetDateId);
    target?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  }, [days, keyboardMove?.targetDateId]);

  const handleGridDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!draggedTaskRef.current) return;
    event.preventDefault();
    keepDragScrolling(event.clientX);
  };

  const handleGridDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      stopAutoScroll();
      setDropTargetDateId(null);
    }
  };

  const handleDayDragOver = (event: React.DragEvent<HTMLDivElement>, dateId: string) => {
    if (!draggedTaskRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTargetDateId(dateId);
    keepDragScrolling(event.clientX);
  };

  const handleDayDrop = (event: React.DragEvent<HTMLDivElement>, dateId: string) => {
    event.preventDefault();
    event.stopPropagation();
    const task = draggedTaskRef.current;
    draggedTaskRef.current = null;
    setDraggedTaskId(null);
    setDropTargetDateId(null);
    stopAutoScroll();
    if (task) void reallocateTask(task, dateId);
  };

  const tasksByDate = React.useMemo(() => {
    const projected = getTasksForDates(visibleDateIds);
    const projectedIds = new Set(projected.map((task) => task.id));
    const todayFallback = visibleDateSet.has(todayId)
      ? todayTasks.filter((task) => !projectedIds.has(task.id))
      : [];
    const grouped = new Map<string, SegmentTask[]>();

    for (const task of [...projected, ...todayFallback]) {
      if (task.deletedAt || task.isInbox || !visibleDateSet.has(task.dateId)) continue;
      if (filterTask && !filterTask(task)) continue;
      const list = grouped.get(task.dateId) ?? [];
      list.push(task);
      grouped.set(task.dateId, list);
    }

    for (const [dateId, list] of grouped.entries()) {
      list.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'finished' ? 1 : -1;
        if (a.scheduledTime && b.scheduledTime) return a.scheduledTime.localeCompare(b.scheduledTime);
        return (a.priority ?? 2) - (b.priority ?? 2);
      });
      if (settings.prioritizeTopTasksOnTop) {
        grouped.set(dateId, sortTasksWithTopPriorities(list, topPrioritiesByDate.get(dateId), true));
      }
    }
    return grouped;
  }, [filterTask, getTasksForDates, todayId, todayTasks, visibleDateIds, visibleDateSet, settings.prioritizeTopTasksOnTop, topPrioritiesByDate]);

  const handleToggle = (event: React.MouseEvent, taskId: string) => {
    event.stopPropagation();
    void toggleTaskStatus(taskId);
  };

  React.useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;

    const handleWheel = (event: WheelEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const taskList = target?.closest<HTMLElement>('.task-week-day-list') ?? null;

      if (event.shiftKey && taskList && event.deltaY !== 0) {
        event.preventDefault();
        taskList.scrollTop += event.deltaY;
        return;
      }

      if (grid.scrollWidth <= grid.clientWidth + 1) return;
      const horizontalIntent = Math.abs(event.deltaX) > 2
        && Math.abs(event.deltaX) >= Math.abs(event.deltaY) * 0.75;

      // Keep ordinary vertical wheel motion native inside a task list. Route
      // horizontal/diagonal gestures from the list to the grid before they can
      // move its contents; over headers, vertical wheel also navigates days.
      if (taskList && !horizontalIntent) return;

      const delta = horizontalIntent ? event.deltaX : event.deltaY;
      if (delta === 0) return;
      event.preventDefault();
      grid.scrollLeft += delta;
    };

    grid.addEventListener('wheel', handleWheel, { capture: true, passive: false });
    return () => grid.removeEventListener('wheel', handleWheel, true);
  }, []);

  return (
    <div ref={gridRef} className="task-week-grid" role="region" tabIndex={0} onScroll={handleGridScroll} onDragOver={handleGridDragOver} onDragLeave={handleGridDragLeave} aria-label="Task day grid. Swipe horizontally or use the mouse wheel to move across days. Vertical swipes or Shift+wheel scroll tasks within a day.">
      {days.map((day) => {
        const dateId = format(day, 'yyyy-MM-dd');
        const isToday = dateId === todayStr;
        const isSelected = dateId === selectedDay;

        const dayTasks = tasksByDate.get(dateId) ?? [];

        const pendingCount = dayTasks.filter((t) => t.status === 'pending').length;
        const finishedCount = dayTasks.filter((t) => t.status === 'finished').length;

        return (
          <div
            key={dateId}
            data-task-week-date={dateId}
            data-drop-target={dropTargetDateId === dateId || keyboardMove?.targetDateId === dateId ? 'true' : undefined}
            onDragOver={(event) => handleDayDragOver(event, dateId)}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTargetDateId(null); }}
            onDrop={(event) => handleDayDrop(event, dateId)}
            onClick={() => onSelectedDayChange(dateId)}
            className={`task-week-day flex flex-col rounded-2xl border p-2.5 transition-colors ${
              dropTargetDateId === dateId || keyboardMove?.targetDateId === dateId ? 'border-primary/70 bg-primary/10 ring-2 ring-primary/25' : isSelected
                ? 'border-primary/50 bg-primary/5 shadow-xs ring-1 ring-primary/20'
                : 'border-border/70 bg-card/50 hover:border-border'
            }`}
          >
            {/* Column Header */}
            <div className="task-week-day-header mb-2.5 flex items-center justify-between border-b border-border/50 pb-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDate(dateId);
                }}
                className="group flex flex-col text-left focus:outline-none"
              >
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground group-hover:text-primary transition-colors">
                  {format(day, 'EEE')}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      isToday
                        ? 'flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground font-black'
                        : 'text-foreground'
                    }`}
                  >
                    {format(day, 'd')}
                  </span>
                  {dayTasks.length > 0 && (
                    <span className="text-[10px] font-medium text-muted-foreground tabular-nums">
                      {pendingCount > 0 ? `${pendingCount} left` : 'All done'}
                    </span>
                  )}
                </span>
              </button>

              <Button
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDate(dateId);
                }}
                className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
              >
                View
              </Button>
            </div>

            {/* Task Cards List */}
            <div className="task-week-day-list min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
              {dayTasks.length === 0 ? (
                <div className="flex h-32 flex-col items-center justify-center rounded-xl border border-dashed border-border/40 p-3 text-center">
                  <p className="text-[11px] text-muted-foreground/60">No tasks</p>
                </div>
              ) : (
                dayTasks.map((task) => {
                  const isFinished = task.status === 'finished';
                  const category = task.categoryId ? categoryMap.get(task.categoryId) : undefined;

                  return (
                    <div
                      key={task.id}
                      data-status={task.status}
                      data-task-card-id={task.id}
                      role="group"
                      aria-label={`Task: ${task.title}. Press Space to move it to another day.`}
                      title="Drag to another day to reschedule · Press Space for keyboard move"
                      draggable
                      tabIndex={0}
                      aria-roledescription="draggable task"
                      aria-keyshortcuts="Space ArrowLeft ArrowRight Enter Escape"
                      onKeyDown={(event) => handleTaskKeyDown(event, task)}
                      onDragStart={(event) => {
                        event.stopPropagation();
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', task.id);
                        draggedTaskRef.current = task;
                        setDraggedTaskId(task.id);
                        setDropTargetDateId(dateId);
                        setMoveAnnouncement(`Moving ${task.title}. Drop it on another day.`);
                        keepDragScrolling(event.clientX);
                      }}
                      onDragEnd={() => {
                        draggedTaskRef.current = null;
                        setDraggedTaskId(null);
                        setDropTargetDateId(null);
                        stopAutoScroll();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectTask(task);
                      }}
                      className={`task-week-task group relative flex cursor-grab active:cursor-grabbing flex-col gap-1 rounded-xl border p-2 text-left transition-colors ${draggedTaskId === task.id || keyboardMove?.task.id === task.id ? 'opacity-50 ring-2 ring-primary/40' : ''} ${
                        isFinished
                          ? 'border-border/40'
                          : 'border-border/60 hover:border-primary/40'
                      }`}
                    >
                      <div className="flex items-start gap-1.5">
                        <button
                          type="button"
                          aria-label={isFinished ? 'Reopen task' : 'Complete task'}
                          onClick={(e) => handleToggle(e, task.id)}
                          className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            isFinished
                              ? 'border-emerald-500 bg-emerald-500 text-white'
                              : 'border-border hover:border-primary'
                          }`}
                        >
                          {isFinished && <Check className="size-2.5 stroke-[3]" />}
                        </button>
                        <span
                          className={`line-clamp-2 text-xs font-medium leading-tight ${
                            isFinished
                              ? 'text-muted-foreground line-through'
                              : 'text-foreground'
                          }`}
                        >
                          {task.title}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pl-5 text-[10px] text-muted-foreground">
                        {task.scheduledTime && (
                          <span className="flex items-center gap-0.5 font-mono">
                            <Clock className="size-2.5" />
                            {task.scheduledTime}
                          </span>
                        )}
                        {category && (
                          <span
                            className="inline-block truncate max-w-[80px] rounded px-1 py-0.2 font-medium"
                            style={{
                              backgroundColor: `${category.color}20`,
                              color: category.color,
                            }}
                          >
                            {category.name}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
      <span className="sr-only" role="status" aria-live="polite">{moveAnnouncement}</span>
    </div>
  );
}
