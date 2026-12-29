import { ChillAlertControl } from './ChillAlertControl';
import { AmbientSoundPill } from '@/components/focus/AmbientSoundPill';
import { isCurrentCycleBreak } from '@/utils/cycleBreaks';
import { CssCollapse, CssPresence } from '@/components/ui/css-motion';
import { useLocation } from 'wouter';
import { useWallClock } from '@/hooks/useWallClock';
import { useEffect, useMemo, useState } from 'react';
import { Coffee, Play, Square, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { canHandleFocusShortcut, openKeyboardOverlay, shortcutBinding, shortcutMatches, shortcutPermitted } from '@/hooks/useKeyboardShortcuts';
import { openImmersion } from '@/components/focus/FocusStage';
import { useChillSessions } from '@/hooks/useChillSessions';
import { requestFocusedDelete } from '@/components/FocusedDelete';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { formatDurationSeconds } from '@/utils/focusTime';
import { chillAlertTime, chillSecondsWithin, formatChillClock, validChillDuration } from '@/utils/chillTime';
import { computeTodayBreakSummary, msUntilNextTodayDurationMinute } from '@/utils/todayDurationTotals';
import type { ActiveChill, ChillSession } from '@/types/chill';
import type { ActiveFocusSession } from '@/types/focus';
import { ChillClock } from './ChillClock';
import { ChillNotesPill } from './ChillNotesPill';
import { ChillSessionDialog } from './ChillSessionDialog';

function ChillAlertStatus({ session, onRepeat }: { session: ActiveChill; onRepeat: () => void }) {
  const due = chillAlertTime(session);
  const now = useWallClock(1000, due !== null, due ?? 0);
  if (due === null) return <p className="text-xs text-muted-foreground">Alerts off</p>;
  const passed = now >= due;
  return <div className="flex items-center gap-2 text-xs text-muted-foreground">
    <p role="status">{passed
      ? (session.mode === 'countdown' ? 'Countdown finished. Break is still running.' : 'Break reminder time reached')
      : `Alert set for ${new Date(due).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`}</p>
    {passed && session.mode === 'count-up' && <button type="button" className="font-medium underline" onClick={onRepeat}>Set again</button>}
  </div>;
}

function TodayBreakTotal({ sessions, chill, activeSession, todayId, boundaryHour, isDayOpen, actualStartTime, actualEndTime }: {
  sessions: ChillSession[];
  chill: ActiveChill | null;
  activeSession: ActiveFocusSession | null;
  todayId: string;
  boundaryHour: number;
  isDayOpen?: boolean;
  actualStartTime?: string;
  actualEndTime?: string;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    let timeout: number | undefined;
    const update = () => {
      window.clearTimeout(timeout);
      if (document.hidden) return;
      const summary = computeTodayBreakSummary({
        chillSessions: sessions,
        activeSession,
        chill,
        todayId,
        dayBoundaryHour: boundaryHour,
        now: Date.now(),
        isDayOpen,
        actualStartTime,
        actualEndTime,
      });
      setSeconds(summary.totalMinutes * 60);
      const next = msUntilNextTodayDurationMinute({ status: 'idle', totalSeconds: 0 }, summary);
      if (next !== null) timeout = window.setTimeout(update, next);
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => { window.clearTimeout(timeout); document.removeEventListener('visibilitychange', update); };
  }, [sessions, activeSession, chill, todayId, boundaryHour, isDayOpen, actualStartTime, actualEndTime]);
  return <span className="text-sm text-muted-foreground">{formatDurationSeconds(seconds)} today</span>;
}

export function ChillTimerView() {
  const timer = useFocusTimer();
  const [, navigate] = useLocation();
  const { settings } = useSettings();
  const { sessions: focusSessions } = useFocusSessions();
  const { sessions, loading, error, pendingCount, syncFailed, retry, remove: removeChillSession } = useChillSessions();
  const { todayId: clockTodayId, boundaryHour } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const activeDayRecord = dayCycle?.openDay ?? dayCycle?.todayRecord;
  const isDayOpen = Boolean(activeDayRecord?.status === 'open' && !activeDayRecord?.endedAt);
  const actualStartTime = activeDayRecord?.startedAt;
  const actualEndTime = activeDayRecord?.status === 'closed' ? activeDayRecord.endedAt : undefined;
  const { chill, activeSession, chillPreferences, updateChillPreferences, updateChillAlerts } = timer;
  const { mode } = chillPreferences;
  const cycleBreak = Boolean(activeSession && activeSession.phase !== 'focus');
  const { reminderSeconds: savedReminder } = chill ?? chillPreferences;
  const [minutesDraft, setMinutesDraft] = useState<string | null>(null);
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
  const durationSeconds = chillPreferences.durationSeconds ?? 600;
  const minutes = minutesDraft ?? String(durationSeconds / 60);
  const valid = mode !== 'countdown' || validChillDuration(Number(minutes) * 60);
  const start = () => { timer.startChill(chillPreferences); };

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        !settings.enableShortcuts ||
        !canHandleFocusShortcut(event, false) ||
        openKeyboardOverlay()
      ) {
        return;
      }
      const matches = (id: string) => {
        const binding = shortcutBinding(settings.keyboardBindings, id);
        return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event, binding);
      };
      if (matches('focus:toggle')) {
        event.preventDefault();
        if (event.target instanceof HTMLElement && event.target.closest('[data-focus-view-tabs]')) {
          event.target.blur();
          document.getElementById('workspace-main')?.focus({ preventScroll: true });
        }
        if (chill) {
          void timer.stopChill(Date.now(), chill.id);
        } else if (valid && !timer.breakStartBlockedReason) {
          timer.startChill(chillPreferences);
        }
      } else if (chill && matches('focus:end')) {
        event.preventDefault();
        void timer.stopChill(Date.now(), chill.id);
      } else if (matches('focus:zen')) {
        event.preventDefault();
        openImmersion('standalone-break');
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [chill, chillPreferences, settings.enableCharacterShortcuts, settings.enableShortcuts, settings.keyboardBindings, timer, valid]);

  return <div data-keyboard-primary tabIndex={-1} className="flex min-h-0 flex-col gap-3 sm:gap-4 overflow-y-auto [@media(max-height:559px)]:overflow-visible outline-none">
    <section aria-label="Break timer" className="app-panel-fill shrink-0 flex flex-col items-center gap-3 sm:gap-5 rounded-2xl sm:rounded-3xl border border-teal-600/25 px-3 py-4 sm:px-8 sm:py-8 [@media(max-height:559px)]:gap-2.5 [@media(max-height:559px)]:py-3.5">
      <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-teal-700 dark:text-teal-300"><Coffee aria-hidden="true" size={16} /> Break Time</div>
      <CssCollapse open={!chill}><div role="group" data-keyboard-tabs aria-label="Timer mode" className="inline-flex gap-1 rounded-xl bg-muted p-1">
        {(['count-up', 'countdown'] as const).map(item => <Button key={item} size="sm" variant={mode === item ? 'secondary' : 'ghost'} aria-pressed={mode === item} onClick={() => updateChillPreferences({ mode: item })}>{item === 'count-up' ? 'Count up' : 'Countdown'}</Button>)}
      </div></CssCollapse>
      <div className="font-mono text-4xl sm:text-7xl [@media(max-height:559px)]:text-4xl font-semibold tracking-tight text-foreground tabular-nums">
        {chill ? <ChillClock session={chill} /> : mode === 'countdown' && validChillDuration(durationSeconds) ? <span>{formatChillClock(durationSeconds)}</span> : '00:00'}
      </div>
      <CssCollapse open={!chill && mode === 'countdown'}><div className="flex flex-wrap items-center justify-center gap-2">
        {[5, 10, 15].map(value => <Button key={value} size="sm" variant={Number(minutes) === value ? 'secondary' : 'outline'} aria-pressed={Number(minutes) === value} onClick={() => { updateChillPreferences({ durationSeconds: value * 60 }); setMinutesDraft(null); }}>{value} min</Button>)}
        <label className="flex items-center gap-2 text-xs text-muted-foreground">Custom min<Input className="w-20" type="number" min="1" max="1440" value={minutes} onBlur={() => setMinutesDraft(null)} onChange={event => {
          const value = event.target.value;
          setMinutesDraft(value);
          const seconds = Number(value) * 60;
          if (validChillDuration(seconds)) updateChillPreferences({ durationSeconds: seconds });
        }} /></label>
      </div></CssCollapse>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {chill ? <Button data-timer-primary data-keyboard-fallback onClick={() => timer.stopChill(Date.now(), chill.id)}><Square size={16} /> End Break</Button> :
          <Button data-timer-primary data-keyboard-fallback disabled={!valid || Boolean(timer.breakStartBlockedReason)} onClick={start}><Play size={16} /> Start Break</Button>}
      </div>
      {timer.breakStartError && !chill && !timer.breakStartBlockedReason && <p role="alert" className="text-center text-xs text-destructive">{timer.breakStartError}</p>}
      {!chill && timer.breakStartBlockedReason && <p role="status" className="text-center text-xs text-muted-foreground">{timer.breakStartBlockedReason}</p>}
      {!chill && activeSession && timer.breakStartBlockedReason && <button type="button" onClick={() => navigate('/focus')} className="text-xs font-semibold underline">{cycleBreak ? 'View session break' : 'View Focus'}</button>}
      {!chill && !valid && <p role="alert" className="text-xs text-destructive">Use a valid duration or reminder from 1 second to 24 hours.</p>}
      <div className="focus-utility-row flex flex-wrap justify-center gap-2">
        <AmbientSoundPill kind="break" />
        <ChillAlertControl />
        <CssPresence open={Boolean(chill)}>{(state) => chill && <div key={chill.id} data-state={state} className="ui-presence-surface">
          <ChillNotesPill notes={chill.notes} onChange={timer.updateChillNotes} />
        </div>}</CssPresence>
      </div>
      <CssCollapse open={Boolean(chill)}>{chill && <ChillAlertStatus session={chill} onRepeat={() => updateChillAlerts({ reminderSeconds: savedReminder })} />}</CssCollapse>
    </section>
    <section className="app-panel-fill shrink-0 rounded-xl sm:rounded-2xl border border-border p-3 sm:p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Break history</h2>
        <TodayBreakTotal
          sessions={sessions}
          chill={chill}
          activeSession={activeSession}
          todayId={todayId}
          boundaryHour={boundaryHour}
          isDayOpen={isDayOpen}
          actualStartTime={actualStartTime}
          actualEndTime={actualEndTime}
        />
      </div>
      <p className="mb-3 text-xs text-muted-foreground">Includes breaks between focus phases and breaks you start here.</p>
      {loading && <p role="status" className="text-sm text-muted-foreground">Loading Break sessions…</p>}
      {error && <p role="status" className="text-sm text-destructive">{error}</p>}
      {!loading && sessions.length === 0 && <p className="text-sm text-muted-foreground">Your saved Break sessions will appear here.</p>}
      {conflicts.size > 0 && <p role="status" className="mb-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-200">Some recorded sessions overlap. Open a marked session to correct its times.</p>}
      {sessions.slice(0, limit).map(session => <button type="button" key={session.id} data-keyboard-item={`chill:${session.id}`} onKeyDown={event => {
        if (!isCurrentCycleBreak(session, activeSession)) {
          requestFocusedDelete(event, settings, {
            title: 'Delete break session?',
            description: 'This permanently deletes the recorded break session.',
            confirm: 'Delete break',
            run: () => removeChillSession(session.id),
          });
        }
      }} onClick={event => { setSessionOpener(event.currentTarget); if (isCurrentCycleBreak(session, activeSession)) navigate('/focus'); else setEditing(session); }} className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-ring">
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
