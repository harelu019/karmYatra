import { journalFields } from '@/utils/journalMethods';
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { ArrowUpRight, CalendarDays, CalendarPlus, Check, CircleHelp, Flag, Maximize2, Minimize2, Plus } from 'lucide-react';
import { format } from 'date-fns';
import { Link } from 'wouter';
import { useKaalchakra } from '@/context/KaalchakraContext';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { useTasks } from '@/hooks/useTasks';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useReflections } from '@/hooks/useReflections';
import { useKaalchakraMonth } from '@/hooks/useKaalchakraMonth';
import type { CalendarEvent, NewCalendarEvent } from '@/hooks/useCalendarEvents';
import { goalDeadlineId, hasKaalchakraCross, monthId } from '@/utils/kaalchakra';
import { parseLocalDateId } from '@/utils/localDate';
import { EventEditor } from '@/components/schedule/EventEditor';
import { ContinuousCalendar, type CalendarScroll } from './ContinuousCalendar';
import { GoalLinks } from './GoalLinks';
import { GoalOverview } from './GoalOverview';
import { KaalchakraDialog } from './KaalchakraDialog';
import { RitualDock } from './RitualDock';
import { GoalCountdownDialog } from './GoalCountdownDialog';

interface Props {
  compact?: boolean; reviewDate?: string; preparedDate?: string | null;
  onPrepare: (dateId: string) => void; onReset?: () => void; onReview?: () => void;
}
interface ViewProps extends Props {
  selectedDate: string; setSelectedDate: (id: string) => void;
  onManage: () => void; onAbout: () => void; onExpand?: () => void;
  onCountdown: (goalId?: string) => void;
  onEvent: (dateId: string, event?: CalendarEvent) => void;
  scroll: React.MutableRefObject<CalendarScroll>;
  navigation: { date: string; sequence: number };
}

