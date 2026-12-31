import * as React from 'react';
import { format, getDaysInMonth } from 'date-fns';
import { Flag } from 'lucide-react';
import type { CalendarEvent } from '@/hooks/useCalendarEvents';
import type { Goal } from '@/types/goals';
import { useGoalCalendarMonth } from '@/hooks/useGoalCalendarMonth';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useSettings } from '@/context/SettingsContext';
import { hasGoalCalendarCross, hasPendingGoalCalendarCross, monthId, monthOffset, moveMonth } from '@/utils/goalCalendar';
import { parseLocalDateId } from '@/utils/localDate';

export type CalendarScroll = { month: string; fraction: number } | null;
interface Props {
  compact?: boolean; baseDate: string; todayId: string; selectedDate: string; onSelect: (id: string) => void;
  preparedDate?: string | null; hover: boolean; todayRef: React.RefObject<HTMLButtonElement>;
  eventsByDate: Map<string, CalendarEvent[]>; deadlines: Map<string, Goal[]>; contributions: Set<string>;
  jump: { date: string; sequence: number }; scroll: React.MutableRefObject<CalendarScroll>;
  monthHeaderActions?: React.ReactNode;
}

function MonthCard({ month, ...props }: Omit<Props, 'jump' | 'scroll'> & { month: string }) {
  const history = useGoalCalendarMonth(month);
  const { dayRecords, pendingReviews } = useDayCycle();
  const { settings } = useSettings();
  const date = parseLocalDateId(month)!;
  const firstDay = settings.weekStartsOn === 'sunday' ? 0 : 1;
  const offset = (date.getDay() - firstDay + 7) % 7;
  const count = getDaysInMonth(date);
  const records = new Map([...dayRecords.filter(record => record.dateId.startsWith(month.slice(0, 7))), ...history.records].map(record => [record.dateId, record]));
  // Recent shared records also update immediately after an explicit reopen.
  dayRecords.forEach(record => { if (record.dateId.startsWith(month.slice(0, 7))) records.set(record.dateId, record); });
  const pending = new Map(pendingReviews.map(review => [review.dateId, review]));
  const weekday = Array.from({ length: 7 }, (_, index) => format(new Date(2024, 0, 7 + (index + firstDay) % 7), 'EEEEE'));
  return <section className="kc-month" aria-label={format(date, 'MMMM yyyy')}>
    <div className="kc-month-heading">
      <div className="min-w-0">
        <p className="kc-eyebrow">{format(date, 'yyyy')} · {month === monthId(props.todayId) ? 'This month' : month < monthId(props.todayId) ? 'A chapter behind you' : 'Room for what matters'}</p>
        <h3 className="font-serif text-2xl font-medium tracking-tight sm:text-3xl">{format(date, 'MMMM')}</h3>
      </div>
      <div className="kc-month-heading-actions">
        <span className="shrink-0 whitespace-nowrap text-[10px] text-muted-foreground">{count} days</span>
        {month === monthId(props.baseDate) && props.monthHeaderActions}
      </div>
    </div>
    <div className="kc-weekdays" aria-hidden="true">{weekday.map((day, index) => <span key={index}>{day}</span>)}</div>
    <div className="kc-days" role="group" aria-label={`Days in ${format(date, 'MMMM yyyy')}`}>
      {Array.from({ length: 42 }, (_, index) => {
        const day = index - offset + 1;
        if (day < 1 || day > count) return <span key={`blank-${index}`} className="kc-day-blank" aria-hidden="true" />;
        const id = `${month.slice(0, 7)}-${String(day).padStart(2, '0')}`;
        const today = id === props.todayId, closed = records.get(id)?.status === 'closed';
        const queued = pending.get(id);
        const crossed = hasGoalCalendarCross(records.get(id));
        const queuedCross = hasPendingGoalCalendarCross(queued);
        const prepared = props.preparedDate === id && today && !crossed && !queued;
        const events = props.eventsByDate.get(id) ?? [], goals = props.deadlines.get(id) ?? [];
        const label = `${format(new Date(date.getFullYear(), date.getMonth(), day), 'EEEE, MMMM d, yyyy')}${today ? ', today' : ''}${crossed ? ', chosen cross saved' : prepared ? ', cross prepared, not yet saved' : queued ? `, review ${queued.state}` : closed ? ', review saved without a cross' : ''}${goals.length ? `, ${goals.length} goal deadlines` : ''}${events.length ? `, ${events.length} events` : ''}`;
        return <button type="button" key={id} ref={today ? props.todayRef : undefined} onClick={() => props.onSelect(id)} aria-label={label} aria-current={today ? 'date' : undefined} aria-pressed={props.selectedDate === id} className="kc-day" data-today={today} data-past={id < props.todayId} data-closed={closed} data-prepared={prepared} data-drop={today && props.hover} data-deadline={goals.length > 0}>
          <span className="kc-day-number">{day}</span>{today && <span className="kc-today-label">Today</span>}
          {(crossed || prepared || queuedCross) && <svg viewBox="0 0 60 60" className="kc-day-cross" data-prepared={prepared} data-pending={queuedCross && !crossed} aria-hidden="true"><path d="M15 13 45 47" /><path d="M46 14 14 46" /></svg>}
          <span className="kc-day-marks">{goals.length > 0 && <Flag key={goals.map(goal => goal.id).join(',')} className="kc-deadline-marker h-3 w-3 text-amber-600 dark:text-amber-300" aria-hidden="true" />}{props.contributions.has(id) && <span className="kc-work-dot" title="Linked task completed" />}{events.length > 0 && <span className="kc-event-dot" />}</span>
        </button>;
      })}
    </div>
    {(history.error || !history.loaded) && <p role={history.error ? 'alert' : 'status'} className="kc-history-status">{history.error ?? 'Opening saved day history…'}{history.error && <button type="button" onClick={history.retry} className="ml-2 font-semibold underline">Retry</button>}</p>}
    {!history.error && history.loaded && history.fromCache && <p className="kc-history-status">Saved on this device · history refreshes when connected</p>}
  </section>;
}

