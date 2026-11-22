import { Coffee } from 'lucide-react';
import { isCurrentCycleBreak, mergeBreakSessions } from '@/utils/cycleBreaks';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { ChillClock } from '@/components/chill/ChillClock';
import { ChillSessionDialog } from '@/components/chill/ChillSessionDialog';
import { RecordedTimeTile } from '@/components/chill/RecordedTimeLane';
import { calendarDayBounds, calendarFocusBlocks, type RecordedCalendarBlock } from '@/utils/calendarFocusBlocks';
import { totalChillSeconds } from '@/utils/chillTime';
import { focusSecondsWithin } from '@/utils/dayReviewSummary';
import { recordedFocusForCalendar } from '@/utils/recordedFocusForCalendar';
import type { ChillSession } from '@/types/chill';
import { surfaceMotion } from '@/lib/uiMotion';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { EventEditor } from '@/components/schedule/EventEditor';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { PlanningFeedback } from '@/components/PlanningFeedback';
import { useWallClock } from "@/hooks/useWallClock";
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  addDays, eachDayOfInterval, endOfMonth, endOfWeek, format, getISOWeek, isSameMonth, parseISO, startOfMonth, startOfWeek,
} from 'date-fns';
import {
  CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, Timer,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { useLocation, useSearch } from 'wouter';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { getTodayId, useHabits, useScheduleSegments } from '@/hooks/useHabits';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { SegmentTask } from '@/types/tasks';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { getSessionFocusDayId } from '@/utils/focusTime';
import { useSettings } from '@/context/SettingsContext';
import type { CalendarEvent } from '@/hooks/useCalendarEvents';
import { isTypingTarget, shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { SegmentModal } from '@/components/SegmentModal';
import { useGoals } from '@/hooks/useGoals';
import { HabitTrackingModal } from '@/components/HabitTrackingModal';
import { ScheduleSegmentCard, segmentTimelineBounds } from '@/components/schedule/ScheduleSegmentCard';
import { EditSessionModal } from '@/components/focus/EditSessionModal';
import type { FocusSession } from '@/types/focus';
import { HabitTemplatesPanel } from '@/pages/habit-templates';
import type { TimeSegment } from '@/types/habits';
import { Button } from '@/components/ui/button';
import { DateJump } from '@/components/ui/date-jump';
import { layoutTimeline, type TimelinePlacement } from '@/utils/timelineLayout';

type ScheduleViewMode = 'day' | 'week' | 'month';
const HOURS = Array.from({ length: 24 }, (_, index) => index);
const HOUR_HEIGHT = 92;
const WEEK_ALL_DAY_HEIGHT = 112;
const DAY_START_MINUTES = 0;
const DAY_END_MINUTES = 24 * 60;
const DAILY_CAPACITY_MINUTES = 8 * 60;
const EVENT_COLORS = [
  { border: 'rgba(56,189,248,.55)', background: 'rgba(56,189,248,.20)', text: '#bae6fd' },
  { border: 'rgba(167,139,250,.55)', background: 'rgba(167,139,250,.20)', text: '#ddd6fe' },
  { border: 'rgba(244,114,182,.55)', background: 'rgba(244,114,182,.20)', text: '#fbcfe8' },
  { border: 'rgba(52,211,153,.55)', background: 'rgba(52,211,153,.20)', text: '#a7f3d0' },
  { border: 'rgba(251,191,36,.55)', background: 'rgba(251,191,36,.20)', text: '#fde68a' },
  { border: 'rgba(251,146,60,.55)', background: 'rgba(251,146,60,.20)', text: '#fed7aa' },
];

function eventColor(id: string) {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) | 0;
  return EVENT_COLORS[Math.abs(hash) % EVENT_COLORS.length];
}

function timelineStyle(placement: TimelinePlacement<unknown>): React.CSSProperties {
  return {
    top: placement.top,
    height: placement.height,
    left: `calc(${placement.leftPct}% + 2px)`,
    width: `calc(${placement.widthPct}% - 4px)`,
    zIndex: 10 + Math.min(placement.zIndex, 14),
  };
}

function toDateId(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

function formatMinutes(minutes: number): string {
  const safeMinutes = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  if (hours && remainder) return `${hours}h ${remainder}m`;
  if (hours) return `${hours}h`;
  return `${remainder}m`;
}

function timeToMinutes(value?: string): number | null {
  if (!value || !/^((?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(value)) return null;
  if (value === '24:00') return 24 * 60;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function timeFromMinutes(value: number): string {
  const rounded = Math.max(0, Math.min(23 * 60 + 45, Math.round(value / 15) * 15));
  return `${String(Math.floor(rounded / 60)).padStart(2, '0')}:${String(rounded % 60).padStart(2, '0')}`;
}

function findSegmentForTime(segments: { id: string; name: string; startTime: string; endTime: string; endsNextDay?: boolean }[], minute: number) {
  return segments.find((segment) => {
    const start = timeToMinutes(segment.startTime);
    const end = timeToMinutes(segment.endTime);
    if (start === null || end === null) return false;
    return segment.endsNextDay || end <= start ? minute >= start : minute >= start && minute < end;
  });
}

function safeSessionDateId(startedAt?: string, attributedDayId?: string): string | undefined {
  if (attributedDayId) return attributedDayId;
  if (!startedAt) return undefined;
  try { return format(parseISO(startedAt), 'yyyy-MM-dd'); } catch { return undefined; }
}

export default function SchedulePage() {
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<ScheduleViewMode>('day');
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const [dayTasksExpanded, setDayTasksExpanded] = useState(false);
  const [measuredShelfHeight, setMeasuredShelfHeight] = useState(96);
  const [weekShelfHeight, setWeekShelfHeight] = useState(WEEK_ALL_DAY_HEIGHT);
  const [segmentModalOpen, setSegmentModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<TimeSegment | null>(null);
  const [trackingSegmentId, setTrackingSegmentId] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [chillOpener, setChillOpener] = useState<HTMLElement | null>(null);
  const [editingChill, setEditingChill] = useState<ChillSession | null>(null);
  const [editingFocusSession, setEditingFocusSession] = useState<FocusSession | null>(null);
  const dayTaskShelfRef = React.useRef<HTMLDivElement>(null);
  const weekShelfContents = React.useRef(new Map<string, HTMLDivElement>());
  const templatesRef = React.useRef<HTMLDivElement>(null);
  const nowMarker = React.useRef<HTMLDivElement>(null);
  const clock = new Date(useWallClock());
  const nowMinutes = clock.getHours() * 60 + clock.getMinutes();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const openedCalendarLink = React.useRef('');
  const { sessions, editSession, deleteSession } = useFocusSessions();
  const { sessions: savedBreakSessions } = useChillSessions();
  const { chill, stopChill, activeSession, pendingFocusRecords } = useFocusTimer();
  const chillSessions = React.useMemo(() => mergeBreakSessions(savedBreakSessions, activeSession, clock.getTime()), [savedBreakSessions, activeSession, clock.getTime()]);
  const selectedChillSeconds = totalChillSeconds(chillSessions, ...calendarDayBounds(toDateId(selectedDate)));
  const openRecordedBlock = (block: RecordedCalendarBlock, anchor: HTMLElement) => {
    setChillOpener(anchor);
    if (block.session) {
      const saved = sessions.find(session => session.id === block.session?.id);
      if (saved) setEditingFocusSession(saved);
      else setLocation('/focus');
    }
    if (block.chill) {
      if (isCurrentCycleBreak(block.chill, activeSession)) setLocation('/focus');
      else setEditingChill(block.chill);
    }
    if (block.kind === 'chill-running') setLocation('/focus?tab=break');
  };
  const { allTasks, getTasksForDates, addTask, editTask, deleteTask, toggleTaskStatus } = useTasks();
  const { categories } = useCategories();
  const { settings } = useSettings();
  const { calendar: calendarEventState } = useCalendarIntegration();
  const { events, removeEvent } = calendarEventState;
  const { goals } = useGoals();
  const todayId = getTodayId();



  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || !settings.enableShortcuts || isTypingTarget(event.target)) return;
      if (document.querySelector('[role="dialog"]')) return;

      const nextView: Array<[string, ScheduleViewMode]> = [['schedule:day', 'day'], ['schedule:week', 'week'], ['schedule:month', 'month']];
      const mode = nextView.find(([id]) => shortcutMatches(event, shortcutBinding(settings.keyboardBindings, id)))?.[1];
      if (!mode) return;

      event.preventDefault();
      setViewMode(mode);
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.enableShortcuts, settings.keyboardBindings]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(selectedDate, { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end: endOfWeek(selectedDate, { weekStartsOn: 1 }) });
  }, [selectedDate]);
  const weekDateIds = useMemo(() => weekDays.map(toDateId), [weekDays]);
  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(selectedDate), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(selectedDate), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [selectedDate]);
  const visibleDateIds = useMemo(() => viewMode === 'month' ? monthDays.map(toDateId) : weekDateIds, [viewMode, monthDays, weekDateIds]);
  const segmentsByDate = useScheduleSegments(visibleDateIds);
  const selectedDateId = toDateId(selectedDate);
  const { savedHabits: habitLibrary, segments: selectedDaySegments, allDayHabits, segmentTemplates, dayTemplates, historyLogs, createSegment, updateSegment, deleteSegment, duplicateSegment, splitSegment, moveSegmentToTomorrow, saveSegmentTemplate, updateHabitState } = useHabits(selectedDateId);
  const trackingSegment = selectedDaySegments.find((segment) => segment.id === trackingSegmentId) ?? null;
  const savedHabits = useMemo(() => habitLibrary.filter(habit => !habit.archivedAt), [habitLibrary]);

  const tasksByDate = useMemo(() => {
    const result: Record<string, SegmentTask[]> = {};
    for (const task of getTasksForDates(visibleDateIds)) {
      if (!task.dateId || task.dateId === 'inbox') continue;
      (result[task.dateId] ??= []).push(task);
    }
    return result;
  }, [getTasksForDates, visibleDateIds]);
  const eventsByDate = useMemo(() => {
    const result: Record<string, CalendarEvent[]> = {};
    for (const event of events) (result[event.dateId] ??= []).push(event);
    return result;
  }, [events]);
  const selectedDayTasks = (tasksByDate[selectedDateId] ?? []).filter((task) => task.status !== 'dropped');
  const selectedDayEvents = eventsByDate[selectedDateId] ?? [];
  const allDayHeight = !dayTasksExpanded ? 48 : viewMode === 'day' ? measuredShelfHeight : weekShelfHeight;
  useEffect(() => {
    if (viewMode !== 'week' || !window.ResizeObserver) return;
    const measure = () => setWeekShelfHeight(Math.max(WEEK_ALL_DAY_HEIGHT,
      ...Array.from(weekShelfContents.current.values(), (node) => Math.ceil(node.getBoundingClientRect().height) + 44)));
    const observer = new ResizeObserver(measure);
    weekShelfContents.current.forEach((node) => observer.observe(node));
    measure();
    return () => observer.disconnect();
  }, [viewMode, weekDateIds, tasksByDate, eventsByDate]);
  useEffect(() => {
    if (viewMode !== 'day' || !window.ResizeObserver) return;
    const shelf = dayTaskShelfRef.current;
    if (!shelf || !dayTasksExpanded) return;
    const measure = () => setMeasuredShelfHeight(shelf.getBoundingClientRect().height);
    const observer = new ResizeObserver(measure);
    observer.observe(shelf);
    measure();
    return () => observer.disconnect();
  }, [viewMode, selectedDateId, dayTasksExpanded]);

  const sessionsByDate = useMemo(() => {
    const result: Record<string, typeof sessions> = {};
    for (const session of sessions) {
      if (session.phase !== 'focus') continue;
      const dateId = getSessionFocusDayId(session, settings.dayBoundaryHour);
      if (dateId) (result[dateId] ??= []).push(session);
    }
    return result;
  }, [sessions, settings.dayBoundaryHour]);

  const focusedMinutes = (dateId: string) => Math.round((sessionsByDate[dateId] ?? []).reduce((sum, session) => sum + session.durationSeconds, 0) / 60);
  const totalFocusMinutes = Math.round(sessions.reduce((total, session) => total + focusSecondsWithin(session, ...calendarDayBounds(selectedDateId)), 0) / 60);
  const plannedMinutes = (dateId: string) => (tasksByDate[dateId] ?? [])
    .filter((task) => task.status !== 'dropped')
    .reduce((sum, task) => sum + (task.estimatedMinutes ?? 0), 0);

  const openEventEditor = (event: CalendarEvent) => {
    setSelectedDate(parseISO(event.dateId));
    setViewMode('day');
    setEditingEvent(event);

  };
  useEffect(() => {
    const query = new URLSearchParams(search);
    const date = query.get('date');
    const id = query.get('event');
    const key = `${date ?? ''}:${id ?? ''}`;
    if (openedCalendarLink.current === key) return;
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const parsed = parseISO(date);
      if (!Number.isNaN(parsed.getTime()) && toDateId(parsed) === date) { setSelectedDate(parsed); setViewMode('day'); }
    }
    if (id) {
      const event = events.find(event => event.id === id);
      if (!event) return; // A cache or cloud snapshot may still be loading.
      setEditingEvent(event); setSelectedDate(parseISO(event.dateId)); setViewMode('day');
    }
    openedCalendarLink.current = key;
  }, [search, events]);
  const renderEvent = (event: CalendarEvent, placement?: TimelinePlacement<unknown>) => {
    const onTimeline = Boolean(placement);
    if (onTimeline && event.isAllDay) return null;
    const color = eventColor(event.id);
    const invalidStart = !event.isAllDay && (timeToMinutes(event.startTime) === null || timeToMinutes(event.startTime) === DAY_END_MINUTES);
    const timeLabel = event.isAllDay ? 'All day' : invalidStart ? 'Invalid time' : event.startTime;
    const content = <><CalendarClock className="mt-0.5 h-3 w-3 shrink-0" /><span className="min-w-0 flex-1 truncate">{timeLabel ? `${timeLabel} · ` : ''}{event.title}</span></>;
    const verticalPad = onTimeline && placement && placement.height < 28 ? 'py-0.5' : 'py-1';
    const className = `pointer-events-auto flex min-w-0 shrink-0 items-start gap-1.5 overflow-hidden rounded-lg border px-2 ${verticalPad} text-left text-[10px] font-medium leading-tight shadow-sm transition-[filter,box-shadow] duration-150 ease-out ${onTimeline ? 'absolute ring-1 ring-background/85' : 'z-20 w-full'} ${event.source && event.source !== 'manual' ? 'cursor-default' : 'hover:brightness-110'}`;
    const style: React.CSSProperties = {
      borderColor: color.border,
      background: onTimeline
        ? `linear-gradient(${color.background}, ${color.background}), hsl(var(--card))`
        : color.background,
      color: color.text,
      ...(placement ? timelineStyle(placement) : {}),
    };
    if (event.source && event.source !== 'manual') return <div key={event.id} className={className} style={style} title={event.notes || event.title}>{content}</div>;
    return <button key={event.id} type="button" onClick={(click) => { click.stopPropagation(); openEventEditor(event); }} className={`${className} hover:brightness-110`} style={style}>{content}</button>;
  };

  const handleDropOnDay = async (event: React.DragEvent<HTMLElement>, dateId: string, top: number, height: number) => {
    event.preventDefault();
    const taskId = event.dataTransfer.getData('text/plain');
    const task = [...allTasks, ...Object.values(tasksByDate).flat()].find((item) => item.id === taskId);
    if (!taskId || !task) return;
    const localY = Math.max(0, Math.min(height, event.clientY - top));
    const minuteOffset = (localY / height) * (DAY_END_MINUTES - DAY_START_MINUTES);
    const scheduledTime = timeFromMinutes(DAY_START_MINUTES + minuteOffset);
    const targetSegment = findSegmentForTime(segmentsByDate[dateId] ?? [], timeToMinutes(scheduledTime) ?? DAY_START_MINUTES);
    try {
      await editTask(taskId, {
        dateId,
        isInbox: false,
        scheduledTime,
        segmentId: targetSegment?.id ?? '',
        segmentName: targetSegment?.name ?? '',
      });
      toast.success(`Scheduled at ${scheduledTime}`);
    } catch {
      toast.error('Could not schedule this task');
    }
  };

  const handleDropOnHour = async (event: React.DragEvent<HTMLElement>, dateId: string, hour: number) => {
    event.preventDefault();
    event.stopPropagation();
    const taskId = event.dataTransfer.getData('text/plain');
    if (!taskId || ![...allTasks, ...Object.values(tasksByDate).flat()].some((task) => task.id === taskId)) return;
    const scheduledTime = `${String(hour).padStart(2, '0')}:00`;
    const targetSegment = findSegmentForTime(segmentsByDate[dateId] ?? [], hour * 60);
    try {
      await editTask(taskId, {
        dateId,
        isInbox: false,
        scheduledTime,
        segmentId: targetSegment?.id ?? '',
        segmentName: targetSegment?.name ?? '',
      });
      toast.success('Task scheduled');
    } catch {
      toast.error('Could not schedule this task');
    }
  };

  const handleDropOnDate = async (event: React.DragEvent<HTMLElement>, dateId: string) => {
    event.preventDefault();
    event.stopPropagation();
    const taskId = event.dataTransfer.getData('text/plain');
    if (!taskId || ![...allTasks, ...Object.values(tasksByDate).flat()].some((task) => task.id === taskId)) return;
    try {
      await editTask(taskId, { dateId, isInbox: false, scheduledTime: '', segmentId: '', segmentName: '' });
      toast.success('Task moved to this day without a time');
    } catch {
      toast.error('Could not move this task');
    }
  };

  const completion = useSmoothCompletion(selectedDateId);

  const renderCalendarTask = (task: SegmentTask, compact = false, onTimeline = false, timelineHeight?: number) => {
    const category = categories.find((item) => item.id === task.categoryId);
    const completed = (task.status === 'finished' && !completion.isReopening(task.id)) || completion.isCompleting(task.id);
    const toggle = (element: Element) => completion.toggleCompletion(task.id, task.status === 'finished', element, () => toggleTaskStatus(task.id));
    const compactTimeline = onTimeline && timelineHeight !== undefined && timelineHeight < 30;
    const sizeClass = onTimeline
      ? `h-full ${compactTimeline ? 'py-0.5' : 'py-1'}`
      : 'min-h-[43px] py-1.5';
    return (
      <div
        key={task.id}
        data-completing={completion.isCompleting(task.id)}
        draggable
        onDragStart={(event) => event.dataTransfer.setData('text/plain', task.id)}
        className={`group flex w-full shrink-0 items-start gap-[0.8625rem] overflow-hidden rounded-lg border px-2 text-left text-xs leading-tight transition-[filter,box-shadow] duration-150 ease-out hover:brightness-110 ${sizeClass} ${completed ? 'opacity-60' : ''}`}
        style={{
          borderColor: category?.color || 'rgba(167,123,243,.55)',
          backgroundColor: category?.color ? `${category.color}26` : 'rgba(167,123,243,.16)',
          color: 'var(--foreground)',
        }}
      >
        <span className="mt-0.5 inline-flex shrink-0" onClick={(event) => event.stopPropagation()}>
          <span
            role="checkbox"
            aria-checked={completed} aria-label={`${completed ? 'Reopen' : 'Complete'} ${task.title}`} aria-disabled={completion.isSaving(task.id)}
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); toggle(event.currentTarget); } }}
            onClick={(event) => { event.stopPropagation(); toggle(event.currentTarget); }}
            className={`completion-checkbox task-completion-checkbox ${compact ? 'size-3' : 'size-4'}`}
          ><Check aria-hidden="true" /></span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block">{task.scheduledTime && !compact && <span className="mr-1.5 font-mono text-[10px] text-primary/80">{task.scheduledTime}</span>}<button type="button" onClick={(event) => { event.stopPropagation(); setInspectingTask(task); }} className={`task-detail-trigger task-title completion-title max-w-full text-left font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${completed ? 'line-through' : ''}`}>{task.title}</button></span>
          {task.recurrence && <span className="text-[9px] text-primary/80">↻ Repeats{completed ? ' · Completed' : ''}</span>}
          {!compact && (category || task.estimatedMinutes || task.priority) && (
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] opacity-80">
              {task.priority && <span className="font-mono">P{task.priority}</span>}
              {task.priority && category && <span aria-hidden="true">·</span>}
              {category && <span>{category.name}</span>}
              {category && task.estimatedMinutes && <span aria-hidden="true">·</span>}
              {task.estimatedMinutes ? formatMinutes(task.estimatedMinutes) : null}
            </span>
          )}
        </span>
      </div>
    );
  };

  const scheduledBlock = (task: SegmentTask, placement: TimelinePlacement<unknown>) => {
    return (
      <div
        key={task.id}
        className="pointer-events-auto absolute overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-background/85"
        style={timelineStyle(placement)}
      >
        {renderCalendarTask(task, false, true, placement.height)}
      </div>
    );
  };

  const openSegmentModal = (segment?: TimeSegment) => {
    setEditingEvent(null);
    setEditingSegment(segment ?? null);
    setSegmentModalOpen(true);
  };

  const changeSegmentTime = async (segment: TimeSegment, updates: Partial<TimeSegment>) => {
    try {
      await updateSegment(segment.id, updates);
    } catch { toast.error('Could not change this block'); }
  };

  const handleSegmentAction = async (segment: TimeSegment, action: 'duplicate' | 'split' | 'tomorrow' | 'template' | 'track') => {
    if (action === 'track') { setTrackingSegmentId(segment.id); return; }
    try {
      if (action === 'duplicate') await duplicateSegment(segment.id);
      if (action === 'split') await splitSegment(segment.id);
      if (action === 'tomorrow') await moveSegmentToTomorrow(segment.id);
      if (action === 'template') await saveSegmentTemplate(segment);
      toast.success(action === 'template' ? 'Block template saved' : action === 'tomorrow' ? 'Block moved to tomorrow' : action === 'split' ? 'Block split' : 'Block duplicated');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update this block');
    }
  };

  const recordedFocus = recordedFocusForCalendar(sessions, pendingFocusRecords, activeSession, clock.getTime());

  const renderTimelineColumn = (date: Date, compact: boolean) => {
    const dateId = toDateId(date);
    const tasks = (tasksByDate[dateId] ?? []).filter((task) => task.status !== 'dropped');
    const floatingTasks = tasks.filter((task) => timeToMinutes(task.scheduledTime) === null || timeToMinutes(task.scheduledTime) === DAY_END_MINUTES);
    const timedTasks = tasks.filter((task) => timeToMinutes(task.scheduledTime) !== null && timeToMinutes(task.scheduledTime) !== DAY_END_MINUTES);
    const daySegments = compact ? segmentsByDate[dateId] ?? [] : selectedDaySegments;
    const dayEvents = eventsByDate[dateId] ?? [];
    const timeline = calendarFocusBlocks(recordedFocus, dateId, chillSessions, chill, clock.getTime());
    const timelineItems = layoutTimeline<{ type: 'task'; value: SegmentTask } | { type: 'event'; value: CalendarEvent } | { type: 'recorded'; value: RecordedCalendarBlock } | { type: 'segment'; value: TimeSegment }>([
      ...timedTasks.map(task => {
        const start = timeToMinutes(task.scheduledTime)!;
        return { item: { type: 'task' as const, value: task }, key: `task:${task.id}`, top: start / 60 * HOUR_HEIGHT,
          height: Math.min(Math.max(16, Math.max(1, task.estimatedMinutes ?? 45) / 60 * HOUR_HEIGHT), (DAY_END_MINUTES - start) / 60 * HOUR_HEIGHT) };
      }),
      ...dayEvents.filter(event => !event.isAllDay && timeToMinutes(event.startTime) !== null && timeToMinutes(event.startTime) !== DAY_END_MINUTES).map(event => {
        const start = timeToMinutes(event.startTime)!;
        const parsedEnd = timeToMinutes(event.endTime);
        const end = parsedEnd !== null && parsedEnd > start ? parsedEnd : start + 30;
        return { item: { type: 'event' as const, value: event }, key: `event:${event.id}`, top: start / 60 * HOUR_HEIGHT,
          height: Math.min(Math.max(16, (end - start) / 60 * HOUR_HEIGHT), (DAY_END_MINUTES - start) / 60 * HOUR_HEIGHT) };
      }),
      ...timeline.map(block => ({ item: { type: 'recorded' as const, value: block }, key: `recorded:${block.id}`,
        top: block.start / 60 * HOUR_HEIGHT, height: Math.min(Math.max(2, block.duration / 60 * HOUR_HEIGHT), (DAY_END_MINUTES - block.start) / 60 * HOUR_HEIGHT) })),
      ...daySegments.filter(segment => timeToMinutes(segment.startTime) !== null && timeToMinutes(segment.startTime) !== DAY_END_MINUTES && timeToMinutes(segment.endTime) !== null)
        .map(segment => ({ item: { type: 'segment' as const, value: segment }, key: `segment:${segment.id}`, ...segmentTimelineBounds(segment, HOUR_HEIGHT) })),
    ]);
    const [dayStart, dayEnd] = calendarDayBounds(dateId);
    const chillTotal = totalChillSeconds(chillSessions, dayStart, dayEnd);
    const isToday = dateId === todayId;
    const minutes = plannedMinutes(dateId);
    const sleepStart = timeToMinutes(settings.sleepBlockStart);
    const sleepEnd = timeToMinutes(settings.sleepBlockEnd);
    // The default is a live calendar overlay for today and future dates. Keep
    // earlier days tied to their saved schedule instead of repainting history
    // whenever the user changes the default sleep hours.
    const sleepRanges = dateId >= todayId && settings.sleepBlockEnabled && sleepStart !== null && sleepEnd !== null
      ? sleepEnd <= sleepStart
        ? [[sleepStart, DAY_END_MINUTES], [0, sleepEnd]]
        : [[sleepStart, sleepEnd]]
      : [];

    return (
      <div key={dateId} className="relative min-w-0 border-l border-border/55">
        <button
          type="button"
          onClick={() => { setSelectedDate(date); setViewMode('day'); }}
          className={`sticky top-0 z-30 flex h-20 w-full flex-col items-start justify-center border-b border-border/55 px-3 text-left surface-tint transition-colors hover:bg-primary/10 ${isToday ? 'bg-primary/15' : 'bg-card/95'}`}
        >
          <span className={`text-[10px] font-bold uppercase tracking-[.15em] ${isToday ? 'text-primary' : 'text-muted-foreground'}`}>{format(date, 'EEEE')}</span>
          <span className="mt-0.5 flex w-full items-baseline justify-between gap-2">
            <span className="font-serif text-lg font-semibold text-foreground">{format(date, 'MMM d')}</span>
            <span className={`truncate text-[10px] font-medium ${minutes > DAILY_CAPACITY_MINUTES ? 'text-rose-400' : 'text-muted-foreground'}`}>{formatMinutes(minutes)} planned</span>
          </span>
          {!compact && <span className="mt-0.5 text-[10px] text-muted-foreground">{formatMinutes(Math.round(sessions.reduce((sum, session) => sum + focusSecondsWithin(session, dayStart, dayEnd), 0) / 60))} focused · {formatMinutes(Math.floor(chillTotal / 60))} break · {tasks.filter((task) => task.status === 'finished').length}/{tasks.length} done</span>}
        </button>

        <div
          ref={compact ? undefined : dayTaskShelfRef}
          className={`app-glass-surface flex flex-col gap-1.5 border-b border-border/55 bg-background/35 p-2.5 ${compact && dayTasksExpanded ? 'overflow-y-auto' : 'overflow-hidden'} transition-[height] duration-300 ease-out motion-reduce:transition-none`}
          style={{ height: !dayTasksExpanded ? 48 : compact ? weekShelfHeight : 'auto', minHeight: !compact && dayTasksExpanded ? 96 : undefined }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { void handleDropOnDate(event, dateId); }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="px-1 py-1 text-[10px] font-bold uppercase tracking-[.13em] text-muted-foreground">{`Unscheduled · ${floatingTasks.length}`}</span>
          </div>
          <div id={`schedule-shelf-${dateId}`} aria-hidden={!dayTasksExpanded} ref={(node) => {
            if (node) node.inert = !dayTasksExpanded;
            if (compact) {
              if (node) weekShelfContents.current.set(dateId, node);
              else weekShelfContents.current.delete(dateId);
            }
          }} className={`flex shrink-0 flex-col gap-1.5 transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${dayTasksExpanded ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0 pointer-events-none'}`}>
            {floatingTasks.map((task) => renderCalendarTask(task, compact))}
            {dayEvents.filter(event => event.isAllDay || timeToMinutes(event.startTime) === null || timeToMinutes(event.startTime) === DAY_END_MINUTES).map((event) => renderEvent(event))}
            {floatingTasks.length === 0 && !dayEvents.some(event => event.isAllDay || timeToMinutes(event.startTime) === null || timeToMinutes(event.startTime) === DAY_END_MINUTES) && <span className="text-[10px] text-muted-foreground">Drop a task here to assign this day</span>}
          </div>
        </div>

        <div
          className="app-glass-canvas relative bg-background/35"
          style={{ height: HOURS.length * HOUR_HEIGHT }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); void handleDropOnDay(event, dateId, bounds.top, bounds.height); }}
          title="Drop a task here to schedule it"
        >
          {HOURS.map((hour) => <div key={hour} className="pointer-events-none absolute inset-x-0 border-t border-border/45" style={{ top: hour * HOUR_HEIGHT, height: HOUR_HEIGHT }} />)}
          {isToday && <div className="pointer-events-none absolute inset-x-0 top-0 bg-muted-foreground/[0.035]" style={{ height: nowMinutes / 60 * HOUR_HEIGHT }} />}
          {sleepRanges.map(([start, end], index) => <div key={index} className="pointer-events-none absolute inset-x-0 z-[1] border-y border-indigo-400/20" style={{ top: start / 60 * HOUR_HEIGHT, height: (end - start) / 60 * HOUR_HEIGHT, backgroundImage: 'repeating-linear-gradient(135deg, rgba(129,140,248,0.16) 0px, rgba(129,140,248,0.16) 1px, transparent 1px, transparent 7px)' }}><button type="button" onClick={(event) => { event.stopPropagation(); setLocation('/settings?category=plannerTasks#sleep-block-settings'); }} className="pointer-events-auto absolute right-2 top-1 rounded-full bg-background/80 px-2 py-0.5 text-[9px] font-bold uppercase text-indigo-300/80 transition hover:bg-indigo-400/20 hover:text-indigo-200" aria-label="Open sleep block settings">Sleep settings →</button></div>)}
          <div className="pointer-events-none absolute inset-0 [&_button]:pointer-events-auto [&_a]:pointer-events-auto">
            {timelineItems.map(placement => placement.item.type === 'task'
              ? scheduledBlock(placement.item.value, placement)
              : placement.item.type === 'event' ? renderEvent(placement.item.value, placement)
              : placement.item.type === 'recorded' ? <RecordedTimeTile key={placement.key} placement={{ ...placement, item: placement.item.value }} style={timelineStyle(placement)} hourHeight={HOUR_HEIGHT} compact={compact} onOpen={openRecordedBlock} />
              : <ScheduleSegmentCard key={placement.key} segment={placement.item.value} hourHeight={HOUR_HEIGHT} horizontalStyle={{ left: timelineStyle(placement).left, width: timelineStyle(placement).width, right: 'auto', pointerEvents: 'auto' }} interactive={!compact} goalTitles={goals.filter((goal) => placement.item.type === 'segment' && placement.item.value.goalIds?.includes(goal.id)).map((goal) => goal.title)} onEdit={() => { setSelectedDate(date); setViewMode('day'); if (placement.item.type === 'segment') openSegmentModal(placement.item.value); }} onChange={(updates) => placement.item.type === 'segment' ? changeSegmentTime(placement.item.value, updates) : Promise.resolve()} onAction={(action) => { if (placement.item.type === 'segment') void handleSegmentAction(placement.item.value, action); }}>{floatingTasks.filter(task => placement.item.type === 'segment' && task.segmentId === placement.item.value.id).map(task => renderCalendarTask(task, true))}</ScheduleSegmentCard>)}
          </div>
          {isToday && <div ref={nowMarker} className="pointer-events-none absolute inset-x-0 z-[25] flex items-center" style={{ top: nowMinutes / 60 * HOUR_HEIGHT }}><span className="h-2.5 w-2.5 rounded-full bg-rose-500 shadow-[0_0_0_3px_rgba(244,63,94,0.25)]" /><span className="h-0.5 flex-1 bg-gradient-to-r from-rose-500 to-rose-500/40" /></div>}
        </div>
      </div>
    );
  };

  const headerLabel = viewMode === 'day'
    ? format(selectedDate, 'EEEE, MMMM d, yyyy')
    : viewMode === 'week'
      ? `${format(weekDays[0], 'MMM d')} – ${format(weekDays[6], 'MMM d, yyyy')}`
      : format(selectedDate, 'MMMM yyyy');
  return (
    <div className="workspace-page w-full">
      <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="mb-2 font-mono text-[10px] uppercase tracking-[.18em] text-primary">Schedule · {getISOWeek(selectedDate)}</div>
          <motion.h1 key={headerLabel} {...surfaceMotion()} className="font-serif text-3xl font-bold italic leading-tight tracking-tight sm:text-4xl">{headerLabel}</motion.h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Plan your days, place tasks on the timeline, and see how focused work adds up.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {chill && <div className="flex items-center gap-2 rounded-xl border border-teal-600/30 px-2 py-1 text-xs text-teal-800 dark:text-teal-200">
            <Coffee className="h-4 w-4" /><span>Break</span><strong className="font-mono"><ChillClock session={chill} /></strong>
            <button type="button" onClick={() => stopChill(Date.now(), chill.id)} className="rounded-lg px-2 py-1 font-semibold hover:bg-teal-600/10">End Break</button>
          </div>}
          <div className="app-glass-surface flex rounded-xl border border-border bg-card/70 p-1" role="group" aria-label="Schedule view">
            {(['day', 'week', 'month'] as ScheduleViewMode[]).map((mode) => (
              <button key={mode} type="button" onClick={() => setViewMode(mode)} aria-pressed={viewMode === mode}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold capitalize transition-all duration-200 ${viewMode === mode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                {mode}
                <kbd className={`hidden rounded px-1 py-0.5 font-mono text-[9px] leading-none sm:inline ${viewMode === mode ? 'bg-primary-foreground/15 text-primary-foreground/80' : 'bg-muted text-muted-foreground'}`}>
                  {mode[0].toUpperCase()}
                </kbd>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" className="h-10 bg-card/70"
              aria-current={selectedDateId === todayId ? 'date' : undefined} onClick={() => setSelectedDate(new Date())}>
              Today
            </Button>
            <button
              type="button"
              onClick={() => setSelectedDate((current) => addDays(current, -1))}
              aria-label="Previous day"
              title="Previous day"
              className="flex h-10 w-10 items-center justify-center rounded-[var(--app-radius-control)] border border-border bg-card/70 text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <DateJump date={selectedDate} onSelect={setSelectedDate} />
            <button
              type="button"
              onClick={() => setSelectedDate((current) => addDays(current, 1))}
              aria-label="Next day"
              title="Next day"
              className="flex h-10 w-10 items-center justify-center rounded-[var(--app-radius-control)] border border-border bg-card/70 text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <ChillSessionDialog anchorElement={chillOpener} session={editingChill} onClose={() => setEditingChill(null)} />
      {editingFocusSession && <EditSessionModal session={editingFocusSession} onClose={() => setEditingFocusSession(null)} onSave={editSession} onDelete={async (id) => { await deleteSession(id); setEditingFocusSession(null); }} />}
      <EventEditor open={Boolean(editingEvent)} event={editingEvent} initial={{ title: '', dateId: selectedDateId, startTime: '09:00', endTime: '09:30', isAllDay: false }} goals={goals} onClose={() => setEditingEvent(null)} onSave={async value => { if (editingEvent) await calendarEventState.editEvent(editingEvent.id, value); }} onDelete={editingEvent ? () => removeEvent(editingEvent.id) : undefined} />
      <SegmentModal isOpen={segmentModalOpen} segment={editingSegment} onSave={createSegment} onUpdate={updateSegment} onDelete={deleteSegment} availableHabits={savedHabits} availableGoals={goals} onClose={() => { setSegmentModalOpen(false); setEditingSegment(null); }} />
      <HabitTrackingModal isOpen={Boolean(trackingSegment)} title={trackingSegment?.name ?? 'Track block'} subtitle={trackingSegment ? `${trackingSegment.startTime}–${trackingSegment.endTime}` : undefined} habits={trackingSegment?.habits ?? []} historyLogs={historyLogs} dateId={selectedDateId} onUpdateState={async (habitId, state) => { if (trackingSegment) await updateHabitState(trackingSegment.id, habitId, state); }} tasks={trackingSegment ? selectedDayTasks.filter((task) => task.segmentId === trackingSegment.id) : undefined} onAddTask={trackingSegment ? async (values) => { await addTask({ dateId: selectedDateId, segmentId: trackingSegment.id, segmentName: trackingSegment.name, ...values }); } : undefined} onEditTask={(taskId, edits) => editTask(taskId, edits)} onToggleTask={toggleTaskStatus} onDeleteTask={deleteTask} trackingSegmentRange={trackingSegment ? { id: trackingSegment.id, name: trackingSegment.name, startTime: trackingSegment.startTime, endTime: trackingSegment.endTime } : undefined} notes={trackingSegment?.notes} onUpdateNotes={trackingSegment ? (notes) => updateSegment(trackingSegment.id, { notes }) : undefined} onClose={() => setTrackingSegmentId(null)} />

      <div className="grid min-w-0 gap-5">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-border app-panel-fill shadow-xl shadow-black/10">
          {(viewMode === 'day' || viewMode === 'week') && (
            <div key={`${viewMode}-${selectedDateId}`} className="animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none">
              <div className="app-glass-surface flex flex-wrap items-center justify-between gap-3 border-b border-border/50 bg-background/65 px-4 py-3 surface-tint">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">{viewMode === 'day' ? 'Daily Timeline' : 'Weekly Timeline'}</p>
                  <p className="text-xs text-muted-foreground">Drag tasks to a time. Use Add task to create a task.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(viewMode === 'day' ? selectedDateId === todayId : weekDateIds.includes(todayId)) &&
                    <Button type="button" variant="outline" size="sm" onClick={() => nowMarker.current?.scrollIntoView({
                      block: 'center', inline: 'nearest', behavior: settings.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                    })}>Now</Button>}
                  {viewMode === 'day' && <>
                    <button type="button" onClick={() => setLocation(`/tasks?date=${selectedDateId}`)} className="inline-flex h-10 items-center rounded-xl border border-border bg-card/70 px-3 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-primary/10">Open day in Tasks</button>
                    <button type="button" onClick={() => templatesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="inline-flex h-10 items-center rounded-xl border border-border bg-card/70 px-3 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-primary/10">Templates</button>
                    <button type="button" onClick={() => openSegmentModal()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-card/70 px-3 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-primary/10"><CalendarClock className="h-4 w-4" /> Add segment</button>
                    <button type="button" onClick={() => setLocation('/daily-blocks')} className="inline-flex h-10 items-center rounded-xl border border-border bg-card/70 px-3 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-primary/10">Manage blocks</button>
                  </>}
                </div>
              </div>
              <div className={`app-glass-canvas bg-background/45 surface-tint ${viewMode === 'week' ? 'overflow-x-auto' : ''}`}>
                <div
                  className="grid"
                  style={{
                    minWidth: viewMode === 'week' ? 1340 : 0,
                    gridTemplateColumns: viewMode === 'week' ? '80px repeat(7, minmax(180px, 1fr))' : '80px minmax(0, 1fr)',
                  }}
                >
                  <div className="app-glass-surface sticky left-0 z-40 border-r border-border/55 bg-background/90 surface-tint transition-[height] duration-300 ease-out motion-reduce:transition-none" style={{ height: 80 + allDayHeight + HOURS.length * HOUR_HEIGHT }}>
                    <div className="app-glass-surface sticky top-0 z-10 flex h-20 items-center justify-center border-b border-border/55 bg-background/95 px-2 text-center text-[10px] font-bold uppercase tracking-[.12em] text-muted-foreground">Time</div>
                    <div className="flex items-start justify-center border-b border-border/55 px-1 py-2 transition-[height] duration-300 ease-out motion-reduce:transition-none" style={{ height: allDayHeight }}><button type="button" aria-expanded={dayTasksExpanded} aria-controls={(viewMode === 'week' ? weekDateIds : [selectedDateId]).map(id => `schedule-shelf-${id}`).join(' ')} onClick={() => setDayTasksExpanded(value => !value)} className="flex items-center gap-1 rounded px-1 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground hover:bg-primary/10 hover:text-foreground"><ChevronDown className={`h-3 w-3 shrink-0 transition-transform ${dayTasksExpanded ? '' : '-rotate-90'}`} />All Day</button></div>
                    <div className="pointer-events-none absolute inset-x-0 transition-[top] duration-300 ease-out motion-reduce:transition-none" style={{ top: 80 + allDayHeight, height: HOURS.length * HOUR_HEIGHT }}>
                      {HOURS.map((hour) => (
                        <div key={hour} className="pointer-events-auto absolute inset-x-0 flex h-7 items-start justify-center text-[10px] font-semibold text-muted-foreground" style={{ top: hour * HOUR_HEIGHT }} onDragOver={viewMode === 'day' ? (event) => event.preventDefault() : undefined} onDrop={viewMode === 'day' ? (event) => { void handleDropOnHour(event, selectedDateId, hour); } : undefined} title={viewMode === 'day' ? `Drop to schedule at ${String(hour).padStart(2, '0')}:00` : undefined}>
                          <span className="-translate-y-1/2 rounded bg-background/80 px-1">{String(hour).padStart(2, '0')}:00</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {(viewMode === 'week' ? weekDays : [selectedDate]).map((date) => renderTimelineColumn(date, viewMode === 'week'))}
                </div>
              </div>
            </div>
          )}

          {viewMode === 'day' && <div className="px-3 pt-3"><PlanningFeedback tasks={selectedDayTasks} dateId={selectedDateId} /></div>}

          {viewMode === 'month' && (
            <div key={`${viewMode}-${selectedDateId}`} className="p-3 sm:p-5 animate-in fade-in slide-in-from-bottom-1 duration-200">
              <div className="grid grid-cols-7 border-b border-border pb-2 text-center font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <span key={day}>{day}</span>)}</div>
              <div className="grid grid-cols-7 gap-1 pt-2">
                {monthDays.map((day) => {
                  const dateId = toDateId(day);
                  const tasks = (tasksByDate[dateId] ?? []).filter((task) => task.status !== 'dropped');
                  const sessionsToday = sessionsByDate[dateId] ?? [];
                  const focused = Math.round(sessionsToday.reduce((sum, session) => sum + session.durationSeconds, 0) / 60);
                  const chillSeconds = totalChillSeconds(chillSessions, ...calendarDayBounds(dateId));
                  const selectedMonth = isSameMonth(day, selectedDate);
                  return (
                    <button type="button" key={dateId} onClick={() => { setSelectedDate(day); setViewMode('day'); }} className={`flex min-h-24 flex-col items-start gap-1 rounded-xl border p-2 text-left transition sm:min-h-32 ${dateId === todayId ? 'border-primary/60 bg-primary/10' : 'border-transparent hover:border-border hover:bg-muted/25'} ${selectedMonth ? '' : 'opacity-40'}`}>
                      <span className={`font-mono text-[11px] ${dateId === todayId ? 'font-bold text-primary' : ''}`}>{format(day, 'd')}</span>
                      {tasks.slice(0, 3).map((task) => <span key={task.id} className={`task-title w-full rounded-md px-1.5 py-0.5 text-[9px] ${task.status === 'finished' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 line-through' : 'bg-primary/10 text-primary'}`}>{task.status === 'finished' ? '✓ ' : task.recurrence ? '↻ ' : ''}{task.title}</span>)}
                      {tasks.length > 3 && <span className="text-[9px] text-muted-foreground">+{tasks.length - 3} more</span>}
                      {tasks.length > 0 && <span className="text-[9px] text-muted-foreground">{tasks.filter((task) => task.status === 'finished').length}/{tasks.length} done</span>}
                      {(eventsByDate[dateId] ?? []).slice(0, 2).map((event) => <span key={event.id} className="w-full truncate rounded-md bg-sky-400/15 px-1.5 py-0.5 text-[9px] text-sky-300">{event.isAllDay ? 'All day' : event.startTime} · {event.title}</span>)}
                      {(segmentsByDate[dateId] ?? []).slice(0, 2).map((segment) => <span key={segment.id} className="w-full truncate rounded-md bg-amber-300/15 px-1.5 py-0.5 text-[9px] text-amber-200">{segment.startTime} · {segment.name}</span>)}
                      {chillSeconds > 0 && <span className="font-mono text-[9px] text-teal-700 dark:text-teal-300">{chillSeconds < 60 ? `${chillSeconds}s` : formatMinutes(Math.floor(chillSeconds / 60))} break</span>}
                      {focused > 0 && <span className="mt-auto font-mono text-[9px] text-emerald-300">{formatMinutes(focused)} focus</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <aside aria-label="Recorded time summary" className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
          <section className="min-w-0 rounded-2xl border border-border app-panel-fill p-4">
            <div className="mb-3 flex items-start justify-between gap-2"><div><h2 className="font-semibold">This week</h2><p className="mt-0.5 text-[10px] text-muted-foreground">Focus time / 8h daily goal</p></div><span className="font-mono text-[10px] text-muted-foreground">{format(weekDays[0], 'MMM d')}–{format(weekDays[6], 'MMM d')}</span></div>
            <div className="space-y-3">
              {weekDays.slice(0, 7).map((day) => {
                const dateId = toDateId(day);
                const minutes = focusedMinutes(dateId);
                const percent = Math.min(100, (minutes / DAILY_CAPACITY_MINUTES) * 100);
                return <button type="button" key={dateId} onClick={() => { setSelectedDate(day); setViewMode('day'); }} className="w-full text-left" aria-label={`${format(day, 'EEEE, MMMM d')}: ${formatMinutes(minutes)} focused of 8h target`}>
                  <span className="mb-1 flex justify-between text-[11px]"><span className={dateId === todayId ? 'font-semibold text-primary' : 'text-muted-foreground'}>{format(day, 'EEE, MMM d')}</span><span className="font-mono text-[10px]">{formatMinutes(minutes)} / 8h</span></span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className={`block h-full rounded-full transition-[width] duration-500 ease-out ${minutes >= DAILY_CAPACITY_MINUTES ? 'bg-emerald-400' : 'bg-primary'}`} style={{ width: `${percent}%` }} /></span>
                </button>;
              })}
            </div>
          </section>
          <section className="min-w-0 rounded-2xl border border-border app-panel-fill p-4">
            <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><Timer className="h-4 w-4 text-emerald-300" />Focus</h2><span className="font-mono text-xs">{formatMinutes(totalFocusMinutes)}</span></div>
            <p className="text-xs leading-relaxed text-muted-foreground">Completed Focus sessions appear on the selected day and contribute to your Today and Analysis views.</p>
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-sm"><span className="flex items-center gap-2 font-semibold"><Coffee className="h-4 w-4 text-teal-600 dark:text-teal-300" />Break</span><span className="font-mono text-xs">{selectedChillSeconds < 60 && selectedChillSeconds > 0 ? `${selectedChillSeconds}s` : formatMinutes(Math.floor(selectedChillSeconds / 60))}</span></div>
            {chillSessions.filter(session => totalChillSeconds([session], ...calendarDayBounds(selectedDateId)) > 0).map(session => <button key={session.id} type="button" onClick={event => { setChillOpener(event.currentTarget); if (isCurrentCycleBreak(session, activeSession)) setLocation('/focus'); else setEditingChill(session); }} className="mt-1 flex w-full justify-between gap-2 rounded-md px-1 py-1 text-left text-xs text-muted-foreground hover:bg-muted"><span>{format(new Date(session.startedAt), 'HH:mm')}–{format(new Date(session.endedAt), 'HH:mm')}</span><span>{session.durationSeconds < 60 ? `${session.durationSeconds}s` : formatMinutes(Math.floor(session.durationSeconds / 60))}</span></button>)}
          </section>
        </aside>
      </div>
      {viewMode === 'day' && <div ref={templatesRef} className="mt-6 scroll-mt-6 rounded-2xl border border-border/60 app-panel-fill p-4 sm:p-6"><HabitTemplatesPanel dateId={selectedDateId} /></div>}
      <TaskInspectorDrawer task={inspectingTask} isOpen={Boolean(inspectingTask)} onClose={() => setInspectingTask(null)} />
    </div>
  );
}
