import * as React from 'react';
import { addDays, endOfWeek, format, isSameDay, startOfWeek } from 'date-fns';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import type { SegmentTask } from '@/types/tasks';

export interface TaskWeekNavigationProps {
  todayId: string;
  weekDate: Date;
  onWeekChange: (date: Date) => void;
  onSelectedDayChange: (dateId: string) => void;
}

export function TaskWeekNavigation({
  todayId,
  weekDate,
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
  selectedDay: string;
  onSelectedDayChange: (dateId: string) => void;
  onOpenDate: (dateId: string) => void;
  onInspectTask: (task: SegmentTask) => void;
  filterTask?: (task: SegmentTask) => boolean;
}

export function TaskWeeklyGrid({
  weekDate,
  selectedDay,
  onSelectedDayChange,
  onOpenDate,
  onInspectTask,
  filterTask,
}: TaskWeeklyGridProps) {
  const { storedTasks, toggleTaskStatus } = useTasks();
  const { categories } = useCategories();
  const categoryMap = React.useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const days = React.useMemo(() => {
    const start = startOfWeek(weekDate, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [weekDate]);

  const todayStr = React.useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const handleToggle = (event: React.MouseEvent, taskId: string) => {
    event.stopPropagation();
    void toggleTaskStatus(taskId);
  };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
      {days.map((day) => {
        const dateId = format(day, 'yyyy-MM-dd');
        const isToday = dateId === todayStr;
        const isSelected = dateId === selectedDay;

        const dayTasks = storedTasks
          .filter((t) => !t.deletedAt && t.dateId === dateId)
          .filter((t) => (filterTask ? filterTask(t) : true))
          .sort((a, b) => {
            if (a.status !== b.status) return a.status === 'finished' ? 1 : -1;
            if (a.scheduledTime && b.scheduledTime) {
              return a.scheduledTime.localeCompare(b.scheduledTime);
            }
            return (a.priority ?? 2) - (b.priority ?? 2);
          });

        const pendingCount = dayTasks.filter((t) => t.status === 'pending').length;
        const finishedCount = dayTasks.filter((t) => t.status === 'finished').length;

        return (
          <div
            key={dateId}
            onClick={() => onSelectedDayChange(dateId)}
            className={`flex flex-col min-h-[320px] rounded-2xl border p-2.5 transition-all ${
              isSelected
                ? 'border-primary/50 bg-primary/5 shadow-xs ring-1 ring-primary/20'
                : 'border-border/70 bg-card/50 hover:border-border'
            }`}
          >
            {/* Column Header */}
            <div className="mb-2.5 flex items-center justify-between border-b border-border/50 pb-2">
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
            <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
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
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectTask(task);
                      }}
                      className={`group relative flex cursor-pointer flex-col gap-1 rounded-xl border p-2 text-left transition-all ${
                        isFinished
                          ? 'border-border/40 bg-muted/30 opacity-70'
                          : 'border-border/60 bg-background/90 shadow-2xs hover:border-primary/40 hover:shadow-xs'
                      }`}
                    >
                      <div className="flex items-start gap-1.5">
                        <button
                          type="button"
                          aria-label={isFinished ? 'Reopen task' : 'Complete task'}
                          onClick={(e) => handleToggle(e, task.id)}
                          className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-md border transition-colors ${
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
    </div>
  );
}
