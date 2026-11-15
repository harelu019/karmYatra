import { memo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, MoreHorizontal, SquareCheckBig } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { listItemMotion } from '@/lib/uiMotion';
import { useTaskReorder } from '@/hooks/useTaskReorder';
import { useTaskReorderGesture } from '@/hooks/useTaskReorderGesture';
import type { Category } from '@/types/categories';
import { TaskRowBody } from './TaskRowBody';
import { ReorderInstructions } from './ReorderInstructions';
import { getRecurrenceLabel } from '@/utils/taskRecurrence';
import { formatTaskDate, formatTaskTime, taskTimestamp, type TaskListEntry, type TaskListSection } from '@/utils/taskLists';

export type TaskRowAction = 'complete' | 'reopen' | 'focus' | 'reschedule' | 'template' | 'duplicate' | 'skip' | 'drop' | 'delete' | 'earlier' | 'later' | 'bulk-edit';

interface TaskRowProps {
  entry: TaskListEntry;
  category?: Category;
  focusSeconds?: number;
  reason?: string | null;
  selected: boolean;
  selecting: boolean;
  inspecting: boolean;
  pending?: TaskRowAction;
  showDate: boolean;
  showCompletedAt: boolean;
  moveUp?: boolean;
  moveDown?: boolean;
  onInspect: (id: string, source: HTMLButtonElement) => void;
  onAction: (id: string, action: TaskRowAction, source?: Element) => void;
  onSelect: (id: string, extend?: boolean) => void;
}

const TaskRow = memo(function TaskRow({ entry, category, focusSeconds = 0, reason, selected, selecting, inspecting,
  pending, showDate, showCompletedAt, moveUp, moveDown, onInspect, onAction, onSelect }: TaskRowProps) {
  const titleButton = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const { task, kind } = entry;
  const reopening = pending === 'reopen';
  const complete = !reopening && (task.status === 'finished' || pending === 'complete');
  const dropped = !reopening && task.status === 'dropped';
  const repeat = task.recurrence ? getRecurrenceLabel(task.recurrence) : task.recurrenceSeriesId ? 'Recurring' : '';
  const finishedAt = taskTimestamp(task.completedAt);

  return (
    <div ref={row} className="tasks-row app-row group" data-task-reorder-content data-selected={selected || undefined} data-inspecting={inspecting || undefined}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button, input, label, a, [role="menuitem"]')) return;
        if (selecting) onSelect(task.id, event.shiftKey);
      }}
      data-finishing={pending === 'complete' || undefined} data-completing={pending === 'complete' || undefined} aria-busy={Boolean(pending)}>
      <TaskRowBody task={task} category={category} recordedMinutes={focusSeconds / 60} completed={complete}
        disabled={Boolean(pending)} selecting={selecting} onComplete={(event) => onAction(task.id, task.status === 'pending' ? 'complete' : 'reopen', event.currentTarget)}
        onFocus={() => onAction(task.id, 'focus')}
        checkbox={selecting ? <button type="button" role="checkbox" aria-checked={selected} disabled={Boolean(pending)} data-selection-toggle
          className="tasks-select-hit task-status-control" aria-label={`Select ${task.title}`} onClick={(event) => {
            onSelect(task.id, event.shiftKey);
            if (!event.detail) requestAnimationFrame(() => {
              if (!row.current?.querySelector('[data-selection-toggle]')) row.current?.querySelector<HTMLButtonElement>('[data-start-selection]')?.focus({ preventScroll: true });
            });
          }}>{selected && <Check aria-hidden="true" className="size-[17px] stroke-[2.75]" />}</button> : undefined}
        title={<button ref={titleButton} type="button" data-task-title={task.id} data-task-open aria-current={inspecting ? 'true' : undefined}
          aria-keyshortcuts={moveUp || moveDown ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
          className={`tasks-row-title task-title task-detail-trigger completion-title self-start text-xs font-medium tracking-tight sm:text-sm ${complete || dropped ? 'text-muted-foreground line-through' : 'text-foreground'}`}
          onClick={(event) => selecting ? onSelect(task.id, event.shiftKey) : onInspect(task.id, event.currentTarget)}>{task.title}</button>}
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
        <Button variant="ghost" size="icon" className="tasks-row-select" data-start-selection disabled={Boolean(pending)}
          aria-label={`Select ${task.title} for bulk editing`} title="Select task for bulk editing" onClick={(event) => {
            onSelect(task.id);
            if (!event.detail) requestAnimationFrame(() => row.current?.querySelector<HTMLButtonElement>('[data-selection-toggle]')?.focus({ preventScroll: true }));
          }}><SquareCheckBig aria-hidden="true" /></Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" disabled={Boolean(pending)} aria-label={`Actions for ${task.title}`}><MoreHorizontal aria-hidden="true" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {task.status === 'pending' ? <>
              <DropdownMenuItem onSelect={() => onAction(task.id, 'complete', row.current?.querySelector('.completion-checkbox') ?? undefined)}>Complete</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction(task.id, 'drop')}>Mark dropped</DropdownMenuItem>
              {repeat && <DropdownMenuItem onSelect={() => onAction(task.id, 'skip')}>Skip this occurrence</DropdownMenuItem>}
            </> : <DropdownMenuItem onSelect={() => onAction(task.id, 'reopen')}>Reopen</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => onAction(task.id, 'reschedule')}>Reschedule</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAction(task.id, 'duplicate')}>Duplicate task</DropdownMenuItem>
            {(moveUp || moveDown) && <>
              <DropdownMenuItem disabled={!moveUp} onSelect={() => onAction(task.id, 'earlier')}>Move up</DropdownMenuItem>
              <DropdownMenuItem disabled={!moveDown} onSelect={() => onAction(task.id, 'later')}>Move down</DropdownMenuItem>
            </>}
            <DropdownMenuItem onSelect={() => onAction(task.id, 'template')}>Save as template</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive" onSelect={() => onAction(task.id, 'delete')}>Move to Trash</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div> : null} />
    </div>
  );
});

