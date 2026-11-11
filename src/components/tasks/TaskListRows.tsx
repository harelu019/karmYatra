import { memo, useRef, useState } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'framer-motion';
import { ChevronDown, GripVertical, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { Category } from '@/types/categories';
import { TaskRowBody } from './TaskRowBody';
import { getRecurrenceLabel } from '@/utils/taskRecurrence';
import { formatTaskDate, formatTaskTime, taskTimestamp, type TaskListEntry, type TaskListSection } from '@/utils/taskLists';

export type TaskRowAction = 'complete' | 'reopen' | 'focus' | 'reschedule' | 'template' | 'skip' | 'drop' | 'delete' | 'earlier' | 'later';

interface TaskRowProps {
  entry: TaskListEntry;
  category?: Category;
  focusSeconds?: number;
  reason?: string | null;
  selected: boolean;
  selecting: boolean;
  inspecting: boolean;
  pending?: TaskRowAction;
  leaving?: boolean;
  showDate: boolean;
  showCompletedAt: boolean;
  moveUp?: boolean;
  moveDown?: boolean;
  onInspect: (id: string, source: HTMLButtonElement) => void;
  onAction: (id: string, action: TaskRowAction) => void;
  onSelect: (id: string) => void;
}

const TaskRow = memo(function TaskRow({ entry, category, focusSeconds = 0, reason, selected, selecting, inspecting,
  pending, leaving, showDate, showCompletedAt, moveUp, moveDown, onInspect, onAction, onSelect }: TaskRowProps) {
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
      data-finishing={pending === 'complete' || undefined} data-leaving={leaving || undefined} aria-busy={Boolean(pending)}>
      <TaskRowBody task={task} category={category} recordedMinutes={focusSeconds / 60} completed={complete}
        disabled={Boolean(pending)} selecting={selecting} onComplete={() => onAction(task.id, task.status === 'pending' ? 'complete' : 'reopen')}
        onFocus={() => onAction(task.id, 'focus')}
        checkbox={selecting ? <label className="tasks-select-hit"><input type="checkbox" className="size-4 accent-primary" aria-label={`Select ${task.title}`} checked={selected} disabled={Boolean(pending)} onChange={() => onSelect(task.id)} /></label> : undefined}
        title={<button ref={titleButton} type="button" data-task-title={task.id} aria-current={inspecting ? 'true' : undefined}
          className={`tasks-row-title task-title completion-title ${complete || dropped ? 'text-muted-foreground line-through' : ''}`}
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

function ReorderRow({ row, onStart, onEnd }: { row: TaskRowProps; onStart: () => void; onEnd: () => void }) {
  const controls = useDragControls();
  return (
    <Reorder.Item as="li" layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      exit={{ opacity: 0, height: 0, overflow: 'hidden' }} value={row.entry.task.id} dragListener={false} dragControls={controls} dragElastic={0.04}
      transition={{ layout: { type: 'spring', stiffness: 475, damping: 39 } }}
      whileDrag={{ scale: 1.012, zIndex: 2, boxShadow: '0 12px 28px -16px hsl(var(--foreground) / .3)' }}
      onDragStart={onStart} onDragEnd={onEnd} className="tasks-reorder-row">
      <button type="button" className="tasks-drag-handle" title="Drag to reorder"
        aria-label={`Reorder ${row.entry.task.title}. Move up or down in task actions.`}
        onPointerDown={(event) => { if (event.button === 0) controls.start(event); }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          row.onAction(row.entry.task.id, event.key === 'ArrowUp' ? 'earlier' : 'later');
        }}><GripVertical aria-hidden="true" className="size-4" /></button>
      <TaskRow {...row} />
    </Reorder.Item>
  );
}

function ManualRows({ rows, onReorder }: { rows: TaskRowProps[]; onReorder: (ids: string[], baseline: string[]) => void }) {
  const ids = rows.map((row) => row.entry.task.id);
  const [order, setOrder] = useState<string[] | null>(null);
  const drag = useRef<{ baseline: string[]; order: string[] }>();
  const byId = new Map(rows.map((row) => [row.entry.task.id, row]));
  const values = order ? [...order.filter((id) => byId.has(id)), ...ids.filter((id) => !order.includes(id))] : ids;

  function endDrag() {
    const current = drag.current;
    drag.current = undefined;
    setOrder(null);
    if (current && current.order.some((id, index) => id !== current.baseline[index])) onReorder(current.order, current.baseline);
  }

  return <Reorder.Group as="ul" axis="y" values={values} onReorder={(next) => {
    if (!drag.current) return;
    drag.current.order = next;
    setOrder(next);
  }} className="tasks-rows">
    <AnimatePresence initial={false}>{values.map((id) => {
      const row = byId.get(id);
      return row && <ReorderRow key={id} row={row} onStart={() => { drag.current = { baseline: ids, order: ids }; }} onEnd={endDrag} />;
    })}</AnimatePresence>
  </Reorder.Group>;
}

interface TaskSectionProps {
  section: TaskListSection & { total: number };
  rows: TaskRowProps[];
  collapsed: boolean;
  manual: boolean;
  onToggle: (id: string) => void;
  onReorder: (ids: string[], baseline: string[]) => void;
  paging?: { offset: number; size: number; onChange: (offset: number) => void };
}

export function TaskSection({ section, rows, collapsed, manual, onToggle, onReorder, paging }: TaskSectionProps) {
  const lastOpenRows = useRef(rows);
  if (!collapsed) lastOpenRows.current = rows;
  // Keep the outgoing content until Radix finishes its exit animation.
  const renderedRows = collapsed ? lastOpenRows.current : rows;
  const list = manual && renderedRows.length > 1
    ? <ManualRows rows={renderedRows} onReorder={onReorder} />
    : <ul className="tasks-rows"><AnimatePresence initial={false}>{renderedRows.map((row) => <motion.li key={row.entry.task.id}
        layout="position" initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, height: 0, overflow: 'hidden' }} transition={{ duration: .18, layout: { type: 'spring', stiffness: 420, damping: 36 } }}><TaskRow {...row} /></motion.li>)}</AnimatePresence></ul>;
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
      <CollapsibleContent className="tasks-section-content">{list}{pageControls}</CollapsibleContent>
    </section>
  </Collapsible>;
}
