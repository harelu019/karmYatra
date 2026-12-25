import * as React from 'react';
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, Star, Target } from 'lucide-react';
import type { SegmentTask } from '@/types/tasks';
import type { Category } from '@/types/categories';
import { formatTaskDate, formatTaskTime } from '@/utils/taskLists';
import {
  classifyStartDayPriority,
  filterPriorityTasksByTitleAndCategory,
  orderPriorityTasksWithSubtasks,
  START_DAY_RECOMMENDED_PRIORITIES,
} from '@/utils/startDayPriorities';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import { toast } from '@/lib/toast';

export interface TomorrowPrioritiesPickerProps {
  tomorrowDateId: string;
  tasks: readonly SegmentTask[];
  selectedPriorities: readonly string[];
  onTogglePriority: (taskId: string) => void | Promise<void>;
  onQuickAddTask?: (title: string) => Promise<void>;
  carriedTaskIds?: ReadonlySet<string>;
  categories?: readonly Category[];
  recommendedLimit?: number;
  saving?: boolean;
  subtitle?: string;
}

/**
 * Reusable night-before priority selector for tomorrow's plan.
 * Used conditionally inside Day Closure (per user settings) and always on the Closed Day summary card.
 */
export function TomorrowPrioritiesPicker({
  tomorrowDateId,
  tasks,
  selectedPriorities,
  onTogglePriority,
  onQuickAddTask,
  carriedTaskIds,
  categories,
  recommendedLimit = START_DAY_RECOMMENDED_PRIORITIES,
  saving = false,
  subtitle,
}: TomorrowPrioritiesPickerProps) {
  const [draftTitle, setDraftTitle] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [addingTask, setAddingTask] = useState(false);

  React.useEffect(() => {
    setSearchQuery('');
  }, [tomorrowDateId]);

  const categoryById = React.useMemo(
    () => new Map((categories ?? []).map((cat) => [cat.id, cat])),
    [categories],
  );

  const tasksById = React.useMemo(
    () => new Map(tasks.map((task) => [task.id, task])),
    [tasks],
  );
  const filteredTasks = React.useMemo(
    () =>
      filterPriorityTasksByTitleAndCategory(
        tasks,
        searchQuery,
        (categoryId) => (categoryId ? categoryById.get(categoryId)?.name : undefined),
      ),
    [tasks, searchQuery, categoryById],
  );
  const orderedRows = React.useMemo(
    () => orderPriorityTasksWithSubtasks(filteredTasks),
    [filteredTasks],
  );
  const isFiltered = searchQuery.trim().length > 0;

  const limit = Math.max(1, recommendedLimit);
  const validTaskIds = React.useMemo(() => new Set(tasks.map((task) => task.id)), [tasks]);
  const visibleSelectedCount = selectedPriorities.filter((id) => validTaskIds.has(id)).length;
  const isOverLimit = visibleSelectedCount > limit;
  const formattedTomorrow = tomorrowDateId ? formatTaskDate(tomorrowDateId) : 'Tomorrow';

  const handleQuickAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = draftTitle.trim();
    if (!title || !onQuickAddTask || addingTask) return;
    setAddingTask(true);
    try {
      await onQuickAddTask(title);
      setDraftTitle('');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not add task for tomorrow.');
    } finally {
      setAddingTask(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
            <Target className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>Tomorrow&apos;s Top Priorities</span>
            <span className="font-normal normal-case tracking-normal text-muted-foreground/80">
              · {formattedTomorrow}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {subtitle ?? 'Pick tomorrow’s main targets now so they pre-fill when you start your day.'}
          </p>
        </div>

        <span
          className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
            isOverLimit
              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
              : visibleSelectedCount > 0
                ? 'bg-primary/12 text-primary'
                : 'bg-muted/60 text-muted-foreground'
          }`}
        >
          {visibleSelectedCount}/{limit}
        </span>
      </div>

      {isOverLimit && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
          <span>
            {visibleSelectedCount} selected (recommended max is {limit}). Extra picks stay marked in red.
          </span>
        </div>
      )}

      {tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/60 bg-muted/15 px-3.5 py-3 text-xs text-muted-foreground">
          No pending tasks scheduled for {formattedTomorrow} yet. Add one below to set tomorrow&apos;s priority.
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <WorkspaceSearchInput
              value={searchQuery}
              onValueChange={setSearchQuery}
              onClear={() => setSearchQuery('')}
              placeholder="Search title or category…"
              aria-label="Search tomorrow’s priority tasks"
              containerClassName="flex-1"
            />
            {isFiltered && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                {filteredTasks.length}/{tasks.length}
              </span>
            )}
          </div>
          {filteredTasks.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border/60 bg-muted/15 px-3.5 py-3 text-xs text-muted-foreground">
              <span>No tasks match “{searchQuery.trim()}”.</span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {orderedRows.map(({ task, depth, childCount }) => {
                const { isSelected, isOverLimit: rowOverLimit, index } = classifyStartDayPriority(
                  selectedPriorities,
                  task.id,
                  limit,
                );
            const category = task.categoryId ? categoryById.get(task.categoryId) : undefined;
            const isCarried = Boolean(carriedTaskIds?.has(task.id));
            const orphanParentTitle = depth === 0 && task.parentTaskId
              ? tasksById.get(task.parentTaskId)?.title
              : undefined;
            return (
              <div
                key={task.id}
                className={depth === 1 ? 'ml-2 border-l-2 border-border/60 pl-3' : undefined}
              >
                <button
                  type="button"
                  disabled={saving}
                  aria-pressed={isSelected}
                  onClick={() => void onTogglePriority(task.id)}
                  className={`neu-control flex min-h-10 w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
                    rowOverLimit
                      ? 'border-rose-500/55 bg-rose-500/12 text-rose-700 dark:text-rose-300 font-medium'
                      : isSelected
                        ? 'border-primary/60 bg-primary/10 text-primary font-medium'
                        : 'border-border/60 bg-background/55 text-foreground hover:bg-muted/50'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {category && (
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: category.color }}
                      />
                    )}
                    <span className="truncate">{task.title}</span>
                    {depth === 1 && (
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        Subtask
                      </span>
                    )}
                    {orphanParentTitle && (
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        Subtask of “{orphanParentTitle}”
                      </span>
                    )}
                    {childCount > 0 && (
                      <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted-foreground">
                        {childCount} sub
                      </span>
                    )}
                    {isCarried && (
                      <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                        Carry forward
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {task.scheduledTime && (
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {formatTaskTime(task.scheduledTime)}
                      </span>
                    )}
                    {typeof task.estimatedMinutes === 'number' && task.estimatedMinutes > 0 && (
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          rowOverLimit ? 'text-rose-600/80 dark:text-rose-300/80' : 'text-muted-foreground'
                        }`}
                      >
                        ~{task.estimatedMinutes}m
                      </span>
                    )}
                    {isSelected && (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                          rowOverLimit
                            ? 'bg-rose-500 text-white'
                            : 'bg-primary text-primary-foreground'
                        }`}
                      >
                        <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                        #{index + 1}
                      </span>
                    )}
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 items-center justify-center rounded-md border transition-colors ${
                        rowOverLimit
                          ? 'border-rose-500 bg-rose-500 text-white'
                          : isSelected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-card'
                      }`}
                    >
                      {isSelected && <CheckCircle2 className="h-3 w-3" />}
                    </span>
                  </div>
                </button>
              </div>
            );
              })}
            </div>
          )}
        </div>
      )}

      {onQuickAddTask && (
        <form onSubmit={handleQuickAdd} className="flex items-center gap-2">
          <input
            type="text"
            value={draftTitle}
            onChange={(event) => setDraftTitle(event.target.value)}
            placeholder={`Add task for ${formattedTomorrow}…`}
            aria-label={`Add task for ${formattedTomorrow}`}
            className="min-h-10 min-w-0 flex-1 rounded-xl border border-border/70 bg-background/70 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <button
            type="submit"
            disabled={addingTask || !draftTitle.trim()}
            className="neu-control inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{addingTask ? 'Adding…' : 'Add'}</span>
          </button>
        </form>
      )}
    </div>
  );
}
