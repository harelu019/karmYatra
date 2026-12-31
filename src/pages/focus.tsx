import { focusCalendarConflicts, focusConflictScheduleHref } from '@/utils/focusCalendarConflicts';
import { useWallClock } from '@/hooks/useWallClock';
import { canHandleFocusShortcut, openKeyboardOverlay, shortcutBinding, shortcutMatches, shortcutPermitted } from '@/hooks/useKeyboardShortcuts';
import { canChangeFocusMode } from '@/utils/focusTimerRules';
import { Maximize2 } from 'lucide-react';
import { openImmersion } from '@/components/focus/FocusStage';
import { BreakInspirationButton } from '@/components/focus/BreakInspiration';
import { ChillTimerView } from '@/components/chill/ChillTimerView';
import { Coffee } from 'lucide-react';
import * as React from "react";
import { FocusTechniquePicker, FocusTimerView } from "@/components/focus/FocusTimerView";
const FocusStatsView = React.lazy(() => import("@/components/focus/FocusStatsView").then(module => ({ default: module.FocusStatsView })));
import { useFocusSessions } from "@/hooks/useFocusSessions";
import { useFocusTimer } from "@/hooks/useFocusTimer";
import { useLocation, useSearch } from "wouter";
import { useTasks } from "@/hooks/useTasks";
import { Timer, BarChart3, NotebookPen, CalendarClock } from "lucide-react";
import { toast } from "@/lib/toast";
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { useSettings } from '@/context/SettingsContext';
import { FocusNotesHistory } from '@/components/focus/FocusNotesHistory';
import { CssPresence } from '@/components/ui/css-motion';

