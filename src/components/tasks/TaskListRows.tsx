import { memo, useRef } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'framer-motion';
import { ChevronDown, GripVertical, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { listItemMotion } from '@/lib/uiMotion';
import { useTaskReorder } from '@/hooks/useTaskReorder';
import type { Category } from '@/types/categories';
import { TaskRowBody } from './TaskRowBody';
import { getRecurrenceLabel } from '@/utils/taskRecurrence';
import { formatTaskDate, formatTaskTime, taskTimestamp, type TaskListEntry, type TaskListSection } from '@/utils/taskLists';

export type TaskRowAction = 'complete' | 'reopen' | 'focus' | 'reschedule' | 'template' | 'duplicate' | 'skip' | 'drop' | 'delete' | 'earlier' | 'later';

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
  onAction: (id: string, action: TaskRowAction) => void;
  onSelect: (id: string) => void;
}

const TaskRow = memo(function TaskRow({ entry, category, focusSeconds = 0, reason, selected, selecting, inspecting,
  pending, showDate, showCompletedAt, moveUp, moveDown, onInspect, onAction, onSelect }: TaskRowProps) {
  const titleButton = useRef<HTMLButtonElement>(null);
  const { task, kind } = entry;
  const complete = task.status === 'finished' || pending === 'complete';
  const dropped = task.status === 'dropped';
  const repeat = task.recurrence ? getRecurrenceLabel(task.recurrence) : task.recurrenceSeriesId ? 'Recurring' : '';
  const finishedAt = taskTimestamp(task.completedAt);

  return (
    <div className="tasks-row app-row group" data-selected={selected || undefined} data-inspecting={inspecting || undefined}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button, input, label, a, [role="menuitem"]')) return;
        titleButton.current?.click();
      }}
      data-finishing={pending === 'complete' || undefined} data-completing={pending === 'complete' || undefined} aria-busy={Boolean(pending)}>
      <TaskRowBody task={task} category={category} recordedMinutes={focusSeconds / 60} completed={complete}
        disabled={Boolean(pending)} selecting={selecting} onComplete={() => onAction(task.id, task.status === 'pending' ? 'complete' : 'reopen')}
        onFocus={() => onAction(task.id, 'focus')}
        checkbox={selecting ? <label className="tasks-select-hit"><input type="checkbox" className="size-4 accent-primary" aria-label={`Select ${task.title}`} checked={selected} disabled={Boolean(pending)} onChange={() => onSelect(task.id)} /></label> : undefined}
        title={<button ref={titleButton} type="button" data-task-title={task.id} aria-current={inspecting ? 'true' : undefined}
          className={`tasks-row-title task-title completion-title text-xs font-medium tracking-tight sm:text-sm ${complete || dropped ? 'text-muted-foreground line-through' : 'text-foreground'}`}
          onClick={(event) => selecting ? onSelect(task.id) : onInspect(task.id, event.currentTarget)}>{task.title}</button>}
        metadata={<>
          {showDate && <span>{formatTaskDate(task.dateId)}</span>}
          {task.scheduledTime && <span>{formatTaskTime(task.scheduledTime)}</span>}
          {task.dueDate && <span>Due {formatTaskDate(task.dueDate)}</span>}
          {reason && <span className="font-medium text-amber-800 dark:text-amber-300">{reason}</span>}
          {kind === 'projected' && <span>Upcoming occurrence</span>}
          {(task.segmentName || task.linkedTemplateName) && <span>{task.segmentName || task.linkedTemplateName}</span>}
          {showCompletedAt && finishedAt > 0 && <span>Completed {new Date(finishedAt).toLocaleDateString()}</span>}
        </>}
        trailing={!selecting ? <div className="tasks-row-actions">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" disabled={Boolean(pending)} aria-label={`Actions for ${task.title}`}><MoreHorizontal aria-hidden="true" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {task.status === 'pending' ? <>
              <DropdownMenuItem onSelect={() => onAction(task.id, 'complete')}>Complete</DropdownMenuItem>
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
      </div> : <span className="w-9" aria-hidden="true" />} />
    </div>
  );
});

function ReorderRow({ row, onStart, onEnd, reorderBusy }: { row: TaskRowProps; onStart: () => void; onEnd: () => void; reorderBusy: boolean }) {
  const controls = useDragControls();
  return (
    <Reorder.Item as="li" {...listItemMotion()} value={row.entry.task.id} dragListener={false} dragControls={controls} dragElastic={0.04}
      whileDrag={{ scale: 1.012, zIndex: 2 }}
      onDragStart={onStart} onDragEnd={onEnd} className="tasks-reorder-row">
      <button type="button" className="tasks-drag-handle" title="Drag to reorder"
        aria-label={`Reorder ${row.entry.task.title}. Move up or down in task actions.`}
        onPointerDown={(event) => { if (event.button === 0 && !reorderBusy) controls.start(event); }}
        onKeyDown={(event) => {
          if (reorderBusy) return;
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          row.onAction(row.entry.task.id, event.key === 'ArrowUp' ? 'earlier' : 'later');
        }}><GripVertical aria-hidden="true" className="size-4" /></button>
      <TaskRow {...row} />
    </Reorder.Item>
  );
}

function ManualRows({ rows, onReorder }: { rows: TaskRowProps[]; onReorder: (ids: string[], baseline: string[]) => Promise<boolean> }) {
  const order = useTaskReorder(rows.map((row) => ({ ...row, id: row.entry.task.id })));
  const drag = useRef(false);
  const values = order.items.map((row) => row.id);

  return <Reorder.Group as="ul" axis="y" values={values} onReorder={(next) => {
    if (drag.current) order.reorder(next);
  }} className="tasks-rows">
    <AnimatePresence initial={false}>{order.items.map((row) => <ReorderRow key={row.id} row={row}
      reorderBusy={order.busy} onStart={() => { drag.current = true; }} onEnd={() => {
        drag.current = false;
        void order.commit(onReorder);
      }} />)}</AnimatePresence>
  </Reorder.Group>;
}

interface TaskSectionProps {
  section: TaskListSection & { total: number };
  rows: TaskRowProps[];
  collapsed: boolean;
  manual: boolean;
  onToggle: (id: string) => void;
  onReorder: (ids: string[], baseline: string[]) => Promise<boolean>;
  paging?: { offset: number; size: number; onChange: (offset: number) => void };
}

export function TaskSection({ section, rows, collapsed, manual, onToggle, onReorder, paging }: TaskSectionProps) {
  const lastOpenRows = useRef(rows);
  if (!collapsed) lastOpenRows.current = rows;
  // Keep the outgoing content until Radix finishes its exit animation.
  const renderedRows = collapsed ? lastOpenRows.current : rows;
  const list = manual
    ? <ManualRows rows={renderedRows} onReorder={onReorder} />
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
