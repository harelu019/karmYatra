import { blockTrackingTasks, SCHEDULE_TASK_FALLBACK_MINUTES } from '@/utils/blockTrackingTasks';
import { requestFocusedDelete } from '@/components/FocusedDelete';
import { recurringBlockSuggestions } from '@/utils/recurringBlockSuggestions';
import { createPortal } from 'react-dom';
import { TODAY_AGENDA_DRAG, type TodayAgendaDrag } from '@/utils/todayAgendaDrop';
import { focusKeyboardElement, visibleKeyboardElements } from '@/utils/workspaceKeyboardFocus';
import { collectTaskHierarchy, indexTaskSearch, matchesTaskSearch } from '@/utils/taskLists';
import { isActivelyRepeatingTask } from '@/utils/taskRecurrence';
import { DailyBlockAccent, dailyBlockGradient } from '@/components/DailyBlockAppearance';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useScheduleGesture, type ScheduleGestureItem, type ScheduleGesturePreview } from '@/hooks/useScheduleGesture';
import { blockSlot, blockSlotTimes, segmentTimelineBounds } from '@/utils/dailyBlockTime';
import { forecastFocusQueue, type FocusForecastTile } from '@/utils/focusQueueForecast';
import { formatDurationSeconds } from '@/utils/focusTime';
import { layoutOverlappingCalendar, timelineTileBounds } from '@/utils/timelineLayout';
import { clockLabel, scheduleGestureSlot, scheduleMinuteAt } from '@/utils/schedulePlacement';
import { eventAccent, validScheduleColor } from '@/components/schedule/calendarColors';
import type { NewCalendarEvent } from '@/hooks/useCalendarEvents';
import './schedule.css';
import { Coffee } from 'lucide-react';
import { isCurrentCycleBreak, mergeBreakSessions } from '@/utils/cycleBreaks';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import { ChillClock } from '@/components/chill/ChillClock';
import { ChillSessionDialog } from '@/components/chill/ChillSessionDialog';
import { RecordedActivityCapsuleView, RecordedTimeTile, RecordedUntrackedRail } from '@/components/chill/RecordedTimeLane';
import { buildRecordedActivityCapsules, type RecordedCapsuleBand } from '@/utils/recordedActivityCapsule';
import { calendarDayBounds, calendarFocusBlocks, type RecordedCalendarBlock } from '@/utils/calendarFocusBlocks';
import { totalChillSeconds } from '@/utils/chillTime';
import { focusSecondsWithin } from '@/utils/dayReviewSummary';
import { resolveDayBoundaryTimes, resolveWakingIntervalsForDay } from '@/utils/dayWindow';
import { recordedFocusForCalendar } from '@/utils/recordedFocusForCalendar';
import type { ChillSession } from '@/types/chill';
import { AssignUntrackedModal } from '@/components/today/AssignUntrackedModal';
import { ManualSessionModal } from '@/components/focus/ManualSessionModal';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { EventEditor } from '@/components/schedule/EventEditor';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { PlanningFeedback } from '@/components/PlanningFeedback';
import { useWallClock } from "@/hooks/useWallClock";
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  addDays, addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek,
} from 'date-fns';
import {
  CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, GripVertical, LockKeyhole, Moon, PanelRightClose, PanelRightOpen, Plus, Search, SlidersHorizontal, Sunrise, Timer,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { useLocation, useSearch } from 'wouter';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useHabits, useScheduleSegments } from '@/hooks/useHabits';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { SegmentTask } from '@/types/tasks';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { useSettings } from '@/context/SettingsContext';