export default function FocusPage() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const requestedTaskId = searchParams.get('taskId');
  const handledTaskRequest = React.useRef<string | null>(null);
  const tabParam = searchParams.get('tab');
  const requestedTab = tabParam === 'chill' ? 'break' : tabParam === 'focus' ? 'timer' : tabParam;
  const initialTab = requestedTab === 'stats' || requestedTab === 'notes' || requestedTab === 'break' ? requestedTab : 'timer';
  const [activeTab, setActiveTab] = React.useState<'timer' | 'stats' | 'notes' | 'break'>(initialTab);
  const chooseTask = searchParams.has('chooseTask');
  React.useEffect(() => { setActiveTab(chooseTask ? 'timer' : initialTab); }, [initialTab, chooseTask]);
  React.useEffect(() => {
    const showTechnique = () => setActiveTab(current => current === 'break' ? current : 'timer');
    window.addEventListener('karmyatra:focus-session-ended', showTechnique);
    return () => window.removeEventListener('karmyatra:focus-session-ended', showTechnique);
  }, []);
  const {
    sessions,
    editSession,
    assignCategoryToSessions,
    todayFocusSeconds,
    exportData,
    acquireFullHistory: acquireFocusHistory,
  } = useFocusSessions();
  React.useEffect(() => {
    if (activeTab === 'stats' || activeTab === 'notes') {
      const lease = acquireFocusHistory();
      void lease.promise;
      return () => lease.release();
    }
  }, [activeTab, acquireFocusHistory]);

  const timer = useFocusTimer();
  const linkCurrentTask = React.useRef(timer.setLinkedTask);
  linkCurrentTask.current = timer.setLinkedTask;
  const { calendar: { events } } = useCalendarIntegration();
  const { settings } = useSettings();

  const { allTasks } = useTasks();
  const conflictNow = useWallClock();
  const calendarConflicts = React.useMemo(() => {
    const session = timer.activeSession;
    if (session && session.phase !== 'focus') return [];
    const now = conflictNow;
    const durationSeconds = session?.targetDurationSeconds
      ? session.status === 'running' ? Math.max(0, session.targetDurationSeconds - session.elapsedSeconds - Math.max(0, now - session.lastTickAt) / 1000) : Math.max(0, session.targetDurationSeconds - session.elapsedSeconds)
      : settings.pomodoroFocusDuration * 60;
    const focusEnd = session?.mode === 'flow' ? Number.POSITIVE_INFINITY : now + durationSeconds * 1000;
    return focusCalendarConflicts(events, now, focusEnd);
  }, [events, timer.activeSession, settings.pomodoroFocusDuration, conflictNow]);

  React.useEffect(() => {
    if (!requestedTaskId) { handledTaskRequest.current = null; return; }
    if (handledTaskRequest.current === requestedTaskId) return;
    const target = allTasks.find((task) => task.id === requestedTaskId && task.status === 'pending');
    if (!target) return;
    handledTaskRequest.current = requestedTaskId;
    if (timer.activeSession?.taskId === target.id) return;
    const linkTask = () => linkCurrentTask.current(target.id, target.title, target.segmentId, target.segmentName, target.categoryId ?? null);
    if (timer.activeSession?.status === 'running' && timer.activeSession.taskId) {
      toast.warning(`Focus is already running. Switch to ${target.title}?`, { action: { label: 'Switch task', onClick: linkTask } });
    } else linkTask();
  }, [allTasks, requestedTaskId, timer.activeSession?.status, timer.activeSession?.taskId]);

  const { activeSession, lastFocusMode, switchMode } = timer;
  React.useEffect(() => {
    function applyTechnique(value: unknown) {
      if (value !== 'pomodoro' && value !== 'ultradian' && value !== 'flow') return;
      sessionStorage.removeItem('lumina:pending-focus-mode');
      if (!canChangeFocusMode(activeSession)) {
        toast.info('End the current session first to change technique.');
        return;
      }
      switchMode(value);
      setActiveTab('timer');
    }
    function selectTechnique(event: Event) { applyTechnique((event as CustomEvent<unknown>).detail); }
    const activeMode = activeSession?.mode ?? lastFocusMode;
    function cycleTechnique(event: KeyboardEvent) {
      const binding = shortcutBinding(settings.keyboardBindings, 'focus:mode');
      if (!settings.enableShortcuts || !shortcutPermitted(binding, settings.enableCharacterShortcuts) ||
        !canHandleFocusShortcut(event, false) || openKeyboardOverlay() || !shortcutMatches(event, binding)) return;
      event.preventDefault();
      const modes = ['pomodoro', 'ultradian', 'flow'] as const;
      applyTechnique(modes[(modes.indexOf(activeMode) + 1) % modes.length]);
    }
    applyTechnique(sessionStorage.getItem('lumina:pending-focus-mode'));
    window.addEventListener('lumina:focus-mode', selectTechnique);
    window.addEventListener('keydown', cycleTechnique);
    return () => {
      window.removeEventListener('lumina:focus-mode', selectTechnique);
      window.removeEventListener('keydown', cycleTechnique);
    };
  }, [activeSession, lastFocusMode, switchMode, settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings]);

  const viewSwitcher = (
    <div className="flex w-full items-center sm:w-auto"><div data-keyboard-tabs data-keyboard-tabs-primary data-focus-view-tabs role="group" aria-label="Focus views" className="app-glass-surface flex w-full items-center gap-0.5 self-start bg-muted/60 p-1 rounded-2xl border border-border/40 sm:w-auto sm:gap-1.5">
      <button
        type="button"
        aria-pressed={activeTab === "timer"}
        onClick={() => setActiveTab("timer")}
        className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap px-2 py-1.5 sm:flex-initial sm:gap-2 sm:px-3 sm:py-2 rounded-xl text-[11px] sm:text-xs font-semibold transition-colors duration-200 ease-out motion-reduce:transition-none ${
          activeTab === "timer"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Timer className="h-3.5 w-3.5 shrink-0 text-primary" />
        Focus
      </button>
      <button type="button" aria-pressed={activeTab === 'break'} onClick={() => setActiveTab('break')}
        className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2 py-1.5 sm:flex-initial sm:gap-2 sm:px-3 sm:py-2 text-[11px] sm:text-xs font-semibold transition-colors duration-200 ease-out motion-reduce:transition-none ${activeTab === 'break' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
        <Coffee className="h-3.5 w-3.5 shrink-0 text-violet-400" /> Break
      </button>

      <button
        type="button"
        aria-pressed={activeTab === "stats"}
        onClick={() => setActiveTab("stats")}
        className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap px-2 py-1.5 sm:flex-initial sm:gap-2 sm:px-3 sm:py-2 rounded-xl text-[11px] sm:text-xs font-semibold transition-colors duration-200 ease-out motion-reduce:transition-none ${
          activeTab === "stats"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <BarChart3 className="h-3.5 w-3.5 shrink-0 text-violet-400" />
        Stats
      </button>
      <button type="button" aria-pressed={activeTab === "notes"} onClick={() => setActiveTab("notes")} className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap px-2 py-1.5 sm:flex-initial sm:gap-2 sm:px-3 sm:py-2 rounded-xl text-[11px] sm:text-xs font-semibold transition-colors duration-200 ease-out motion-reduce:transition-none ${activeTab === "notes" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}><NotebookPen className="h-3.5 w-3.5 shrink-0 text-violet-400" />Notes</button>
    </div></div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-foreground [@media(max-height:559px)]:h-auto [@media(max-height:559px)]:min-h-full">
      <main className="workspace-page relative flex min-h-0 flex-1 [@media(max-height:559px)]:pb-16">
        <div className="flex w-full min-h-0 flex-1 flex-col gap-2 sm:gap-3">
          <div className="focus-workspace-toolbar" aria-label="Focus workspace controls">
            {activeTab === 'timer' && <div className="focus-workspace-techniques"><FocusTechniquePicker timer={timer} /></div>}
            <div className="focus-workspace-tabs">{viewSwitcher}</div>
            <div className="focus-workspace-actions">
              {(activeTab === 'timer' || activeTab === 'break') && <>
                <button type="button" onClick={() => openImmersion(activeTab === 'break' ? 'standalone-break' : 'focus')}
                  disabled={activeTab === 'timer' && Boolean(timer.chill || timer.remoteChill)}
                  title={activeTab === 'timer' && (timer.chill || timer.remoteChill) ? "End Break to enter Focus Zen" : "Enter Zen"}
                  className="focus-utility-pill whitespace-nowrap shrink-0 disabled:opacity-50 relative group">
                  <Maximize2 aria-hidden="true" className="size-3.5" />Zen
                </button>
                <BreakInspirationButton />
              </>}
            </div>
          </div>
          {/* Active Tab Content */}
          {activeTab === "timer" ? (
            <div className="ui-enter-surface flex min-h-0 flex-1 flex-col gap-2 [@media(max-height:559px)]:min-h-[15rem]" key="focus-timer">
              <CssPresence open={calendarConflicts.length > 0}>
                {(state) => calendarConflicts.length > 0 && (
                  <section data-state={state} role="status" className="ui-presence-surface flex shrink-0 flex-col gap-2 rounded-xl border border-amber-400/35 bg-amber-400/10 p-3 sm:flex-row sm:items-center sm:justify-between sm:rounded-2xl sm:p-4">
                    <div className="flex items-start gap-2.5 sm:gap-3"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" /><div><p className="text-xs font-semibold text-amber-100">Calendar conflict</p><p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-amber-100/80">{timer.activeSession?.status === 'running' ? 'This focus block overlaps' : timer.activeSession?.status === 'paused' ? 'Resuming this focus block would overlap' : 'A focus block of this length may overlap'} {calendarConflicts.map((event) => `${event.title} (${event.isAllDay ? 'all day' : `${event.dateId} · ${event.startTime}`})`).join(', ')}.</p></div></div>
                    <button type="button" onClick={() => setLocation(focusConflictScheduleHref(calendarConflicts[0]))} className="self-start whitespace-nowrap text-[11px] font-semibold text-amber-100 underline underline-offset-2 sm:self-center">View schedule</button>
                  </section>
                )}
              </CssPresence>
              <FocusTimerView timer={timer} />
            </div>
          ) : activeTab === "break" ? (
            <div key="chill-timer" className="ui-enter-surface flex min-h-0 flex-1 flex-col [@media(max-height:559px)]:min-h-[15rem]">
              <ChillTimerView />
            </div>
          ) : activeTab === "notes" ? (
            <div key="focus-notes" className="ui-enter-surface flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto [@media(max-height:559px)]:overflow-visible">
              <FocusNotesHistory sessions={sessions} editSession={editSession} />
            </div>
          ) : (
            <div key="focus-stats" className="ui-enter-surface flex min-h-0 flex-1 flex-col items-start gap-3 overflow-y-auto sm:gap-6 [@media(max-height:559px)]:overflow-visible">
              <React.Suspense fallback={<div role="status" className="p-6 text-xs text-muted-foreground sm:p-8 sm:text-sm">Loading focus history…</div>}><FocusStatsView sessions={sessions} onAssignCategory={assignCategoryToSessions} onExport={exportData} todayFocusSeconds={todayFocusSeconds} /></React.Suspense>
            </div>
          )}
        </div>
      </main>

    </div>
  );
}
