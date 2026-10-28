import { useWallClock } from "@/hooks/useWallClock";
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  addDays, addMonths, addWeeks, eachDayOfInterval, endOfMonth, endOfWeek,
  format, getISOWeek, isSameMonth, parseISO, startOfMonth, startOfWeek,
  subMonths,
} from 'date-fns';
import {
  CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, Play, RefreshCw, Timer, Upload, Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocation } from 'wouter';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { getTodayId, useHabits, useScheduleSegments } from '@/hooks/useHabits';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { SegmentTask } from '@/types/tasks';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { getSessionFocusDayId } from '@/utils/focusTime';
import { useSettings } from '@/context/SettingsContext';
import { CalendarEvent, useCalendarEvents } from '@/hooks/useCalendarEvents';
import { useGoogleCalendarSync } from '@/hooks/useGoogleCalendarSync';
import { isTypingTarget, shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { SegmentModal } from '@/components/SegmentModal';
import { useGoals } from '@/hooks/useGoals';
import { HabitTrackingModal } from '@/components/HabitTrackingModal';
import { ScheduleSegmentCard } from '@/components/schedule/ScheduleSegmentCard';
import { HabitTemplatesPanel } from '@/pages/habit-templates';
import type { TimeSegment } from '@/types/habits';
import { readTextDocumentFromUser } from '@/lib/platform/files';
import { parseIcsCalendar } from '@/utils/icsImport';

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
  const [dayTasksExpanded, setDayTasksExpanded] = useState(true);
  const [segmentModalOpen, setSegmentModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<TimeSegment | null>(null);
  const [trackingSegmentId, setTrackingSegmentId] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [importingCalendar, setImportingCalendar] = useState(false);
  const [removingCalendarId, setRemovingCalendarId] = useState<string | null>(null);
  const [confirmingCalendarRemoval, setConfirmingCalendarRemoval] = useState<string | null>(null);
  const [confirmingGoogleDisconnect, setConfirmingGoogleDisconnect] = useState(false);
  const timelineScrollRef = React.useRef<HTMLDivElement>(null);
  const dayTaskShelfRef = React.useRef<HTMLDivElement>(null);
  const templatesRef = React.useRef<HTMLDivElement>(null);
  const clock = new Date(useWallClock());
  const nowMinutes = clock.getHours() * 60 + clock.getMinutes();
  const [, setLocation] = useLocation();
  const { sessions } = useFocusSessions();
  const { allTasks, addTask, editTask, deleteTask, toggleTaskStatus } = useTasks();
  const { categories } = useCategories();
  const { settings } = useSettings();
  const calendarEventState = useCalendarEvents();
  const { events, loading: calendarEventsLoading, removeEvent, replaceImportedCalendar, removeImportedCalendar } = calendarEventState;
  const googleCalendar = useGoogleCalendarSync(calendarEventState);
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
  const { segments: selectedDaySegments, allDayHabits, segmentTemplates, dayTemplates, historyLogs, createSegment, updateSegment, deleteSegment, duplicateSegment, splitSegment, moveSegmentToTomorrow, saveSegmentTemplate, updateHabitState } = useHabits(selectedDateId);
  const trackingSegment = selectedDaySegments.find((segment) => segment.id === trackingSegmentId) ?? null;
  const savedHabits = useMemo(() => Array.from(new Map([
    ...allDayHabits,
    ...selectedDaySegments.flatMap((segment) => segment.habits),
    ...segmentTemplates.flatMap((template) => template.habits),
    ...dayTemplates.flatMap((template) => [...(template.allDayHabits ?? []), ...template.segments.flatMap((segment) => segment.habits)]),
  ].map((habit) => [habit.id, habit])).values()), [allDayHabits, selectedDaySegments, segmentTemplates, dayTemplates]);

  const tasksByDate = useMemo(() => {
    const result: Record<string, SegmentTask[]> = {};
    for (const task of allTasks) {
      if (!task.dateId || task.dateId === 'inbox') continue;
      (result[task.dateId] ??= []).push(task);
    }
    return result;
  }, [allTasks]);
  const eventsByDate = useMemo(() => {
    const result: Record<string, CalendarEvent[]> = {};
    for (const event of events) (result[event.dateId] ??= []).push(event);
    return result;
  }, [events]);
  const selectedDayTasks = (tasksByDate[selectedDateId] ?? []).filter((task) => task.status !== 'dropped');
  const selectedDayEvents = eventsByDate[selectedDateId] ?? [];
  const importedCalendars = useMemo(() => {
    const calendars = new Map<string, { id: string; name: string; eventCount: number }>();
    for (const event of events) {
      if (event.source !== 'ics' || !event.sourceCalendarId) continue;
      const current = calendars.get(event.sourceCalendarId) ?? {
        id: event.sourceCalendarId,
        name: event.sourceCalendarName || 'Imported calendar',
        eventCount: 0,
      };
      current.eventCount += 1;
      calendars.set(event.sourceCalendarId, current);
    }
    return [...calendars.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [events]);
  const allDayHeight = viewMode === 'day'
    ? dayTasksExpanded ? Math.max(96, 52 + selectedDayTasks.length * 54 + selectedDayEvents.length * 36) : 48
    : WEEK_ALL_DAY_HEIGHT;
  useEffect(() => {
    if (viewMode === 'month') return;
    const frame = window.requestAnimationFrame(() => {
      const scroller = timelineScrollRef.current;
      if (!scroller) return;
      const showingToday = viewMode === 'day' ? selectedDateId === todayId : weekDateIds.includes(todayId);
      const targetHour = showingToday ? nowMinutes / 60 : 8;
      scroller.scrollTop = Math.max(0, 80 + allDayHeight + targetHour * HOUR_HEIGHT - scroller.clientHeight / 3);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [viewMode, selectedDateId, todayId, weekDateIds]);

  useEffect(() => {
    if (viewMode !== 'day' || !window.ResizeObserver) return;
    const shelf = dayTaskShelfRef.current;
    const scroller = timelineScrollRef.current;
    if (!shelf || !scroller) return;

    let previousHeight = shelf.getBoundingClientRect().height;
    const observer = new ResizeObserver(() => {
      const nextHeight = shelf.getBoundingClientRect().height;
      const delta = nextHeight - previousHeight;
      const oldHeight = previousHeight;
      previousHeight = nextHeight;
      if (Math.abs(delta) < 0.5) return;
      // Keep the same hour under the user's eyes as the shelf opens or closes.
      if (scroller.scrollTop >= 80 + oldHeight - 4) scroller.scrollTop += delta;
    });
    observer.observe(shelf);
    return () => observer.disconnect();
  }, [viewMode, selectedDateId]);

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
  const totalFocusMinutes = focusedMinutes(selectedDateId);
  const plannedMinutes = (dateId: string) => (tasksByDate[dateId] ?? [])
    .filter((task) => task.status !== 'dropped')
    .reduce((sum, task) => sum + (task.estimatedMinutes ?? 0), 0);

  const openEventEditor = (event: CalendarEvent) => {
    setSelectedDate(parseISO(event.dateId));
    setViewMode('day');
    setEditingEvent(event);
    setEditingSegment({ id: event.id, name: event.title, startTime: event.startTime, endTime: event.endTime, notes: event.notes, habits: [], goalIds: [], createdAt: event.createdAt });
    setSegmentModalOpen(true);
  };
  const importCalendarFile = async () => {
    if (importingCalendar || calendarEventsLoading) return;
    setImportingCalendar(true);
    try {
      const file = await readTextDocumentFromUser('.ics,text/calendar,text/plain', { name: 'iCalendar file', extensions: ['ics'] });
      if (!file) return;
      const imported = parseIcsCalendar(file.text, file.name);
      const result = await replaceImportedCalendar(imported.sourceId, imported.events);
      const visibleCount = imported.events.length;
      toast.success(`${imported.calendarName}: ${visibleCount} event${visibleCount === 1 ? '' : 's'} ${result.queuedForSync ? 'saved offline and queued to sync' : 'imported'}`);
      if (imported.warnings.length) {
        toast.info(imported.warnings.slice(0, 2).join(' '), { duration: 7000 });
      }
      if (result.removed) toast.info(`${result.removed} event${result.removed === 1 ? '' : 's'} removed from the updated calendar snapshot.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The calendar could not be imported');
    } finally {
      setImportingCalendar(false);
    }
  };

  const deleteImportedCalendar = async (calendarId: string, calendarName: string) => {
    if (confirmingCalendarRemoval !== calendarId) {
      setConfirmingCalendarRemoval(calendarId);
      return;
    }
    setRemovingCalendarId(calendarId);
    try {
      const result = await removeImportedCalendar(calendarId);
      toast.success(`${calendarName} ${result.queuedForSync ? 'removal queued to sync' : 'removed'} (${result.count} event${result.count === 1 ? '' : 's'})`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The imported calendar could not be removed');
    } finally {
      setRemovingCalendarId(null);
      setConfirmingCalendarRemoval(null);
    }
  };

  const renderEvent = (event: CalendarEvent, onTimeline = false) => {
    if (onTimeline && event.isAllDay) return null;
    const start = timeToMinutes(event.startTime) ?? 0;
    const end = timeToMinutes(event.endTime) ?? start + 30;
    const color = eventColor(event.id);
    const timeLabel = event.isAllDay ? 'All day' : event.startTime;
    const content = <><CalendarClock className="h-3 w-3 shrink-0" /><span className="truncate">{timeLabel ? `${timeLabel} · ` : ''}{event.title}</span></>;
    const className = `z-20 flex min-w-0 shrink-0 items-center gap-1.5 overflow-hidden rounded-lg border px-2 py-1 text-left text-[10px] font-medium shadow-sm ${onTimeline ? 'absolute left-1 right-1' : 'w-full'} ${event.source ? 'cursor-default' : 'hover:brightness-110'}`;
    const style = { borderColor: color.border, backgroundColor: color.background, color: color.text, ...(onTimeline ? { top: start / 60 * HOUR_HEIGHT, height: Math.max(25, (end - start) / 60 * HOUR_HEIGHT) } : {}) };
    if (event.source) return <div key={event.id} className={className} style={style} title={event.notes || event.title}>{content}</div>;
    return <button key={event.id} type="button" onClick={(click) => { click.stopPropagation(); openEventEditor(event); }} className={`${className} hover:brightness-110`} style={style}>{content}</button>;
  };

  const handleDropOnDay = async (event: React.DragEvent<HTMLElement>, dateId: string, top: number, height: number) => {
    event.preventDefault();
    const taskId = event.dataTransfer.getData('text/plain');
    const task = allTasks.find((item) => item.id === taskId);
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
    if (!taskId || !allTasks.some((task) => task.id === taskId)) return;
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
    if (!taskId || !allTasks.some((task) => task.id === taskId)) return;
    try {
      await editTask(taskId, { dateId, isInbox: false, scheduledTime: '', segmentId: '', segmentName: '' });
      toast.success('Task moved to this day without a time');
    } catch {
      toast.error('Could not move this task');
    }
  };

  const handleToggleTask = async (taskId: string) => {
    try {
      await toggleTaskStatus(taskId);
    } catch {
      toast.error('Could not update task status');
    }
  };

  const renderCalendarTask = (task: SegmentTask, compact = false) => {
    const category = categories.find((item) => item.id === task.categoryId);
    return (
      <button
        key={task.id}
        type="button"
        draggable
        onDragStart={(event) => event.dataTransfer.setData('text/plain', task.id)}
        onClick={(event) => { event.stopPropagation(); setInspectingTask(task); }}
        className={`group flex min-h-[43px] w-full shrink-0 items-start gap-2 overflow-hidden rounded-lg border px-2 py-1.5 text-left text-xs transition hover:brightness-110 ${task.status === 'finished' ? 'opacity-60' : ''}`}
        style={{
          borderColor: category?.color || 'rgba(167,123,243,.55)',
          backgroundColor: category?.color ? `${category.color}26` : 'rgba(167,123,243,.16)',
          color: 'var(--foreground)',
        }}
        aria-label={`${task.title}${task.scheduledTime ? ` at ${task.scheduledTime}` : ''}`}
      >
        <span className="mt-0.5 inline-flex shrink-0" onClick={(event) => event.stopPropagation()}>
          <span
            role="checkbox"
            aria-checked={task.status === 'finished'}
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); void handleToggleTask(task.id); } }}
            onClick={() => void handleToggleTask(task.id)}
            className={`flex ${compact ? 'h-3 w-3' : 'h-4 w-4'} items-center justify-center rounded border ${task.status === 'finished' ? 'border-primary bg-primary text-primary-foreground' : 'border-current/50'}`}
          >{task.status === 'finished' && <Check className="h-3 w-3" />}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-medium ${task.status === 'finished' ? 'line-through' : ''}`}>{task.scheduledTime && !compact && <span className="mr-1.5 font-mono text-[10px] text-primary/80">{task.scheduledTime}</span>}{task.title}</span>
          {!compact && (category || task.estimatedMinutes || task.priority) && (
            <span className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] opacity-80">
              {task.priority && <span className="font-mono">P{task.priority}</span>}
              {task.priority && category && <span aria-hidden="true">·</span>}
              {category && <span>{category.name}</span>}
              {category && task.estimatedMinutes && <span aria-hidden="true">·</span>}
              {task.estimatedMinutes ? formatMinutes(task.estimatedMinutes) : null}
            </span>
          )}
        </span>
      </button>
    );
  };

  const scheduledBlock = (task: SegmentTask, hourHeight = HOUR_HEIGHT) => {
    const startMinute = timeToMinutes(task.scheduledTime) ?? DAY_START_MINUTES;
    const top = ((startMinute - DAY_START_MINUTES) / 60) * hourHeight;
    const duration = Math.max(30, task.estimatedMinutes ?? 45);
    const height = Math.max(38, (duration / 60) * hourHeight);
    return (
      <div
        key={task.id}
        className="absolute left-1 right-1 z-10 overflow-hidden rounded-lg"
        style={{ top: `${Math.max(0, top)}px`, height: `${Math.min(height, HOUR_HEIGHT * 4)}px` }}
      >
        {renderCalendarTask(task)}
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

  const renderTimelineColumn = (date: Date, compact: boolean) => {
    const dateId = toDateId(date);
    const tasks = (tasksByDate[dateId] ?? []).filter((task) => task.status !== 'dropped');
    const floatingTasks = tasks.filter((task) => !task.scheduledTime);
    const timedTasks = tasks.filter((task) => Boolean(task.scheduledTime));
    const daySegments = compact ? segmentsByDate[dateId] ?? [] : selectedDaySegments;
    const dayEvents = eventsByDate[dateId] ?? [];
    const dayFocus = sessionsByDate[dateId] ?? [];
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
          className={`sticky top-0 z-30 flex h-20 w-full flex-col items-start justify-center border-b border-border/55 px-3 text-left backdrop-blur-xl transition-colors hover:bg-primary/10 ${isToday ? 'bg-primary/15' : 'bg-card/95'}`}
        >
          <span className={`text-[10px] font-bold uppercase tracking-[.15em] ${isToday ? 'text-primary' : 'text-muted-foreground'}`}>{format(date, 'EEEE')}</span>
          <span className="mt-0.5 flex w-full items-baseline justify-between gap-2">
            <span className="font-serif text-lg font-semibold text-foreground">{format(date, 'MMM d')}</span>
            <span className={`truncate text-[10px] font-medium ${minutes > DAILY_CAPACITY_MINUTES ? 'text-rose-400' : 'text-muted-foreground'}`}>{formatMinutes(minutes)} planned</span>
          </span>
          {!compact && <span className="mt-0.5 text-[10px] text-muted-foreground">{formatMinutes(Math.round(dayFocus.reduce((sum, session) => sum + session.durationSeconds, 0) / 60))} focused · {tasks.filter((task) => task.status === 'finished').length}/{tasks.length} done</span>}
        </button>

        <div
          ref={compact ? undefined : dayTaskShelfRef}
          className={`flex flex-col gap-1.5 border-b border-border/55 bg-background/35 p-2.5 ${compact ? 'overflow-y-auto' : 'overflow-hidden transition-[height] duration-300 ease-out motion-reduce:transition-none'}`}
          style={{ height: compact ? WEEK_ALL_DAY_HEIGHT : allDayHeight }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { void handleDropOnDate(event, dateId); }}
        >
          <div className="flex items-center justify-between gap-2">
            {compact ? <span className="text-[10px] font-bold uppercase tracking-[.13em] text-muted-foreground">Unscheduled · {floatingTasks.length}</span> : <button type="button" aria-expanded={dayTasksExpanded} aria-controls="schedule-day-tasks" onClick={() => setDayTasksExpanded((value) => !value)} className="flex min-w-0 items-center gap-1.5 rounded-lg px-1 py-1 text-[10px] font-bold uppercase tracking-[.13em] text-muted-foreground transition hover:bg-primary/10 hover:text-foreground"><ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${dayTasksExpanded ? '' : '-rotate-90'}`} />Tasks · {tasks.length}</button>}
          </div>
          <div id={compact ? undefined : 'schedule-day-tasks'} aria-hidden={!compact && !dayTasksExpanded} ref={compact ? undefined : (node) => { if (node) node.inert = !dayTasksExpanded; }} className={`flex min-h-0 flex-col gap-1.5 ${compact ? '' : `transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${dayTasksExpanded ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0 pointer-events-none'}`}`}>
            {(compact ? floatingTasks : tasks).map((task) => renderCalendarTask(task, compact))}
            {dayEvents.map((event) => renderEvent(event))}
            {tasks.length === 0 && dayEvents.length === 0 && <span className="text-[10px] text-muted-foreground">Drop a task here to assign this day</span>}
          </div>
        </div>

        <div
          className="relative bg-background/35"
          style={{ height: HOURS.length * HOUR_HEIGHT }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); void handleDropOnDay(event, dateId, bounds.top, bounds.height); }}
          title="Drop a task here to schedule it"
        >
          {HOURS.map((hour) => <div key={hour} className="pointer-events-none absolute inset-x-0 border-t border-border/45" style={{ top: hour * HOUR_HEIGHT, height: HOUR_HEIGHT }} />)}
          {isToday && <div className="pointer-events-none absolute inset-x-0 top-0 bg-muted-foreground/[0.035]" style={{ height: nowMinutes / 60 * HOUR_HEIGHT }} />}
          {sleepRanges.map(([start, end], index) => <div key={index} className="pointer-events-none absolute inset-x-0 z-[1] border-y border-indigo-400/20" style={{ top: start / 60 * HOUR_HEIGHT, height: (end - start) / 60 * HOUR_HEIGHT, backgroundImage: 'repeating-linear-gradient(135deg, rgba(129,140,248,0.16) 0px, rgba(129,140,248,0.16) 1px, transparent 1px, transparent 7px)' }}><button type="button" onClick={(event) => { event.stopPropagation(); setLocation('/settings?category=plannerTasks#sleep-block-settings'); }} className="pointer-events-auto absolute right-2 top-1 rounded-full bg-background/80 px-2 py-0.5 text-[9px] font-bold uppercase text-indigo-300/80 transition hover:bg-indigo-400/20 hover:text-indigo-200" aria-label="Open sleep block settings">Sleep settings →</button></div>)}
          {daySegments.map((segment) => {
            const minute = timeToMinutes(segment.startTime);
            if (minute === null) return null;
            const linkedTasks = floatingTasks.filter((task) => task.segmentId === segment.id);
            return <ScheduleSegmentCard key={segment.id} segment={segment} hourHeight={HOUR_HEIGHT} interactive={!compact} goalTitles={goals.filter((goal) => segment.goalIds?.includes(goal.id)).map((goal) => goal.title)} onEdit={() => { setSelectedDate(date); setViewMode('day'); openSegmentModal(segment); }} onChange={(updates) => changeSegmentTime(segment, updates)} onAction={(action) => { void handleSegmentAction(segment, action); }}>{linkedTasks.map((task) => renderCalendarTask(task, true))}</ScheduleSegmentCard>;
          })}
          {timedTasks.map((task) => scheduledBlock(task))}
          {dayEvents.map((event) => renderEvent(event, true))}
          {dayFocus.map((session) => {
            const start = parseISO(session.startedAt);
            if (Number.isNaN(start.getTime())) return null;
            const minute = start.getHours() * 60 + start.getMinutes();
            return <div key={session.id} className="pointer-events-none absolute left-2 right-2 z-[6] truncate rounded-xl border border-emerald-300/30 bg-emerald-300/15 px-2 py-1 font-mono text-[10px] text-emerald-200 backdrop-blur-sm" style={{ top: minute / 60 * HOUR_HEIGHT + 3, height: 27 }}>{format(start, 'HH:mm')} · {session.taskTitle || 'Focus session'}</div>;
          })}
          {isToday && <div className="pointer-events-none absolute inset-x-0 z-20 flex items-center" style={{ top: nowMinutes / 60 * HOUR_HEIGHT }}><span className="h-2.5 w-2.5 rounded-full bg-rose-500 shadow-[0_0_0_3px_rgba(244,63,94,0.25)]" /><span className="h-0.5 flex-1 bg-gradient-to-r from-rose-500 to-rose-500/40" /></div>}
        </div>
      </div>
    );
  };

  const headerLabel = viewMode === 'day'
    ? format(selectedDate, 'EEEE, MMMM d, yyyy')
    : viewMode === 'week'
      ? `${format(weekDays[0], 'MMM d')} – ${format(weekDays[6], 'MMM d, yyyy')}`
      : format(selectedDate, 'MMMM yyyy');
  const isCurrentCalendarView = viewMode === 'day'
    ? selectedDateId === todayId
    : viewMode === 'week'
      ? weekDateIds.includes(todayId)
      : isSameMonth(selectedDate, new Date());
  const googleCalendarEventCount = events.filter((event) => event.source === 'google').length;
  const googleLastSyncedLabel = googleCalendar.connection?.lastSyncedAt && Number.isFinite(new Date(googleCalendar.connection.lastSyncedAt).getTime())
    ? format(new Date(googleCalendar.connection.lastSyncedAt), 'MMM d, h:mm a')
    : null;
  const googleSyncButtonLabel = googleCalendar.status === 'syncing'
    ? 'Syncing…'
    : googleCalendar.connection
      ? googleCalendar.status === 'connected' ? 'Sync now' : 'Reconnect to sync'
      : 'Connect Google Calendar';

  return (
    <div className="mx-auto w-full max-w-[1680px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="mb-2 font-mono text-[10px] uppercase tracking-[.18em] text-primary">Schedule · {getISOWeek(selectedDate)}</div>
          <motion.h1 key={headerLabel} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="font-serif text-3xl font-bold italic leading-tight tracking-tight sm:text-4xl">{headerLabel}</motion.h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Plan your days, place tasks on the timeline, and see how focused work adds up.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => { void importCalendarFile(); }} disabled={importingCalendar || calendarEventsLoading} className="inline-flex h-10 items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-400/10 px-3 text-xs font-semibold text-sky-200 transition hover:bg-sky-400/20 disabled:cursor-wait disabled:opacity-60">
            <Upload className="h-3.5 w-3.5" /> {importingCalendar ? 'Importing…' : calendarEventsLoading ? 'Loading calendars…' : 'Import .ics'}
          </button>
          <div className="flex rounded-xl border border-border bg-card/70 p-1" role="group" aria-label="Schedule view">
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
          {!isCurrentCalendarView && <button type="button" onClick={() => setSelectedDate(new Date())} className="h-10 rounded-xl border border-border bg-card/70 px-4 text-xs font-semibold hover:bg-muted">Today</button>}
        </div>
      </div>

      <SegmentModal isOpen={segmentModalOpen} segment={editingSegment} onSave={createSegment} onUpdate={async (id, updates) => {
        if (editingEvent?.id === id) {
          await createSegment({ name: updates.name ?? editingEvent.title, startTime: updates.startTime ?? editingEvent.startTime, endTime: updates.endTime ?? editingEvent.endTime, notes: updates.notes ?? editingEvent.notes, habits: updates.habits ?? [], goalIds: updates.goalIds ?? [], endsNextDay: updates.endsNextDay });
          await removeEvent(id);
        } else await updateSegment(id, updates);
      }} onDelete={async (id) => { if (editingEvent?.id === id) await removeEvent(id); else await deleteSegment(id); }} availableHabits={savedHabits} availableGoals={goals} onClose={() => { setSegmentModalOpen(false); setEditingSegment(null); setEditingEvent(null); }} />
      <HabitTrackingModal isOpen={Boolean(trackingSegment)} title={trackingSegment?.name ?? 'Track block'} subtitle={trackingSegment ? `${trackingSegment.startTime}–${trackingSegment.endTime}` : undefined} habits={trackingSegment?.habits ?? []} historyLogs={historyLogs} dateId={selectedDateId} onUpdateState={async (habitId, state) => { if (trackingSegment) await updateHabitState(trackingSegment.id, habitId, state); }} tasks={trackingSegment ? selectedDayTasks.filter((task) => task.segmentId === trackingSegment.id) : undefined} onAddTask={trackingSegment ? async (values) => { await addTask({ dateId: selectedDateId, segmentId: trackingSegment.id, segmentName: trackingSegment.name, ...values }); } : undefined} onEditTask={(taskId, edits) => editTask(taskId, edits)} onToggleTask={toggleTaskStatus} onDeleteTask={deleteTask} trackingSegmentRange={trackingSegment ? { id: trackingSegment.id, name: trackingSegment.name, startTime: trackingSegment.startTime, endTime: trackingSegment.endTime } : undefined} notes={trackingSegment?.notes} onUpdateNotes={trackingSegment ? (notes) => updateSegment(trackingSegment.id, { notes }) : undefined} onClose={() => setTrackingSegmentId(null)} />

      <div className="grid min-w-0 gap-5 2xl:grid-cols-[minmax(0,1fr)_290px]">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card/70 shadow-xl shadow-black/10">
          {(viewMode === 'day' || viewMode === 'week') && (
            <div key={`${viewMode}-${selectedDateId}`} className="animate-in fade-in slide-in-from-bottom-1 duration-200">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 bg-background/65 px-4 py-3 backdrop-blur-xl">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">{viewMode === 'day' ? 'Daily Timeline' : 'Weekly Timeline'}</p>
                  <p className="text-xs text-muted-foreground">Drag tasks to a time. Use Add task to create a task.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {viewMode === 'day' && <>
                    <button type="button" onClick={() => templatesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="inline-flex h-10 items-center rounded-xl border border-border bg-card/70 px-3 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-primary/10">Templates</button>
                    <button type="button" onClick={() => openSegmentModal()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-card/70 px-3 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-primary/10"><CalendarClock className="h-4 w-4" /> Add segment</button>
                    <button type="button" onClick={() => setLocation('/daily-blocks')} className="inline-flex h-10 items-center rounded-xl border border-border bg-card/70 px-3 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-primary/10">Manage blocks</button>
                  </>}
                </div>
              </div>
              <div ref={timelineScrollRef} style={{ overflowAnchor: 'none' }} className="h-[calc(100dvh-15rem)] min-h-[560px] overflow-auto overscroll-contain bg-background/45 backdrop-blur-sm">
                <div
                  className="grid"
                  style={{
                    minWidth: viewMode === 'week' ? 1340 : 0,
                    gridTemplateColumns: viewMode === 'week' ? '80px repeat(7, minmax(180px, 1fr))' : '80px minmax(0, 1fr)',
                  }}
                >
                  <div className="sticky left-0 z-40 border-r border-border/55 bg-background/90 backdrop-blur-xl transition-[height] duration-300 ease-out motion-reduce:transition-none" style={{ height: 80 + allDayHeight + HOURS.length * HOUR_HEIGHT }}>
                    <div className="sticky top-0 z-10 flex h-20 items-center justify-center border-b border-border/55 bg-background/95 px-2 text-center text-[10px] font-bold uppercase tracking-[.12em] text-muted-foreground">Time</div>
                    <div className="flex items-start justify-center border-b border-border/55 px-2 py-3 text-[10px] font-bold uppercase tracking-wide text-muted-foreground transition-[height] duration-300 ease-out motion-reduce:transition-none" style={{ height: allDayHeight }}>All Day</div>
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

          {viewMode === 'month' && (
            <div key={`${viewMode}-${selectedDateId}`} className="p-3 sm:p-5 animate-in fade-in slide-in-from-bottom-1 duration-200">
              <div className="grid grid-cols-7 border-b border-border pb-2 text-center font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <span key={day}>{day}</span>)}</div>
              <div className="grid grid-cols-7 gap-1 pt-2">
                {monthDays.map((day) => {
                  const dateId = toDateId(day);
                  const tasks = (tasksByDate[dateId] ?? []).filter((task) => task.status !== 'dropped');
                  const sessionsToday = sessionsByDate[dateId] ?? [];
                  const focused = Math.round(sessionsToday.reduce((sum, session) => sum + session.durationSeconds, 0) / 60);
                  const selectedMonth = isSameMonth(day, selectedDate);
                  return (
                    <button type="button" key={dateId} onClick={() => { setSelectedDate(day); setViewMode('day'); }} className={`flex min-h-24 flex-col items-start gap-1 rounded-xl border p-2 text-left transition sm:min-h-32 ${dateId === todayId ? 'border-primary/60 bg-primary/10' : 'border-transparent hover:border-border hover:bg-muted/25'} ${selectedMonth ? '' : 'opacity-40'}`}>
                      <span className={`font-mono text-[11px] ${dateId === todayId ? 'font-bold text-primary' : ''}`}>{format(day, 'd')}</span>
                      {tasks.slice(0, 3).map((task) => <span key={task.id} className="w-full truncate rounded-md bg-primary/10 px-1.5 py-0.5 text-[9px] text-primary">{task.title}</span>)}
                      {(eventsByDate[dateId] ?? []).slice(0, 2).map((event) => <span key={event.id} className="w-full truncate rounded-md bg-sky-400/15 px-1.5 py-0.5 text-[9px] text-sky-300">{event.startTime} · {event.title}</span>)}
                      {(segmentsByDate[dateId] ?? []).slice(0, 2).map((segment) => <span key={segment.id} className="w-full truncate rounded-md bg-amber-300/15 px-1.5 py-0.5 text-[9px] text-amber-200">{segment.startTime} · {segment.name}</span>)}
                      {focused > 0 && <span className="mt-auto font-mono text-[9px] text-emerald-300">{formatMinutes(focused)} focus</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <aside className="flex min-w-0 flex-col gap-4">
          <section className="rounded-2xl border border-border bg-card/80 p-4">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div><h2 className="text-sm font-semibold">Imported calendars</h2><p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">Imported events stay available offline. Signed-in calendars sync to your account when online.</p></div>
              <CalendarClock className="h-4 w-4 shrink-0 text-sky-300" />
            </div>
            <div className="mb-3 rounded-xl border border-border/70 bg-background/50 p-3">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 rounded-lg bg-sky-400/10 p-1.5 text-sky-300"><RefreshCw className={`h-3.5 w-3.5 ${googleCalendar.status === 'syncing' ? 'animate-spin' : ''}`} /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold">Google Calendar</p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">Read-only. Refreshes every 5 minutes while this page is open; cached events remain available offline.</p>
                  {googleCalendar.connection && <p className="mt-2 truncate text-[10px] text-foreground/80">Connected: {googleCalendar.connection.accountEmail}{googleLastSyncedLabel ? ` · Last synced ${googleLastSyncedLabel}` : ''} · {googleCalendarEventCount} cached event{googleCalendarEventCount === 1 ? '' : 's'}</p>}
                  {googleCalendar.connection && googleCalendar.status === 'offline' && <p className="mt-1 text-[10px] text-muted-foreground">Offline. Showing cached events; syncing resumes when online.</p>}
                  {googleCalendar.connection && googleCalendar.status === 'needs-reconnect' && <p className="mt-1 text-[10px] text-muted-foreground">Sign in again to refresh this calendar after a restart or token expiry.</p>}
                  {!googleCalendar.connection && googleCalendar.status !== 'syncing' && <p className="mt-2 text-[10px] text-muted-foreground">Connect a Google account to show its primary calendar.</p>}
                  {googleCalendar.lastError && <p role="alert" className="mt-2 text-[10px] text-destructive">{googleCalendar.lastError}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => { void googleCalendar.syncNow(); }} disabled={googleCalendar.status === 'syncing'} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-400/15 px-2.5 text-[10px] font-semibold text-sky-200 transition hover:bg-sky-400/25 disabled:cursor-wait disabled:opacity-60">
                      <RefreshCw className={`h-3 w-3 ${googleCalendar.status === 'syncing' ? 'animate-spin' : ''}`} />{googleSyncButtonLabel}
                    </button>
                    {googleCalendar.connection && !confirmingGoogleDisconnect && <button type="button" onClick={() => setConfirmingGoogleDisconnect(true)} className="h-8 rounded-lg px-2.5 text-[10px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground">Disconnect</button>}
                    {googleCalendar.connection && confirmingGoogleDisconnect && <>
                      <span className="text-[10px] text-muted-foreground">Remove cached Google events?</span>
                      <button type="button" onClick={() => setConfirmingGoogleDisconnect(false)} className="h-8 rounded-lg px-2 text-[10px] font-semibold hover:bg-muted">Keep</button>
                      <button type="button" onClick={() => { void googleCalendar.disconnect().then(() => setConfirmingGoogleDisconnect(false)).catch((error) => toast.error(error instanceof Error ? error.message : 'Google Calendar could not be disconnected')); }} className="h-8 rounded-lg px-2 text-[10px] font-semibold text-destructive hover:bg-destructive/10">Remove</button>
                    </>}
                  </div>
                </div>
              </div>
            </div>
            {importedCalendars.length ? <div className="space-y-2">
              {importedCalendars.map((calendar) => <div key={calendar.id} className="rounded-xl border border-border/60 bg-background/40 p-2.5">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-xs font-semibold">{calendar.name}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{calendar.eventCount} imported event{calendar.eventCount === 1 ? '' : 's'}</p></div>
                  <button type="button" onClick={() => { void deleteImportedCalendar(calendar.id, calendar.name); }} disabled={removingCalendarId === calendar.id} className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-60" aria-label={`${confirmingCalendarRemoval === calendar.id ? 'Confirm removal of' : 'Remove'} ${calendar.name}`}>
                    <Trash2 className="h-3 w-3" />{removingCalendarId === calendar.id ? 'Removing…' : confirmingCalendarRemoval === calendar.id ? 'Confirm?' : 'Remove'}
                  </button>
                </div>
                {confirmingCalendarRemoval === calendar.id && <div className="mt-2 flex items-center justify-end gap-2 text-[10px]"><span className="mr-auto text-muted-foreground">Remove all imported entries?</span><button type="button" onClick={() => setConfirmingCalendarRemoval(null)} className="rounded-md px-2 py-1 font-semibold hover:bg-muted">Keep</button><button type="button" onClick={() => { void deleteImportedCalendar(calendar.id, calendar.name); }} className="rounded-md bg-destructive/10 px-2 py-1 font-semibold text-destructive hover:bg-destructive/20">Remove</button></div>}
              </div>)}
            </div> : <div className="rounded-xl border border-dashed border-border/70 px-3 py-4 text-center"><p className="text-[11px] text-muted-foreground">{calendarEventsLoading ? 'Loading imported calendars…' : 'No calendars imported yet.'}</p><button type="button" onClick={() => { void importCalendarFile(); }} disabled={importingCalendar || calendarEventsLoading} className="mt-2 text-[11px] font-semibold text-primary hover:underline disabled:opacity-60">Choose an .ics file</button></div>}
          </section>
          <section className="rounded-2xl border border-border bg-card/80 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{format(selectedDate, 'MMMM yyyy')}</h2>
              <span className="flex items-center gap-1">
                <button type="button" onClick={() => setSelectedDate((date) => subMonths(date, 1))} aria-label="Previous month" className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => setSelectedDate((date) => addMonths(date, 1))} aria-label="Next month" className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><ChevronRight className="h-3.5 w-3.5" /></button>
              </span>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center font-mono text-[9px] uppercase text-muted-foreground">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, index) => <span key={`${label}-${index}`} className="py-1">{label}</span>)}
              {monthDays.map((day) => {
                const dateId = toDateId(day);
                const isSelected = isSameMonth(day, selectedDate) && format(day, 'd') === format(selectedDate, 'd');
                return <button key={dateId} type="button" aria-label={format(day, 'EEEE, MMMM d')} onClick={() => setSelectedDate(day)} className={`aspect-square rounded-lg text-[10px] transition ${dateId === todayId ? 'border border-primary/50 text-primary' : ''} ${isSelected ? 'bg-primary font-bold text-primary-foreground' : 'hover:bg-muted'} ${isSameMonth(day, selectedDate) ? '' : 'opacity-35'}`}>{format(day, 'd')}</button>;
              })}
            </div>
          </section>
          <section className="rounded-2xl border border-border bg-card/80 p-4">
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
          <section className="rounded-2xl border border-border bg-card/80 p-4">
            <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><Timer className="h-4 w-4 text-emerald-300" />Focus</h2><span className="font-mono text-xs">{formatMinutes(totalFocusMinutes)}</span></div>
            <p className="text-xs leading-relaxed text-muted-foreground">Completed Focus sessions appear on the selected day and contribute to your Today and Analysis views.</p>
            <button type="button" onClick={() => setLocation('/focus')} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"><Play className="h-3 w-3" /> Open Focus</button>
          </section>
        </aside>
      </div>
      {viewMode === 'day' && <div ref={templatesRef} className="mt-6 scroll-mt-6 rounded-2xl border border-border/60 bg-card/30 p-4 sm:p-6"><HabitTemplatesPanel dateId={selectedDateId} /></div>}
      <TaskInspectorDrawer task={inspectingTask} isOpen={Boolean(inspectingTask)} onClose={() => setInspectingTask(null)} />
    </div>
  );
}
