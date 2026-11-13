import { useId, useState, type MouseEventHandler, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, FileText, Play, Repeat } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { prefersReducedMotion } from '@/lib/confetti';
import { collapseMotion } from '@/lib/uiMotion';
import type { SegmentTask } from '@/types/tasks';
import type { Category } from '@/types/categories';

interface TaskRowBodyProps {
  task: SegmentTask;
  category?: Category;
  recordedMinutes: number;
  completed: boolean;
  disabled?: boolean;
  selecting?: boolean;
  title?: ReactNode;
  leading?: ReactNode;
  checkbox?: ReactNode;
  metadata?: ReactNode;
  schedule?: ReactNode;
  trailing?: ReactNode;
  onComplete: MouseEventHandler<HTMLButtonElement>;
  onFocus: MouseEventHandler<HTMLButtonElement>;
}

function duration(minutes?: number) {
  if (!minutes || minutes <= 0) return '–';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}h${rest ? ` ${rest}m` : ''}` : `${minutes}m`;
}

/** The same task presentation in Today and the extended task lists. */
export function TaskRowBody({ task, category, recordedMinutes, completed, disabled, selecting, title, leading, checkbox,
  metadata, schedule, trailing, onComplete, onFocus }: TaskRowBodyProps) {
  const { settings } = useSettings();
  const [notesOpen, setNotesOpen] = useState(false);
  const notesId = useId();
  const subtasks = task.subtasks ?? [];
  const trimmedNotes = task.notes?.trim() ?? '';
  const hasNotes = trimmedNotes.length > 0;
  const reduced = settings.reduceMotion || prefersReducedMotion();

  return (
    <div className="flex w-full min-w-0 flex-col">
      <div className="flex w-full min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {leading}
          {checkbox ?? <button type="button" role="checkbox" aria-checked={completed}
            aria-label={`${completed ? 'Reopen' : 'Complete'} ${task.title}`} disabled={disabled} onClick={onComplete}
            className={`completion-checkbox flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-[background-color,border-color,color,transform] duration-200 disabled:cursor-wait ${completed ? 'border-primary bg-primary text-primary-foreground' : 'border-border/80 hover:border-primary group-hover:scale-105'}`}>
            {completed && <Check className="h-3 w-3 stroke-[3]" />}
          </button>}
          <div className="flex min-w-0 flex-1 flex-col">
            {title ?? <span className={`task-title completion-title text-xs font-medium tracking-tight sm:text-sm ${task.status === 'finished' ? 'line-through text-muted-foreground' : completed ? 'text-muted-foreground' : 'text-foreground'}`}>{task.title}</span>}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground empty:hidden">
              {category && <span className="inline-flex items-center gap-1 font-semibold"><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: category.color || '#6366f1' }} />{category.name}</span>}
              {task.priority === 1 && <span className="rounded border border-rose-500/20 bg-rose-500/10 px-1.5 font-bold text-rose-500">!1 High</span>}
              {task.priority === 2 && <span className="rounded border border-amber-500/20 bg-amber-500/10 px-1.5 font-bold text-amber-500">!2 Med</span>}
              {subtasks.length > 0 && <span className="tabular-nums">[{subtasks.filter(item => item.completed).length}/{subtasks.length}]</span>}
              {metadata}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <span className="hidden w-4 items-center justify-center sm:flex" title={task.recurrence || task.recurrenceSeriesId ? 'Recurring task' : undefined}>{(task.recurrence || task.recurrenceSeriesId) && <Repeat className="h-3.5 w-3.5 text-primary/80" />}</span>
          {hasNotes ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setNotesOpen((open) => !open);
              }}
              onPointerDown={(event) => event.stopPropagation()}
              aria-expanded={notesOpen}
              aria-controls={notesOpen ? notesId : undefined}
              aria-label={notesOpen ? `Hide notes for ${task.title}` : `Show notes for ${task.title}`}
              title={notesOpen ? 'Hide notes' : 'Show notes'}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-[background-color,color,transform] duration-150 active:scale-95 ${
                notesOpen
                  ? 'bg-primary/15 text-primary'
                  : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
              }`}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <span className="hidden w-7 sm:block" aria-hidden="true" />
          )}
          {schedule}
          <div className="flex w-10 flex-col items-end gap-0.5 text-right font-mono leading-tight sm:w-12" aria-label={`${Math.round(recordedMinutes)} minutes focused, ${task.estimatedMinutes || 0} minutes estimated`}>
            <span className="text-xs font-bold tabular-nums text-foreground">{recordedMinutes ? `${Math.round(recordedMinutes)}m` : '–'}</span>
            <span className="text-[10px] tabular-nums text-muted-foreground">{duration(task.estimatedMinutes)}</span>
          </div>
          {!selecting && !completed && task.status !== 'dropped' ? <button type="button" disabled={disabled} onClick={onFocus}
            aria-label={`Start focus on ${task.title}`} title="Start focus timer on this task"
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-xs transition-[background-color,color,transform] duration-200 hover:bg-primary hover:text-primary-foreground active:scale-95 disabled:opacity-50">
            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
          </button> : <span className="w-8" aria-hidden="true" />}
          {trailing}
        </div>
      </div>
      <AnimatePresence initial={false}>
        {notesOpen && hasNotes && (
          <motion.div
            key="task-notes"
            id={notesId}
            {...collapseMotion(reduced)}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            className="overflow-hidden"
          >
            <div className={`mt-2.5 ${leading ? 'ml-7 sm:ml-14' : 'ml-7'} mr-1 rounded-xl border border-border/50 bg-muted/25 px-3 py-2 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap break-words select-text`}>
              {trimmedNotes}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