/** Uniform square-grid month geometry keeps virtual scrolling accurate across responsive widths. */
export function ContinuousCalendar(props: Props) {
  const viewport = React.useRef<HTMLDivElement>(null);
  const initialMonth = monthId(props.scroll.current?.month ?? props.jump.date);
  const currentMonth = monthId(props.todayId);
  const first = props.compact ? monthId(props.baseDate) : [currentMonth, initialMonth, monthId(props.jump.date)].sort()[0];
  const future = [...props.deadlines.keys()].filter(id => id >= props.todayId).sort().slice(-1)[0];
  const last = props.compact ? first : [moveMonth(currentMonth, 11), future ? monthId(future) : currentMonth, initialMonth, monthId(props.jump.date)].sort().slice(-1)[0]!;
  const total = monthOffset(first, last) + 1;
  const [geometry, setGeometry] = React.useState({ height: 600, monthHeight: 560, start: 0 });
  const frame = React.useRef<number>();
  const measureMonthHeight = React.useCallback((element: HTMLElement) => {
    const sample = element.querySelector<HTMLElement>('.kc-month');
    const measured = sample ? Math.ceil(sample.getBoundingClientRect().height) : 0;
    return measured > 120
      ? measured
      : parseFloat(getComputedStyle(element).getPropertyValue('--kc-month-height')) || 560;
  }, []);
  React.useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || props.compact) return;
    const resize = () => {
      const monthHeight = measureMonthHeight(element);
      const saved = props.scroll.current;
      if (saved) element.scrollTop = Math.max(0, monthOffset(first, saved.month) + saved.fraction) * monthHeight;
      setGeometry({ height: element.clientHeight, monthHeight, start: Math.floor(element.scrollTop / monthHeight) });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    const sample = element.querySelector<HTMLElement>('.kc-month');
    if (sample) observer.observe(sample);
    return () => observer.disconnect();
  }, [first, measureMonthHeight, props.compact, props.scroll]);
  React.useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || props.compact) return;
    const h = measureMonthHeight(element);
    const previous = props.scroll.current;
    const month = props.jump.sequence === 0 && previous ? previous.month : monthId(props.jump.date);
    const fraction = props.jump.sequence === 0 && previous ? previous.fraction : 0;
    element.scrollTop = Math.max(0, monthOffset(first, month) + fraction) * h;
    setGeometry(g => ({ ...g, monthHeight: h, start: Math.floor(element.scrollTop / h) }));
  }, [props.jump.date, props.jump.sequence, first, measureMonthHeight, props.compact, props.scroll]);
  React.useEffect(() => () => { if (frame.current !== undefined) cancelAnimationFrame(frame.current); }, []);
  const updateScroll = () => {
    if (frame.current !== undefined) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      const element = viewport.current; if (!element) return;
      const position = element.scrollTop / geometry.monthHeight;
      props.scroll.current = { month: moveMonth(first, Math.min(total - 1, Math.floor(position))), fraction: position % 1 };
      const start = Math.floor(position);
      setGeometry(g => g.start === start ? g : { ...g, start });
    });
  };
  if (props.compact) return <div className="kc-calendar kc-calendar-compact"><MonthCard {...props} month={first} /></div>;
  const start = Math.max(0, Math.min(total - 1, geometry.start - 1));
  const end = Math.min(total, start + Math.ceil(geometry.height / geometry.monthHeight) + 3);
  return <div ref={viewport} className="kc-calendar kc-calendar-scroll" onScroll={updateScroll} tabIndex={0} aria-label="Continuous month calendar. Scroll to explore; use Jump to month for distant dates.">
    <div aria-hidden="true" style={{ height: start * geometry.monthHeight }} />
    {Array.from({ length: end - start }, (_, index) => <MonthCard {...props} key={moveMonth(first, start + index)} month={moveMonth(first, start + index)} />)}
    <div aria-hidden="true" style={{ height: (total - end) * geometry.monthHeight }} />
  </div>;
}
