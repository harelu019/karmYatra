import * as React from 'react';
import { NotebookPen } from 'lucide-react';
import { useLocation } from 'wouter';
import { useSettings } from '@/context/SettingsContext';
import { getSessionFocusDayId, formatDurationSeconds } from '@/utils/focusTime';
import type { FocusSession } from '@/types/focus';

/** Keep the complete reflection text readable without copying it into the journal. */
export function TodayFocusNotes({ sessions, dateId }: { sessions: FocusSession[]; dateId: string }) {
  const { settings } = useSettings();
  const [, navigate] = useLocation();
  const entries = React.useMemo(() => sessions
    .filter(session => session.phase === 'focus' && getSessionFocusDayId(session, settings.dayBoundaryHour) === dateId && (session.notes?.trim() || session.ratingNote?.trim()))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)), [sessions, dateId, settings.dayBoundaryHour]);
  return <section className="app-panel p-5" aria-label="Today's focus notes">
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-xs font-bold text-foreground"><NotebookPen className="h-4 w-4 text-primary" />Today’s focus notes</h2>
      <span className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold tabular-nums text-primary">{entries.length} {entries.length === 1 ? 'session' : 'sessions'}</span>
    </div>
    {entries.length ? <ol className="max-h-96 space-y-4 overflow-y-auto overscroll-contain pr-1">
      {entries.map(session => <li key={session.id} className="border-t border-border/50 pt-3 first:border-t-0 first:pt-0">
        <p className="break-words text-xs font-semibold text-foreground">{session.taskTitle || 'Focus session'}</p>
        <p className="mt-1 text-[10px] font-medium text-muted-foreground"><time dateTime={session.startedAt}>{new Date(session.startedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: settings.timeFormat === '12h' })}</time> · {formatDurationSeconds(session.durationSeconds)} focused</p>
        {session.notes?.trim() && <div className="mt-2"><p className="text-[10px] font-semibold text-muted-foreground">Session notes</p><p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-xs font-medium leading-relaxed text-foreground">{session.notes}</p></div>}
        {session.ratingNote?.trim() && <div className="mt-2"><p className="text-[10px] font-semibold text-primary">Session reflection</p><p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-xs font-medium leading-relaxed text-foreground">{session.ratingNote}</p></div>}
      </li>)}
    </ol> : <p className="text-xs font-medium leading-relaxed text-muted-foreground">Notes and reflections from today’s saved focus sessions will appear here.</p>}
    <button type="button" onClick={() => navigate('/focus?tab=notes')} className="mt-4 text-xs font-semibold text-primary hover:underline">View all focus notes</button>
  </section>;
}
