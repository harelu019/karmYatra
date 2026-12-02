import * as React from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Command,
  Compass,
  Filter,
  ListChecks,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
  Timer,
} from 'lucide-react';
import { Kbd } from '@/components/ui/kbd';
import { shortcutBinding, shortcutPermitted } from '@/hooks/useKeyboardShortcuts';
import { splitBinding } from '@/utils/keyboardPolicy';
import { isShortcutModified } from '@/utils/shortcutCapture';
import {
  PRACTICE_TRACKS,
  evaluatePracticeKeystroke,
  findShortcutLabel,
  getGuidedStepsForTrack,
  getPracticeMeta,
  type PracticeTrackId,
} from '@/utils/shortcutPractice';

interface ShortcutPracticeStudioProps {
  bindings: Record<string, string>;
  enableShortcuts: boolean;
  enableCharacterShortcuts: boolean;
  sequenceTimeoutMs: number;
  track: PracticeTrackId;
  onSelectTrack: (track: PracticeTrackId) => void;
  stepIndex: number;
  onStepChange: (track: PracticeTrackId, nextStepIndex: number) => void;
  targetShortcutId: string | null;
  onClearTargetShortcut: () => void;
  completedIds: Set<string>;
  onMarkCompleted: (id: string) => void;
  onResetTrackProgress: (track: PracticeTrackId, trackStepIds: string[]) => void;
  onRequestRemap: (id: string, opener: HTMLElement | null) => void;
  onRequestResetSingle: (id: string) => void;
  resetError: string;
  stageRef: React.RefObject<HTMLDivElement>;
  includeTaskBoards?: boolean;
  includeTrophies?: boolean;
}

interface SampleTaskItem {
  id: string;
  title: string;
}

const INITIAL_SAMPLE_TASKS: SampleTaskItem[] = [
  { id: 'sample-1', title: 'Review morning priorities' },
  { id: 'sample-2', title: 'Draft architecture notes' },
  { id: 'sample-3', title: 'Reply to design feedback' },
  { id: 'sample-4', title: 'Log evening wrap-up' },
];

const INITIAL_FOCUS_QUEUE = [
  'Draft architecture notes',
  'Review pull request notes',
  'Write weekly reflection',
];

