// Renders task-list rows and connects row actions, subtasks drawer, and Powerball gestures to shared task policies.

import { shortcutHint } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { useProgressiveRenderCount } from '@/hooks/useProgressiveRenderCount';
import { memo, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, CalendarDays, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useTaskReorder } from '@/hooks/useTaskReorder';
import { useTaskReorderGesture } from '@/hooks/useTaskReorderGesture';
import type { Category } from '@/types/categories';
import type { SegmentTask, TaskSubtask } from '@/types/tasks';
import type { PowerballActionIslandZone } from '@/utils/taskPowerballDrag';
import type { TaskExitKind } from '@/lib/taskExitTransition';
import { TaskRowBody } from './TaskRowBody';
import { CompletionTitle } from '@/components/ui/CompletionControls';
import { ReorderInstructions } from './ReorderInstructions';
import { getEffectiveTaskRecurrence, getRecurrenceLabel } from '@/utils/taskRecurrence';
import { isScheduledTaskActiveNow } from '@/utils/dailyBlockTime';
import { useWallClock } from '@/hooks/useWallClock';
import { formatTaskDate, formatTaskTime, isUnscheduledTask, taskTimestamp, type TaskListEntry, type TaskListSection } from '@/utils/taskLists';

export type TaskRowAction = 'complete' | 'reopen' | 'focus' | 'reschedule' | 'reschedule-today' | 'template' | 'duplicate' | 'skip' | 'drop' | 'delete' | 'earlier' | 'later' | 'bulk-edit';

export interface TaskRowProps {
  entry: TaskListEntry;
  category?: Category;
  goal?: { title: string } | null;
  focusSeconds?: number;
  todayPriority?: boolean;
  reason?: string | null;
  selected: boolean;
  selecting: boolean;
  inspecting: boolean;
  pending?: TaskRowAction;
  exiting?: TaskExitKind;
  showDate: boolean;
  showCompletedAt: boolean;
  moveUp?: boolean;
  moveDown?: boolean;
  childTasks?: readonly SegmentTask[];
  childFocusMinutes?: (childId: string) => number;
  onToggleChildTask?: (childId: string) => void | Promise<unknown>;
  onUnnestChildTask?: (child: SegmentTask) => void;
  onToggleChecklistItem?: (parentId: string, subtaskId: string) => void | Promise<unknown>;
  onInspectChecklistItem?: (parentId: string, item: TaskSubtask, source: HTMLButtonElement) => void | Promise<unknown>;
  subtaskPickSource?: boolean;
  subtaskPickCandidate?: boolean;
  onArrowLeftTask?: (task: SegmentTask) => void;
  onInspect: (id: string, source: HTMLButtonElement) => void;
  onAction: (id: string, action: TaskRowAction, source?: Element) => void;
  onSelect: (id: string, extend?: boolean) => void;
}

