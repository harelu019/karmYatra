import { AlertControl } from '@/components/alerts/AlertControl';
import { isCurrentCycleBreak, mergeBreakSessions } from '@/utils/cycleBreaks';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { ChillSessionDialog } from '@/components/chill/ChillSessionDialog';
import { recordedFocusForCalendar } from '@/utils/recordedFocusForCalendar';
import type { ChillSession } from '@/types/chill';
import { useNotificationPermission } from '@/hooks/useNotificationPermission';
import { useWallClock } from '@/hooks/useWallClock';
import { taskAlertNotice, taskReminderEnabled } from '@/utils/taskReminders';
import { TODAY_AGENDA_CLOSED } from '@/utils/todayAgendaDrop';
import * as React from 'react';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { EditSessionModal } from '@/components/focus/EditSessionModal';
import type { FocusSession } from '@/types/focus';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AgendaTimeline } from './AgendaTimeline';
import { CalendarClock, Bell, X, ExternalLink } from 'lucide-react';
import { format } from 'date-fns';
import { useLocation } from 'wouter';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useTasks } from '@/hooks/useTasks';
import { useHabits } from '@/hooks/useHabits';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { useSettings } from '@/context/SettingsContext';
import { toast } from '@/lib/toast';
import type { SegmentTask } from '@/types/tasks';

const TASK_MIME = 'application/x-karmyatra-task';
const minutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };

export function TodayAgenda() {
  const { sessions, editSession, deleteSession } = useFocusSessions();
  const { sessions: savedBreakSessions } = useChillSessions();
  const { chill, activeSession, pendingFocusRecords } = useFocusTimer();
  const [chillOpener, setChillOpener] = React.useState<HTMLElement | null>(null);
  const [editingChill, setEditingChill] = React.useState<ChillSession | null>(null);
  const [editingFocus, setEditingFocus] = React.useState<FocusSession | null>(null);
  const [open, setOpen] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [draftTime, setDraftTime] = React.useState('');
  const panel = React.useRef<HTMLElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const timeInput = React.useRef<HTMLInputElement>(null);
  const focusTimeInput = React.useRef(false);
  const { todayId } = useActivityDay();
  const { todayTasks, editTask } = useTasks();
  const { segments } = useHabits(todayId);
  const { calendar } = useCalendarIntegration();
  const { settings, loading: settingsLoading, refreshing: settingsRefreshing } = useSettings();
  const systemReducedMotion = useReducedMotion();
  const reducedMotion = settings.reduceMotion || systemReducedMotion;
  const { permission, requestPermission } = useNotificationPermission(open);
  const now = useWallClock(30_000, open);
  const [, navigate] = useLocation();
  const chillSessions = React.useMemo(() => mergeBreakSessions(savedBreakSessions, activeSession, now), [savedBreakSessions, activeSession, now]);

  const selected = todayTasks.find(task => task.id === selectedId);
  const events = calendar.events.filter(event => event.dateId === todayId);
  const pending = todayTasks.filter(task => task.status === 'pending');
  const alertNotice = settingsLoading || settingsRefreshing ? null : taskAlertNotice(settings, permission, now);

  React.useEffect(() => {
    const show = (event: Event) => {
      const id = (event as CustomEvent<{ taskId?: string }>).detail?.taskId;
      if (id) { setSelectedId(id); focusTimeInput.current = true; }
      setOpen(true);
    };
    window.addEventListener('karmyatra:open-today-agenda', show);
    return () => window.removeEventListener('karmyatra:open-today-agenda', show);
  }, []);
  React.useEffect(() => { if (selected) setDraftTime(selected.scheduledTime ?? ''); }, [selected?.id, selected?.scheduledTime]);
  React.useEffect(() => {
    if (open && selected && focusTimeInput.current) {
      timeInput.current?.focus();
      focusTimeInput.current = false;
    }
  }, [open, selected?.id]);
  React.useLayoutEffect(() => {
    if (!open) return;
    const agenda = panel.current;
    if (agenda) agenda.inert = false;
    document.documentElement.dataset.todayAgendaOpen = 'true';
    return () => {
      if (agenda) agenda.inert = true;
      delete document.documentElement.dataset.todayAgendaOpen;
      window.dispatchEvent(new Event(TODAY_AGENDA_CLOSED));
    };
  }, [open]);
  React.useEffect(() => {
    if (!open) return;
    let outsideClickTimer: ReturnType<typeof setTimeout> | undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || editingChill || editingFocus || document.querySelector('[data-alert-policy-editor]')) return;
      setOpen(false);
      setSelectedId(null);
      if (panel.current?.contains(document.activeElement)) trigger.current?.focus();
    };
    const closeOutside = (event: MouseEvent) => {
      if (editingChill || editingFocus || document.querySelector('[data-alert-policy-editor]')) return;
      const path = event.composedPath();
      if (path.some(node => node instanceof Element && node.hasAttribute('data-alert-policy-editor'))) return;
      if ((panel.current && path.includes(panel.current)) || (trigger.current && path.includes(trigger.current))) return;
      // Row drag suppresses its trailing click during dispatch.
      clearTimeout(outsideClickTimer);
      outsideClickTimer = setTimeout(() => {
        if (event.defaultPrevented) return;
        setOpen(false);
        setSelectedId(null);
      }, 0);
    };
    window.addEventListener('keydown', closeOnEscape);
    // A click fires after a completed press. Starting an outside task drag must keep the timeline open.
    window.addEventListener('click', closeOutside, true);
    return () => {
      clearTimeout(outsideClickTimer);
      window.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('click', closeOutside, true);
    };
  }, [open, editingChill, editingFocus]);

  const saveTime = (task: SegmentTask, time: string) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) { toast.error('Choose a valid start time.'); return; }
    if (settings.taskRemindersEnabled && settings.notificationsEnabled && taskReminderEnabled(task)) void requestPermission().catch(() => false);
    const at = minutes(time);
    const block = segments.find(item => {
      const start = minutes(item.startTime), end = minutes(item.endTime);
      return Number.isFinite(start) && Number.isFinite(end) && (item.endsNextDay || end <= start ? at >= start || at < end : at >= start && at < end);
    });
    void editTask(task.id, { dateId: todayId, isInbox: false, scheduledTime: time, segmentId: block?.id ?? '', segmentName: block?.name ?? '', reminderEnabled: task.reminderEnabled ?? true, reminderMinutesBefore: task.reminderMinutesBefore ?? settings.taskReminderMinutesBefore })
      .catch(() => toast.error('Could not schedule this task. Please try again.'));
  };
  const choose = (task: SegmentTask) => { setSelectedId(task.id); setDraftTime(task.scheduledTime ?? ''); };
  const dragTask = (event: React.DragEvent, task: SegmentTask) => { event.dataTransfer.setData(TASK_MIME, task.id); event.dataTransfer.setData('text/plain', task.id); event.dataTransfer.effectAllowed = 'move'; };
  return <>
    <button ref={trigger} type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-controls="today-agenda" aria-label="Open today's schedule" title="Today's schedule" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/40 text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><CalendarClock className="h-4 w-4" /></button>
    <AnimatePresence initial={false}>{open && <motion.aside ref={panel} initial={{ opacity: 0, x: reducedMotion ? 0 : 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: reducedMotion ? 0 : 16, pointerEvents: 'none' }} transition={{ duration: reducedMotion ? 0 : .22, ease: [0.22, 1, 0.36, 1] }} id="today-agenda" aria-label="Today's schedule" className="app-popup-surface fixed right-2 top-16 z-[90] flex h-[min(780px,calc(100dvh-5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-popover shadow-lg sm:right-4">
      <div className="flex items-start justify-between gap-3 border-b border-border/60 p-4"><div><h2 className="text-sm font-bold">Today's schedule</h2><p className="mt-1 text-xs text-muted-foreground">{format(new Date(`${todayId}T12:00:00`), 'EEEE, MMMM d')}</p></div><div className="flex items-center gap-1"><button type="button" onClick={() => { setOpen(false); navigate('/schedule'); }} title="Open full schedule" aria-label="Open full schedule" className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><ExternalLink className="h-4 w-4" /></button><button type="button" onClick={() => setOpen(false)} aria-label="Close schedule" className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-4 w-4" /></button></div></div>
      {alertNotice && <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-[11px] text-amber-800 dark:text-amber-300">{alertNotice.message} {alertNotice.action === 'permission' ? <button type="button" onClick={() => { void requestPermission().catch(() => toast.error('Could not request notification permission.')); }} className="font-semibold underline">Allow alerts</button> : alertNotice.action === 'settings' ? <button type="button" onClick={() => { setOpen(false); navigate('/settings?category=notificationsSound'); }} className="font-semibold underline">Open alert settings</button> : null}</div>}
      {selected && <div className="space-y-2 border-b border-border/60 bg-muted/30 p-3"><div className="flex items-center justify-between gap-2"><p className="truncate text-xs font-semibold">{selected.title}</p><button type="button" onClick={() => setSelectedId(null)} aria-label="Close task scheduling controls" className="rounded p-1 hover:bg-muted"><X className="h-3.5 w-3.5" /></button></div><div className="flex flex-wrap items-center gap-2"><label className="text-[11px] text-muted-foreground">Start <input ref={timeInput} type="time" aria-label={`Start time for ${selected.title}`} value={draftTime} onChange={event => setDraftTime(event.target.value)} className="ml-1 rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground" /></label><button type="button" disabled={!draftTime} onClick={() => saveTime(selected, draftTime)} className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40">Set time</button><label className="flex items-center gap-1 text-[11px] text-muted-foreground"><Bell className="h-3 w-3" /><select aria-label={`Reminder for ${selected.title}`} value={taskReminderEnabled(selected) ? String(selected.reminderMinutesBefore ?? settings.taskReminderMinutesBefore) : 'off'} onChange={event => { const value = event.target.value; if (value !== 'off' && settings.taskRemindersEnabled && settings.notificationsEnabled) void requestPermission().catch(() => false); void editTask(selected.id, { reminderEnabled: value !== 'off', ...(value !== 'off' ? { reminderMinutesBefore: Number(value) as 5 | 15 | 30 } : {}) }).catch(() => toast.error('Could not update the reminder.')); }} className="rounded-lg border border-border bg-background px-1 py-1 text-xs text-foreground"><option value="off">Off</option><option value="5">5 min before</option><option value="15">15 min before</option><option value="30">30 min before</option></select></label></div><AlertControl category="task" label="This task alert" override={selected.alertPolicy} onOverrideChange={alertPolicy => { void editTask(selected.id, { alertPolicy }).catch(() => toast.error('Could not update the reminder.')); }} />{selected.scheduledTime && <button type="button" onClick={() => { void editTask(selected.id, { scheduledTime: null, segmentId: '', segmentName: '', reminderEnabled: false }).catch(() => toast.error('Could not remove the scheduled time.')); }} className="text-[11px] text-muted-foreground underline hover:text-foreground">Remove scheduled time</button>}<p className="text-[10px] text-muted-foreground">Alerts require Karmyatra to remain open; delivery depends on notification settings.</p></div>}

      {events.some(event => event.isAllDay) && <div className="border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">All day: {events.filter(event => event.isAllDay).map(event => event.title).join(' · ')}</div>}
      <p className="border-b border-border/40 px-3 py-2 text-[10px] text-muted-foreground">Drag tasks here · snaps to 15 minutes · click a block to edit</p>
      <AgendaTimeline sessions={recordedFocusForCalendar(sessions, pendingFocusRecords, activeSession, now)}
        chillSessions={chillSessions} activeChill={chill} onChillChoose={(session, anchor) => { setChillOpener(anchor); if (isCurrentCycleBreak(session, activeSession)) { setOpen(false); navigate('/focus'); } else setEditingChill(session); }}
        onChillOpen={() => { setOpen(false); navigate('/focus?tab=break'); }}
        dateId={todayId} onFocusChoose={session => { if (sessions.some(item => item.id === session.id)) setEditingFocus(session); else { setOpen(false); navigate('/focus'); } }} tasks={todayTasks.filter(task => task.status !== 'dropped')} events={events} segments={segments} onChoose={choose} onDragTask={dragTask} onSchedule={(id, time) => { const task = pending.find(item => item.id === id); if (task) { setSelectedId(id); setDraftTime(time); saveTime(task, time); } }} />
    </motion.aside>}</AnimatePresence>
    <ChillSessionDialog anchorElement={chillOpener} session={editingChill} onClose={() => setEditingChill(null)} />
    {editingFocus && <EditSessionModal session={editingFocus} onClose={() => setEditingFocus(null)} onSave={editSession} onDelete={async id => { await deleteSession(id); setEditingFocus(null); }} />}
  </>;
}