import type { CalendarEvent } from '@/hooks/useCalendarEvents';
import { isTypingTarget, shortcutBinding, shortcutMatches, shortcutPermitted, useShortcutHints, openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';
import { SegmentModal } from '@/components/SegmentModal';
import { useGoals } from '@/hooks/useGoals';
import { HabitTrackingModal } from '@/components/HabitTrackingModal';
import { ScheduleSegmentCard, type BlockAction } from '@/components/schedule/ScheduleSegmentCard';
import { EditSessionModal } from '@/components/focus/EditSessionModal';
import type { FocusSession } from '@/types/focus';
import { HabitTemplatesPanel } from '@/pages/habit-templates';
import type { TimeSegment } from '@/types/habits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { DateJump } from '@/components/ui/date-jump';
import { calendarLaneMinimumWidth, type TimelinePlacement } from '@/utils/timelineLayout';
import {
  compareScheduleTasksUnscheduledFirst,
  resolveRecordedCapsuleLayout,
  resolveScheduleLayerVisibility,
  type ScheduleViewMode,
  type WeekTimelineFilter,
} from '@/utils/scheduleViewRules';

const HOURS = Array.from({ length: 24 }, (_, index) => index);
const DAY_START_MINUTES = 0;
const DAY_END_MINUTES = 24 * 60;
const allDayOrUntimed = (event: CalendarEvent) => event.isAllDay || timeToMinutes(event.startTime) === null || timeToMinutes(event.startTime) === DAY_END_MINUTES;

function calendarAccent(color: string): React.CSSProperties {
  return { '--calendar-accent': color } as React.CSSProperties;
}

function timelineStyle(placement: TimelinePlacement<unknown>): React.CSSProperties {
  return {
    top: placement.top,
    height: placement.height,
    left: `calc(${placement.leftPct}% + 2px)`,
    width: `calc(${placement.widthPct}% - 4px)`,
    zIndex: 3 + placement.zIndex,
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

function safeSessionDateId(startedAt?: string, attributedDayId?: string): string | undefined {
  if (attributedDayId) return attributedDayId;
  if (!startedAt) return undefined;
  try { return format(parseISO(startedAt), 'yyyy-MM-dd'); } catch { return undefined; }
}

export default function SchedulePage() {
  return <ScheduleWorkspace />;
}

export function ScheduleWorkspace({ quickDateId, taskRequest, onQuickNavigate }: {
  quickDateId?: string; taskRequest?: { id: string }; onQuickNavigate?: () => void;
}) {
  const quick = Boolean(quickDateId);
  const calendarId = React.useId();
  const summaryId = `${calendarId}-summary`;
  const [selectedDate, setSelectedDate] = useState(() => quickDateId ? parseISO(quickDateId) : new Date());
  const [viewMode, setViewMode] = useState<ScheduleViewMode>('day');
  const { dayRecords } = useDayCycle();
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const [dayTasksExpanded, setDayTasksExpanded] = useState(false);
  const [taskSearch, setTaskSearch] = useState('');
  const [legacyShelfExpanded, setLegacyShelfExpanded] = useState(false);
  const [eventsExpanded, setEventsExpanded] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const addTrigger = React.useRef<HTMLButtonElement>(null);
  const addSelection = React.useRef<(() => void) | null>(null);
  const workspaceRef = React.useRef<HTMLDivElement>(null);
  const [canDock, setCanDock] = useState(false);
  const [isNarrowTimeline, setIsNarrowTimeline] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const [mobileLane, setMobileLane] = useState<'planned' | 'recorded'>('planned');
  const [docked, setDocked] = useState<'tasks' | 'plans' | null>('tasks');
  const [activePanel, setActivePanel] = useState<'tasks' | 'plans'>('tasks');
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');
  const [showRecorded, setShowRecorded] = useState(true);
  const [weekTimelineFilter, setWeekTimelineFilter] = useState<WeekTimelineFilter>('planned');
  const [showCompleted, setShowCompleted] = useState(true);
  const [showPlannerSummary, setShowPlannerSummary] = useState(false);
  const [cursorMinute, setCursorMinute] = useState<number | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [taskSeed, setTaskSeed] = useState<{ date: string; time?: string } | null>(null);
  const [eventSeed, setEventSeed] = useState<NewCalendarEvent | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const HOUR_HEIGHT = quick || density === 'compact' ? 48 : 66;
  const shelfHeight = legacyShelfExpanded ? (quick ? 112 : 172) : quick ? 38 : 54;
  const [segmentModalOpen, setSegmentModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<TimeSegment | null>(null);
  const [segmentToDelete, setSegmentToDelete] = useState<{ id: string; name: string; dateId: string } | null>(null);
  const [deletingSegment, setDeletingSegment] = useState(false);
  const [trackingSegmentId, setTrackingSegmentId] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [chillOpener, setChillOpener] = useState<HTMLElement | null>(null);
  const [editingChill, setEditingChill] = useState<ChillSession | null>(null);
  const [editingFocusSession, setEditingFocusSession] = useState<FocusSession | null>(null);
  const [assigningUntracked, setAssigningUntracked] = useState<{ from: number; to: number; dateId: string } | null>(null);
  const [manualSessionSeed, setManualSessionSeed] = useState<{ dateId: string; time?: string; kind?: 'focus' | 'break' } | null>(null);
  const nowMarker = React.useRef<HTMLDivElement>(null);
  const clock = new Date(useWallClock());
  const nowMinutes = clock.getHours() * 60 + clock.getMinutes();
  const [, navigate] = useLocation();
  const setLocation = (href: string) => { onQuickNavigate?.(); navigate(href); };
  const search = useSearch();
  const openedCalendarLink = React.useRef('');
  const { workspaceUid: focusWorkspaceUid, sessions, addSession, editSession, deleteSession, subscribeToSessionRange } = useFocusSessions();
  const [rangeFocusSessions, setRangeFocusSessions] = useState<FocusSession[]>([]);
  const [rangeFocusScope, setRangeFocusScope] = useState('');
  const [rangeFocusLoading, setRangeFocusLoading] = useState(false);
  const [rangeFocusError, setRangeFocusError] = useState(false);
  const { sessions: savedBreakSessions, save: saveChill } = useChillSessions();
  const { chill, stopChill, activeSession, remoteConflict, remoteChill, pendingFocusRecords } = useFocusTimer();
  const chillSessions = React.useMemo(() => mergeBreakSessions(savedBreakSessions, activeSession, clock.getTime()), [savedBreakSessions, activeSession, clock.getTime()]);
  const selectedChillSeconds = totalChillSeconds(chillSessions, ...calendarDayBounds(toDateId(selectedDate)));
  const openRecordedBlock = (block: RecordedCalendarBlock, anchor: HTMLElement) => {
    setChillOpener(anchor);
    if (block.session) {
      const saved = (rangeFocusScope === focusWorkspaceUid ? rangeFocusSessions : []).find(session => session.id === block.session?.id)
        ?? sessions.find(session => session.id === block.session?.id);
      if (saved) setEditingFocusSession(saved);
      else setLocation('/focus');
    }
    if (block.chill) {
      if (isCurrentCycleBreak(block.chill, activeSession)) setLocation('/focus');
      else setEditingChill(block.chill);
    }
    if (block.kind === 'chill-running') setLocation('/focus?tab=break');
  };
  const openUntrackedBand = (band: RecordedCapsuleBand, dateId: string, anchor: HTMLElement) => {
    setChillOpener(anchor);
    setAssigningUntracked({ from: band.from, to: band.to, dateId });
  };
  const { allTasks, storedTasks, getTaskById, getTasksForDates, addTask, addTaskWithSubtasks, editTask, toggleTaskStatus, setTaskStatus, applyRecurringBlockSuggestion } = useTasks();
  const { categories } = useCategories();
  const { settings, updateSetting } = useSettings();
  const showShortcutHints = useShortcutHints(settings);
  const { calendar: calendarEventState } = useCalendarIntegration();
  const { events, removeEvent } = calendarEventState;
  useEffect(() => {
    if (quick || !workspaceRef.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setCanDock(width >= 690);
      setIsNarrowTimeline(width < 560);
    });
    observer.observe(workspaceRef.current);
    return () => observer.disconnect();
  }, [quick]);
  const sidePanel = canDock && viewMode === 'day'
    && ((docked === 'tasks' && dayTasksExpanded) || (docked === 'plans' && showTemplates)) ? docked : null;
  const taskPanelTrigger = React.useRef<HTMLButtonElement>(null);
  const plansPanelTrigger = React.useRef<HTMLButtonElement>(null);
  const taskSearchInput = React.useRef<HTMLInputElement>(null);
  const pendingTaskSearchFocus = React.useRef(false);
  const taskSearchBinding = shortcutBinding(settings.keyboardBindings, 'view:search');
  const taskSearchShortcut = settings.enableShortcuts
    && shortcutPermitted(taskSearchBinding, settings.enableCharacterShortcuts) ? taskSearchBinding : undefined;
  const taskSearchHint = showShortcutHints ? taskSearchShortcut : undefined;
  function toggleTasksPanel() {
    setShowPlannerSummary(false);
    setActivePanel('tasks');
    if (dayTasksExpanded) taskPanelTrigger.current?.focus({ preventScroll: true });
    else setDocked('tasks');
    if (docked === 'plans' && showTemplates) { setShowTemplates(false); setDocked('tasks'); }
    setDayTasksExpanded(value => !value);
  }
  function focusTaskSearch() {
    if (dayTasksExpanded && !showPlannerSummary) {
      taskSearchInput.current?.focus();
      taskSearchInput.current?.select();
      return;
    }
    pendingTaskSearchFocus.current = true;
    if (!dayTasksExpanded) toggleTasksPanel();
    else setShowPlannerSummary(false);
  }
  React.useLayoutEffect(() => {
    if (!pendingTaskSearchFocus.current || !dayTasksExpanded || showPlannerSummary || viewMode !== 'day') return;
    pendingTaskSearchFocus.current = false;
    taskSearchInput.current?.focus();
    taskSearchInput.current?.select();
  }, [dayTasksExpanded, showPlannerSummary, viewMode]);
  useEffect(() => {
    if (quick || !dayTasksExpanded || viewMode !== 'day') return;
    const clearSearch = () => setTaskSearch('');
    window.addEventListener('karmyatra:clear-filters', clearSearch);
    return () => window.removeEventListener('karmyatra:clear-filters', clearSearch);
  }, [quick, dayTasksExpanded, viewMode]);
  function togglePlansPanel() {
    setShowPlannerSummary(false);
    setActivePanel('plans');
    if (showTemplates) plansPanelTrigger.current?.focus({ preventScroll: true });
    else setDocked('plans');
    if (docked === 'tasks' && dayTasksExpanded) { setDayTasksExpanded(false); setDocked('plans'); }
    setShowTemplates(value => !value);
  }
  function togglePanelDock() {
    if (!canDock || viewMode !== 'day' || showPlannerSummary) return;
    if (sidePanel) { setDocked(null); return; }
    const next = activePanel === 'plans' && showTemplates ? 'plans' : dayTasksExpanded ? 'tasks' : showTemplates ? 'plans' : null;
    if (!next) return;
    setDocked(next);
    if (next === 'plans') setDayTasksExpanded(false);
    else setShowTemplates(false);
  }
  const { goals } = useGoals();
  const todayId = toDateId(clock);
  const capacity = Math.max(1, settings.dailyFocusGoalMinutes);
  const weekStart = settings.weekStartsOn === 'sunday' ? 0 : 1;

  const stepRange = (direction: number) => setSelectedDate(current =>
    viewMode === 'month' ? addMonths(current, direction) : addDays(current, viewMode === 'week' ? 7 * direction : direction));

  const jumpNow = () => {
    const target = nowMarker.current;
    const scroller = scrollRef.current;
    if (!target || !scroller) return;
    const delta = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 2;
    scroller.scrollTo({ top: scroller.scrollTop + delta, behavior: settings.reduceMotion ? 'instant' : 'smooth' });
  };

  const openNewEvent = (dateId = toDateId(selectedDate), minute?: number) => {
    const currentTime = dateId === todayId ? nowMinutes : 9 * 60;
    const rounded = Math.max(0, Math.min(1410, Math.round((minute ?? currentTime) / 5) * 5));
    setEditingEvent(null);
    setEventSeed({ title: '', dateId, startTime: clockLabel(rounded), endTime: clockLabel(rounded + 30), isAllDay: false });
  };

  useEffect(() => {
    if (quickDateId) setSelectedDate(parseISO(quickDateId));
  }, [quickDateId]);
  const handledRequest = React.useRef<typeof taskRequest>();
  useEffect(() => {
    if (!taskRequest) { handledRequest.current = undefined; return; }
    if (handledRequest.current === taskRequest) return;
    const task = getTaskById(taskRequest.id);
    if (task) { handledRequest.current = taskRequest; setInspectingTask(task); }
  }, [taskRequest, getTaskById]);

  const onCalendarKey = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!settings.enableShortcuts || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.nativeEvent.isComposing || !(event.target instanceof HTMLElement) || openKeyboardOverlay()) return;
    const canvas = event.currentTarget;
    const target = event.target;
    const dateId = toDateId(selectedDate);
    if (viewMode === 'month') {
      const days = visibleKeyboardElements(canvas, '[data-keyboard-month-day]');
      const active = target === canvas ? days.find(day => day.dataset.keyboardMonthDay === dateId) : target;
      const index = active ? days.indexOf(active) : -1;
      const offset = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[event.key];
      if (index < 0 || !offset) return;
      event.preventDefault();
      const destination = addDays(parseISO(active!.dataset.keyboardMonthDay!), offset);
      const nextId = toDateId(destination);
      setSelectedDate(destination);
      requestAnimationFrame(() => focusKeyboardElement(canvas.querySelector<HTMLElement>(`[data-keyboard-month-day="${nextId}"]`)));
      return;
    }
    if (target !== canvas) {
      if (!(event.key === 'ArrowUp' || event.key === 'ArrowDown') || !target.matches('[data-keyboard-item]')) return;
      const lane = target.closest('[data-schedule-timeline]') ?? canvas;
      const items = visibleKeyboardElements(lane, '[data-keyboard-item]').sort((a, b) =>
        a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      const next = items[items.indexOf(target) + (event.key === 'ArrowUp' ? -1 : 1)];
      if (next) { event.preventDefault(); focusKeyboardElement(next); }
      return;
    }
    if (event.key === 'Enter' && cursorMinute !== null) {
      event.preventDefault();
      openNewEvent(dateId, cursorMinute);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const firstVisible = Math.round((canvas.scrollTop / HOUR_HEIGHT * 60) / 30) * 30;
      const next = Math.min(1410, Math.max(0, (cursorMinute ?? firstVisible) + (event.key === 'ArrowUp' ? -30 : 30)));
      setCursorMinute(next);
      requestAnimationFrame(() => canvas.querySelector('[data-keyboard-time-cursor]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    }
  };

  const scheduleActionsRef = React.useRef({
    stepRange,
    toggleTasksPanel,
    togglePlansPanel,
    togglePanelDock,
    focusTaskSearch,
    jumpNow,
    openNewEvent,
  });
  scheduleActionsRef.current = {
    stepRange,
    toggleTasksPanel,
    togglePlansPanel,
    togglePanelDock,
    focusTaskSearch,
    jumpNow,
    openNewEvent,
  };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !settings.enableShortcuts || isTypingTarget(event.target)) return;
      const inQuick = event.target instanceof Element && Boolean(event.target.closest('#today-agenda'));
      if (inQuick !== quick) return;
      if (openKeyboardOverlay() || event.getModifierState('AltGraph')) return;
      if (event.target instanceof Element && event.target.closest('[data-keyboard-tabs]') &&
          ['ArrowLeft', 'ArrowRight'].includes(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey) return;
      const bindings = settings.keyboardBindings;
      const {
        stepRange: currentStepRange,
        toggleTasksPanel: currentToggleTasksPanel,
        togglePlansPanel: currentTogglePlansPanel,
        togglePanelDock: currentTogglePanelDock,
        focusTaskSearch: currentFocusTaskSearch,
        jumpNow: currentJumpNow,
        openNewEvent: currentOpenNewEvent,
      } = scheduleActionsRef.current;
      const actions: Array<[string, () => void]> = [
        ['schedule:day', () => setViewMode('day')], ['schedule:week', () => setViewMode('week')],
        ['schedule:month', () => setViewMode('month')], ['day:today', () => setSelectedDate(new Date())],
        ['schedule:previous', () => currentStepRange(-1)], ['schedule:next', () => currentStepRange(1)],
        ['day:previous', () => setSelectedDate(date => addDays(date, -1))],
        ['day:next', () => setSelectedDate(date => addDays(date, 1))],
        ['schedule:add', () => { addTrigger.current?.focus({ preventScroll: true }); setAddOpen(true); }],
        ['schedule:tasks', currentToggleTasksPanel], ['schedule:plans', currentTogglePlansPanel], ['schedule:dock', currentTogglePanelDock],
        ['view:search', currentFocusTaskSearch],
        ['schedule:now', () => { setShowPlannerSummary(false); requestAnimationFrame(currentJumpNow); }], ['schedule:newEvent', () => currentOpenNewEvent()],
      ];
      const action = actions.find(([id]) => {
        if (((id === 'schedule:tasks' || id === 'view:search') && viewMode !== 'day') || (id === 'schedule:dock' && (!canDock || viewMode !== 'day' || showPlannerSummary || (!dayTasksExpanded && !showTemplates)))) return false;
        if (quick && id !== 'schedule:newEvent' && id !== 'schedule:now') return false;
        const binding = shortcutBinding(bindings, id);
        return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event, binding);
      });
      if (!action) return;
      event.preventDefault();
      if (!event.repeat) action[1]();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings, settings.reduceMotion, viewMode, selectedDate, todayId, nowMinutes, quick, canDock, sidePanel, docked, activePanel, dayTasksExpanded, showTemplates, showPlannerSummary]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(selectedDate, { weekStartsOn: weekStart });
    return eachDayOfInterval({ start, end: endOfWeek(selectedDate, { weekStartsOn: weekStart }) });
  }, [selectedDate, weekStart]);
  const weekDateIds = useMemo(() => weekDays.map(toDateId), [weekDays]);
  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(selectedDate), { weekStartsOn: weekStart });
    const end = endOfWeek(endOfMonth(selectedDate), { weekStartsOn: weekStart });
    return eachDayOfInterval({ start, end });
  }, [selectedDate, weekStart]);
  const scheduleDateIds = useMemo(() => viewMode === 'month' ? monthDays.map(toDateId) : viewMode === 'week' ? weekDateIds : [toDateId(selectedDate)], [viewMode, monthDays, weekDateIds, selectedDate]);
  const segmentsByDate = useScheduleSegments(scheduleDateIds);
  const selectedDateId = toDateId(selectedDate);
  const visibleWeekStartId = weekDateIds[0];
  const visibleWeekEndId = weekDateIds.at(-1);
  const visibleFocusRange = useMemo(() => {
    if (quick || (viewMode === 'month' && !showPlannerSummary)) return null;
    if (!visibleWeekStartId || !visibleWeekEndId) return null;
    // Day view also exposes a weekly focus summary, so its visible range is the
    // same week as the timeline navigation rather than only the selected day.
    return [calendarDayBounds(visibleWeekStartId)[0], calendarDayBounds(visibleWeekEndId)[1]] as const;
  }, [quick, viewMode, showPlannerSummary, visibleWeekStartId, visibleWeekEndId]);
  useEffect(() => {
    setRangeFocusSessions([]);
    setRangeFocusScope(focusWorkspaceUid);
    setRangeFocusLoading(Boolean(visibleFocusRange));
    setRangeFocusError(false);
    if (!visibleFocusRange) return;
    return subscribeToSessionRange(visibleFocusRange[0], visibleFocusRange[1], (rangeSessions, loading) => {
      setRangeFocusScope(focusWorkspaceUid);
      setRangeFocusSessions(rangeSessions);
      setRangeFocusLoading(loading);
    }, error => {
      console.error('[Schedule] Could not load focus sessions for the visible date range:', error);
      setRangeFocusError(true);
    });
  }, [visibleFocusRange, focusWorkspaceUid, subscribeToSessionRange]);
  const visibleFocusSessions = useMemo(() => {
    const scopedRangeSessions = rangeFocusScope === focusWorkspaceUid ? rangeFocusSessions : [];
    const byId = new Map(scopedRangeSessions.map(session => [session.id, session]));
    // The provider's current/optimistic records take precedence over historical
    // range snapshots for the same session ID.
    for (const session of sessions) byId.set(session.id, session);
    return [...byId.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  }, [rangeFocusSessions, rangeFocusScope, focusWorkspaceUid, sessions]);
  const { savedHabits: habitLibrary, segments: selectedDaySegments, loading: blocksLoading, historyLogs, createSegment, updateSegment, updateSegmentPlacement, deleteSegment, deleteSegmentOnDate, duplicateSegment, splitSegment, moveSegmentToTomorrow, saveSegmentTemplate, updateHabitState, updateHistoryState } = useHabits(selectedDateId);
  const trackingSegment = selectedDaySegments.find((segment) => segment.id === trackingSegmentId) ?? null;
  const trackingTasks = useMemo(() => {
    if (!trackingSegment) return [];
    const next = toDateId(addDays(parseISO(selectedDateId), 1));
    const dates = blockSlot(trackingSegment, selectedDateId).end > DAY_END_MINUTES ? [selectedDateId, next] : [selectedDateId];
    return blockTrackingTasks(trackingSegment, selectedDateId, next, getTasksForDates(dates));
  }, [trackingSegment, selectedDateId, getTasksForDates]);
  const savedHabits = useMemo(() => habitLibrary.filter(habit => !habit.archivedAt), [habitLibrary]);

  const tasksByDate = useMemo(() => {
    const result: Record<string, SegmentTask[]> = {};
    const lastDate = scheduleDateIds[scheduleDateIds.length - 1];
    const displayDates = viewMode !== 'month' && lastDate
      ? [...scheduleDateIds, toDateId(addDays(parseISO(lastDate), 1))] : scheduleDateIds;
    for (const task of getTasksForDates(displayDates)) {
      if (!task.dateId || task.dateId === 'inbox') continue;
      (result[task.dateId] ??= []).push(task);
    }
    return result;
  }, [getTasksForDates, scheduleDateIds, viewMode]);
  const eventsByDate = useMemo(() => {
    const result: Record<string, CalendarEvent[]> = {};
    for (const event of events) (result[event.dateId] ??= []).push(event);
    return result;
  }, [events]);
  const sortTasksUnscheduledFirst = compareScheduleTasksUnscheduledFirst;
  const selectedDayTasks = useMemo(() =>
    (tasksByDate[selectedDateId] ?? []).filter((task) => task.status !== 'dropped').sort(sortTasksUnscheduledFirst),
    [tasksByDate, selectedDateId, sortTasksUnscheduledFirst]
  );
  const dayTaskGroups = useMemo(() => {
    const groups: Record<'Pending' | 'Overdue' | 'Completed' | 'Dropped', SegmentTask[]> = { Pending: [], Overdue: [], Completed: [], Dropped: [] };
    const overdueBefore = selectedDateId < todayId ? selectedDateId : todayId;
    const dayTasks = tasksByDate[selectedDateId] ?? [];
    const candidates = new Map([...storedTasks, ...dayTasks].map(task => [task.id, task]));
    for (const task of candidates.values()) {
      if (task.deletedAt) continue;
      const scheduledDate = task.dateId && task.dateId !== 'inbox' && !task.isInbox ? task.dateId : undefined;
      const due = task.dueDate || scheduledDate;
      const belongs = scheduledDate === selectedDateId || task.dueDate === selectedDateId;
      const overdue = task.status === 'pending' && Boolean(due && due < overdueBefore);
      if (!belongs && !overdue) continue;
      groups[task.status === 'finished' ? 'Completed' : task.status === 'dropped' ? 'Dropped' : overdue ? 'Overdue' : 'Pending'].push(task);
    }
    for (const key of Object.keys(groups) as (keyof typeof groups)[]) {
      groups[key].sort(sortTasksUnscheduledFirst);
    }
    return groups;
  }, [storedTasks, tasksByDate, selectedDateId, todayId, sortTasksUnscheduledFirst]);
  const taskSearchTerms = React.useMemo(() => taskSearch.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean), [taskSearch]);
  const taskSearchIndex = React.useMemo(() => dayTasksExpanded
    ? indexTaskSearch(Object.values(dayTaskGroups).flat()) : new Map<string, string>(), [dayTasksExpanded, dayTaskGroups]);
  const visibleTaskGroups = React.useMemo(() => {
    const groups = Object.entries(dayTaskGroups);
    if (!dayTasksExpanded || !taskSearchTerms.length) return groups;
    return groups.map(([label, tasks]) => [label, tasks.filter(task => matchesTaskSearch(task, taskSearchIndex, taskSearchTerms))] as const)
      .filter(([, tasks]) => tasks.length > 0);
  }, [dayTasksExpanded, dayTaskGroups, taskSearchTerms, taskSearchIndex]);
  const suggestions = useMemo(() => selectedDateId >= todayId
    ? recurringBlockSuggestions(storedTasks, selectedDaySegments, selectedDateId) : [],
    [storedTasks, selectedDaySegments, selectedDateId, todayId]);
  const [suggestionBusy, setSuggestionBusy] = useState(false);
  async function applySuggestion(ids: string[], block: TimeSegment) {
    if (suggestionBusy) return;
    setSuggestionBusy(true);
    try { await applyRecurringBlockSuggestion(ids, selectedDateId, block.id); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not link these tasks.'); }
    finally { setSuggestionBusy(false); }
  }
  const focusMinutesByDate = useMemo(() => {
    const ids = new Set([...scheduleDateIds, ...weekDateIds]);
    return Object.fromEntries([...ids].map(dateId => {
      const bounds = calendarDayBounds(dateId);
      return [dateId, Math.round(visibleFocusSessions.reduce((total, session) => total + focusSecondsWithin(session, ...bounds), 0) / 60)];
    }));
  }, [scheduleDateIds, weekDateIds, visibleFocusSessions]);
  const totalFocusMinutes = focusMinutesByDate[selectedDateId] ?? 0;
  const plannedMinutes = (dateId: string) => (tasksByDate[dateId] ?? [])
    .filter((task) => task.status !== 'dropped')
    .reduce((sum, task) => sum + (task.estimatedMinutes ?? 0), 0);

  const openEventEditor = (event: CalendarEvent) => {
    setEventSeed(null);
    setEditingEvent(event);
  };
  useEffect(() => {
    if (quick) return;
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
  }, [quick, search, events]);
  const eventTarget = (event: CalendarEvent): ScheduleGestureItem => {
    const start = timeToMinutes(event.startTime) ?? 0;
    const end = timeToMinutes(event.endTime) ?? start + 30;
    return { id: `event:${event.id}`, title: event.title, allDay: event.isAllDay,
      untimed: allDayOrUntimed(event), slot: { dateId: event.dateId, start, end: Math.max(start + 1, end) } };
  };

  const taskTarget = (task: SegmentTask): ScheduleGestureItem => {
    const minute = timeToMinutes(task.scheduledTime);
    const start = minute === null || minute >= 1440 ? 0 : minute;
    return { id: `task:${task.id}`, title: task.title, untimed: minute === null || minute >= 1440,
      durationMinutes: Math.max(1, task.estimatedMinutes ?? SCHEDULE_TASK_FALLBACK_MINUTES),
      slot: { dateId: task.dateId, start, end: Math.min(1440, start + Math.max(1, task.estimatedMinutes ?? SCHEDULE_TASK_FALLBACK_MINUTES)) } };
  };

  const changesInFlight = React.useRef(new Set<string>());
  const findTask = (id: string) => allTasks.find(task => task.id === id)
    ?? Object.values(tasksByDate).flat().find(task => task.id === id);

  const commitPlacement = async ({ item, slot, shelf, dayOnly, kind }: ScheduleGesturePreview, quiet = false): Promise<boolean> => {
    if (changesInFlight.current.has(item.id)) return false;
    const id = item.id.slice(item.id.indexOf(':') + 1);
    changesInFlight.current.add(item.id);
    try {
      if (item.id.startsWith('event:')) {
        const event = events.find(current => current.id === id);
        if (!event) throw new Error('This event is unavailable.');
        const current = eventTarget(event);
        if (current.slot.dateId !== item.slot.dateId || current.slot.start !== item.slot.start || current.slot.end !== item.slot.end) {
          throw new Error('This event moved while you were editing.');
        }
        const isAllDay = Boolean(event.isAllDay || (shelf && !dayOnly));
        const startTime = isAllDay || dayOnly ? event.startTime : clockLabel(slot.start);
        const endTime = isAllDay || dayOnly ? event.endTime : clockLabel(slot.end);
        if (slot.dateId === event.dateId && startTime === event.startTime && endTime === event.endTime && isAllDay === Boolean(event.isAllDay)) return true;
        await calendarEventState.placeEvent(id, event, { dateId: slot.dateId, startTime, endTime, isAllDay });
      } else if (item.dailyBlock) {
        if (slot.start === item.slot.start && slot.end === item.slot.end) return true;
        const source = item.slot.dateId === selectedDateId ? selectedDaySegments : segmentsByDate[item.slot.dateId] ?? [];
        const segment = source.find(current => current.id === id);
        if (!segment) throw new Error('This block is unavailable.');
        const current = blockSlot(segment, item.slot.dateId);
        if (current.start !== item.slot.start || current.end !== item.slot.end) throw new Error('This block moved while you were editing.');
        await updateSegmentPlacement(slot.dateId, segment, blockSlotTimes(slot));
      } else {
        const task = findTask(id);
        if (!task || task.status !== 'pending') throw new Error('Only pending tasks can be rescheduled.');
        const current = taskTarget(task);
        if (current.slot.dateId !== item.slot.dateId || current.slot.start !== item.slot.start || current.slot.end !== item.slot.end) {
          throw new Error('This task moved while you were editing.');
        }
        const scheduledTime = dayOnly ? task.scheduledTime : shelf ? '' : clockLabel(slot.start);
        const estimatedMinutes = !shelf && kind && kind !== 'move' ? slot.end - slot.start : task.estimatedMinutes;
        if (slot.dateId === task.dateId && (scheduledTime ?? '') === (task.scheduledTime ?? '') && estimatedMinutes === task.estimatedMinutes) return true;
        const timeChanged = (scheduledTime ?? '') !== (task.scheduledTime ?? '') || slot.dateId !== task.dateId;
        await editTask(id, {
          dateId: slot.dateId, isInbox: false,
          ...(!dayOnly && timeChanged ? { scheduledTime: scheduledTime ?? '' } : {}),
          estimatedMinutes,
        }, { dateId: task.dateId, status: task.status, scheduledTime: task.scheduledTime, estimatedMinutes: task.estimatedMinutes });
      }
      if (!quiet) toast.success(shelf && !dayOnly ? 'Moved to the all-day shelf' : dayOnly ? 'Date updated' : `Scheduled for ${clockLabel(slot.start)}`);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the calendar.');
      return false;
    } finally {
      changesInFlight.current.delete(item.id);
    }
  };
  const groupInFlight = React.useRef(false);
  const gesture = useScheduleGesture(scrollRef, commitPlacement, async previews => {
    if (groupInFlight.current) return false;
    groupInFlight.current = true;
    try {
      // Check every selected source before making the first change.
      for (const { item } of previews) {
        const id = item.id.slice(item.id.indexOf(':') + 1);
        const event = item.id.startsWith('event:') ? events.find(value => value.id === id) : undefined;
        const task = item.id.startsWith('task:') ? findTask(id) : undefined;
        const segment = item.dailyBlock ? (item.slot.dateId === selectedDateId ? selectedDaySegments : segmentsByDate[item.slot.dateId] ?? []).find(value => value.id === id) : undefined;
        const current = event ? eventTarget(event) : task && task.status === 'pending' ? taskTarget(task) : segment ? { ...item, slot: blockSlot(segment, item.slot.dateId) } : null;
        if (!current || changesInFlight.current.has(item.id) || current.slot.dateId !== item.slot.dateId || current.slot.start !== item.slot.start || current.slot.end !== item.slot.end || current.durationMinutes !== item.durationMinutes || Boolean(current.untimed) !== Boolean(item.untimed)) {
          toast.error('A selected item changed or is unavailable. Select the items again.');
          return false;
        }
      }
      let moved = 0;
      for (const preview of previews) {
        if (!await commitPlacement(preview, true)) {
          if (moved) toast.error(`${moved} of ${previews.length} items moved before the update failed. Please check the schedule.`);
          return false;
        }
        moved++;
      }
      toast.success(`Moved ${moved} selected items`);
      return true;
    } finally { groupInFlight.current = false; }
  });
  const [removeSelection, setRemoveSelection] = useState<ScheduleGestureItem[] | null>(null);
  const [removingSelection, setRemovingSelection] = useState(false);
  const selectionForShortcut = React.useRef(gesture.selectedItems);
  selectionForShortcut.current = gesture.selectedItems;
  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Backspace' || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !selectionForShortcut.current.length || isTypingTarget(event.target) || document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      setRemoveSelection([...selectionForShortcut.current]);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const confirmRemoveSelection = async () => {
    if (!removeSelection || removingSelection) return;
    setRemovingSelection(true);
    let completed = 0;
    try {
      // Validate the current selection before changing any item.
      for (const item of removeSelection) {
        const id = item.id.slice(item.id.indexOf(':') + 1);
        const event = item.id.startsWith('event:') ? events.find(value => value.id === id) : undefined;
        const task = item.id.startsWith('task:') ? findTask(id) : undefined;
        const segment = item.dailyBlock ? (item.slot.dateId === selectedDateId ? selectedDaySegments : segmentsByDate[item.slot.dateId] ?? []).find(value => value.id === id) : undefined;
        const current = event && (!event.source || event.source === 'manual') ? eventTarget(event) : task && task.status === 'pending' ? taskTarget(task) : segment ? { ...item, slot: blockSlot(segment, item.slot.dateId) } : null;
        if (!current || current.slot.dateId !== item.slot.dateId || current.slot.start !== item.slot.start || current.slot.end !== item.slot.end) {
          throw new Error('A selected item changed or is unavailable. Select the items again.');
        }
      }
      // Removing a block also unlinks its tasks, so do that before clearing their times.
      const ordered = [...removeSelection].sort((a, b) => Number(Boolean(b.dailyBlock)) - Number(Boolean(a.dailyBlock)));
      for (const item of ordered) {
        const id = item.id.slice(item.id.indexOf(':') + 1);
        if (item.id.startsWith('event:')) await removeEvent(id);
        else if (item.dailyBlock) await deleteSegmentOnDate(id, item.slot.dateId);
        else {
          const task = findTask(id)!;
          await editTask(id, { scheduledTime: '' }, { dateId: task.dateId, status: task.status, scheduledTime: task.scheduledTime, estimatedMinutes: task.estimatedMinutes }, 'occurrence');
        }
        completed++;
      }
      toast.success(`Updated ${completed} selected items`);
    } catch (error) {
      toast.error(completed ? `${completed} of ${removeSelection.length} items were updated before the action failed. Check the schedule.` : error instanceof Error ? error.message : 'Could not update the selected items.');
    } finally {
      gesture.clearSelection(); setRemoveSelection(null); setRemovingSelection(false);
    }
  };
  const handleTaskDrop = (event: React.DragEvent<HTMLElement>, dateId: string, minute?: number, dayOnly = false) => {
    event.preventDefault();
    event.stopPropagation();
    const task = findTask(event.dataTransfer.getData('application/x-karmyatra-task') || event.dataTransfer.getData('text/plain'));
    if (!task) return;
    const item = taskTarget(task);
    const slot = minute === undefined ? { ...item.slot, dateId } : scheduleGestureSlot(item.slot, 'move', dateId, minute);
    void commitPlacement({ item, slot, shelf: minute === undefined, dayOnly, kind: 'move' });
  };

  const [quickDragMinute, setQuickDragMinute] = useState<number | null>(null);
  const quickCommit = React.useRef({ findTask, taskTarget, commitPlacement });
  quickCommit.current = { findTask, taskTarget, commitPlacement };
  useEffect(() => {
    const scroll = scrollRef.current;
    if (!quick || !scroll) return;
    const fromRow = (event: Event) => {
      const detail = (event as CustomEvent<TodayAgendaDrag>).detail;
      if (detail.kind === 'leave') { setQuickDragMinute(null); return; }
      const grid = scroll.querySelector<HTMLElement>('[data-schedule-timeline]');
      if (!grid) return;
      const bounds = grid.getBoundingClientRect();
      const minute = scheduleMinuteAt(detail.y, bounds.top, HOUR_HEIGHT);
      const { findTask, taskTarget, commitPlacement } = quickCommit.current;
      const task = findTask(detail.taskId);
      if (!task || minute < 0 || minute >= 1440) { setQuickDragMinute(null); return; }
      const item = taskTarget(task);
      const slot = scheduleGestureSlot(item.slot, 'move', selectedDateId, minute);
      if (detail.kind === 'preview') { setQuickDragMinute(slot.start); return; }
      setQuickDragMinute(null);
      void commitPlacement({ item, slot, shelf: false, kind: 'move' });
    };
    scroll.addEventListener(TODAY_AGENDA_DRAG, fromRow);
    return () => scroll.removeEventListener(TODAY_AGENDA_DRAG, fromRow);
  }, [quick, HOUR_HEIGHT, selectedDateId]);

  const resizeHandles = (item: ScheduleGestureItem) => <>
    {(['start', 'end'] as const).map(edge => <span key={edge} aria-hidden="true"
      className={`schedule-resize-edge schedule-resize-${edge}`}
      onPointerDown={event => { event.stopPropagation(); gesture.start(event, item, edge); }} />)}
  </>;

  const renderEvent = (event: CalendarEvent, placement?: TimelinePlacement<unknown>, month = false) => {
    const readOnly = Boolean(event.source && event.source !== 'manual');
    const time = event.isAllDay ? 'All day' : event.startTime || 'Time unavailable';
    const item = eventTarget(event);
    return <button key={event.id} type="button"
      className={`schedule-entry schedule-event ${placement ? 'schedule-positioned' : ''} ${month ? 'schedule-month-entry' : ''} ${readOnly ? '' : 'schedule-movable'}`}
      data-schedule-selected={!readOnly && gesture.isSelected(item) || undefined}
      data-keyboard-item={`event:${event.id}`}
      onClickCapture={readOnly ? undefined : click => { gesture.selectClick(click, item); }}
      onKeyDownCapture={readOnly ? undefined : key => requestFocusedDelete(key, settings, {
        title: `Delete “${event.title}”?`, description: 'This removes the calendar event from karmyatra.',
        confirm: 'Delete event', run: () => removeEvent(event.id),
      })}
      style={{ ...calendarAccent(eventAccent(event)), ...(placement ? timelineStyle(placement) : {}) }}
      onPointerDown={readOnly ? undefined : pointer => gesture.start(pointer, item)}
      onKeyDown={readOnly || !settings.enableShortcuts ? undefined : key => gesture.onCardKey(key, item)}
      onClick={() => { if (!gesture.consumeClick()) openEventEditor(event); }}
      aria-label={`${event.title}, ${time}${readOnly ? `, imported from ${event.source === 'google' ? 'Google Calendar' : 'ICS'}` : ''}`}
      title={`${event.title} · ${time}${event.isAllDay ? '' : `–${event.endTime}`}`}>
      {readOnly ? <LockKeyhole aria-hidden="true" className="schedule-entry-icon" /> :
        <span data-schedule-drag-grip className="schedule-entry-grip" aria-hidden="true"><GripVertical className="schedule-entry-icon" /></span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{event.title}</span>
        {(!placement || placement.height >= 32) && !month && <span className="block truncate text-[10px] text-muted-foreground">{time}{event.isAllDay ? '' : `–${event.endTime}`}{event.source === 'google' ? ' · Google Calendar' : event.source === 'ics' ? ' · Imported calendar' : ''}</span>}
      </span>
      {!readOnly && placement && resizeHandles(item)}
    </button>;
  };

  const completion = useSmoothCompletion(selectedDateId);

  const renderCalendarTask = (task: SegmentTask, compact = false, onTimeline = false, timelineHeight?: number) => {
    const category = categories.find((item) => item.id === task.categoryId);
    const item = taskTarget(task);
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
        data-schedule-selected={task.status === 'pending' && gesture.isSelected(item) || undefined}
        onClickCapture={task.status === 'pending' ? event => {
          if (!(event.target as HTMLElement).closest('[role="checkbox"]')) gesture.selectClick(event, item);
        } : undefined}
        onPointerDown={task.status === 'pending' ? event => {
          if (!(event.target as HTMLElement).closest('[role="checkbox"]')) gesture.start(event, item);
        } : undefined}
        onKeyDown={task.status === 'pending' && settings.enableShortcuts ? event => gesture.onCardKey(event, item) : undefined}
        className={`schedule-entry schedule-task group gap-2 ${sizeClass} ${completed ? 'opacity-70' : ''} ${task.status === 'pending' ? 'schedule-movable' : ''}`}
        style={calendarAccent(validScheduleColor(category?.color) ?? '#8457d5')}
      >
        {task.status === 'pending' && <span data-schedule-drag-grip aria-hidden="true" className="schedule-entry-grip"><GripVertical className="schedule-entry-icon" /></span>}
        {task.status !== 'dropped' && <span className="mt-0.5 inline-flex shrink-0" onClick={(event) => event.stopPropagation()}>
          <span
            role="checkbox"
            aria-checked={completed} aria-label={`${completed ? 'Reopen' : 'Complete'} ${task.title}`} aria-disabled={completion.isSaving(task.id)}
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); toggle(event.currentTarget); } }}
            onClick={(event) => { event.stopPropagation(); toggle(event.currentTarget); }}
            className={`completion-checkbox task-completion-checkbox ${compact ? 'size-3' : 'size-4'}`}
          ><Check aria-hidden="true" /></span>
        </span>}
        <span className="min-w-0 flex-1">
          <span className="block">{task.scheduledTime && !compact && <span className="mr-1.5 font-mono text-[10px] text-primary/80">{task.scheduledTime}</span>}<button type="button" onClick={(event) => { event.stopPropagation(); if (!gesture.consumeClick()) setInspectingTask(task); }} data-focused-delete-task={task.id} data-keyboard-item={`task:${task.id}`} className={`task-detail-trigger task-title completion-title max-w-full text-left font-medium hover:text-primary focus-visible:text-primary focus-visible:outline-none ${completed ? 'line-through' : ''}`}>{task.title}</button></span>
          {isActivelyRepeatingTask(task) && <span className="text-[9px] text-primary/80">↻ Repeats{completed ? ' · Completed' : ''}</span>}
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

  const scheduledBlock = (task: SegmentTask, placement: TimelinePlacement<unknown>) => (
    <div key={task.id} className="schedule-positioned schedule-task-wrapper" style={timelineStyle(placement)}>
      {renderCalendarTask(task, placement.widthPct < 44 || viewMode === 'week', true, placement.height)}
      {task.status === 'pending' && resizeHandles(taskTarget(task))}
    </div>
  );

  const openSegmentModal = (segment?: TimeSegment) => {
    setEditingEvent(null);
    setEditingSegment(segment ?? null);
    setSegmentModalOpen(true);
  };

  const handleSegmentAction = async (segment: TimeSegment, action: Exclude<BlockAction, 'delete'>) => {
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

  const confirmSegmentDeletion = async () => {
    if (!segmentToDelete || segmentToDelete.dateId !== selectedDateId || blocksLoading || deletingSegment) return;
    setDeletingSegment(true);
    try {
      await deleteSegment(segmentToDelete.id);
      setSegmentToDelete(null);
      toast.success('Block deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete this block');
    } finally {
      setDeletingSegment(false);
    }
  };

  const requestBlockDelete = (event: React.KeyboardEvent, block: TimeSegment, dateId: string) =>
    requestFocusedDelete(event, settings, { title: `Delete “${block.name}”?`,
      description: 'Linked tasks will stay in your task list.', confirm: 'Delete block', run: () => deleteSegmentOnDate(block.id, dateId) });

  const now = clock.getTime();
  const recordedFocus = useMemo(() => recordedFocusForCalendar(visibleFocusSessions, pendingFocusRecords, activeSession, now),
    [visibleFocusSessions, pendingFocusRecords, activeSession, now]);
  const [selectedDayStart, selectedDayEnd] = calendarDayBounds(selectedDateId);
  const forecastSession = remoteConflict?.focusQueue?.length ? remoteConflict : activeSession;
  const manualBreak = chill ?? remoteChill;
  const breakDeadline = manualBreak?.mode === 'countdown' && manualBreak.durationSeconds
    ? manualBreak.startedAt + manualBreak.durationSeconds * 1000 : now;
  const activeMobileLane = isNarrowTimeline && !quick && !sidePanel && viewMode !== 'month' ? mobileLane : undefined;
  const dayVisibility = resolveScheduleLayerVisibility({
    viewMode,
    quick,
    showRecorded,
    hasSidePanel: Boolean(sidePanel),
    weekTimelineFilter,
    mobileLane: activeMobileLane,
  });
  const forecast = useMemo(() => dayVisibility.showForecast
    ? forecastFocusQueue(forecastSession, settings, getTaskById, now, selectedDayEnd, breakDeadline)
    : [], [dayVisibility.showForecast, forecastSession, settings, getTaskById, now, selectedDayEnd, breakDeadline]);
  const rangeStart = viewMode === 'week' ? weekDateIds[0] : selectedDateId;
  const rangeHasToday = viewMode === 'day' ? selectedDateId === todayId : weekDateIds.includes(todayId);
  // Range navigation keeps the same time in view. Only an explicit jump to
  // Now moves the timeline; density changes preserve the visible minute.
  const timelinePosition = React.useRef<{ minute: number; left: number } | null>(null);
  React.useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || viewMode === 'month') return;
    const position = timelinePosition.current;
    scroller.scrollTop = position
      ? position.minute / 60 * HOUR_HEIGHT
      : Math.max(0, (rangeHasToday ? nowMinutes - 90 : 7 * 60) / 60 * HOUR_HEIGHT);
    scroller.scrollLeft = position?.left ?? 0;
    if (!position && rangeHasToday && viewMode === 'week') {
      const todayColumn = scroller.querySelector<HTMLElement>(`[data-schedule-date="${todayId}"]`);
      if (todayColumn) scroller.scrollLeft = Math.max(0, todayColumn.offsetLeft - scroller.clientWidth / 3);
    }
    return () => {
      timelinePosition.current = { minute: scroller.scrollTop / HOUR_HEIGHT * 60, left: scroller.scrollLeft };
    };
    // Date changes deliberately leave the current scroll position untouched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, HOUR_HEIGHT]);

  type TimelineItem = { type: 'task'; value: SegmentTask } | { type: 'event'; value: CalendarEvent }
    | { type: 'recorded'; value: RecordedCalendarBlock } | { type: 'segment'; value: TimeSegment }
    | { type: 'forecast'; value: FocusForecastTile };
  const anchorBlock = ({ item }: { item: TimelineItem }) => item.type === 'segment' && !item.value.isLogged;
  const renderTimelineColumn = (date: Date, compact: boolean) => {
    const dateId = toDateId(date);
    const { showPlan, showLogged } = resolveScheduleLayerVisibility({
      viewMode: compact ? 'week' : 'day',
      quick,
      showRecorded,
      hasSidePanel: Boolean(sidePanel),
      weekTimelineFilter,
      mobileLane: activeMobileLane,
    });
    const tasks = showPlan
      ? (tasksByDate[dateId] ?? []).filter(task => task.status === 'pending' || showCompleted && task.status === 'finished')
      : [];
    const floatingTasks = tasks.filter(task => taskTarget(task).untimed);
    const timedTasks = tasks.filter(task => !taskTarget(task).untimed);
    const daySegments = showPlan ? (compact ? segmentsByDate[dateId] ?? [] : selectedDaySegments) : [];
    const dayEvents = showPlan ? (eventsByDate[dateId] ?? []) : [];
    const allDayEvents = dayEvents.filter(allDayOrUntimed);
    const timeline = showLogged ? calendarFocusBlocks(recordedFocus, dateId, chillSessions, chill, now, settings.minSessionDurationSeconds) : [];
    const geometry = (start: number, end: number, minimum = 16) => timelineTileBounds(start, end, HOUR_HEIGHT, minimum);

    const startedRecord = dayRecords.find((r) => r.startedAt && safeSessionDateId(r.startedAt) === dateId);
    const endedRecord = dayRecords.find((r) => r.endedAt && safeSessionDateId(r.endedAt) === dateId);
    const currentDayRecord = dayRecords.find((r) => r.dateId === dateId);

    const getRecordMinute = (iso?: string): number | null => {
      if (!iso) return null;
      try {
        const d = parseISO(iso);
        if (isNaN(d.getTime())) return null;
        return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
      } catch {
        return null;
      }
    };

    const dayStartedMinute = getRecordMinute(
      startedRecord?.startedAt ??
        (currentDayRecord?.startedAt && safeSessionDateId(currentDayRecord.startedAt) === dateId ? currentDayRecord.startedAt : undefined)
    );
    const dayEndedMinute = getRecordMinute(
      endedRecord?.endedAt ??
        (currentDayRecord?.endedAt && safeSessionDateId(currentDayRecord.endedAt) === dateId ? currentDayRecord.endedAt : undefined)
    );
    const isDayClosedPastMidnight = Boolean(
      currentDayRecord?.endedAt && safeSessionDateId(currentDayRecord.endedAt) !== dateId
    );
    const pastMidnightEndMinute = isDayClosedPastMidnight ? getRecordMinute(currentDayRecord?.endedAt) : null;
    const plan = [
      ...timedTasks.map(task => {
        const { start, end } = taskTarget(task).slot;
        return { item: { type: 'task' as const, value: task }, key: `task:${task.id}`, ...geometry(start, end) };
      }),
      ...dayEvents.filter(event => !allDayOrUntimed(event)).map(event => {
        const { start, end } = eventTarget(event).slot;
        return { item: { type: 'event' as const, value: event }, key: `event:${event.id}`, ...geometry(start, end) };
      }),
      ...daySegments.filter(segment => timeToMinutes(segment.startTime) !== null && timeToMinutes(segment.startTime) !== DAY_END_MINUTES && timeToMinutes(segment.endTime) !== null)
        .map(segment => ({ item: { type: 'segment' as const, value: segment }, key: `segment:${segment.id}`, ...segmentTimelineBounds(segment, HOUR_HEIGHT) })),
    ];
    const logged = timeline.filter(block => block.start < 1440 && block.duration > 0).map(block => ({
      item: { type: 'recorded' as const, value: block }, key: `recorded:${block.id}`, ...geometry(block.start, block.start + block.duration, block.kind === 'break' ? 4 : 24),
    }));
    const projected = compact || sidePanel ? [] : forecast.filter(tile => tile.from < selectedDayEnd && tile.to > selectedDayStart).map(tile => {
      const from = Math.max(selectedDayStart, tile.from);
      const to = Math.min(selectedDayEnd, tile.to);
      const wallMinute = (ms: number) => {
        const time = new Date(ms);
        return time.getHours() * 60 + time.getMinutes() + time.getSeconds() / 60;
      };
      const start = wallMinute(from);
      const end = to === selectedDayEnd ? DAY_END_MINUTES : Math.max(start + 1, wallMinute(to));
      return { item: { type: 'forecast' as const, value: tile }, key: tile.key, ...geometry(start, end, 24) };
    });
    const { split, useCapsule, capsuleFullWidth } = resolveRecordedCapsuleLayout({
      viewMode: compact ? 'week' : 'day',
      quick,
      showPlan,
      showLogged,
      hasSidePanel: Boolean(sidePanel),
      scheduleTimelineLayout: settings.scheduleTimelineLayout,
    });
    const showRecordedLane = split || capsuleFullWidth;
    const isToday = dateId === todayId;
    const wakeWindows = showLogged
      ? resolveWakingIntervalsForDay(dateId, todayId, now, settings)
      : undefined;
    const activityCapsules = showLogged
      ? buildRecordedActivityCapsules({ blocks: timeline, dateId, isToday, now, wakeWindows })
      : [];
    const primaryCapsule = activityCapsules.at(-1) ?? null;
    const singleLayoutUntrackedBands = !showRecordedLane && showLogged
      ? activityCapsules.flatMap((capsule) => capsule.bands.filter((band) => band.kind === 'untracked'))
      : [];
    const timelineItems = split || useCapsule
      ? layoutOverlappingCalendar<TimelineItem>(plan, anchorBlock)
      : layoutOverlappingCalendar<TimelineItem>([...plan, ...logged, ...projected], anchorBlock);
    const forecastAfterCapsule = primaryCapsule
      ? projected.filter((tile) => tile.item.type === 'forecast' && tile.item.value.from >= primaryCapsule.to)
      : projected;
    const recordedItems = split ? layoutOverlappingCalendar<TimelineItem>(forecastAfterCapsule) : [];
    const itemMinimum = HOUR_HEIGHT / 2;
    const planWidth = calendarLaneMinimumWidth(timelineItems, itemMinimum, 4);
    const hasCapsules = activityCapsules.length > 0;
    const recordedWidth = split
      ? Math.max(hasCapsules ? Math.max(96, itemMinimum * 1.5) : 0, calendarLaneMinimumWidth(recordedItems, itemMinimum, 4))
      : capsuleFullWidth
        ? (hasCapsules ? Math.max(128, itemMinimum * 2) : 0)
        : 0;
    const dayMinimum = Math.ceil(split ? Math.max(planWidth / 0.63, (recordedWidth + 1) / 0.37) : Math.max(planWidth, recordedWidth)) + 1;
    const [dayStart, dayEnd] = calendarDayBounds(dateId);
    const chillTotal = totalChillSeconds(chillSessions, dayStart, dayEnd);
    const minutes = plannedMinutes(dateId);
    const { endTime: sleepStartStr, wakeTime: sleepEndStr } = resolveDayBoundaryTimes(settings);
    const sleepStart = timeToMinutes(sleepStartStr);
    const sleepEnd = timeToMinutes(sleepEndStr);
    const sleepRanges = dateId >= todayId && settings.sleepBlockEnabled && sleepStart !== null && sleepEnd !== null && sleepStart !== sleepEnd
      ? sleepEnd <= sleepStart ? [[sleepStart, DAY_END_MINUTES], [0, sleepEnd]] : [[sleepStart, sleepEnd]]
      : [];
    const slotMinute = (event: { clientY: number; currentTarget: HTMLDivElement }) =>
      scheduleMinuteAt(event.clientY, event.currentTarget.getBoundingClientRect().top, HOUR_HEIGHT);

    const renderPlacement = (placement: TimelinePlacement<TimelineItem>) => {
      const entry = placement.item;
      if (entry.type === 'task') return scheduledBlock(entry.value, placement);
      if (entry.type === 'event') return renderEvent(entry.value, placement);
      if (entry.type === 'forecast') {
        const tile = entry.value;
        const duration = formatDurationSeconds(Math.max(1, Math.round((tile.to - tile.from) / 1000)));
        const time = `${format(tile.from, 'HH:mm')}–${format(tile.to, 'HH:mm')}`;
        const Icon = tile.kind === 'focus' ? Timer : Coffee;
        return <div key={placement.key} className="schedule-entry schedule-positioned schedule-forecast"
          style={{ ...timelineStyle(placement), zIndex: 2, ...calendarAccent(tile.kind === 'focus' ? '#b7790e' : '#078b75') }}
          title={`Forecast · ${tile.title} · ${time} · ${duration}`}>
          <Icon className="schedule-entry-icon" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate"><span className="sr-only">Forecast: </span>{tile.title}</span>
          <span className="shrink-0 text-[10px]">{duration}</span>
        </div>;
      }
      if (entry.type === 'recorded') return <RecordedTimeTile key={placement.key} placement={{ ...placement, item: entry.value }}
        style={timelineStyle(placement)} hourHeight={HOUR_HEIGHT} compact={compact || placement.widthPct < 50} onOpen={openRecordedBlock} />;
      const segment = entry.value;
      const clearWidth = timelineItems.reduce((width, item) => (
        item.zIndex > placement.zIndex && item.leftPct > placement.leftPct &&
        item.top < placement.top + placement.height && placement.top < item.top + item.height
          ? Math.min(width, item.leftPct - placement.leftPct) : width
      ), placement.widthPct);
      const nextDateId = toDateId(addDays(date, 1));
      const blockTasks = segment.isLogged ? [] : blockTrackingTasks(segment, dateId, nextDateId, [
        ...(tasksByDate[dateId] ?? []),
        ...(blockSlot(segment, dateId).end > DAY_END_MINUTES ? tasksByDate[nextDateId] ?? [] : []),
      ]).filter(({ task }) => task.status !== 'dropped');
      return <ScheduleSegmentCard key={placement.key} segment={segment} style={{
        ...timelineStyle(placement),
        '--schedule-block-safe-width': `${clearWidth / placement.widthPct * 100}%`,
      } as React.CSSProperties}
        height={placement.height} compact={compact || placement.widthPct < 40} gesture={gesture}
        target={{ id: placement.key, title: segment.name, slot: blockSlot(segment, dateId), dailyBlock: true }}
        goalTitles={goals.filter(goal => segment.goalIds?.includes(goal.id)).map(goal => goal.title)}
        colorClass={dailyBlockGradient(daySegments.indexOf(segment))}
        tasks={blockTasks} showCompleted={showCompleted}
        onDeleteKey={event => requestBlockDelete(event, segment, dateId)}
        onInspectTask={setInspectingTask}
        onToggleTask={toggleTaskStatus}
        habitStates={Object.fromEntries(segment.habits.map(habit => [habit.id, historyLogs[habit.id]?.[dateId]]))}
        onToggleHabit={(habit, state) => updateHistoryState(habit.id, dateId, state)}
        onEdit={() => { setSelectedDate(date); setViewMode('day'); openSegmentModal(segment); }}
        onTrack={() => { if (dateId !== selectedDateId) setSelectedDate(date); setTrackingSegmentId(segment.id); }}
        onAction={action => {
          if (action === 'delete') {
            if (dateId !== selectedDateId) setSelectedDate(date);
            setSegmentToDelete({ id: segment.id, name: segment.name, dateId });
          } else if (action === 'track' && dateId !== selectedDateId) { setSelectedDate(date); setViewMode('day'); setTrackingSegmentId(segment.id); }
          else void handleSegmentAction(segment, action);
        }} />;
    };

    return (
      <div key={dateId} data-schedule-date={dateId} className="schedule-day-column relative border-l border-border/55"
        style={{ "--schedule-day-width": `${dayMinimum}px` } as React.CSSProperties}>
        {compact && <div data-selected={compact && dateId === selectedDateId || undefined}
          className="schedule-day-header text-left flex items-center justify-between">
          <button type="button" onClick={() => { if (compact) { setSelectedDate(date); setViewMode('day'); } }}
            disabled={!compact} aria-current={isToday ? 'date' : undefined}
            className="flex items-center gap-2 min-w-0 text-left disabled:cursor-default">
            <span className={`schedule-date-number ${isToday ? 'is-today' : ''}`}>{format(date, 'd')}</span>
            <span className="flex min-w-0 flex-col"><strong className="truncate text-xs">{format(date, 'EEE')}</strong>
              <span className="truncate text-[10px] text-muted-foreground">{`${formatMinutes(minutes)} task estimates`}</span>
            </span>
          </button>
        </div>}

        {compact && <div data-schedule-shelf={dateId} className="schedule-shelf"
          style={{ height: shelfHeight }} onDragOver={event => { if (showPlan) event.preventDefault(); }}
          onDrop={event => { if (showPlan) handleTaskDrop(event, dateId); }}>
          {!showPlan ? (
            <div id={`${calendarId}-shelf-${dateId}`} className="schedule-shelf-preview text-[10px] text-muted-foreground/70">
              <span>Logged sessions</span>
            </div>
          ) : legacyShelfExpanded ? <div id={`${calendarId}-shelf-${dateId}`} className="schedule-shelf-items">
            {allDayEvents.map(event => renderEvent(event))}
            {floatingTasks.map(task => renderCalendarTask(task, true))}
            {!allDayEvents.length && !floatingTasks.length && <span className="text-xs text-muted-foreground">No all-day items</span>}
          </div> : <div id={`${calendarId}-shelf-${dateId}`} className="schedule-shelf-preview">
            {allDayEvents[0] && renderEvent(allDayEvents[0], undefined, true)}
            {(floatingTasks.length > 0 || allDayEvents.length > 1) && <button type="button" onClick={() => setLegacyShelfExpanded(true)}
              className="shrink-0 rounded-md px-1.5 py-1 text-[10px] font-medium text-primary hover:bg-primary/10">
              {floatingTasks.length ? `${floatingTasks.length} unscheduled` : ''}{floatingTasks.length && allDayEvents.length > 1 ? ' · ' : ''}{allDayEvents.length > 1 ? `+${allDayEvents.length - 1} all-day` : ''}
            </button>}
          </div>}
        </div>}

        <div data-schedule-timeline={dateId} className="schedule-time-grid"
          style={{ height: HOURS.length * HOUR_HEIGHT, '--schedule-hour': `${HOUR_HEIGHT}px` } as React.CSSProperties}
          onDragOver={event => event.preventDefault()} onDrop={event => handleTaskDrop(event, dateId, slotMinute(event))}
          onDoubleClick={event => {
            if (event.target !== event.currentTarget || gesture.consumeClick()) return;
            const minute = slotMinute(event);
            const rect = event.currentTarget.getBoundingClientRect();
            const relX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
            const inRecordedColumn = showRecordedLane && (capsuleFullWidth || (split && relX >= 0.63));
            if (inRecordedColumn && dateId <= todayId) {
              const rounded = Math.max(0, Math.min(1435, Math.round(minute / 5) * 5));
              setChillOpener(null);
              setManualSessionSeed({ dateId, time: clockLabel(rounded) });
              return;
            }
            openNewEvent(dateId, minute);
          }}>
          {sleepRanges.filter(([start, end]) => end > start).map(([start, end]) => <div key={start} className="schedule-sleep-range"
            style={geometry(start, end, 0)}><button type="button" onClick={() => setLocation('/settings?category=dayRhythm#sleep-block-settings')} title="Day & sleep window settings">Sleep</button></div>)}
          {quickDragMinute !== null && <div aria-hidden="true" className="schedule-drop-preview"
            style={{ top: quickDragMinute / 60 * HOUR_HEIGHT, minHeight: 18 }}>{clockLabel(quickDragMinute)}</div>}
          {dateId === selectedDateId && cursorMinute !== null && <span data-keyboard-time-cursor className="schedule-keyboard-cursor"
            style={{ top: cursorMinute / 60 * HOUR_HEIGHT, height: HOUR_HEIGHT / 2 }}
            role="status">{clockLabel(cursorMinute)} · Enter to add event</span>}
          <div className={`schedule-plan-lane ${split ? 'schedule-plan-lane-split' : ''}`}>{timelineItems.map(renderPlacement)}</div>
          {singleLayoutUntrackedBands.length > 0 && (
            <RecordedUntrackedRail
              bands={singleLayoutUntrackedBands}
              hourHeight={HOUR_HEIGHT}
              onAssignUntracked={(band, anchor) => openUntrackedBand(band, dateId, anchor)}
            />
          )}
          {showRecordedLane && (
            <div className={`schedule-recorded-lane ${capsuleFullWidth ? 'schedule-recorded-lane-full' : ''}`}>
              {activityCapsules.map((capsule) => (
                <RecordedActivityCapsuleView
                  key={`${dateId}:${capsule.from}`}
                  capsule={capsule}
                  hourHeight={HOUR_HEIGHT}
                  onOpen={openRecordedBlock}
                  onAssignUntracked={(band, anchor) => openUntrackedBand(band, dateId, anchor)}
                />
              ))}
              {recordedItems.map(renderPlacement)}
            </div>
          )}
          {dayStartedMinute !== null && (
            <div
              className="schedule-day-cycle-marker schedule-day-started-marker"
              style={{ top: (dayStartedMinute / 60) * HOUR_HEIGHT }}
              title={`Day started at ${clockLabel(Math.round(dayStartedMinute))}`}
            >
              <span className="schedule-day-cycle-badge">
                <Sunrise className="size-2.5 shrink-0" aria-hidden="true" />
                <span>{compact ? clockLabel(Math.round(dayStartedMinute)) : `Day Started ${clockLabel(Math.round(dayStartedMinute))}`}</span>
              </span>
            </div>
          )}
          {dayEndedMinute !== null && (
            <div
              className="schedule-day-cycle-marker schedule-day-ended-marker"
              style={{ top: (dayEndedMinute / 60) * HOUR_HEIGHT }}
              title={`Day closed at ${clockLabel(Math.round(dayEndedMinute))}`}
            >
              <span className="schedule-day-cycle-badge">
                <Moon className="size-2.5 shrink-0" aria-hidden="true" />
                <span>{compact ? clockLabel(Math.round(dayEndedMinute)) : `Day Closed ${clockLabel(Math.round(dayEndedMinute))}`}</span>
              </span>
            </div>
          )}
          {!compact && isDayClosedPastMidnight && pastMidnightEndMinute !== null && (
            <div
              className="schedule-day-cycle-marker schedule-day-ended-marker"
              style={{ top: 23.9 * HOUR_HEIGHT }}
              title={`Day closed past midnight at ${clockLabel(Math.round(pastMidnightEndMinute))} next day`}
            >
              <span className="schedule-day-cycle-badge">
                <Moon className="size-2.5 shrink-0" aria-hidden="true" />
                <span>Day Closed {clockLabel(Math.round(pastMidnightEndMinute))} (+1d)</span>
              </span>
            </div>
          )}
          {isToday && <div ref={nowMarker} className="schedule-now" style={{ top: nowMinutes / 60 * HOUR_HEIGHT }}><span>{clockLabel(nowMinutes)}</span></div>}
        </div>
      </div>
    );
  };

  const headerLabel = viewMode === 'day'
    ? format(selectedDate, 'EEEE, MMMM d, yyyy')
    : viewMode === 'week'
      ? `${format(weekDays[0], 'MMM d')} – ${format(weekDays[6], 'MMM d, yyyy')}`
      : format(selectedDate, 'MMMM yyyy');
  const mobileHeaderLabel = viewMode === 'day'
    ? format(selectedDate, 'EEE, MMM d, yyyy')
    : headerLabel;
  return (
    <div className={quick ? 'schedule-page schedule-page-quick' : 'workspace-page schedule-page w-full'}>
      {gesture.selectionCount > 0 && <div className="schedule-selection-bar" role="status" aria-live="polite">
        <span>{gesture.selectionCount} selected · Drag to move together · Alt-click to add · Click to remove</span>
        <button type="button" onClick={gesture.clearSelection}>Clear selection <span className="opacity-70">(Esc)</span></button>
      </div>}
      {!quick && <header className="schedule-toolbar">
        <div className="schedule-toolbar-heading">
          <h1>
            <span className="sm:hidden">{mobileHeaderLabel}</span>
            <span className="hidden sm:inline">{headerLabel}</span>
          </h1>
          {selectedDateId !== todayId && <Button variant="outline" size="sm" type="button"
            title={showShortcutHints ? shortcutBinding(settings.keyboardBindings, 'day:today') : undefined}
            onClick={() => setSelectedDate(new Date())}>Today</Button>}
        </div>
        <div className="schedule-date-controls" role="group" aria-label="Choose schedule date">
          <Button variant="outline" size="icon" type="button" onClick={() => stepRange(-1)} aria-label={`Previous ${viewMode}`}
            title={showShortcutHints ? shortcutBinding(settings.keyboardBindings, 'schedule:previous') : undefined}><ChevronLeft className="size-4" /></Button>
          <DateJump date={selectedDate} onSelect={setSelectedDate} />
          <Button variant="outline" size="icon" type="button" onClick={() => stepRange(1)} aria-label={`Next ${viewMode}`}
            title={showShortcutHints ? shortcutBinding(settings.keyboardBindings, 'schedule:next') : undefined}><ChevronRight className="size-4" /></Button>
        </div>
        <div className="schedule-toolbar-views">
          <div className="schedule-view-control" role="group" data-keyboard-tabs data-keyboard-tabs-primary aria-label="Schedule view">
            {(['day', 'week', 'month'] as ScheduleViewMode[]).map(mode =>
              <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => setViewMode(mode)}
                title={!showShortcutHints ? undefined : shortcutBinding(settings.keyboardBindings, `schedule:${mode}`)}>{mode}</button>)}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant={viewMode === 'week' && weekTimelineFilter !== 'planned' ? 'secondary' : 'outline'}
                size="icon"
                data-keyboard-filter-trigger
                aria-label="Schedule display options"
              >
                <SlidersHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {viewMode === 'day' && (
                <>
                  <DropdownMenuRadioGroup value={settings.scheduleTimelineLayout} onValueChange={value => {
                    if (value === 'split' || value === 'single') {
                      void updateSetting('scheduleTimelineLayout', value).catch(() => toast.error('Could not save Schedule layout.'));
                    }
                  }}>
                    <DropdownMenuRadioItem value="split">Day view: Two columns</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="single">Day view: Single timeline</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setShowRecorded(value => !value)}>{showRecorded ? 'Hide recorded time' : 'Show recorded time'}</DropdownMenuItem>
                </>
              )}
              {viewMode === 'week' && (
                <>
                  <DropdownMenuRadioGroup value={weekTimelineFilter} onValueChange={value => {
                    if (value === 'planned' || value === 'both' || value === 'logged') {
                      setWeekTimelineFilter(value);
                    }
                  }}>
                    <DropdownMenuRadioItem value="planned">Week view: Planned only</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="both">Week view: Planned + logged</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="logged">Week view: Logged sessions only</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                </>
              )}
              {viewMode !== 'month' && (
                <DropdownMenuItem onSelect={() => setDensity(density === 'compact' ? 'comfortable' : 'compact')}>{density === 'compact' ? 'Use comfortable spacing' : 'Use compact spacing'}</DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setShowCompleted(value => !value)}>{showCompleted ? 'Hide completed tasks' : 'Show completed tasks'}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>}

      {createPortal(<>
      <ChillSessionDialog anchorElement={chillOpener} session={editingChill} onClose={() => setEditingChill(null)} />
      <EditSessionModal
        anchorElement={chillOpener}
        session={editingFocusSession}
        onClose={() => setEditingFocusSession(null)}
        onSave={editSession}
        onDelete={async (id) => {
          await deleteSession(id);
          setRangeFocusSessions((prev) => prev.filter((session) => session.id !== id));
          setEditingFocusSession(null);
        }}
      />
      <AssignUntrackedModal
        anchorElement={chillOpener}
        isOpen={Boolean(assigningUntracked)}
        onClose={() => setAssigningUntracked(null)}
        startedAt={assigningUntracked?.from ?? 0}
        endedAt={assigningUntracked?.to ?? 0}
        targetDateId={assigningUntracked?.dateId}
        allowTimeAdjustment
        canAssign={() => Boolean(assigningUntracked && assigningUntracked.to > assigningUntracked.from)}
        onAssigned={() => setAssigningUntracked(null)}
      />
      <ManualSessionModal
        isOpen={Boolean(manualSessionSeed)}
        onClose={() => setManualSessionSeed(null)}
        onSave={addSession}
        onSaveBreak={saveChill}
        defaultDateId={manualSessionSeed?.dateId}
        defaultTime={manualSessionSeed?.time}
        defaultKind={manualSessionSeed?.kind}
        anchorElement={chillOpener}
      />
      <EventEditor open={Boolean(editingEvent || eventSeed)} event={editingEvent}
        initial={eventSeed ?? { title: '', dateId: selectedDateId, startTime: '09:00', endTime: '09:30', isAllDay: false }}
        goals={goals} onClose={() => { setEditingEvent(null); setEventSeed(null); }}
        onSave={async value => { if (editingEvent) await calendarEventState.editEvent(editingEvent.id, value); else await calendarEventState.addEvent(value); }}
        onDelete={editingEvent ? () => removeEvent(editingEvent.id) : undefined} />
      <Dialog open={Boolean(taskSeed)} onOpenChange={open => { if (!open) setTaskSeed(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>New task</DialogTitle><DialogDescription>{taskSeed?.date}</DialogDescription></DialogHeader>
          {taskSeed && <SmartCaptureInput appearance="inline" captureScope="schedule-modal" defaultDateId={taskSeed.date}
            defaultScheduledTime={taskSeed.time} onAddTask={async values => {
              await addTask(values);
              setTaskSeed(null);
            }}
            onAddTaskWithSubtasks={async (parent, subtasks) => {
              const created = await addTaskWithSubtasks(parent, subtasks);
              setTaskSeed(null);
              return created;
            }} />}
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(segmentToDelete)} onOpenChange={open => { if (!open && !deletingSegment) setSegmentToDelete(null); }}>
          <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {segmentToDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Linked tasks will stay in your task list.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingSegment}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={deletingSegment || blocksLoading || segmentToDelete?.dateId !== selectedDateId}
              onClick={() => void confirmSegmentDeletion()}>{deletingSegment ? 'Deleting…' : 'Delete block'}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={Boolean(removeSelection)} onOpenChange={open => { if (!open && !removingSelection) setRemoveSelection(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removeSelection?.length ?? 0} selected items from the schedule?</AlertDialogTitle>
            <AlertDialogDescription>
              Tasks will keep their date but lose their scheduled time. Selected manual events and day blocks will be deleted; tasks linked to deleted blocks stay in your task list. This cannot be undone as a single action.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-40 space-y-1 overflow-auto text-sm text-muted-foreground">
            {removeSelection?.map(item => <li key={`${item.id}:${item.slot.dateId}`}>{item.title} <span className="text-xs">· {item.dailyBlock ? 'day block' : item.id.startsWith('event:') ? 'event' : 'task'} · {item.slot.dateId}</span></li>)}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removingSelection}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={removingSelection} onClick={() => void confirmRemoveSelection()}>{removingSelection ? 'Updating…' : 'Confirm removal'}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <SegmentModal isOpen={segmentModalOpen} segment={editingSegment} onSave={createSegment} onUpdate={updateSegment} onDelete={deleteSegment} availableHabits={savedHabits} availableGoals={goals} availableTasks={selectedDayTasks} onClose={() => { setSegmentModalOpen(false); setEditingSegment(null); }} />
      <HabitTrackingModal isOpen={Boolean(trackingSegment)} title={trackingSegment?.name ?? 'Track block'} subtitle={trackingSegment ? `${trackingSegment.startTime}–${trackingSegment.endTime}` : undefined} habits={trackingSegment?.habits ?? []} historyLogs={historyLogs} dateId={selectedDateId} onUpdateState={async (habitId, state) => { if (trackingSegment) await updateHabitState(trackingSegment.id, habitId, state); }} notes={trackingSegment?.notes ?? ''} tasks={trackingTasks} onUpdateTaskStatus={setTaskStatus} onUpdateNotes={trackingSegment ? (notes) => updateSegment(trackingSegment.id, { notes }) : undefined} onClose={() => setTrackingSegmentId(null)} />
      </>, document.body)}

      <div className="schedule-workspace" ref={workspaceRef}>
        {!quick ? <div className="schedule-action-bar">
          <div className="schedule-actions">
          <DropdownMenu open={addOpen} onOpenChange={setAddOpen}>
            <DropdownMenuTrigger asChild><Button ref={addTrigger} size="sm" className="px-2 sm:px-3" aria-keyshortcuts={shortcutBinding(settings.keyboardBindings, 'schedule:add')}><Plus className="mr-0.5 size-3.5 sm:mr-1 sm:size-4" /> Add <ChevronDown className="ml-0.5 size-3 sm:ml-1" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" onCloseAutoFocus={() => {
              const selection = addSelection.current;
              addSelection.current = null;
              if (selection) requestAnimationFrame(selection);
            }}>
              <DropdownMenuItem onSelect={() => { addSelection.current = () => setTaskSeed({ date: selectedDateId }); }}>Task</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { addSelection.current = () => openNewEvent(); }}>Event</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => {
                addSelection.current = () => {
                  const seedDate = selectedDateId > todayId ? todayId : selectedDateId;
                  const seedMinutes = seedDate === todayId ? Math.max(0, nowMinutes - 45) : 9 * 60;
                  const rounded = Math.max(0, Math.min(1435, Math.round(seedMinutes / 5) * 5));
                  setChillOpener(addTrigger.current);
                  setManualSessionSeed({ dateId: seedDate, time: clockLabel(rounded), kind: 'focus' });
                };
              }}>Focus / Break session</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { if (!showTemplates) togglePlansPanel(); else setShowPlannerSummary(false); }}>Reusable plan</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { addSelection.current = () => { setViewMode('day'); openSegmentModal(); }; }}>Daily block</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
            {viewMode !== 'month' && (viewMode === 'day' ? selectedDateId === todayId : weekDateIds.includes(todayId)) &&
              <Button size="sm" variant="ghost" className="px-2 sm:px-3" onClick={() => { setShowPlannerSummary(false); requestAnimationFrame(jumpNow); }} title={!showShortcutHints ? undefined : shortcutBinding(settings.keyboardBindings, 'schedule:now')}>Now</Button>}
            {viewMode === 'day' && <Button ref={taskPanelTrigger} size="sm" variant="ghost" className="hidden sm:inline-flex" aria-expanded={dayTasksExpanded} aria-controls={`${calendarId}-day-tasks`}
              aria-keyshortcuts={shortcutBinding(settings.keyboardBindings, 'schedule:tasks')} onClick={toggleTasksPanel}>Day’s Tasks</Button>}
            <Button ref={plansPanelTrigger} size="sm" variant="ghost" className="hidden sm:inline-flex" aria-expanded={showTemplates}
              aria-keyshortcuts={shortcutBinding(settings.keyboardBindings, 'schedule:plans')} onClick={togglePlansPanel}>Reusable Plans</Button>
            <Button size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => setLocation(`/daily-blocks?date=${selectedDateId}`)}>Manage blocks</Button>
            <Button size="sm" variant="ghost" className="px-2 sm:px-3" aria-expanded={showPlannerSummary} aria-controls={summaryId} onClick={() => setShowPlannerSummary(value => !value)}>{showPlannerSummary ? 'Calendar' : 'Summary'}</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" className="ml-auto shrink-0 px-1.5 sm:hidden" aria-label="More schedule actions">
                  More <ChevronDown className="ml-0.5 size-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {viewMode === 'day' && (
                  <DropdownMenuItem onSelect={toggleTasksPanel}>
                    {dayTasksExpanded ? 'Hide Day’s Tasks' : 'Show Day’s Tasks'}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={togglePlansPanel}>
                  {showTemplates ? 'Hide Reusable Plans' : 'Reusable Plans'}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setLocation(`/daily-blocks?date=${selectedDateId}`)}>
                  Manage blocks
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {activeMobileLane && !showPlannerSummary && (
            <div role="tablist" aria-label="Schedule timeline view" className="schedule-mobile-lane-toggle">
              <button
                type="button"
                role="tab"
                aria-selected={mobileLane === 'planned'}
                onClick={() => setMobileLane('planned')}
              >
                Planned
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileLane === 'recorded'}
                onClick={() => setMobileLane('recorded')}
              >
                Recorded
              </button>
            </div>
          )}
          {rangeFocusLoading && <span role="status" aria-live="polite" className="text-xs text-muted-foreground">Loading logged sessions…</span>}
          {rangeFocusError && <span role="status" aria-live="polite" className="text-xs text-amber-700 dark:text-amber-300">
            Some saved focus sessions could not be refreshed for this date range.
          </span>}
          {chill ? <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Coffee className="size-4 text-teal-600" /><ChillClock session={chill} />
            <Button size="sm" variant="outline" onClick={() => void stopChill(Date.now(), chill.id)}>End Break</Button>
          </div> : <div className="hidden flex-wrap items-center gap-2 text-[10px] text-muted-foreground lg:flex">
            <span><i className="schedule-legend-dot bg-[#1684bd]" /> Event</span>
            <span><i className="schedule-legend-dot bg-[#8457d5]" /> Task</span>
            <span><DailyBlockAccent colorClass={dailyBlockGradient(0)} className="schedule-legend-dot" /> Block</span>
            <span><i className="schedule-legend-dot bg-[#b7790e]" /> Focus</span>
            <span><i className="schedule-legend-dot bg-[#078b75]" /> Break</span>
            {forecast.length > 0 && <span><i className="schedule-forecast-legend" /> Forecast</span>}
          </div>}
        </div> : (selectedDateId === todayId && <div className="schedule-action-bar">
          <span className="text-[11px] font-medium text-muted-foreground">Planned timeline</span>
          <Button
            size="sm"
            variant="outline"
            type="button"
            className="h-7 px-2.5 text-xs font-semibold shrink-0"
            onClick={() => { setShowPlannerSummary(false); requestAnimationFrame(jumpNow); }}
          >
            Now
          </Button>
        </div>)}
        {calendarEventState.eventError && <p role="status" className="px-4 py-2 text-xs text-destructive">{calendarEventState.eventError}</p>}
        <div className="schedule-view-panel" data-open={!showPlannerSummary} ref={node => node?.toggleAttribute('inert', showPlannerSummary)} aria-hidden={showPlannerSummary}>
          <div className="schedule-view-panel-inner">
          <div className="schedule-planning-grid" data-docked={sidePanel ?? undefined}>
            {!quick && viewMode === 'day' && <div className="schedule-fixed-top">
              <div className="schedule-fixed-controls" data-schedule-shelf={selectedDateId} data-schedule-event-shelf>
                {canDock && (dayTasksExpanded || showTemplates) && <Button type="button" variant="ghost" size="icon"
                  aria-label={sidePanel ? 'Switch planning panel to row above timeline' : 'Switch planning panel to right column'}
                  aria-keyshortcuts={shortcutBinding(settings.keyboardBindings, 'schedule:dock')}
                  title={`${sidePanel ? 'Switch planning panel to row above timeline' : 'Switch planning panel to right column'}${showShortcutHints && shortcutBinding(settings.keyboardBindings, 'schedule:dock') ? ` · ${shortcutBinding(settings.keyboardBindings, 'schedule:dock')}` : ''}`} onClick={togglePanelDock}>
                  {sidePanel ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
                </Button>}
                {(eventsByDate[selectedDateId] ?? []).some(allDayOrUntimed) && <button type="button" className="schedule-panel-toggle" aria-expanded={eventsExpanded}
                  aria-controls={`${calendarId}-all-day-events`} onClick={() => setEventsExpanded(value => !value)}>
                  <ChevronDown className="size-4" /> All-day Events
                  <span className="schedule-panel-count">{(eventsByDate[selectedDateId] ?? []).filter(allDayOrUntimed).length}</span>
                </button>}
                <span className="ml-auto pr-3 text-[10px] text-muted-foreground">{!sidePanel && <>{formatMinutes(totalFocusMinutes)} focus · {formatMinutes(Math.floor(selectedChillSeconds / 60))} break · </>}{formatMinutes(plannedMinutes(selectedDateId))} planned</span>
              </div>
              <div id={`${calendarId}-all-day-events`} hidden={!eventsExpanded || !(eventsByDate[selectedDateId] ?? []).some(allDayOrUntimed)} className="schedule-panel-body schedule-event-strip">
                {(eventsByDate[selectedDateId] ?? []).filter(allDayOrUntimed).map(event => renderEvent(event))}
                {!(eventsByDate[selectedDateId] ?? []).some(allDayOrUntimed) && <p className="text-xs text-muted-foreground">No all-day events.</p>}
              </div>
            </div>}
            {!quick && viewMode === 'day' && <section id={`${calendarId}-day-tasks`} aria-label="Day’s Tasks" className="schedule-planning-panel schedule-task-panel" hidden={!dayTasksExpanded}>
              <div className="schedule-panel-heading schedule-task-heading">
                <button type="button" className="schedule-panel-toggle" aria-expanded onClick={toggleTasksPanel}><ChevronDown className="size-4" /> Day’s Tasks</button>
                <WorkspaceSearchInput
                  ref={taskSearchInput}
                  aria-label="Search day’s tasks"
                  title={taskSearchHint ? `Search tasks (${taskSearchHint})` : 'Search tasks'}
                  placeholder="Search tasks"
                  value={taskSearch}
                  onValueChange={setTaskSearch}
                  variant="compact"
                  containerClassName="schedule-task-search"
                />
                <Button variant="ghost" size="sm" onClick={() => setLocation(`/tasks?date=${selectedDateId}`)}>Open task list</Button>
              </div>
              <div className="schedule-panel-body schedule-task-panel-body"
                data-schedule-shelf={selectedDateId} data-schedule-task-shelf onDragOver={event => event.preventDefault()} onDrop={event => handleTaskDrop(event, selectedDateId)}>
                {!taskSearchTerms.length && !!suggestions.length && <div className="schedule-recurring-suggestions">
                  <strong className="text-xs">Suggested block assignments</strong>
                  {suggestions.map(({ taskIds, blocks }) => <div className="flex flex-wrap items-center gap-1.5" key={taskIds.join(',')}>
                    {blocks.map(block => <Button key={block.id} type="button" size="sm" variant="outline" disabled={suggestionBusy}
                      onClick={() => void applySuggestion(taskIds, block)}>Add {taskIds.length} to {block.name} · {block.startTime}</Button>)}
                  </div>)}
                </div>}
                <div className="schedule-task-groups">
                  {visibleTaskGroups.map(([label, tasks]) => <section key={label} aria-label={label} className="schedule-task-group">
                    <h3>{label} <span className="schedule-panel-count">{tasks.length}</span></h3>
                    {tasks.map(task => <div key={task.id}>
                      {renderCalendarTask(task)}
                      {label === 'Overdue' && <span className="block px-2 text-[10px] text-muted-foreground">Due {task.dueDate || task.dateId}</span>}
                    </div>)}
                    {!tasks.length && <p className="px-2 text-[11px] text-muted-foreground">None</p>}
                  </section>)}
                  {!visibleTaskGroups.length && <p role="status" className="px-2 py-3 text-center text-xs text-muted-foreground">No matching tasks.</p>}
                </div>
              </div>
            </section>}
            {!quick && showTemplates && <section aria-label="Reusable Plans" className="schedule-planning-panel schedule-plan-panel">
              <div className="schedule-panel-heading"><button type="button" className="schedule-panel-toggle" aria-expanded onClick={togglePlansPanel}><ChevronDown className="size-4" /> Reusable Plans</button></div>
              <div className="schedule-panel-body"><HabitTemplatesPanel dateId={selectedDateId} embedded /></div>
            </section>}
        <section className="schedule-scroll" ref={scrollRef} data-today-agenda-drop={quick || undefined} data-keyboard-primary data-keyboard-canvas data-keyboard-calendar
          tabIndex={0} aria-label={`${viewMode} calendar`} onKeyDown={onCalendarKey}
          onBlur={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setCursorMinute(null); }}
          style={{ "--schedule-item-min": `${HOUR_HEIGHT / 2}px` } as React.CSSProperties}
          key={viewMode === 'month' ? 'month' : 'timeline'}>
          {viewMode !== 'month' ? <div key={`${viewMode}-${rangeStart}`} className={`schedule-time-columns schedule-range-transition ${viewMode === 'week' ? 'schedule-time-columns-week' : ''}`}>
            <div className="schedule-time-gutter">
              {viewMode === 'week' && <><div className="schedule-day-header justify-center"><span className="text-[10px] text-muted-foreground">Time</span></div>
              <div className="schedule-shelf flex items-start justify-center" style={{ height: shelfHeight }}>
                <button type="button" aria-expanded={legacyShelfExpanded} onClick={() => setLegacyShelfExpanded(value => !value)}
                  aria-controls={weekDateIds.map(id => `${calendarId}-shelf-${id}`).join(' ')}
                  className="flex flex-col items-center gap-0.5 rounded text-[9px] text-muted-foreground hover:text-primary">
                  <ChevronDown className={`size-3 transition-transform motion-reduce:transition-none ${legacyShelfExpanded ? '' : '-rotate-90'}`} />All day
                </button>
              </div></>}
              <div className="relative" style={{ height: HOURS.length * HOUR_HEIGHT }}>
                {HOURS.map(hour => <div key={hour} className="schedule-hour-label" style={{ top: hour * HOUR_HEIGHT }}>
                  {clockLabel(hour * 60)}
                </div>)}
              </div>
            </div>
            {(viewMode === 'week' ? weekDays : [selectedDate]).map(date => renderTimelineColumn(date, viewMode === 'week'))}
          </div> :
          <div className="schedule-month">
            <div className="schedule-month-head">{monthDays.slice(0, 7).map(day => <span key={toDateId(day)}>{format(day, 'EEE')}</span>)}</div>
            <div className="schedule-month-grid">
              {monthDays.map(day => {
                const date = toDateId(day);
                const items = [
                  ...(eventsByDate[date] ?? []).map(event => ({ type: 'event' as const, event, time: event.isAllDay ? '' : event.startTime })),
                  ...(tasksByDate[date] ?? []).filter(task => task.status === 'pending' || showCompleted && task.status === 'finished')
                    .map(task => ({ type: 'task' as const, task, time: task.scheduledTime ?? '99:99' })),
                  ...(segmentsByDate[date] ?? []).map(segment => ({ type: 'segment' as const, segment, time: segment.startTime })),
                ].sort((a, b) => a.time.localeCompare(b.time));
                const openDay = () => { setSelectedDate(day); setViewMode('day'); };
                return <div key={date} className="schedule-month-cell" data-outside-month={!isSameMonth(day, selectedDate) || undefined}
                  data-schedule-shelf={date} data-schedule-month
                  onDragOver={event => event.preventDefault()} onDrop={event => handleTaskDrop(event, date, undefined, true)}>
                  <button className={`schedule-date-number ${date === todayId ? 'is-today' : ''}`} type="button" data-keyboard-month-day={date}
                    data-selected={date === selectedDateId || undefined} aria-label={format(day, 'EEEE, MMMM d, yyyy')} aria-current={date === todayId ? 'date' : undefined} onClick={openDay}>{format(day, 'd')}</button>
                  {items.slice(0, 3).map(item => {
                    if (item.type === 'event') return renderEvent(item.event, undefined, true);
                    if (item.type === 'segment') return <button key={`segment:${item.segment.id}`} type="button" className="schedule-entry schedule-month-entry schedule-block" onKeyDown={event => requestBlockDelete(event, item.segment, date)} onClick={() => { openDay(); if (item.segment.isLogged) openSegmentModal(item.segment); else setTrackingSegmentId(item.segment.id); }} title={item.segment.name}>
                      <DailyBlockAccent colorClass={dailyBlockGradient((segmentsByDate[date] ?? []).indexOf(item.segment))} className="schedule-block-accent" />
                      <span className="schedule-block-title task-detail-trigger">{item.segment.name}</span>
                    </button>;
                    const task = item.task;
                    const target = taskTarget(task);
                    const color = categories.find(category => category.id === task.categoryId)?.color;
                    return <button key={`task:${task.id}`} type="button" data-focused-delete-task={task.id}
                      data-schedule-selected={task.status === 'pending' && gesture.isSelected(target) || undefined}
                      className={`schedule-entry schedule-month-entry ${task.status === 'finished' ? 'line-through opacity-65' : 'schedule-movable'}`}
                      style={calendarAccent(validScheduleColor(color) ?? '#8457d5')} title={task.title}
                      onPointerDown={task.status === 'pending' ? event => gesture.start(event, target) : undefined}
                      onClickCapture={task.status === 'pending' ? event => { gesture.selectClick(event, target); } : undefined}
                      onClick={() => { if (!gesture.consumeClick()) setInspectingTask(task); }}>
                      {task.status === 'pending' && <span data-schedule-drag-grip aria-hidden="true" className="schedule-entry-grip"><GripVertical className="schedule-entry-icon" /></span>}
                      <span className="truncate">{task.title}</span>
                    </button>;
                  })}
                  {items.length > 3 && <button type="button" onClick={openDay} className="schedule-month-more font-medium text-primary">+{items.length - 3} more</button>}
                </div>;
              })}
            </div>
          </div>}
        </section>
          </div>
          </div>
        </div>
        <div id={summaryId} data-keyboard-primary tabIndex={-1} className="schedule-view-panel" data-open={showPlannerSummary} ref={node => node?.toggleAttribute('inert', !showPlannerSummary)} aria-hidden={!showPlannerSummary}>
          <div className="schedule-view-panel-inner">
          <div className="space-y-3 border-t border-border p-3 sm:p-4">
          {viewMode === 'day' && <PlanningFeedback tasks={selectedDayTasks} dateId={selectedDateId} />}
          <aside aria-label="Recorded time summary" className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
            <section className="rounded-xl border border-border p-4">
              <h2 className="mb-3 text-sm font-semibold">Weekly focus · {formatMinutes(capacity)} daily goal</h2>
              <div className="space-y-2">{weekDays.map(day => {
                const date = toDateId(day);
                const minutes = focusMinutesByDate[date] ?? 0;
                return <button type="button" key={date} className="w-full rounded text-left hover:bg-muted/30"
                  onClick={() => { setSelectedDate(day); setViewMode('day'); setShowPlannerSummary(false); }}>
                  <span className="mb-1 flex justify-between text-xs"><span>{format(day, 'EEE, MMM d')}</span><span>{formatMinutes(minutes)}</span></span>
                  <span className="block h-1 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, minutes / capacity * 100)}%` }} /></span>
                </button>;
              })}</div>
            </section>
            <section className="rounded-xl border border-border p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{format(selectedDate, 'MMM d')}</h2>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={(event) => {
                    const seedDate = selectedDateId > todayId ? todayId : selectedDateId;
                    const seedMinutes = seedDate === todayId ? Math.max(0, nowMinutes - 45) : 9 * 60;
                    const rounded = Math.max(0, Math.min(1435, Math.round(seedMinutes / 5) * 5));
                    setChillOpener(event.currentTarget);
                    setManualSessionSeed({ dateId: seedDate, time: clockLabel(rounded), kind: 'focus' });
                  }}
                >
                  <Plus className="size-3" aria-hidden="true" />
                  Log session
                </Button>
              </div>
              <p className="flex items-center gap-2 text-xs"><Timer className="size-4 text-amber-600" />{formatMinutes(totalFocusMinutes)} focused</p>
              <p className="mt-2 flex items-center gap-2 text-xs"><Coffee className="size-4 text-teal-600" />{selectedChillSeconds > 0 && selectedChillSeconds < 60 ? `${selectedChillSeconds}s` : formatMinutes(Math.floor(selectedChillSeconds / 60))} on break</p>
              <div className="mt-2 max-h-36 overflow-y-auto">
                {chillSessions.filter(session => totalChillSeconds([session], ...calendarDayBounds(selectedDateId)) > 0).map(session =>
                  <button key={session.id} type="button" onClick={event => { setChillOpener(event.currentTarget);
                    if (isCurrentCycleBreak(session, activeSession)) setLocation('/focus'); else setEditingChill(session); }}
                    className="flex w-full justify-between rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted">
                    <span>{format(new Date(session.startedAt), 'HH:mm')}–{format(new Date(session.endedAt), 'HH:mm')}</span>
                    <span>{session.durationSeconds < 60 ? `${session.durationSeconds}s` : formatMinutes(Math.floor(session.durationSeconds / 60))}</span>
                  </button>)}
              </div>
            </section>
          </aside>
          </div>
          </div>
        </div>
      </div>
      <TaskInspectorDrawer task={inspectingTask} isOpen={Boolean(inspectingTask)} onClose={() => setInspectingTask(null)} />
    </div>
  );
}
