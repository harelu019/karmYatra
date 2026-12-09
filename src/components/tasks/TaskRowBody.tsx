// Renders a task's main content and priority cues inside Today and Tasks rows.

import { useId, useState, type MouseEventHandler, type ReactNode } from 'react';
import { Bell, Check, FileText, Pause, Play, Repeat, Target } from 'lucide-react';
import { useGoals } from '@/hooks/useGoals';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { taskReminderEnabled } from '@/utils/taskReminders';
import { useSettings } from '@/context/SettingsContext';
import { CssCollapse } from '@/components/ui/css-motion';
import type { SegmentTask } from '@/types/tasks';
import type { Category } from '@/types/categories';

interface TaskRowBodyProps {
  task: SegmentTask;
  category?: Category;
  goal?: { title: string } | null;
  recordedMinutes: number;
  completed: boolean;
  todayPriority?: boolean;
  disabled?: boolean;
  selecting?: boolean;
  title?: ReactNode;
  checkbox?: ReactNode;
  metadata?: ReactNode;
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
export function TaskRowBody({ task, category, goal: resolvedGoal, recordedMinutes, completed, disabled, selecting, title, checkbox,
  todayPriority = false, metadata, trailing, onComplete, onFocus }: TaskRowBodyProps) {
  const { settings } = useSettings();
  const { goals } = useGoals();
  const { activeSession } = useFocusTimer();
  const goal = resolvedGoal !== undefined
    ? resolvedGoal ?? undefined
    : task.goalId ? goals.find((item) => item.id === task.goalId) : undefined;
  const [notesOpen, setNotesOpen] = useState(false);
  const notesId = useId();
  const subtasks = task.subtasks ?? [];
  const trimmedNotes = task.notes?.trim() ?? '';
  const hasNotes = trimmedNotes.length > 0;
  const isThisTaskRunning = activeSession?.taskId === task.id && activeSession?.phase === 'focus' && activeSession?.status === 'running';
  const isThisTaskPaused = activeSession?.taskId === task.id && activeSession?.phase === 'focus' && activeSession?.status === 'paused'
    && (activeSession.elapsedSeconds > 0 || Boolean(activeSession.hasStarted));

  return (
    <div className="flex w-full min-w-0 flex-col">
      <div className="flex w-full min-w-0 items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-[1.15rem] sm:gap-[1.4375rem]">
          {checkbox ?? <button type="button" role="checkbox" data-keyboard-complete aria-checked={completed}
            aria-label={`${completed || task.status === 'dropped' ? 'Reopen' : 'Complete'} ${task.title}`} disabled={disabled} onClick={onComplete}
            className="completion-checkbox task-completion-checkbox task-status-control relative size-7 disabled:cursor-wait">
            <Check aria-hidden="true" />
          </button>}
          <div className="flex min-w-0 flex-1 flex-col">
            {title ?? <span className={`task-title completion-title text-xs font-medium tracking-tight sm:text-sm ${task.status === 'finished' ? 'line-through text-muted-foreground' : completed ? 'text-muted-foreground' : 'text-foreground'}`}>{task.title}</span>}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground empty:hidden">
              {category && <span className="inline-flex items-center gap-1 font-semibold"><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: category.color || '#6366f1' }} />{category.name}</span>}
              {todayPriority && <span title="Chosen as one of today’s top priorities" className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-1.5 py-0.5 font-semibold text-primary"><Target className="size-2.5" aria-hidden="true" />Today priority</span>}
              {task.priority === 1 && <span className="rounded border border-rose-500/25 bg-rose-500/10 px-1.5 py-0.5 font-bold text-rose-700 dark:text-rose-300">P1 High</span>}
              {task.priority === 2 && <span className="rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 font-bold text-amber-800 dark:text-amber-300">P2 Med</span>}
              {task.priority === 3 && <span className="rounded border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 font-bold text-sky-800 dark:text-sky-300">P3 Low</span>}
              {subtasks.length > 0 && <span className="tabular-nums">[{subtasks.filter(item => item.completed).length}/{subtasks.length}]</span>}
              {metadata}
              {task.scheduledTime && taskReminderEnabled(task) && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5" title="Start reminder"><Bell className="size-2.5" aria-hidden="true" /><span>{task.reminderMinutesBefore ?? settings.taskReminderMinutesBefore}m before</span></span>}
              {goal && <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-violet-500/10 px-1.5 py-0.5 text-violet-800 dark:text-violet-300" title={goal.title}><Target className="size-2.5 shrink-0" aria-hidden="true" /><span className="truncate">{goal.title}</span></span>}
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
          <div className="flex w-10 flex-col items-end gap-0.5 text-right font-mono leading-tight sm:w-12" aria-label={`${Math.round(recordedMinutes)} minutes focused, ${task.estimatedMinutes || 0} minutes estimated`}>
            <span className="text-xs font-bold tabular-nums text-foreground">{recordedMinutes ? `${Math.round(recordedMinutes)}m` : '–'}</span>
            <span className="text-[10px] tabular-nums text-muted-foreground">{duration(task.estimatedMinutes)}</span>
          </div>
          {!selecting && !completed && task.status !== 'dropped' ? <button type="button" disabled={disabled} onClick={onFocus}
            data-keyboard-start-focus data-focus-running={isThisTaskRunning || undefined}
            aria-pressed={isThisTaskRunning}
            aria-label={isThisTaskRunning ? `Pause focus on ${task.title}` : isThisTaskPaused ? `Resume focus on ${task.title}` : `Start focus on ${task.title}`}
            title={isThisTaskRunning ? 'Pause focus timer' : isThisTaskPaused ? 'Resume focus timer' : 'Start focus timer on this task'}
            className={`relative flex h-8 w-8 items-center justify-center rounded-xl shadow-xs transition-[background-color,color,transform,box-shadow] duration-200 active:scale-95 disabled:opacity-50 ${
              isThisTaskRunning
                ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90'
                : 'bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground'
            }`}>
            <span className="relative flex size-4 items-center justify-center" aria-hidden="true">
              <Play className={`ml-0.5 absolute size-3.5 fill-current transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${isThisTaskRunning ? 'scale-50 rotate-45 opacity-0' : 'scale-100 rotate-0 opacity-100'}`} />
              <Pause className={`absolute size-3.5 fill-current transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${isThisTaskRunning ? 'scale-100 rotate-0 opacity-100' : 'scale-50 -rotate-45 opacity-0'}`} />
            </span>
          </button> : <span className="w-8" aria-hidden="true" />}
          {trailing}
        </div>
      </div>
      {hasNotes && (
        <CssCollapse open={notesOpen}>
          <div
            id={notesId}
            data-task-notes
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className="mt-2.5 ml-[2.375rem] mr-1 rounded-xl border border-border/50 bg-muted/25 px-3 py-2 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap break-words select-text sm:ml-10">
              {trimmedNotes}
            </div>
          </div>
        </CssCollapse>
      )}
    </div>
  );
}