const TaskRow = memo(function TaskRow({
  entry,
  category,
  goal,
  focusSeconds = 0,
  reason,
  selected,
  selecting,
  inspecting,
  todayPriority = false,
  pending,
  exiting,
  showDate,
  showCompletedAt,
  moveUp,
  moveDown,
  childTasks,
  childFocusMinutes,
  onToggleChildTask,
  onUnnestChildTask,
  onToggleChecklistItem,
  onInspectChecklistItem,
  subtaskPickSource,
  subtaskPickCandidate,
  onArrowLeftTask,
  onInspect,
  onAction,
  onSelect,
}: TaskRowProps) {
  const { settings } = useSettings();
  const titleButton = useRef<HTMLButtonElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const openingDialog = useRef(false);
  const row = useRef<HTMLDivElement>(null);
  const [menuMounted, setMenuMounted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { task, kind } = entry;
  const reopening = pending === 'reopen';
  const complete = !reopening && (task.status === 'finished' || pending === 'complete');
  const dropped = !reopening && task.status === 'dropped';
  const activeRecurrence = getEffectiveTaskRecurrence(task);
  const repeat = activeRecurrence ? getRecurrenceLabel(activeRecurrence) : '';
  const finishedAt = taskTimestamp(task.completedAt);
  const hasScheduledWindow = task.status === 'pending' && !task.deletedAt && !task.isInbox && Boolean(task.scheduledTime);
  const clockNow = useWallClock(30_000, hasScheduledWindow);
  const scheduledNow = hasScheduledWindow && !complete && !dropped && isScheduledTaskActiveNow(task, clockNow, settings.defaultTaskDuration);

  return (
    <div ref={row} className="tasks-row app-row group" data-task-reorder-content data-task-priority={task.priority ?? undefined} data-today-priority={todayPriority || undefined} data-selected={selected || undefined} data-inspecting={inspecting || undefined}
      data-active-scheduled={scheduledNow || undefined}
      data-subtask-pick-source={subtaskPickSource || undefined}
      data-subtask-pick-candidate={subtaskPickCandidate || undefined}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button, input, label, a, [role="menuitem"]')) return;
        if (selecting) onSelect(task.id, event.shiftKey);
      }}
      data-finishing={pending === 'complete' || undefined} data-completing={pending === 'complete' || undefined} aria-busy={Boolean(pending || exiting)}>
      <TaskRowBody
        task={task}
        category={category}
        goal={goal}
        recordedMinutes={focusSeconds / 60}
        completed={complete}
        todayPriority={todayPriority}
        disabled={Boolean(pending || exiting)}
        selecting={selecting}
        childTasks={childTasks}
        childFocusMinutes={childFocusMinutes}
        onToggleChildTask={onToggleChildTask}
        onInspectChildTask={(child, source) => onInspect(child.id, source)}
        onStartChildFocus={(child) => onAction(child.id, 'focus')}
        onUnnestChildTask={onUnnestChildTask}
        onToggleChecklistItem={onToggleChecklistItem ? (subId) => onToggleChecklistItem(task.id, subId) : undefined}
        onInspectChecklistItem={onInspectChecklistItem ? (item, source) => onInspectChecklistItem(task.id, item, source) : undefined}
        onComplete={(event) => onAction(task.id, task.status === 'pending' ? 'complete' : 'reopen', event.currentTarget)}
        onFocus={() => onAction(task.id, 'focus')}
        checkbox={selecting ? <button type="button" role="checkbox" aria-checked={selected} disabled={Boolean(pending || exiting)} data-selection-toggle
          className="tasks-select-hit task-status-control" aria-label={`Select ${task.title}`} onClick={(event) => {
            onSelect(task.id, event.shiftKey);
          }}>{selected && <Check aria-hidden="true" className="size-[17px] stroke-[2.75]" />}</button> : undefined}
        title={<CompletionTitle as="button" interactive ref={titleButton} completed={complete || dropped} completing={pending === 'complete'} data-focused-delete-task={task.id} data-task-id={task.id} data-task-title={task.id} data-keyboard-item={task.id} data-task-open aria-current={inspecting ? 'true' : undefined}
          aria-keyshortcuts={shortcutHint(settings, 'list:complete', 'list:actions', 'list:startFocus', 'list:assignUntracked', 'list:delete', ...(moveUp || moveDown ? ['list:moveUp', 'list:moveDown'] : [])) || undefined}
          className="tasks-row-title task-title self-start text-xs font-medium tracking-tight sm:text-sm"
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              return;
            }
            if (event.key === 'ArrowRight') {
              event.preventDefault();
              event.stopPropagation();
              onInspect(task.id, event.currentTarget as HTMLButtonElement);
              return;
            }
            if (event.key === 'ArrowLeft' && onArrowLeftTask) {
              event.preventDefault();
              event.stopPropagation();
              onArrowLeftTask(task);
            }
          }}
          onClick={(event) => selecting ? onSelect(task.id, event.shiftKey) : onInspect(task.id, event.currentTarget as HTMLButtonElement)}>{task.title}{scheduledNow && <span className="sr-only"> · Scheduled now</span>}</CompletionTitle>}
        metadata={<>
          {showDate && <span>{formatTaskDate(task.dateId)}</span>}
          {task.scheduledTime && <span>{formatTaskTime(task.scheduledTime)}</span>}
          {task.dueDate && <span>Due {formatTaskDate(task.dueDate)}</span>}
          {reason && <span className="font-medium text-amber-800 dark:text-amber-300">{reason}</span>}
          {kind === 'projected' && <span>Upcoming occurrence</span>}
          {(task.segmentName || task.linkedTemplateName) && <span>{task.segmentName || task.linkedTemplateName}</span>}
          {showCompletedAt && complete && finishedAt > 0 && <span>Completed {new Date(finishedAt).toLocaleDateString()}</span>}
        </>}
        trailing={!selecting ? <div className="tasks-row-actions">
        {task.status === 'pending' && isUnscheduledTask(task) && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={Boolean(pending || exiting)}
            aria-label={`Plan ${task.title} for today`}
            title="Plan for Today"
            onClick={(event) => {
              event.stopPropagation();
              onAction(task.id, 'reschedule-today', event.currentTarget);
            }}
          >
            <CalendarDays aria-hidden="true" className="size-4 text-primary/80" />
          </Button>
        )}
        {menuMounted ? (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button ref={menuTrigger} data-keyboard-item-menu variant="ghost" size="icon" disabled={Boolean(pending || exiting)} aria-label={`Actions for ${task.title}`}><MoreHorizontal aria-hidden="true" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={event => {
                if (openingDialog.current) event.preventDefault();
                openingDialog.current = false;
              }}>
              {task.status === 'pending' ? <>
                <DropdownMenuItem onSelect={() => onAction(task.id, 'complete', row.current?.querySelector('.completion-checkbox') ?? undefined)}>Complete</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onAction(task.id, 'drop')}>Mark dropped</DropdownMenuItem>
                {repeat && <DropdownMenuItem onSelect={() => onAction(task.id, 'skip')}>Skip this occurrence</DropdownMenuItem>}
              </> : <DropdownMenuItem onSelect={() => onAction(task.id, 'reopen')}>Reopen</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => { openingDialog.current = true; onAction(task.id, 'reschedule', menuTrigger.current ?? undefined); }}>Reschedule</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction(task.id, 'duplicate')}>Duplicate task</DropdownMenuItem>
              {(moveUp || moveDown) && <>
                <DropdownMenuItem disabled={!moveUp} onSelect={() => onAction(task.id, 'earlier')}>Move up</DropdownMenuItem>
                <DropdownMenuItem disabled={!moveDown} onSelect={() => onAction(task.id, 'later')}>Move down</DropdownMenuItem>
              </>}
              <DropdownMenuItem onSelect={() => onAction(task.id, 'template')}>Save as template</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive" onSelect={() => { openingDialog.current = true; onAction(task.id, 'delete', menuTrigger.current ?? undefined); }}>Move to Trash</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            ref={menuTrigger}
            data-keyboard-item-menu
            variant="ghost"
            size="icon"
            disabled={Boolean(pending || exiting)}
            aria-haspopup="menu"
            aria-expanded={false}
            aria-label={`Actions for ${task.title}`}
            onClick={() => { setMenuMounted(true); setMenuOpen(true); }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setMenuMounted(true);
                setMenuOpen(true);
              }
            }}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        )}
      </div> : null} />
    </div>
  );
});