function ManualRows({ rows, onReorder, scope }: { rows: TaskRowProps[]; onReorder: (ids: string[], baseline: string[]) => Promise<boolean>; scope?: string }) {
  const order = useTaskReorder(rows.map((row) => ({ ...row, id: row.entry.task.id })), scope);
  const values = order.items.map((row) => row.id);
  const selecting = Boolean(rows[0]?.selecting);
  const gesture = useTaskReorderGesture({ ids: values, busy: order.busy || selecting, scope, onReorder: order.reorder,
    onCommit: () => { void order.commit(onReorder); }, onCancel: order.cancel });
  const rowMotion = listItemMotion();

  return <>
    <ReorderInstructions announcement={gesture.announcement} enabled={!selecting && values.length > 1} />
    <ul {...gesture.handlers} className="tasks-rows task-reorder-list">
      <AnimatePresence initial={false}>{order.items.map((row, index) => <motion.li key={row.id} {...rowMotion}
        layout={gesture.activeId === row.id ? false : rowMotion.layout} style={{ overflow: 'visible' }} data-task-reorder-row={row.id}>
        <TaskRow {...row} moveUp={!selecting && index > 0} moveDown={!selecting && index < values.length - 1} />
      </motion.li>)}</AnimatePresence>
    </ul>
  </>;
}

interface TaskSectionProps {
  section: TaskListSection & { total: number };
  rows: TaskRowProps[];
  collapsed: boolean;
  manual: boolean;
  onToggle: (id: string) => void;
  onReorder: (ids: string[], baseline: string[]) => Promise<boolean>;
  scope?: string;
  paging?: { offset: number; size: number; onChange: (offset: number) => void };
}

export function TaskSection({ section, rows, collapsed, manual, onToggle, onReorder, scope, paging }: TaskSectionProps) {
  const lastOpenRows = useRef(rows);
  if (!collapsed) lastOpenRows.current = rows;
  // Keep the outgoing content until Radix finishes its exit animation.
  const renderedRows = collapsed ? lastOpenRows.current : rows;
  const list = manual
    ? <ManualRows rows={renderedRows} onReorder={onReorder} scope={scope} />
    : <ul className="tasks-rows"><AnimatePresence initial={false}>{renderedRows.map((row) => <motion.li key={row.entry.task.id}
        {...listItemMotion()}><TaskRow {...row} /></motion.li>)}</AnimatePresence></ul>;
  const heading = <><span>{section.title}</span><span className="tasks-section-count">{section.total}</span></>;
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