function formatHourLabel(hourFloat: number): string {
  const totalMinutes = Math.round(hourFloat * 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function ShortcutPracticeStudio({
  bindings,
  enableShortcuts,
  enableCharacterShortcuts,
  sequenceTimeoutMs,
  track,
  onSelectTrack,
  stepIndex,
  onStepChange,
  targetShortcutId,
  onClearTargetShortcut,
  completedIds,
  onMarkCompleted,
  onResetTrackProgress,
  onRequestRemap,
  onRequestResetSingle,
  resetError,
  stageRef,
  includeTaskBoards = true,
  includeTrophies = false,
}: ShortcutPracticeStudioProps) {
  const effectiveTrack: PracticeTrackId = targetShortcutId ? getPracticeMeta(targetShortcutId).track : track;
  const guidedSteps = React.useMemo(() => getGuidedStepsForTrack(effectiveTrack, includeTaskBoards, includeTrophies), [effectiveTrack, includeTaskBoards, includeTrophies]);
  const [armedFirstKey, setArmedFirstKey] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'neutral' | 'success' | 'warn'; text: string }>({
    tone: 'neutral',
    text: '',
  });
  const [justMatched, setJustMatched] = React.useState(false);

  const chordTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const advanceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const matchPulseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sandbox states (ephemeral per modal session)
  const [tasks, setTasks] = React.useState<SampleTaskItem[]>(INITIAL_SAMPLE_TASKS);
  const [focusedTaskIdx, setFocusedTaskIdx] = React.useState(0);
  const [selectedTaskIdxs, setSelectedTaskIdxs] = React.useState<number[]>([]);
  const [completedTaskIds, setCompletedTaskIds] = React.useState<string[]>([]);
  const [actionsMenuTaskId, setActionsMenuTaskId] = React.useState<string | null>(null);
  const [focusTaskTitle, setFocusTaskTitle] = React.useState<string | null>(null);
  const [tasksSearchFocused, setTasksSearchFocused] = React.useState(false);
  const [tasksFilterOn, setTasksFilterOn] = React.useState(false);
  const [undoSnapshot, setUndoSnapshot] = React.useState<{
    tasks: SampleTaskItem[];
    completed: string[];
  } | null>(null);

  const [timerRunning, setTimerRunning] = React.useState(false);
  const [timerPhase, setTimerPhase] = React.useState<'Focus' | 'Break'>('Focus');
  const [timerMode, setTimerMode] = React.useState<'Pomodoro' | 'Ultradian' | 'Flow'>('Pomodoro');
  const [zenMode, setZenMode] = React.useState(false);
  const [queueOpen, setQueueOpen] = React.useState(false);
  const [queueIdx, setQueueIdx] = React.useState(0);
  const [queueDone, setQueueDone] = React.useState<number[]>([]);
  const [sessionEnded, setSessionEnded] = React.useState(false);

  const [scheduleView, setScheduleView] = React.useState<'Day' | 'Week' | 'Month'>('Week');
  const [scheduleDayOffset, setScheduleDayOffset] = React.useState(0);
  const [scheduleNowBadge, setScheduleNowBadge] = React.useState(false);
  const [scheduleNewEvent, setScheduleNewEvent] = React.useState(false);
  const [blockStartHour, setBlockStartHour] = React.useState(9);
  const [blockDurationMins, setBlockDurationMins] = React.useState(60);
  const [blockDayShift, setBlockDayShift] = React.useState(0);

  const [navDestination, setNavDestination] = React.useState('Today');
  const [navPaletteOpen, setNavPaletteOpen] = React.useState(false);
  const [navQuickAddOpen, setNavQuickAddOpen] = React.useState(false);
  const [navQuickScheduleOpen, setNavQuickScheduleOpen] = React.useState(false);
  const [navSidebarCollapsed, setNavSidebarCollapsed] = React.useState(false);
  const [navSubTab, setNavSubTab] = React.useState(0);
  const [navListFocused, setNavListFocused] = React.useState(false);
  const [navDigestSaved, setNavDigestSaved] = React.useState(false);

  const clearTimers = React.useCallback(() => {
    if (chordTimerRef.current) clearTimeout(chordTimerRef.current);
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    if (matchPulseTimerRef.current) clearTimeout(matchPulseTimerRef.current);
    chordTimerRef.current = null;
    advanceTimerRef.current = null;
    matchPulseTimerRef.current = null;
  }, []);

  React.useEffect(() => () => clearTimers(), [clearTimers]);

  // Reset transient feedback when switching tracks or target shortcut
  React.useEffect(() => {
    clearTimers();
    setArmedFirstKey('');
    setJustMatched(false);
    setFeedback({ tone: 'neutral', text: '' });
  }, [clearTimers, effectiveTrack, targetShortcutId]);

  const clampedStepIndex = Math.max(0, Math.min(stepIndex, Math.max(0, guidedSteps.length - 1)));
  const activeStepMeta = targetShortcutId
    ? getPracticeMeta(targetShortcutId)
    : guidedSteps[clampedStepIndex] ?? getPracticeMeta('list:next');

  const activeId = activeStepMeta.id;
  const activeLabel = findShortcutLabel(activeId);
  const activeBinding = shortcutBinding(bindings, activeId);
  const activePermitted = shortcutPermitted(activeBinding, enableCharacterShortcuts);
  const activeModified = isShortcutModified(activeId, bindings);
  const bindingParts = activeBinding ? splitBinding(activeBinding) : [];

  const guidedCompletedCount = guidedSteps.filter(step => completedIds.has(step.id)).length;
  const trackCompletedAll = !targetShortcutId && guidedSteps.length > 0 && guidedCompletedCount === guidedSteps.length;

  const applySandboxEffect = React.useCallback((id: string) => {
    switch (id) {
      case 'list:next':
        setFocusedTaskIdx(prev => Math.min(tasks.length - 1, prev + 1));
        setActionsMenuTaskId(null);
        break;
      case 'list:previous':
        setFocusedTaskIdx(prev => Math.max(0, prev - 1));
        setActionsMenuTaskId(null);
        break;
      case 'list:complete': {
        const current = tasks[focusedTaskIdx];
        if (!current) break;
        setUndoSnapshot({ tasks, completed: completedTaskIds });
        setCompletedTaskIds(prev =>
          prev.includes(current.id) ? prev.filter(item => item !== current.id) : [...prev, current.id],
        );
        break;
      }
      case 'list:moveUp': {
        if (focusedTaskIdx <= 0) break;
        setUndoSnapshot({ tasks, completed: completedTaskIds });
        setTasks(prev => {
          const next = [...prev];
          const [item] = next.splice(focusedTaskIdx, 1);
          next.splice(focusedTaskIdx - 1, 0, item);
          return next;
        });
        setFocusedTaskIdx(prev => Math.max(0, prev - 1));
        break;
      }
      case 'list:moveDown': {
        if (focusedTaskIdx >= tasks.length - 1) break;
        setUndoSnapshot({ tasks, completed: completedTaskIds });
        setTasks(prev => {
          const next = [...prev];
          const [item] = next.splice(focusedTaskIdx, 1);
          next.splice(focusedTaskIdx + 1, 0, item);
          return next;
        });
        setFocusedTaskIdx(prev => Math.min(tasks.length - 1, prev + 1));
        break;
      }
      case 'list:selectNext': {
        const nextIdx = Math.min(tasks.length - 1, focusedTaskIdx + 1);
        setSelectedTaskIdxs(prev => Array.from(new Set([...prev, focusedTaskIdx, nextIdx])));
        setFocusedTaskIdx(nextIdx);
        break;
      }
      case 'list:selectPrevious': {
        const prevIdx = Math.max(0, focusedTaskIdx - 1);
        setSelectedTaskIdxs(prev => Array.from(new Set([...prev, focusedTaskIdx, prevIdx])));
        setFocusedTaskIdx(prevIdx);
        break;
      }
      case 'list:actions': {
        const current = tasks[focusedTaskIdx];
        if (current) setActionsMenuTaskId(prev => (prev === current.id ? null : current.id));
        break;
      }
      case 'list:startFocus': {
        const current = tasks[focusedTaskIdx];
        if (current) setFocusTaskTitle(current.title);
        break;
      }
      case 'task:undo':
        if (undoSnapshot) {
          setTasks(undoSnapshot.tasks);
          setCompletedTaskIds(undoSnapshot.completed);
          setUndoSnapshot(null);
        } else {
          setCompletedTaskIds(prev => prev.slice(0, -1));
        }
        break;
      case 'task:redo':
        setCompletedTaskIds(prev => (prev.length ? prev : [tasks[0]?.id ?? 'sample-1']));
        break;
      case 'tasks:search':
      case 'archive:search':
      case 'view:search':
        setTasksSearchFocused(true);
        break;
      case 'tasks:filter':
        setTasksFilterOn(prev => !prev);
        break;
      case 'view:clearFilters':
        setTasksFilterOn(false);
        setTasksSearchFocused(false);
        break;
      case 'view:new':
        setNavQuickAddOpen(true);
        break;

      // Focus timer actions
      case 'focus:toggle':
        setSessionEnded(false);
        setTimerRunning(prev => !prev);
        break;
      case 'focus:mode':
        setSessionEnded(false);
        setTimerMode(prev => (prev === 'Pomodoro' ? 'Ultradian' : prev === 'Ultradian' ? 'Flow' : 'Pomodoro'));
        break;
      case 'focus:skip':
        setSessionEnded(false);
        setTimerPhase(prev => (prev === 'Focus' ? 'Break' : 'Focus'));
        break;
      case 'focus:zen':
        setZenMode(prev => !prev);
        break;
      case 'focus:queue':
        setQueueOpen(prev => !prev);
        break;
      case 'focus:nextTask':
        setQueueOpen(true);
        setQueueIdx(prev => (prev + 1) % INITIAL_FOCUS_QUEUE.length);
        break;
      case 'focus:prevTask':
        setQueueOpen(true);
        setQueueIdx(prev => (prev - 1 + INITIAL_FOCUS_QUEUE.length) % INITIAL_FOCUS_QUEUE.length);
        break;
      case 'focus:markDone':
        setQueueDone(prev => (prev.includes(queueIdx) ? prev : [...prev, queueIdx]));
        break;
      case 'focus:end':
        setTimerRunning(false);
        setSessionEnded(true);
        break;

      // Schedule actions
      case 'schedule:day':
        setScheduleView('Day');
        break;
      case 'schedule:week':
        setScheduleView('Week');
        break;
      case 'schedule:month':
        setScheduleView('Month');
        break;
      case 'schedule:previous':
      case 'schedule:previousDay':
      case 'day:today':
        setScheduleDayOffset(prev => (id === 'day:today' ? 0 : prev - 1));
        break;
      case 'schedule:next':
      case 'schedule:nextDay':
      case 'day:tomorrow':
        setScheduleDayOffset(prev => (id === 'day:tomorrow' ? 1 : prev + 1));
        break;
      case 'schedule:today':
        setScheduleDayOffset(0);
        break;
      case 'schedule:now':
        setScheduleNowBadge(true);
        break;
      case 'schedule:newEvent':
        setScheduleNewEvent(true);
        break;
      case 'schedule:earlier':
        setBlockStartHour(prev => Math.max(6, prev - 0.5));
        break;
      case 'schedule:later':
        setBlockStartHour(prev => Math.min(20, prev + 0.5));
        break;
      case 'schedule:shorter':
        setBlockDurationMins(prev => Math.max(15, prev - 15));
        break;
      case 'schedule:longer':
        setBlockDurationMins(prev => Math.min(180, prev + 15));
        break;
      case 'schedule:dayEarlier':
        setBlockDayShift(prev => prev - 1);
        break;
      case 'schedule:dayLater':
        setBlockDayShift(prev => prev + 1);
        break;

      // Global & Navigation actions
      case 'commandPalette':
        setNavPaletteOpen(prev => !prev);
        break;
      case 'quickAdd':
        setNavQuickAddOpen(prev => !prev);
        break;
      case 'quickSchedule':
        setNavQuickScheduleOpen(prev => !prev);
        break;
      case 'sidebar:collapse':
        setNavSidebarCollapsed(true);
        break;
      case 'sidebar:expand':
        setNavSidebarCollapsed(false);
        break;
      case 'tab:previous':
        setNavSubTab(prev => (prev + 2) % 3);
        break;
      case 'tab:next':
        setNavSubTab(prev => (prev + 1) % 3);
        break;
      case 'nav:list':
        setNavListFocused(true);
        break;
      case 'analysis:digest':
        setNavDigestSaved(true);
        break;
      case 'focus':
        setNavDestination(prev => (prev === 'Focus' ? 'Today' : 'Focus'));
        break;
      case 'pomodoro':
        setNavDestination('Focus · Pomodoro');
        break;
      case 'ultradian':
        setNavDestination('Focus · Ultradian');
        break;
      case 'flow':
        setNavDestination('Focus · Flow');
        break;
      default:
        if (id.startsWith('nav:')) {
          setNavDestination(findShortcutLabel(id).replace(/^Go to |^Open /, ''));
        }
        break;
    }
  }, [completedTaskIds, focusedTaskIdx, queueIdx, tasks, undoSnapshot]);

  const handleStageKeyDownCapture = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!stageRef.current?.contains(target)) return;
    if (event.nativeEvent.isComposing || event.repeat || event.getModifierState('AltGraph')) return;
    if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(event.key)) return;

    if (event.key === 'Escape') {
      if (armedFirstKey) {
        event.preventDefault();
        event.stopPropagation();
        clearTimers();
        setArmedFirstKey('');
        setFeedback({ tone: 'neutral', text: 'Chord cancelled.' });
      }
      return;
    }

    // Allow clicking buttons inside the interactive stage actions strip (like Remap / Reset / Back) via Space/Enter only if focused on a control outside the task sandbox
    if (
      target?.closest('[data-practice-control]') &&
      (event.key === 'Enter' || event.code === 'Space')
    ) {
      return;
    }

    if (!enableShortcuts) return;

    const result = evaluatePracticeKeystroke(
      event.nativeEvent,
      activeBinding,
      armedFirstKey,
      enableCharacterShortcuts,
    );

    if (result.status === 'armed' && result.armedKey) {
      event.preventDefault();
      event.stopPropagation();
      if (chordTimerRef.current) clearTimeout(chordTimerRef.current);
      setArmedFirstKey(result.armedKey);
      const secondPart = bindingParts[1] ?? '';
      setFeedback({
        tone: 'neutral',
        text: `${result.armedKey} armed — now press ${secondPart}.`,
      });
      const waitMs = Math.max(sequenceTimeoutMs || 900, 2500);
      chordTimerRef.current = setTimeout(() => {
        setArmedFirstKey('');
        setFeedback({
          tone: 'warn',
          text: `Chord timed out — press ${result.armedKey} again, then ${secondPart}.`,
        });
      }, waitMs);
      return;
    }

    if (result.status === 'wrong-second-key') {
      event.preventDefault();
      event.stopPropagation();
      if (chordTimerRef.current) clearTimeout(chordTimerRef.current);
      setArmedFirstKey('');
      const pressedLabel = event.code === 'Space' ? 'Space' : event.key.length === 1 ? event.key.toUpperCase() : event.key;
      setFeedback({
        tone: 'warn',
        text: `Pressed ${pressedLabel} — try ${bindingParts[0]} then ${bindingParts[1]}.`,
      });
      return;
    }

    if (result.status === 'matched') {
      event.preventDefault();
      event.stopPropagation();
      clearTimers();
      setArmedFirstKey('');
      applySandboxEffect(activeId);
      onMarkCompleted(activeId);
      setJustMatched(true);
      setFeedback({
        tone: 'success',
        text: activeStepMeta.outcome,
      });

      matchPulseTimerRef.current = setTimeout(() => {
        setJustMatched(false);
      }, 240);

      if (!targetShortcutId && clampedStepIndex < guidedSteps.length - 1) {
        const nextIndex = clampedStepIndex + 1;
        advanceTimerRef.current = setTimeout(() => {
          onStepChange(effectiveTrack, nextIndex);
          setFeedback({ tone: 'neutral', text: '' });
        }, 620);
      }
      return;
    }

    // Ergonomic bonus inside Tasks sandbox: let plain ArrowUp/ArrowDown move task focus when not already claimed by active step
    if (
      effectiveTrack === 'tasks' &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    ) {
      event.preventDefault();
      event.stopPropagation();
      setFocusedTaskIdx(prev =>
        event.key === 'ArrowUp' ? Math.max(0, prev - 1) : Math.min(tasks.length - 1, prev + 1),
      );
    }
  };

  const resetSandboxes = () => {
    setTasks(INITIAL_SAMPLE_TASKS);
    setFocusedTaskIdx(0);
    setSelectedTaskIdxs([]);
    setCompletedTaskIds([]);
    setActionsMenuTaskId(null);
    setFocusTaskTitle(null);
    setTasksSearchFocused(false);
    setTasksFilterOn(false);
    setUndoSnapshot(null);

    setTimerRunning(false);
    setTimerPhase('Focus');
    setTimerMode('Pomodoro');
    setZenMode(false);
    setQueueOpen(false);
    setQueueIdx(0);
    setQueueDone([]);
    setSessionEnded(false);

    setScheduleView('Week');
    setScheduleDayOffset(0);
    setScheduleNowBadge(false);
    setScheduleNewEvent(false);
    setBlockStartHour(9);
    setBlockDurationMins(60);
    setBlockDayShift(0);

    setNavDestination('Today');
    setNavPaletteOpen(false);
    setNavQuickAddOpen(false);
    setNavQuickScheduleOpen(false);
    setNavSidebarCollapsed(false);
    setNavSubTab(0);
    setNavListFocused(false);
    setNavDigestSaved(false);
  };

  return (
    <section aria-label="Interactive shortcut practice" className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Track selector / targeted single shortcut header */}
      {targetShortcutId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
          <button
            type="button"
            onClick={onClearTargetShortcut}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10 whitespace-nowrap shrink-0"
          >
            <ArrowLeft aria-hidden="true" className="size-3.5" />
            Back to guided drills
          </button>
          <span className="text-xs text-muted-foreground">
            Track: <span className="font-medium text-foreground">{PRACTICE_TRACKS.find(t => t.id === effectiveTrack)?.label}</span>
          </span>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 sm:grid-cols-4" role="group" aria-label="Practice tracks">
            {PRACTICE_TRACKS.map(item => {
              const steps = getGuidedStepsForTrack(item.id, includeTaskBoards, includeTrophies);
              const doneInTrack = steps.filter(step => completedIds.has(step.id)).length;
              const selected = effectiveTrack === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    onSelectTrack(item.id);
                    requestAnimationFrame(() => stageRef.current?.focus({ preventScroll: true }));
                  }}
                  className="flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors aria-pressed:bg-background aria-pressed:text-primary whitespace-nowrap shrink-0"
                >
                  <span className="truncate">{item.shortLabel}</span>
                  <span className="tabular-nums text-[11px] text-muted-foreground">
                    {doneInTrack}/{steps.length}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Keyboard Capture Stage */}
      <div
        ref={stageRef}
        tabIndex={0}
        onKeyDownCapture={handleStageKeyDownCapture}
        aria-label={`Practice stage for ${activeLabel}`}
        className={`flex flex-col gap-3 rounded-xl border p-3.5 outline-none transition-[border-color,background-color] duration-150 focus-visible:ring-2 focus-visible:ring-primary/60 motion-reduce:transition-none ${
          justMatched
            ? 'border-emerald-500/60 bg-emerald-500/10'
            : 'border-border/80 bg-muted/25'
        }`}
      >
        {/* Prompt Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {targetShortcutId ? (
                <span>Focused practice</span>
              ) : (
                <span className="tabular-nums">
                  Step {clampedStepIndex + 1} of {guidedSteps.length}
                </span>
              )}
              {completedIds.has(activeId) && (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 aria-hidden="true" className="size-3.5" />
                  Completed
                </span>
              )}
            </div>
            <h3 className="text-sm font-semibold text-foreground">{activeLabel}</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">{activeStepMeta.prompt}</p>
            {activeStepMeta.hint && (
              <p className="text-[11px] text-muted-foreground/85">{activeStepMeta.hint}</p>
            )}
          </div>

          {/* Target Keycaps + Inline Remap/Reset */}
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <div className="flex items-center gap-1.5">
              {bindingParts.length > 0 ? (
                bindingParts.map((part, idx) => {
                  const armedThisPart = idx === 0 && armedFirstKey.toLowerCase() === part.toLowerCase();
                  return (
                    <React.Fragment key={`${part}-${idx}`}>
                      {idx > 0 && <span className="text-[11px] text-muted-foreground">then</span>}
                      <Kbd
                        className={`h-7 min-w-7 px-2 text-xs transition-colors duration-150 ${
                          armedThisPart
                            ? 'border border-primary bg-primary/15 text-primary'
                            : justMatched
                              ? 'border border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : ''
                        }`}
                      >
                        {part}
                      </Kbd>
                    </React.Fragment>
                  );
                })
              ) : (
                <span className="text-xs text-muted-foreground">Unassigned</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-practice-control
                onClick={event => onRequestRemap(activeId, event.currentTarget)}
                className="rounded px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/10 whitespace-nowrap shrink-0"
              >
                {activeBinding ? 'Change key' : 'Assign key'}
              </button>
              {activeModified && (
                <button
                  type="button"
                  data-practice-control
                  onClick={() => onRequestResetSingle(activeId)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground whitespace-nowrap shrink-0"
                >
                  <RotateCcw aria-hidden="true" className="size-3" />
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Contextual Warnings (Disabled shortcuts / Disabled character shortcuts / Reset conflict) */}
        {!enableShortcuts && (
          <p role="status" className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
            Keyboard shortcuts are currently turned off in Settings. Re-enable them in Settings to run live drills.
          </p>
        )}
        {enableShortcuts && activeBinding && !activePermitted && (
          <p role="status" className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
            Single-character shortcuts are currently off in Settings. Turn them on in Settings, or click{' '}
            <button
              type="button"
              data-practice-control
              onClick={event => onRequestRemap(activeId, event.currentTarget)}
              className="font-medium text-primary underline"
            >
              Change key
            </button>{' '}
            to use a modifier combination.
          </p>
        )}
        {resetError && (
          <p role="alert" className="rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {resetError}
          </p>
        )}

        {/* Interactive Track Mini-Sandbox */}
        {effectiveTrack === 'tasks' && (
          <div className="space-y-2">
            {(tasksSearchFocused || tasksFilterOn || focusTaskTitle) && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-background/70 px-2.5 py-1.5 text-xs">
                {tasksSearchFocused && (
                  <span className="inline-flex items-center gap-1.5 text-primary">
                    <Search aria-hidden="true" className="size-3.5" />
                    Search input ready
                  </span>
                )}
                {tasksFilterOn && (
                  <span className="inline-flex items-center gap-1.5 text-foreground">
                    <Filter aria-hidden="true" className="size-3.5 text-primary" />
                    Filters visible
                  </span>
                )}
                {focusTaskTitle && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <Timer aria-hidden="true" className="size-3.5" />
                    Focus started: {focusTaskTitle}
                  </span>
                )}
              </div>
            )}
            <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/70 bg-background/75">
              {tasks.map((task, idx) => {
                const isFocused = idx === focusedTaskIdx;
                const isRangeSelected = selectedTaskIdxs.includes(idx);
                const isDone = completedTaskIds.includes(task.id);
                const showMenu = actionsMenuTaskId === task.id;
                return (
                  <button
                    key={task.id}
                    type="button"
                    data-practice-task
                    onClick={() => {
                      setFocusedTaskIdx(idx);
                      setActionsMenuTaskId(null);
                      stageRef.current?.focus({ preventScroll: true });
                    }}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors duration-150 ${
                      isFocused
                        ? 'bg-primary/10 text-foreground'
                        : isRangeSelected
                          ? 'bg-muted/70 text-foreground'
                          : 'hover:bg-muted/40'
                    }`}
                  >
                    {isDone ? (
                      <Check aria-hidden="true" className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={`size-4 shrink-0 rounded-full border ${
                          isFocused ? 'border-primary' : 'border-border'
                        }`}
                      />
                    )}
                    <span className={`min-w-0 flex-1 truncate ${isDone ? 'text-muted-foreground line-through' : 'font-medium'}`}>
                      {task.title}
                    </span>
                    {showMenu && (
                      <span className="text-[11px] font-medium text-primary whitespace-nowrap shrink-0">
                        Actions menu open
                      </span>
                    )}
                    {isRangeSelected && !showMenu && (
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap shrink-0">
                        Selected
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {effectiveTrack === 'focus' && (
          <div className="space-y-2 rounded-xl border border-border/70 bg-background/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  {timerRunning ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-semibold tabular-nums text-foreground">
                      {timerMode === 'Pomodoro' ? (timerPhase === 'Focus' ? '25:00' : '05:00') : timerMode === 'Ultradian' ? (timerPhase === 'Focus' ? '90:00' : '20:00') : '14:20'}
                    </span>
                    <span className="text-xs font-medium text-foreground">
                      {timerMode} · {timerPhase}
                    </span>
                  </div>
                  <p className={`text-[11px] text-muted-foreground transition-opacity duration-150 ${zenMode ? 'opacity-50' : 'opacity-100'}`}>
                    {sessionEnded
                      ? 'Session ended and recorded'
                      : timerRunning
                        ? 'Timer running'
                        : 'Timer paused'}
                    {zenMode ? ' · Zen display active' : ''}
                  </p>
                </div>
              </div>
              <div className={`flex items-center gap-2 text-xs text-muted-foreground transition-opacity duration-150 ${zenMode ? 'opacity-45' : 'opacity-100'}`}>
                <SkipForward aria-hidden="true" className="size-3.5" />
                <span>{queueOpen ? 'Queue open' : 'Queue collapsed'}</span>
              </div>
            </div>

            <div className={`divide-y divide-border/70 rounded-lg border border-border/70 bg-muted/20 transition-opacity duration-150 ${zenMode ? 'opacity-55' : 'opacity-100'}`}>
              {INITIAL_FOCUS_QUEUE.map((label, idx) => {
                const current = idx === queueIdx;
                const doneItem = queueDone.includes(idx);
                return (
                  <div
                    key={label}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs ${
                      current ? 'bg-primary/10 font-medium text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    <span className={`truncate ${doneItem ? 'line-through' : ''}`}>
                      {current ? 'Active: ' : ''}{label}
                    </span>
                    {doneItem && <Check aria-hidden="true" className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {effectiveTrack === 'schedule' && (
          <div className="space-y-2 rounded-xl border border-border/70 bg-background/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <CalendarDays aria-hidden="true" className="size-3.5 text-primary" />
                <span>{scheduleView} view</span>
                <span className="text-muted-foreground">·</span>
                <span className="tabular-nums text-muted-foreground">
                  {scheduleDayOffset === 0
                    ? 'Today'
                    : scheduleDayOffset > 0
                      ? `+${scheduleDayOffset} day${scheduleDayOffset > 1 ? 's' : ''}`
                      : `${scheduleDayOffset} day${scheduleDayOffset < -1 ? 's' : ''}`}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                {scheduleNowBadge && (
                  <span className="inline-flex items-center gap-1 text-primary">
                    <Clock aria-hidden="true" className="size-3" />
                    At Now
                  </span>
                )}
                {scheduleNewEvent && (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <Plus aria-hidden="true" className="size-3" />
                    New event ready
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/35 bg-primary/10 px-3 py-2 text-xs">
              <div className="min-w-0">
                <p className="font-medium text-foreground truncate">Deep Work Block</p>
                <p className="tabular-nums text-[11px] text-muted-foreground">
                  {formatHourLabel(blockStartHour)} – {formatHourLabel(blockStartHour + blockDurationMins / 60)} · {blockDurationMins}m
                  {blockDayShift !== 0 ? ` (${blockDayShift > 0 ? `+${blockDayShift}` : blockDayShift}d)` : ''}
                </p>
              </div>
              <span className="text-[11px] text-primary whitespace-nowrap shrink-0">Selected item</span>
            </div>
          </div>
        )}

        {effectiveTrack === 'navigation' && (
          <div className="space-y-2 rounded-xl border border-border/70 bg-background/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Compass aria-hidden="true" className="size-3.5 text-primary" />
                <span className="text-muted-foreground">Active screen:</span>
                <span className="font-semibold text-foreground">{navDestination}</span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Sidebar: {navSidebarCollapsed ? 'Collapsed' : 'Expanded'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2 text-[11px]">
              {['Overview', 'Timeline', 'History'].map((tabLabel, idx) => (
                <span
                  key={tabLabel}
                  className={`rounded-md px-2 py-0.5 transition-colors ${
                    navSubTab === idx ? 'bg-primary/15 font-medium text-primary' : 'text-muted-foreground'
                  }`}
                >
                  {tabLabel}
                </span>
              ))}
              {navListFocused && (
                <span className="ml-auto inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <ListChecks aria-hidden="true" className="size-3" />
                  Primary list focused
                </span>
              )}
            </div>

            {(navPaletteOpen || navQuickAddOpen || navQuickScheduleOpen || navDigestSaved) && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5 text-[11px] text-foreground">
                {navPaletteOpen && (
                  <span className="inline-flex items-center gap-1">
                    <Command aria-hidden="true" className="size-3 text-primary" />
                    Command palette open
                  </span>
                )}
                {navQuickAddOpen && (
                  <span className="inline-flex items-center gap-1">
                    <Plus aria-hidden="true" className="size-3 text-primary" />
                    Quick Add open
                  </span>
                )}
                {navQuickScheduleOpen && (
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays aria-hidden="true" className="size-3 text-primary" />
                    Quick schedule open
                  </span>
                )}
                {navDigestSaved && <span>Analysis digest saved</span>}
              </div>
            )}
          </div>
        )}

        {/* Live Feedback Strip */}
        <div aria-live="polite" className="flex min-h-5 items-center justify-between gap-2 text-xs">
          <span
            className={
              feedback.tone === 'success'
                ? 'font-medium text-emerald-600 dark:text-emerald-400'
                : feedback.tone === 'warn'
                  ? 'font-medium text-amber-600 dark:text-amber-400'
                  : 'text-muted-foreground'
            }
          >
            {feedback.text || (bindingParts.length > 0 ? 'Click inside this box if needed, then press the keys above.' : 'Assign a key to practice this shortcut.')}
          </span>
        </div>
      </div>

      {/* Track Progress & Controls Footer (Guided Mode) */}
      {!targetShortcutId && (
        <div className="space-y-2">
          {/* Clickable Step Dots / Chips */}
          <div className="flex flex-wrap items-center gap-1">
            {guidedSteps.map((step, idx) => {
              const isCurrent = idx === clampedStepIndex;
              const isDone = completedIds.has(step.id);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => {
                    clearTimers();
                    onStepChange(effectiveTrack, idx);
                    stageRef.current?.focus({ preventScroll: true });
                  }}
                  aria-label={`Step ${idx + 1}: ${findShortcutLabel(step.id)}`}
                  className={`h-2 rounded-full transition-[width,background-color] duration-150 ${
                    isCurrent
                      ? 'w-6 bg-primary'
                      : isDone
                        ? 'w-3 bg-emerald-500/75 hover:bg-emerald-500'
                        : 'w-3 bg-muted-foreground/25 hover:bg-muted-foreground/45'
                  }`}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={clampedStepIndex === 0}
                onClick={() => {
                  clearTimers();
                  onStepChange(effectiveTrack, Math.max(0, clampedStepIndex - 1));
                  stageRef.current?.focus({ preventScroll: true });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-foreground transition-colors hover:bg-muted disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <ChevronLeft aria-hidden="true" className="size-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={clampedStepIndex >= guidedSteps.length - 1}
                onClick={() => {
                  clearTimers();
                  onStepChange(effectiveTrack, Math.min(guidedSteps.length - 1, clampedStepIndex + 1));
                  stageRef.current?.focus({ preventScroll: true });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-foreground transition-colors hover:bg-muted disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {completedIds.has(activeId) ? 'Next' : 'Skip'}
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  clearTimers();
                  resetSandboxes();
                  onResetTrackProgress(
                    effectiveTrack,
                    guidedSteps.map(step => step.id),
                  );
                  setFeedback({ tone: 'neutral', text: 'Track restarted.' });
                  stageRef.current?.focus({ preventScroll: true });
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground whitespace-nowrap shrink-0"
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Restart
              </button>
            </div>

            {trackCompletedAll ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                <CheckCircle2 aria-hidden="true" className="size-3.5" />
                All {guidedSteps.length} practiced
              </span>
            ) : (
              <span className="tabular-nums text-muted-foreground whitespace-nowrap shrink-0">
                {guidedCompletedCount} of {guidedSteps.length} practiced
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