export interface PowerballSectionHandlers {
  enabled: boolean;
  allowGapReorder?: boolean;
  allowNesting?: boolean;
  onNestAsSubtask?: (childId: string, parentId: string) => void | Promise<unknown>;
  onUnnestToGap?: (taskId: string, orderedRootIds: string[]) => void | Promise<unknown>;
  onReorderSubtasks?: (parentId: string, orderedChildIds: string[]) => void | Promise<unknown>;
  onReorderChecklistItems?: (parentId: string, orderedItemIds: string[]) => void | Promise<unknown>;
  onIslandAction?: (taskId: string, action: PowerballActionIslandZone) => void | Promise<unknown>;
  onDragStateChange?: (state: { activeId?: string; hoveredAction: PowerballActionIslandZone | null }) => void;
}

function PowerballRows({
  rows,
  manual,
  onReorder,
  scope,
  powerball,
  subtaskPickMode,
}: {
  rows: TaskRowProps[];
  manual: boolean;
  onReorder: (ids: string[], baseline: string[]) => Promise<boolean>;
  scope?: string;
  powerball: PowerballSectionHandlers;
  subtaskPickMode?: boolean;
}) {
  const order = useTaskReorder(rows.map((row) => ({ ...row, id: row.entry.task.id })), scope);
  const values = order.items.map((row) => row.id);
  const selecting = Boolean(rows[0]?.selecting);
  const disabledNestIds = new Set(
    order.items.filter((row) => row.entry.task.status !== 'pending').map((row) => row.id),
  );
  const allowGapReorder = manual && (powerball.allowGapReorder ?? true);

  const gesture = useTaskReorderGesture({
    ids: values,
    busy: order.busy || selecting,
    scope,
    mode: 'powerball',
    allowGapReorder,
    allowNesting: !selecting && (powerball.allowNesting ?? true),
    disabledNestIds,
    onReorder: order.reorder,
    onCommit: () => { void order.commit(onReorder); },
    onCancel: order.cancel,
    onNestAsSubtask: powerball.onNestAsSubtask,
    onUnnestToGap: powerball.onUnnestToGap,
    onReorderSubtasks: powerball.onReorderSubtasks,
    onReorderChecklistItems: powerball.onReorderChecklistItems,
    onIslandAction: powerball.onIslandAction,
  });

  const dragStateCallback = useRef(powerball.onDragStateChange);
  dragStateCallback.current = powerball.onDragStateChange;
  const isDraggingRef = useRef(false);
  isDraggingRef.current = Boolean(gesture.activeId);

  useEffect(() => {
    dragStateCallback.current?.({
      activeId: gesture.activeId,
      hoveredAction: gesture.hoveredIslandAction,
    });
  }, [gesture.activeId, gesture.hoveredIslandAction]);

  useEffect(() => {
    return () => {
      if (isDraggingRef.current) {
        dragStateCallback.current?.({ activeId: undefined, hoveredAction: null });
      }
    };
  }, []);

  return (
    <>
      {manual && <ReorderInstructions announcement={gesture.announcement} enabled={!selecting && values.length > 1} />}
      {!manual && <div className="sr-only" role="status">{gesture.announcement}</div>}
      <ul {...gesture.handlers} data-subtask-pick-mode={subtaskPickMode ? 'true' : undefined} className="tasks-rows task-reorder-list">
        {order.items.map((row, index) => (
          <li
            key={row.id}
            style={{ overflow: 'visible' }}
            data-task-reorder-row={row.id}
            data-task-exiting={row.exiting || undefined}
            data-subtask-pick-source-row={row.subtaskPickSource || undefined}
            data-reorder-label={row.entry.task.title}
          >
            <TaskRow
              {...row}
              moveUp={manual && !selecting && index > 0}
              moveDown={manual && !selecting && index < values.length - 1}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

interface TaskSectionProps {
  section: TaskListSection & { total: number };
  rows: TaskRowProps[];
  collapsed: boolean;
  manual: boolean;
  subtaskPickMode?: boolean;
  powerball?: PowerballSectionHandlers;
  onToggle: (id: string) => void;
  onReorder: (ids: string[], baseline: string[]) => Promise<boolean>;
  scope?: string;
  paging?: { offset: number; size: number; onChange: (offset: number) => void };
}

export function TaskSection({ section, rows, collapsed, manual, subtaskPickMode, powerball, onToggle, onReorder, scope, paging }: TaskSectionProps) {
  const lastOpenRows = useRef(rows);
  if (!collapsed) lastOpenRows.current = rows;
  // Keep the outgoing content until Radix finishes its exit animation.
  const renderedRows = collapsed ? lastOpenRows.current : rows;
  const interactivePowerball = Boolean(
    powerball?.enabled
    && section.id !== 'finished'
    && section.id !== 'dropped',
  );
  // Stream large non-manual lists incrementally across frames so tab switches stay instantaneous.
  const progressiveLimit = useProgressiveRenderCount(
    renderedRows.length,
    `${scope ?? section.id}:${manual || interactivePowerball}`,
    manual || interactivePowerball ? renderedRows.length : 24,
    28,
  );
  const displayRows = manual || interactivePowerball ? renderedRows : renderedRows.slice(0, progressiveLimit);
  const list = interactivePowerball && powerball
    ? <PowerballRows rows={renderedRows} manual={manual} onReorder={onReorder} scope={scope} powerball={powerball} subtaskPickMode={subtaskPickMode} />
    : <ul data-subtask-pick-mode={subtaskPickMode ? 'true' : undefined} className="tasks-rows">{displayRows.map((row) => <li key={row.entry.task.id} data-task-exiting={row.exiting || undefined} data-subtask-pick-source-row={row.subtaskPickSource || undefined}><TaskRow {...row} /></li>)}</ul>;
  const heading = <><span>{section.title}</span>{section.id !== 'overdue' && <span className="tasks-section-count">{section.total}</span>}</>;
  const pageControls = paging && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-2 py-1.5">
    <Button variant="ghost" size="sm" disabled={!paging.offset} onClick={() => paging.onChange(paging.offset - paging.size)} aria-label={'Previous ' + section.title.toLowerCase() + ' tasks'}>Previous</Button>
    <span role="status" className="text-xs tabular-nums text-muted-foreground">{paging.offset + 1}–{Math.min(paging.offset + paging.size, section.total)} of {section.total}</span>
    <Button variant="ghost" size="sm" disabled={paging.offset + paging.size >= section.total} onClick={() => paging.onChange(paging.offset + paging.size)} aria-label={'Next ' + section.title.toLowerCase() + ' tasks'}>Next</Button>
  </div>;

  if (!section.collapsible) return <section className="tasks-section"><h2 className="tasks-section-heading">{heading}</h2>{list}{pageControls}</section>;

  return <Collapsible asChild open={!collapsed} onOpenChange={() => onToggle(section.id)}>
    <section className="tasks-section">
      <h2>
        <CollapsibleTrigger type="button" className="tasks-section-heading tasks-section-trigger">
          <ChevronDown aria-hidden="true" className="tasks-section-chevron size-4" />{heading}
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent className="tasks-section-content ui-collapse">{list}{pageControls}</CollapsibleContent>
    </section>
  </Collapsible>;
}
