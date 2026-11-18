import { ChillAlertControl } from './ChillAlertControl';
import { AmbientSoundPill } from '@/components/focus/AmbientSoundPill';
import { isCurrentCycleBreak, mergeBreakSessions } from '@/utils/cycleBreaks';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { collapseMotion, surfaceMotion } from '@/lib/uiMotion';
import { useLocation } from 'wouter';
import { useWallClock } from '@/hooks/useWallClock';
import { useEffect, useMemo, useState } from 'react';
import { Coffee, NotebookPen, Play, Square, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { canHandleFocusShortcut, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { openImmersion } from '@/components/focus/FocusStage';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useActivityDay } from '@/hooks/useActivityDay';
import { getReviewDayBounds } from '@/utils/dayReviewSummary';
import { formatDurationSeconds } from '@/utils/focusTime';
import { chillAlertTime, chillSecondsWithin, finishChillRecord, formatChillClock, totalChillSeconds, validChillDuration } from '@/utils/chillTime';
import type { ActiveChill, ChillSession } from '@/types/chill';
import { ChillClock } from './ChillClock';
import { ChillSessionDialog } from './ChillSessionDialog';

function ChillAlertStatus({ session, onRepeat }: { session: ActiveChill; onRepeat: () => void }) {
  const due = chillAlertTime(session);
  const now = useWallClock(1000, due !== null);
  if (due === null) return <p className="text-xs text-muted-foreground">Alerts off</p>;
  const passed = now >= due;
  return <div className="flex items-center gap-2 text-xs text-muted-foreground">
    <p role="status">{passed ? 'Break reminder time reached' : `Alert set for ${new Date(due).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`}</p>
    {passed && session.mode === 'count-up' && <button type="button" className="font-medium underline" onClick={onRepeat}>Set again</button>}
  </div>;
}

export function ChillTimerView() {
  const timer = useFocusTimer();
  const [, navigate] = useLocation();
  const systemReducedMotion = useReducedMotion();
  const { settings } = useSettings();
  const { sessions: focusSessions } = useFocusSessions();
  const { sessions, loading, error, pendingCount, syncFailed, retry } = useChillSessions();
  const { todayId, boundaryHour } = useActivityDay();
  const { chill, activeSession, chillPreferences, updateChillPreferences, updateChillAlerts } = timer;
  const { mode } = chillPreferences;
  const reducedMotion = Boolean(settings.reduceMotion || systemReducedMotion);
  const cycleBreak = Boolean(activeSession && activeSession.phase !== 'focus');
  const now = useWallClock(1000, Boolean(chill) || (cycleBreak && activeSession?.status === 'running'));
  const totalRecords = useMemo(() => {
    const live = chill ? finishChillRecord(chill, now) : null;
    return mergeBreakSessions(live ? [...sessions.filter(record => record.id !== live.id), live] : sessions, activeSession, now);
  }, [sessions, chill, activeSession, now]);
  const { reminderSeconds: savedReminder } = chill ?? chillPreferences;
  const [minutesDraft, setMinutesDraft] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [sessionOpener, setSessionOpener] = useState<HTMLElement | null>(null);
  const [editing, setEditing] = useState<ChillSession | null>(null);
  const [limit, setLimit] = useState(10);
  const conflicts = useMemo(() => {
    if (!sessions.length) return new Set<string>();
    const activeFocusRanges = focusSessions.flatMap(session => session.activeIntervals ?? []);
    const overlapping = new Set<string>();
    let prior: ChillSession | undefined;
    for (const session of [...sessions].reverse()) {
      const start = Date.parse(session.startedAt);
      const end = Date.parse(session.endedAt);
      if (prior && start < Date.parse(prior.endedAt)) {
        overlapping.add(prior.id);
        overlapping.add(session.id);
      }
      if (!prior || end > Date.parse(prior.endedAt)) prior = session;
      if (activeFocusRanges.some(range => chillSecondsWithin(session, range.start, range.end) >= 1)) overlapping.add(session.id);
    }
    return overlapping;
  }, [sessions, focusSessions]);
  const sessionPaused = activeSession?.status === 'paused' && (activeSession.elapsedSeconds > 0 || Boolean(activeSession.taskId));
  const durationSeconds = chillPreferences.durationSeconds ?? 600;
  const minutes = minutesDraft ?? String(durationSeconds / 60);
  const valid = mode !== 'countdown' || validChillDuration(Number(minutes) * 60);
  const start = () => { timer.startChill(chillPreferences); };
  const resumeLabel = cycleBreak ? 'Resume cycle break' : 'Resume focus';

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        !settings.enableShortcuts ||
        !canHandleFocusShortcut(event, false) ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')
      ) {
        return;
      }
      const bindings = settings.keyboardBindings || {};
      if (shortcutMatches(event, bindings['focus:zen'] || 'Z')) {
        event.preventDefault();
        openImmersion('standalone-break');
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [settings.enableShortcuts, settings.keyboardBindings]);

  return <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
    <section aria-label="Break timer" className="app-panel-fill flex flex-col items-center gap-5 rounded-3xl border border-teal-600/25 px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300"><Coffee aria-hidden="true" size={17} /> Break Time</div>
      <AnimatePresence initial={false}>{!chill && <motion.div key="mode" {...collapseMotion(reducedMotion)}><div role="group" aria-label="Timer mode" className="inline-flex gap-1 rounded-xl bg-muted p-1">
        {(['count-up', 'countdown'] as const).map(item => <Button key={item} size="sm" variant={mode === item ? 'secondary' : 'ghost'} aria-pressed={mode === item} onClick={() => updateChillPreferences({ mode: item })}>{item === 'count-up' ? 'Count up' : 'Countdown'}</Button>)}
      </div></motion.div>}</AnimatePresence>
      <div className="font-mono text-5xl font-semibold tracking-tight text-foreground tabular-nums sm:text-7xl">
        {chill ? <ChillClock session={chill} /> : mode === 'countdown' && validChillDuration(durationSeconds) ? <span>{formatChillClock(durationSeconds)}</span> : '00:00'}
      </div>
      <AnimatePresence initial={false}>{!chill && mode === 'countdown' && <motion.div key="duration" {...collapseMotion(reducedMotion)}><div className="flex flex-wrap items-center justify-center gap-2">
        {[5, 10, 15].map(value => <Button key={value} size="sm" variant={Number(minutes) === value ? 'secondary' : 'outline'} aria-pressed={Number(minutes) === value} onClick={() => { updateChillPreferences({ durationSeconds: value * 60 }); setMinutesDraft(null); }}>{value} min</Button>)}
        <label className="flex items-center gap-2 text-xs text-muted-foreground">Custom min<Input className="w-20" type="number" min="1" max="1440" value={minutes} onBlur={() => setMinutesDraft(null)} onChange={event => {
          const value = event.target.value;
          setMinutesDraft(value);
          const seconds = Number(value) * 60;
          if (validChillDuration(seconds)) updateChillPreferences({ durationSeconds: seconds });
        }} /></label>
      </div></motion.div>}</AnimatePresence>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {chill ? <Button onClick={() => timer.stopChill()}><Square size={16} /> Stop &amp; save</Button> : <Button disabled={!valid || Boolean(timer.remoteChill || timer.remoteConflict)} onClick={start}><Play size={16} /> Start Break</Button>}
        {sessionPaused && <Button variant="outline" onClick={() => {
          if (!chill || timer.stopChill()) timer.resumeTimer();
        }}>{chill ? `End break · ${resumeLabel.toLowerCase()}` : resumeLabel}</Button>}
      </div>
      {timer.breakStartError && <p role="alert" className="text-center text-xs text-destructive">{timer.breakStartError}</p>}
      {timer.remoteChill && <p role="status" className="text-xs text-muted-foreground">Break is running on another device.</p>}
      {chill && sessionPaused && <p className="text-xs text-muted-foreground">Your {cycleBreak ? 'cycle break' : 'focus session'} is paused.</p>}
      {cycleBreak && !chill && <p role="status" className="text-center text-xs text-muted-foreground">Your session break is {activeSession?.status === 'running' ? 'running' : 'paused'}. <button type="button" onClick={() => navigate('/focus')} className="font-semibold underline">View session break</button></p>}
      {!chill && !valid && <p role="alert" className="text-xs text-destructive">Use a valid duration or reminder from 1 second to 24 hours.</p>}
      {!chill && timer.remoteConflict && <p role="status" className="text-xs text-muted-foreground">A focus session is running on another device. Stop it there before starting a break.</p>}
      {!chill && timer.completedChill && <p role="status" className="text-sm text-teal-700 dark:text-teal-300">Countdown complete. Break time saved.</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <AmbientSoundPill kind="break" />
        <ChillAlertControl />
<<<<<<< HEAD
        <AnimatePresence initial={false}>{chill && <motion.div key="notes-control" {...surfaceMotion(reducedMotion)}><button type="button" className="focus-utility-pill" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}><NotebookPen aria-hidden="true" className="size-3.5" /> Session notes &amp; remarks</button></motion.div>}</AnimatePresence>
      </div>
      <AnimatePresence initial={false}>{chill && <motion.div key="alert-status" {...collapseMotion(reducedMotion)}><ChillAlertStatus session={chill} onRepeat={() => updateChillAlerts({ reminderSeconds: savedReminder })} /></motion.div>}</AnimatePresence>
      <AnimatePresence initial={false}>{notesOpen && chill && <motion.div key="notes" {...surfaceMotion(reducedMotion)} className="flex w-full justify-center">
=======
        {chill && <button type="button" className="focus-utility-pill" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}><NotebookPen aria-hidden="true" className="size-3.5" /> Session notes &amp; remarks</button>}
      </div>
      {chill && <ChillAlertStatus session={chill} onRepeat={() => updateChillAlerts({ reminderSeconds: savedReminder })} />}
      <AnimatePresence initial={false}>{notesOpen && chill && <motion.div key="notes" {...surfaceMotion(Boolean(settings.reduceMotion || systemReducedMotion))} className="flex w-full justify-center">
>>>>>>> 6676605a8fe84e83d7405039d27e6cdb11a47e99
        <label className="grid w-full max-w-lg gap-2 text-sm font-medium">Session notes &amp; remarks<textarea rows={4} maxLength={5000} value={chill.notes} onChange={event => timer.updateChillNotes(event.target.value)}
          className="rounded-xl border border-input bg-background p-3 text-sm focus:ring-1 focus:ring-primary/60" placeholder="Insights, mindful reflections, or what to pick up next…" /></label>
      </motion.div>}</AnimatePresence>
    </section>
    <section className="app-panel-fill rounded-2xl border border-border p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Break history</h2><span className="text-sm text-muted-foreground">{formatDurationSeconds(totalChillSeconds(totalRecords, ...getReviewDayBounds(todayId, boundaryHour)))} today</span></div>
      <p className="mb-3 text-xs text-muted-foreground">Includes breaks between focus phases and breaks you start here.</p>
      {loading && <p role="status" className="text-sm text-muted-foreground">Loading Break sessions…</p>}
      {error && <p role="status" className="text-sm text-destructive">{error}</p>}
      {!loading && sessions.length === 0 && <p className="text-sm text-muted-foreground">Your saved Break sessions will appear here.</p>}
      {conflicts.size > 0 && <p role="status" className="mb-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-200">Some recorded sessions overlap. Open a marked session to correct its times.</p>}
      {sessions.slice(0, limit).map(session => <button type="button" key={session.id} onClick={event => { setSessionOpener(event.currentTarget); if (isCurrentCycleBreak(session, activeSession)) navigate('/focus'); else setEditing(session); }} className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-ring">
        <span className="min-w-0">
          <span className="mb-0.5 block text-[10px] font-medium text-muted-foreground">{session.id.startsWith('cycle_break_') ? 'Session break' : session.source === 'untracked' ? 'Logged break' : 'Standalone break'}</span>
          <span className="flex items-center gap-1.5">
            <span>{new Date(session.startedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
            {typeof session.rating === 'number' && (
              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                <Star className="h-3 w-3 fill-amber-400 text-amber-500 dark:fill-amber-400 dark:text-amber-400" aria-hidden="true" />
                <span>{session.rating}</span>
              </span>
            )}
          </span>
          {session.notes && <span className="block truncate text-xs text-muted-foreground">{session.notes}</span>}
          {conflicts.has(session.id) && <span className="block text-xs text-amber-800 dark:text-amber-200">Overlapping time</span>}
        </span>
        <span className="shrink-0 tabular-nums">{session.durationSeconds < 60 ? `${session.durationSeconds}s` : formatDurationSeconds(session.durationSeconds)}</span>
      </button>)}
      <div className="mt-2 flex gap-2">
        {limit < sessions.length && <Button variant="outline" size="sm" onClick={() => setLimit(value => value + 10)}>Load more</Button>}
        {pendingCount > 0 && (syncFailed ? <Button variant="ghost" size="sm" onClick={retry}>Retry sync</Button> : <p role="status" className="text-xs text-muted-foreground">Break sessions waiting to sync</p>)}
      </div>
    </section>
    <ChillSessionDialog anchorElement={sessionOpener} session={editing} onClose={() => setEditing(null)} />
  </div>;
}
