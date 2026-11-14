import { AlertControl } from '@/components/alerts/AlertControl';
import { isCurrentCycleBreak, mergeBreakSessions } from '@/utils/cycleBreaks';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { surfaceMotion } from '@/lib/uiMotion';
import { Link, useLocation } from 'wouter';
import { focusAudio } from '@/utils/focusSound';
import { useWallClock } from '@/hooks/useWallClock';
import { useNotificationPermission } from '@/hooks/useNotificationPermission';
import { toast } from '@/lib/toast';
import { useMemo, useState } from 'react';
import { Bell, Coffee, Headphones, NotebookPen, Play, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FocusSoundController } from '@/components/focus/FocusSoundController';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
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
  const cycleBreak = Boolean(activeSession && activeSession.phase !== 'focus');
  const now = useWallClock(1000, Boolean(chill) || (cycleBreak && activeSession?.status === 'running'));
  const totalRecords = useMemo(() => {
    const live = chill ? finishChillRecord(chill, now) : null;
    return mergeBreakSessions(live ? [...sessions.filter(record => record.id !== live.id), live] : sessions, activeSession, now);
  }, [sessions, chill, activeSession, now]);
  const { chime, notification, reminderSeconds: savedReminder } = chill ?? chillPreferences;
  const [minutesDraft, setMinutesDraft] = useState<string | null>(null);
  const [reminderDraft, setReminderDraft] = useState<string | null>(null);
  const [panel, setPanel] = useState<'alerts' | 'sound' | 'notes' | null>(null);
  const { permission, requestPermission } = useNotificationPermission(panel === 'alerts');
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
  const reminder = reminderDraft ?? (savedReminder ? String(savedReminder / 60) : '');
  const reminderSeconds = reminder === '' ? undefined : Number(reminder) * 60;
  const validReminder = reminderSeconds === undefined || validChillDuration(reminderSeconds);
  const valid = (mode !== 'countdown' || validChillDuration(Number(minutes) * 60)) &&
    (mode !== 'count-up' || validReminder);
  const start = () => { timer.startChill(chillPreferences); };
  const resumeLabel = cycleBreak ? 'Resume cycle break' : 'Resume focus';
  const toggle = (next: typeof panel) => setPanel(current => current === next ? null : next);

  return <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
    <section aria-label="Break timer" className="app-panel-fill flex flex-col items-center gap-5 rounded-3xl border border-teal-600/25 px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300"><Coffee aria-hidden="true" size={17} /> Break Time</div>
      {!chill && <div role="group" aria-label="Timer mode" className="inline-flex gap-1 rounded-xl bg-muted p-1">
        {(['count-up', 'countdown'] as const).map(item => <Button key={item} size="sm" variant={mode === item ? 'secondary' : 'ghost'} aria-pressed={mode === item} onClick={() => updateChillPreferences({ mode: item })}>{item === 'count-up' ? 'Count up' : 'Countdown'}</Button>)}
      </div>}
      <div className="font-mono text-5xl font-semibold tracking-tight text-foreground tabular-nums sm:text-7xl">
        {chill ? <ChillClock session={chill} /> : mode === 'countdown' && validChillDuration(durationSeconds) ? <span>{formatChillClock(durationSeconds)}</span> : '00:00'}
      </div>
      {!chill && mode === 'countdown' && <div className="flex flex-wrap items-center justify-center gap-2">
        {[5, 10, 15].map(value => <Button key={value} size="sm" variant={Number(minutes) === value ? 'secondary' : 'outline'} aria-pressed={Number(minutes) === value} onClick={() => { updateChillPreferences({ durationSeconds: value * 60 }); setMinutesDraft(null); }}>{value} min</Button>)}
        <label className="flex items-center gap-2 text-xs text-muted-foreground">Custom min<Input className="w-20" type="number" min="1" max="1440" value={minutes} onBlur={() => setMinutesDraft(null)} onChange={event => {
          const value = event.target.value;
          setMinutesDraft(value);
          const seconds = Number(value) * 60;
          if (validChillDuration(seconds)) updateChillPreferences({ durationSeconds: seconds });
        }} /></label>
      </div>}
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
        <Button size="sm" variant="ghost" aria-expanded={panel === 'alerts'} onClick={() => toggle('alerts')}><Bell size={15} /> Alerts</Button>
        <Button size="sm" variant="ghost" aria-expanded={panel === 'sound'} onClick={() => toggle('sound')}><Headphones size={15} /> Ambient sound</Button>
        {chill && <Button size="sm" variant="ghost" aria-expanded={panel === 'notes'} onClick={() => toggle('notes')}><NotebookPen size={15} /> Notes</Button>}
      </div>
      {chill && <ChillAlertStatus session={chill} onRepeat={() => updateChillAlerts({ reminderSeconds: savedReminder })} />}
      <AnimatePresence initial={false} mode="wait">{panel && <motion.div key={panel} {...surfaceMotion(Boolean(settings.reduceMotion || systemReducedMotion))} className="flex w-full justify-center">
      {panel === 'alerts' && <fieldset className="grid w-full max-w-sm gap-3 rounded-xl border border-border p-4 text-sm">
        {(chill?.mode ?? mode) === 'count-up' && <label className="flex items-center justify-between gap-2">{chill ? 'Remind me in (minutes)' : 'Remind me after (minutes)'}<Input className="w-24" type="number" min="1" max="1440" placeholder="Off" value={reminder} onBlur={() => setReminderDraft(null)} onChange={event => {
          const value = event.target.value;
          setReminderDraft(value);
          const seconds = value === '' ? undefined : Number(value) * 60;
          if (seconds === undefined || validChillDuration(seconds)) updateChillAlerts({ reminderSeconds: seconds });
        }} /></label>}
        <AlertControl category={(chill?.mode ?? mode) === 'countdown' ? 'breakCountdown' : 'breakReminder'} label="This break alert" override={(chill ?? chillPreferences).alertPolicy} onOverrideChange={alertPolicy => updateChillAlerts({ alertPolicy })} />
        <label className="flex items-center gap-2"><input type="checkbox" checked={chime} onChange={event => updateChillAlerts({ chime: event.target.checked })} /> Play a chime</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={notification} onChange={event => updateChillAlerts({ notification: event.target.checked })} /> Background system notification</label>
        {chime && (!settings.soundEnabled || settings.alertVolume === 0 || settings.alertSoundPaused) && <p className="text-xs text-muted-foreground">App sound is muted. <Link href="/settings?category=notificationsSound" className="underline">Sound settings</Link></p>}
        {notification && !settings.notificationsEnabled && <p className="text-xs text-muted-foreground">“Enable system notifications” is off in <Link href="/settings?category=notificationsSound" className="underline">Audio &amp; Alerts</Link>.</p>}
        {notification && settings.notificationsEnabled && permission === 'default' &&
          <Button type="button" size="sm" variant="outline" onClick={() => void requestPermission().catch(() => toast.warning('Check notification permissions in your browser or system.'))}>Allow notifications</Button>}
        {notification && settings.notificationsEnabled && (permission === 'denied' || permission === 'unsupported') && <p className="text-xs text-muted-foreground">Background notifications are blocked or unavailable. Reminders still appear in KarmYatra.</p>}
        {(chill?.mode ?? mode) === 'count-up' && reminder !== '' && !chime && !notification &&
          <p className="text-xs text-muted-foreground">Choose a chime or system notification to set this reminder.</p>}
        <div className="flex flex-wrap gap-2">
          {chime && settings.soundEnabled && !settings.alertSoundPaused && settings.alertVolume > 0 && <Button type="button" size="sm" variant="outline" onClick={() => {
            focusAudio.previewChime(settings.chimePreset || 'school_bell', settings.alertVolume);
          }}>Test chime</Button>}
        </div>
      </fieldset>}
      {panel === 'sound' && <div className="w-full max-w-sm"><FocusSoundController currentSound={timer.chillSound} isPlaying={timer.chillSoundPlaying}
        onSelectSound={timer.selectChillSound} onTogglePlay={timer.toggleChillSound} preference="chill" canPlay={Boolean(chill)} /></div>}
      {panel === 'notes' && chill && <label className="grid w-full max-w-lg gap-2 text-sm">Break notes
        <textarea rows={4} maxLength={5000} value={chill.notes} onChange={event => timer.updateChillNotes(event.target.value)}
          className="rounded-xl border border-input bg-background p-3" placeholder="Anything you want to remember?" />
      </label>}
      </motion.div>}</AnimatePresence>
    </section>
    <section className="app-panel-fill rounded-2xl border border-border p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Break history</h2><span className="text-sm text-muted-foreground">{formatDurationSeconds(totalChillSeconds(totalRecords, ...getReviewDayBounds(todayId, boundaryHour)))} today</span></div>
      <p className="mb-3 text-xs text-muted-foreground">Includes breaks between focus phases and breaks you start here.</p>
      {loading && <p role="status" className="text-sm text-muted-foreground">Loading Break sessions…</p>}
      {error && <p role="status" className="text-sm text-destructive">{error}</p>}
      {!loading && sessions.length === 0 && <p className="text-sm text-muted-foreground">Your saved Break sessions will appear here.</p>}
      {conflicts.size > 0 && <p role="status" className="mb-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-200">Some recorded sessions overlap. Open a marked session to correct its times.</p>}
      {sessions.slice(0, limit).map(session => <button type="button" key={session.id} onClick={() => { if (isCurrentCycleBreak(session, activeSession)) navigate('/focus'); else setEditing(session); }} className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-ring">
        <span className="min-w-0"><span className="mb-0.5 block text-[10px] font-medium text-muted-foreground">{session.id.startsWith('cycle_break_') ? 'Session break' : session.source === 'untracked' ? 'Logged break' : 'Standalone break'}</span><span className="block">{new Date(session.startedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>{session.notes && <span className="block truncate text-xs text-muted-foreground">{session.notes}</span>}{conflicts.has(session.id) && <span className="block text-xs text-amber-800 dark:text-amber-200">Overlapping time</span>}</span><span className="shrink-0 tabular-nums">{session.durationSeconds < 60 ? `${session.durationSeconds}s` : formatDurationSeconds(session.durationSeconds)}</span>
      </button>)}
      <div className="mt-2 flex gap-2">
        {limit < sessions.length && <Button variant="outline" size="sm" onClick={() => setLimit(value => value + 10)}>Load more</Button>}
        {pendingCount > 0 && (syncFailed ? <Button variant="ghost" size="sm" onClick={retry}>Retry sync</Button> : <p role="status" className="text-xs text-muted-foreground">Break sessions waiting to sync</p>)}
      </div>
    </section>
    {editing && <ChillSessionDialog key={editing.id} session={editing} onClose={() => setEditing(null)} />}
  </div>;
}