function DayDetails({ dateId, onEvent }: { dateId: string; onEvent: ViewProps['onEvent'] }) {
  const { selectedGoals, selectedId, todayId } = useKaalchakra();
  const { calendar } = useCalendarIntegration();
  const { getTasksForDate } = useTasks();
  const { dayRecords, pendingReviews } = useDayCycle();
  const { reflections } = useReflections();
  const history = useKaalchakraMonth(monthId(dateId));
  const ids = new Set(selectedGoals.map(goal => goal.id));
  const events = calendar.events.filter(event => event.dateId === dateId && (selectedId === 'all' || event.goalIds?.some(id => ids.has(id))));
  const finished = getTasksForDate(dateId).filter(task => task.status === 'finished' && task.goalId && ids.has(task.goalId));
  const record = dayRecords.find(day => day.dateId === dateId) ?? history.records.find(day => day.dateId === dateId);
  const queued = pendingReviews.find(review => review.dateId === dateId);
  const reflection = reflections.find(entry => entry.date === dateId);
  return <div className="kc-day-details">
    <div className="flex items-center justify-between gap-2"><div><p className="kc-eyebrow">A day in your journey</p><h3 className="mt-1 font-serif text-xl">{format(parseLocalDateId(dateId)!, 'EEE, d MMM yyyy')}</h3></div><button type="button" className="kc-icon-button" onClick={() => onEvent(dateId)} aria-label="Add an event on the selected date"><Plus className="h-4 w-4" /></button></div>
    <p className="mt-3 text-xs text-muted-foreground">{record?.status === 'closed' ? hasKaalchakraCross(record) ? 'Day closed · your chosen cross is shared across every goal.' : 'Review saved · no cross chosen.' : queued ? `Review ${queued.state === 'pending' ? 'waiting to save' : queued.state === 'conflict' ? 'needs your attention' : 'needs a retry'}. See the saved reviews panel.` : dateId < todayId ? 'An elapsed day is not automatically marked closed.' : 'A little space for what matters.'}</p>
    <div className="mt-4 space-y-2">{events.map(event => <button type="button" key={event.id} onClick={() => onEvent(dateId, event)} className="kc-detail-event"><span className="kc-event-dot mt-1.5 shrink-0" /><span className="min-w-0"><span className="block break-words text-sm font-medium">{event.title}</span><span className="mt-1 block text-[10px] text-muted-foreground">{event.isAllDay ? 'All day' : `${event.startTime} – ${event.endTime}`}{event.source === 'google' ? ' · Google Calendar' : ''}</span></span><ArrowUpRight className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" /></button>)}{!events.length && <button type="button" onClick={() => onEvent(dateId)} className="kc-add-moment"><CalendarPlus className="h-4 w-4" />Add a small event</button>}</div>
    {selectedGoals.filter(goal => goalDeadlineId(goal.deadline) === dateId).map(goal => <p key={goal.id} className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs"><Flag className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />{goal.title} · deadline</p>)}
    {finished.length > 0 && <div className="mt-5 border-t border-border/70 pt-4"><p className="kc-eyebrow">Recorded contribution</p>{finished.map(task => <p key={task.id} className="mt-2 flex items-start gap-2 text-xs"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" /><span>{task.title}</span></p>)}<p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">Linked tasks finished on this day. Closing the day alone does not count as goal progress.</p></div>}
    {reflection && <div className="mt-5 border-t border-border/70 pt-4"><p className="kc-eyebrow">From your reflection</p><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{journalFields(reflection).find(field => field.text.trim())?.text || 'Your reflection is saved.'}</p><Link href={`/accomplishments?date=${dateId}`} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300">Read in Archive<ArrowUpRight className="h-3 w-3" /></Link></div>}
  </div>;
}

function KaalchakraView(props: ViewProps) {
  const { compact, reviewDate, preparedDate, onPrepare, onReset } = props;
  const { selectedGoals, selectedId, todayId } = useKaalchakra();
  const { calendar } = useCalendarIntegration();
  const { allTasks } = useTasks();
  const { todayRecord, pendingReviews } = useDayCycle();
  const [hover, setHover] = React.useState(false);
  const todayRef = React.useRef<HTMLButtonElement>(null);
  const [jump, setJump] = React.useState({ date: props.scroll.current?.month ?? reviewDate ?? todayId, sequence: 0 });
  const lastNavigation = React.useRef(props.navigation.sequence);
  React.useEffect(() => {
    if (lastNavigation.current === props.navigation.sequence) return;
    lastNavigation.current = props.navigation.sequence;
    setJump(current => ({ date: props.navigation.date, sequence: current.sequence + 1 }));
  }, [props.navigation.date, props.navigation.sequence]);
  const lastToday = React.useRef(todayId);
  React.useEffect(() => {
    if (lastToday.current !== todayId) { lastToday.current = todayId; setHover(false); }
  }, [todayId]);
  const goalIds = React.useMemo(() => new Set(selectedGoals.map(goal => goal.id)), [selectedGoals]);
  const eventsByDate = React.useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of calendar.events) {
      if (selectedId === 'all' || event.goalIds?.some(id => goalIds.has(id))) map.set(event.dateId, [...(map.get(event.dateId) ?? []), event]);
    }
    for (const entries of map.values()) entries.sort((a, b) => Number(Boolean(b.isAllDay)) - Number(Boolean(a.isAllDay)) || a.startTime.localeCompare(b.startTime));
    return map;
  }, [calendar.events, goalIds, selectedId]);
  const deadlines = React.useMemo(() => {
    const map = new Map<string, typeof selectedGoals>();
    selectedGoals.forEach(goal => { const id = goalDeadlineId(goal.deadline); if (id) map.set(id, [...(map.get(id) ?? []), goal]); });
    return map;
  }, [selectedGoals]);
  const contributions = React.useMemo(() => new Set(allTasks.filter(task => task.status === 'finished' && task.goalId && goalIds.has(task.goalId)).map(task => task.dateId)), [allTasks, goalIds]);
  const pending = pendingReviews.find(review => review.dateId === todayId);
  const state = reviewDate && reviewDate !== todayId ? 'unavailable' : hasKaalchakraCross(todayRecord) ? 'closed' : pending ? 'pending' : preparedDate === todayId ? 'prepared' : 'ready';
  const returnToday = () => { const date = reviewDate && reviewDate !== todayId ? reviewDate : todayId; props.setSelectedDate(date); setJump(current => ({ date, sequence: current.sequence + 1 })); };
  return <div className={`kc-view ${compact ? 'kc-view-compact' : ''}`}>
    <div className="kc-content-grid"><div className="kc-calendar-column min-w-0">
      <div className="kc-calendar-toolbar">
        <div className="flex min-w-0 items-center gap-2"><CalendarDays className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" /><h2 className="font-serif text-xl font-medium">{compact ? 'A day, deliberately closed' : 'Your days ahead'}</h2></div>
        <div className="kc-calendar-actions">
          {props.onReview && <button type="button" onClick={props.onReview} className="kc-secondary">Day Closure</button>}
          {!compact && <><button type="button" onClick={returnToday} className="kc-secondary">{reviewDate && reviewDate !== todayId ? 'Review day' : 'Today'}</button><label className="kc-jump-label"><span className="sr-only">Jump to month</span><input type="month" aria-label="Jump to month" min="1000-01" max="9998-12" value={jump.date.slice(0, 7)} onChange={event => { const id = `${event.target.value}-01`; if (parseLocalDateId(id)) setJump(current => ({ date: id, sequence: current.sequence + 1 })); }} className="kc-month-input" /></label></>}
          <button type="button" className="kc-icon-button" aria-label="About Goal Calendar" onClick={props.onAbout}><CircleHelp className="h-4 w-4" /></button>
          {props.onExpand && <button type="button" className="kc-secondary gap-1.5" onClick={props.onExpand} aria-label="Expand Goal Calendar"><Maximize2 className="h-3.5 w-3.5" /><span className="hidden sm:inline">Expand</span></button>}
        </div>
      </div>
      <ContinuousCalendar compact={compact} baseDate={reviewDate ?? todayId} todayId={todayId} selectedDate={props.selectedDate} onSelect={props.setSelectedDate} preparedDate={preparedDate} hover={hover} todayRef={todayRef} eventsByDate={eventsByDate} deadlines={deadlines} contributions={contributions} jump={jump} scroll={props.scroll}
        monthHeaderActions={reviewDate && <RitualDock todayId={todayId} state={state} targetRef={todayRef} onPrepare={onPrepare} onReset={onReset} onHover={setHover} />} />
      <div className="kc-legend"><span><i className="kc-legend-x">×</i>Chosen cross</span><span><i className="kc-work-dot" />Linked work</span><span><i className="kc-event-dot" />Event</span><span><Flag className="h-3 w-3" />Deadline</span></div>
    </div>
    {!compact && <aside className="kc-aside" aria-label="Goals and selected day">
      <GoalOverview onManage={props.onManage} onCountdown={props.onCountdown} />
      <DayDetails dateId={props.selectedDate} onEvent={props.onEvent} />
    </aside>}
    </div>
    {calendar.eventError && <p role="alert" className="mt-2 text-xs text-destructive">{calendar.eventError}</p>}
    {compact && <GoalOverview onManage={props.onManage} onCountdown={props.onCountdown} />}
    {compact && <details className="kc-compact-details"><summary>Events & reflection · {format(parseLocalDateId(props.selectedDate)!, 'd MMM')}</summary><DayDetails dateId={props.selectedDate} onEvent={props.onEvent} /></details>}
  </div>;
}

/** The review stays mounted while this same calendar opens in a spotlight. */
export function KaalchakraExperience(props: Props) {
  const identity = React.useId();
  const { todayId, selectedId, goals } = useKaalchakra();
  const { calendar } = useCalendarIntegration();
  const [selectedDate, setSelectedDate] = React.useState(props.reviewDate ?? todayId);
  const [navigation, setNavigation] = React.useState({ date: props.reviewDate ?? todayId, sequence: 0 });
  const [expanded, setExpanded] = React.useState(false), [manage, setManage] = React.useState(false), [about, setAbout] = React.useState(false);
  const [countdown, setCountdown] = React.useState<{ goalId?: string } | null>(null);
  const [eventDraft, setEventDraft] = React.useState<{ initial: NewCalendarEvent; event?: CalendarEvent } | null>(null);
  const fullScroll = React.useRef<CalendarScroll>(null), compactScroll = React.useRef<CalendarScroll>(null);
  const expandButton = React.useRef<HTMLElement | null>(null);
  const openEvent = (dateId: string, event?: CalendarEvent) => setEventDraft({ event, initial: { title: '', dateId, startTime: '09:00', endTime: '09:30', isAllDay: true, notes: '', goalIds: selectedId === 'all' ? [] : [selectedId] } });
  const shared = { ...props, navigation, onCountdown: (goalId?: string) => setCountdown({ goalId }), selectedDate, setSelectedDate, onManage: () => setManage(true), onAbout: () => setAbout(true), onEvent: openEvent };
  return <LayoutGroup id={identity}>
    <motion.section layoutId={props.compact ? 'kaalchakra-calendar-frame' : undefined} className="kc-experience" data-expanded={expanded} ref={node => { if (node) node.inert = expanded; }}>
      <KaalchakraView {...shared} scroll={props.compact ? compactScroll : fullScroll} onExpand={props.compact ? () => { expandButton.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setExpanded(true); } : undefined} />
    </motion.section>
    <AnimatePresence>{expanded && <Dialog.Root open onOpenChange={next => { if (!next) setExpanded(false); }}><Dialog.Portal forceMount>
      <Dialog.Overlay forceMount asChild><motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .25 }} className="kc-spotlight-shade fixed inset-0 z-[180] bg-black/65" /></Dialog.Overlay>
      <Dialog.Content forceMount asChild aria-describedby="kc-spotlight-description" onCloseAutoFocus={event => { event.preventDefault(); if (expandButton.current?.isConnected) expandButton.current.focus({ preventScroll: true }); }}>
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .2 }} className="fixed inset-0 z-[181] flex items-center justify-center p-3 outline-none" onPointerDown={event => { if (event.target === event.currentTarget) setExpanded(false); }}>
        <motion.div layoutId="kaalchakra-calendar-frame" transition={{ type: 'spring', stiffness: 280, damping: 32 }} className="app-glass-surface app-popup-surface kc-spotlight max-h-[94dvh] w-[min(96vw,1240px)] overflow-y-auto rounded-[28px] border border-border bg-card text-foreground shadow-2xl">
          <header className="kc-spotlight-header"><div><Dialog.Title className="font-serif text-xl font-semibold">Goal Calendar</Dialog.Title><Dialog.Description id="kc-spotlight-description" className="mt-1 text-[11px] text-muted-foreground">Your reflection stays right where you left it.</Dialog.Description></div><Dialog.Close type="button" className="kc-secondary inline-flex items-center gap-2"><Minimize2 className="h-3.5 w-3.5" />Return to Day Closure</Dialog.Close></header>
          <KaalchakraView {...shared} compact={false} scroll={fullScroll} />
        </motion.div>
        </motion.div>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>}</AnimatePresence>
    <GoalCountdownDialog open={Boolean(countdown)} initialGoalId={countdown?.goalId} onClose={() => setCountdown(null)} onManage={() => { setCountdown(null); setManage(true); }} onShowDate={date => { setCountdown(null); setSelectedDate(date); setNavigation(current => ({ date, sequence: current.sequence + 1 })); if (props.compact) setExpanded(true); }} />
    <GoalLinks open={manage} onClose={() => setManage(false)} />
    <KaalchakraDialog open={about} onClose={() => setAbout(false)} title="Time, given a purpose." description="The Goal Calendar connects the days ahead with the goals you have chosen.">
      <div className="space-y-4 text-sm leading-relaxed text-muted-foreground"><p>The daily cross is a closure ritual: a moment to acknowledge today after reflection. It appears once across every goal calendar. It does not automatically record progress on those goals.</p><p>The practice takes inspiration from <a className="kc-text-link" href="https://jamesclear.com/stop-procrastinating-seinfeld-strategy" target="_blank" rel="noreferrer">Don’t Break the Chain (the Seinfeld strategy)</a> and <a className="kc-text-link" href="https://waitbutwhy.com/2014/05/life-weeks.html" target="_blank" rel="noreferrer">Life Calendars</a>, a visual reminder of finite time sometimes associated with <em>memento mori</em>.</p><p><a className="kc-text-link" href="https://pubmed.ncbi.nlm.nih.gov/26479070/" target="_blank" rel="noreferrer">Research on progress monitoring</a> supports recording and reviewing progress toward goals. This particular countdown and gesture have not been independently established as a proven intervention.</p><p>Countdowns compare local calendar dates, without estimating every month as 30 days. Closing today never subtracts an extra day. Your deadline remains the date shown in Goals.</p></div>
    </KaalchakraDialog>
    <EventEditor open={Boolean(eventDraft)} initial={eventDraft?.initial ?? { title: '', dateId: todayId, startTime: '09:00', endTime: '09:30' }} event={eventDraft?.event} goals={goals} onClose={() => setEventDraft(null)} onSave={async value => { if (eventDraft?.event) await calendar.editEvent(eventDraft.event.id, value); else await calendar.addEvent(value); setSelectedDate(value.dateId); setNavigation(current => ({ date: value.dateId, sequence: current.sequence + 1 })); }} onDelete={eventDraft?.event ? () => calendar.removeEvent(eventDraft.event!.id) : undefined} />
  </LayoutGroup>;
}
