import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { addDays, format } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import { HabitTrackingModal } from '@/components/HabitTrackingModal';
import { SegmentCard } from '@/components/SegmentCard';
import { SegmentModal } from '@/components/SegmentModal';
import { GlobalQuickAddModal } from '@/components/capture/GlobalQuickAddModal';
import { Kbd } from '@/components/ui/kbd';
import { useHabits } from '@/hooks/useHabits';
import { useGoals } from '@/hooks/useGoals';
import { useTasks } from '@/hooks/useTasks';
import { isTypingTarget, useHasKeyboard, shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { getSegmentCapacity } from '@/utils/taskCapacity';
import type {
  DayTemplate,
  HabitDefinition,
  NewTimeSegment,
  SegmentTemplate,
  TimeSegment,
} from '@/types/habits';
import { CalendarDays, ChevronDown, CopyPlus, LayoutTemplate, Moon, Pencil, Plus, Save, Trash2 } from 'lucide-react';

function dateIdFromOffset(offset: number): string {
  return format(addDays(new Date(), offset), 'yyyy-MM-dd');
}

// Grace window for night owls: for the first few hours after local midnight, "Today" keeps
// pointing at the day that just ended instead of silently jumping to a new, still-empty day.
const NIGHT_OWL_WINDOW_END_HOUR = 4; // 12:00 AM - 3:59 AM local time

function isWithinNightOwlWindow(hour: number): boolean {
  return hour < NIGHT_OWL_WINDOW_END_HOUR;
}

function dayOffsetLabel(offset: number): string {
  if (offset === -1) return 'Late Night';
  return offset === 0 ? 'Today' : 'Tomorrow';
}

function formatTemplateTime(template: SegmentTemplate): string {
  return `${template.startTime} - ${template.endTime}`;
}

function wishlistHabitDefinition(name: string): HabitDefinition {
  return {
    id: `wishlist_${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    name: name.trim(),
    type: 'checkmark',
    allowSkipDays: false,
    skipDays: [],
    schedule: { type: 'daily' },
    archivedAt: null,
  };
}

export default function Habits() {
  // -1 = Late Night (yesterday, for anyone still journaling past midnight), 0 = Today, 1 = Tomorrow.
  const [dayOffset, setDayOffset] = useState(() =>
    isWithinNightOwlWindow(new Date().getHours()) ? -1 : 0
  );
  // Forces selectedDate/selectedDateId to recompute after local midnight passes,
  // so a tab left open overnight doesn't keep showing yesterday as "Today".
  const [dayTick, setDayTick] = useState(() => new Date().toDateString());
  // Tracks the current local hour so the night-owl affordance can appear/disappear live
  // (e.g. at 4:00 AM) without needing a full page reload.
  const [currentHour, setCurrentHour] = useState(() => new Date().getHours());
  const isFirstDayTick = useRef(true);
  useEffect(() => {
    const id = setInterval(() => {
      const now = new Date();
      setDayTick((prev) => (prev !== now.toDateString() ? now.toDateString() : prev));
      setCurrentHour((prev) => (prev !== now.getHours() ? now.getHours() : prev));
    }, 30_000);
    return () => clearInterval(id);
  }, []);
  // When the calendar date actually rolls over while this tab is open (not on first mount),
  // keep a "Today" view pointed at the day that just ended — same grace a fresh page load
  // gets during the night-owl window — instead of silently jumping to the new, empty day.
  useEffect(() => {
    if (isFirstDayTick.current) {
      isFirstDayTick.current = false;
      return;
    }
    setDayOffset((prev) => (prev === 0 ? -1 : prev));
  }, [dayTick]);
  const isNightOwlWindow = isWithinNightOwlWindow(currentHour);
  const showLateNightOption = isNightOwlWindow || dayOffset === -1;
  const dayOptions = showLateNightOption
    ? [
        { label: 'Late Night', offset: -1 },
        { label: 'Today', offset: 0 },
        { label: 'Tomorrow', offset: 1 },
      ]
    : [
        { label: 'Today', offset: 0 },
        { label: 'Tomorrow', offset: 1 },
      ];
  const selectedDateId = useMemo(() => dateIdFromOffset(dayOffset), [dayOffset, dayTick]);
  const selectedDate = useMemo(() => addDays(new Date(), dayOffset), [dayOffset, dayTick]);
  const hasKeyboard = useHasKeyboard();
  const { settings } = useSettings();

  // Arrow-key day switching: ← Today, → Tomorrow. Mirrors the two-state
  // toggle below and stays local to this page since it's the only place
  // "day view" navigation makes sense.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!settings.enableShortcuts || e.defaultPrevented || isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (shortcutMatches(e, shortcutBinding(settings.keyboardBindings, 'day:today'))) {
        e.preventDefault();
        setDayOffset(0);
      } else if (shortcutMatches(e, shortcutBinding(settings.keyboardBindings, 'day:tomorrow'))) {
        e.preventDefault();
        setDayOffset(1);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.enableShortcuts, settings.keyboardBindings]);

  const {
    segments,
    previousDaySegments,
    allDayHabits,
    wishlistHabits,
    segmentTemplates,
    dayTemplates,
    historyLogs,
    loading,
    templatesLoading,
    error,
    createSegment,
    updateSegment,
    deleteSegment,
    updateHabitState,
    updateAllDayHabitState,
    saveSegmentTemplate,
    saveDayTemplate,
    applySegmentTemplate,
    applyDayTemplate,
    deleteSegmentTemplate,
    deleteDayTemplate,
    moveSegmentToTomorrow,
    splitSegment,
    duplicateSegment,
  } = useHabits(selectedDateId);
  const { goals } = useGoals();

  const {
    getTasksForSegment,
    addTask,
    editTask,
    toggleTaskStatus,
    deleteTask,
  } = useTasks();

  const [, setLocation] = useLocation();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddSegment, setQuickAddSegment] = useState<{ id: string; name: string } | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<TimeSegment | null>(null);
  const [trackingSegment, setTrackingSegment] = useState<TimeSegment | null>(null);
  const [trackingAllDay, setTrackingAllDay] = useState(false);
  const [dayTemplateName, setDayTemplateName] = useState('');
  const [templatesExpanded, setTemplatesExpanded] = useState(false);

  useEffect(() => {
    if (window.location.hash === '#habit-templates') {
      setTemplatesExpanded(true);
      requestAnimationFrame(() => document.getElementById('habit-templates')?.scrollIntoView({ block: 'start' }));
    }
  }, []);

  const savedHabits = useMemo(() => {
    const map = new Map<string, HabitDefinition>();
    const addHabit = (habit: HabitDefinition | null) => {
      if (!habit?.name.trim()) return;
      if (habit.archivedAt) return;
      const key = habit.name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, habit);
    };

    allDayHabits.forEach(addHabit);
    segments.forEach((segment) => segment.habits.forEach(addHabit));
    segmentTemplates.forEach((template) => template.habits.forEach(addHabit));
    dayTemplates.forEach((template) => {
      template.allDayHabits?.forEach(addHabit);
      template.segments.forEach((segment) => segment.habits.forEach(addHabit));
    });
    wishlistHabits.forEach((name) => addHabit(wishlistHabitDefinition(name)));

    return Array.from(map.values());
  }, [allDayHabits, dayTemplates, segmentTemplates, segments, wishlistHabits]);

  async function handleCreateSegment(segment: NewTimeSegment) {
    try {
      await createSegment(segment);
      toast.success('Segment added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add segment');
      throw err;
    }
  }

  async function handleUpdateSegment(id: string, updates: Partial<TimeSegment>) {
    try {
      await updateSegment(id, updates);
      toast.success('Segment updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update segment');
      throw err;
    }
  }

  async function handleDeleteSegment(id: string) {
    const segment = segments.find((item) => item.id === id);
    if (!confirm(`Delete the segment "${segment?.name ?? 'this segment'}"?`)) {
      return;
    }
    try {
      await deleteSegment(id);
      toast.success('Segment deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete segment');
    }
  }

  async function handleMoveSegmentToTomorrow(id: string) {
    try {
      await moveSegmentToTomorrow(id);
      toast.success('Segment moved to tomorrow');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not move segment to tomorrow');
    }
  }

  async function handleSplitSegment(id: string) {
    try {
      await splitSegment(id);
      toast.success('Segment split into two');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not split segment');
    }
  }

  async function handleDuplicateSegment(id: string) {
    try {
      await duplicateSegment(id);
      toast.success('Segment duplicated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not duplicate segment');
    }
  }

  // Scoped to the currently viewed day, matching the same filter used for the tracking modal's
  // task list — a segment id from a past/future day should never leak into this day's card.
  // Wrapped in useCallback so SegmentCard's memoized combinedItems isn't invalidated by a
  // fresh function identity on every unrelated re-render of this page.
  const getTasksForSegmentToday = useCallback(
    (segmentId: string) =>
      getTasksForSegment(segmentId).filter((task) => task.dateId === selectedDateId),
    [getTasksForSegment, selectedDateId],
  );

  async function handleAddTask(
    segmentId: string,
    segmentName: string,
    values: { title: string; estimatedMinutes?: number }
  ) {
    try {
      await addTask({
        segmentId,
        segmentName,
        dateId: selectedDateId,
        title: values.title,
        estimatedMinutes: values.estimatedMinutes,
      });
      toast.success('Task added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add task');
    }
  }

  async function handleEditTask(
    taskId: string,
    edits: { title?: string; estimatedMinutes?: number | null }
  ) {
    // Overbooking check — only when duration is being changed
    if (edits.estimatedMinutes != null) {
      // Find the task being edited across all date buckets
      const allTasks = [
        ...getTasksForSegment(trackingSegment?.id ?? ''),
      ];
      const task = allTasks.find((t) => t.id === taskId);
      if (task?.segmentId) {
        const others = getTasksForSegment(task.segmentId).filter(
          (t) => t.dateId === task.dateId && t.id !== taskId
        );
        const seg = segments.find((s) => s.id === task.segmentId);
        if (seg) {
          const capacity = getSegmentCapacity(seg, [
            ...others,
            { ...task, estimatedMinutes: edits.estimatedMinutes as number },
          ]);
          if (capacity.isOverbooked) {
            const overMinutes = Math.abs(capacity.differenceMinutes);
            const proceed = window.confirm(
              `This will overbook "${seg.name}" by ${overMinutes}m. Save anyway?`
            );
            if (!proceed) return;
          }
        }
      }
    }

    try {
      await editTask(taskId, edits);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update task');
    }
  }

  async function handleDeleteTask(id: string) {
    try {
      await deleteTask(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete task');
    }
  }

  async function handleCreateSegmentTemplate(segment: NewTimeSegment) {
    try {
      await saveSegmentTemplate(segment);
      toast.success('Segment template saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save segment template');
      throw err;
    }
  }

  async function handleSaveSegmentAsTemplate(segment: TimeSegment) {
    try {
      await saveSegmentTemplate(segment, segment.name);
      toast.success(`Saved "${segment.name}" as template`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save segment template');
    }
  }

  async function handleSaveDayTemplate(event: React.FormEvent) {
    event.preventDefault();
    try {
      await saveDayTemplate(dayTemplateName);
      setDayTemplateName('');
      toast.success('Day template saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save day template');
    }
  }

  async function handleApplySegmentTemplate(template: SegmentTemplate) {
    try {
      await applySegmentTemplate(template);
      toast.success(`Added ${template.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not apply segment template');
    }
  }

  async function handleApplyDayTemplate(template: DayTemplate) {
    if (segments.length > 0 && !confirm('Replace this day with the selected day template?')) {
      return;
    }
    try {
      await applyDayTemplate(template);
      toast.success(`Applied ${template.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not apply day template');
    }
  }

  async function handleDeleteSegmentTemplate(id: string) {
    try {
      const template = segmentTemplates.find((item) => item.id === id);
      if (!confirm(`Delete the segment template "${template?.name ?? 'this template'}"?`)) {
        return;
      }
      await deleteSegmentTemplate(id);
      toast.success('Segment template deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete segment template');
    }
  }

  async function handleDeleteDayTemplate(id: string) {
    try {
      const template = dayTemplates.find((item) => item.id === id);
      if (!confirm(`Delete the day template "${template?.name ?? 'this template'}"?`)) {
        return;
      }
      await deleteDayTemplate(id);
      toast.success('Day template deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete day template');
    }
  }

  return (
    <div className="flex flex-col bg-background lumina-mesh-bg">
      <main className="relative flex-1 py-5 sm:py-8">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-3 sm:gap-6 sm:px-4 md:px-6 lg:max-w-[1440px] lg:px-10 xl:px-16">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
          >
            <div className="min-w-0">
              <div className="mb-3 flex items-center gap-2">
                <div className="h-px w-5 rounded-full bg-primary/40" />
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                  Schedule · Daily blocks
                </p>
              </div>
              <p className="font-serif text-xl font-semibold tracking-tight text-foreground">Daily blocks</p>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">Manage today's blocks and habits. The daily timeline lives in Schedule.</p>
              <div className="mt-3 h-1 w-12 rounded-full bg-gradient-to-r from-primary to-primary/25" />
            </div>

            <div className="flex flex-col items-end gap-1.5 sm:w-[260px]">
              <div
                className={`grid w-full gap-2 rounded-2xl border border-border bg-card/60 p-1.5 shadow-sm backdrop-blur-xl ${
                  dayOptions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                {dayOptions.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setDayOffset(item.offset)}
                    className={`flex h-11 items-center justify-center gap-1 rounded-xl text-xs font-bold transition-all ${
                      dayOffset === item.offset
                        ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {item.offset === -1 && <Moon className="h-3 w-3 shrink-0" />}
                    {item.label}
                  </button>
                ))}
              </div>
              {hasKeyboard && (
                <div className="flex items-center gap-1 pr-1 text-[10px] text-muted-foreground">
                  <Kbd>←</Kbd>
                  <span>Today</span>
                  <span className="mx-0.5 opacity-50">·</span>
                  <Kbd>→</Kbd>
                  <span>Tomorrow</span>
                </div>
              )}
            </div>
          </motion.div>

          <div className="flex flex-col gap-4 sm:gap-6">
            <div className="flex flex-col gap-4 sm:gap-6">
              <section className="rounded-2xl border border-border bg-card/55 p-4 shadow-sm backdrop-blur-xl">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <CalendarDays className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary/80">
                      Planning {dayOffsetLabel(dayOffset)}
                    </p>
                    <h2 className="truncate text-lg font-bold text-foreground">
                      {format(selectedDate, 'EEEE, MMM d')}
                    </h2>
                    {dayOffset === -1 && (
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                        <Moon className="h-3 w-3 shrink-0 text-indigo-400" />
                        Still counts as last night — tap Today above once you're ready to start fresh.
                      </p>
                    )}
                  </div>
                </div>
              </section>

              {error && (
                <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
                  {error}
                </div>
              )}

              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.1 }}
                className="flex flex-col gap-4"
              >
            <section id="habit-templates" hidden className="scroll-mt-4 overflow-hidden rounded-2xl border border-border bg-card/45 backdrop-blur-xl">
              <button
                type="button"
                onClick={() => setTemplatesExpanded((current) => !current)}
                className="flex w-full items-center justify-between gap-3 border-b border-border/40 px-4 py-3 text-left"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
                    <LayoutTemplate className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                      Templates
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      Save blocks or apply a complete day
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                    {segmentTemplates.length + dayTemplates.length}
                  </span>
                  <motion.div animate={{ rotate: templatesExpanded ? 180 : 0 }} transition={{ duration: 0.18 }}>
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  </motion.div>
                </div>
              </button>

              <AnimatePresence initial={false}>
                {templatesExpanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="grid gap-4 px-4 py-4 md:grid-cols-2">
                      <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                          <LayoutTemplate className="h-4 w-4 text-primary" />
                          Segment Templates
                        </div>
                        {templatesLoading ? (
                          <div className="h-20 animate-pulse rounded-xl border border-border/50 bg-muted/45" />
                        ) : segmentTemplates.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                            No segment templates yet.
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {segmentTemplates.map((template) => (
                              <div key={template.id} className="rounded-xl border border-border/60 bg-background/45 p-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <h3 className="truncate text-sm font-bold text-foreground">{template.name}</h3>
                                    <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                                      {formatTemplateTime(template)} - {template.habits.length} habits
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSegmentTemplate(template.id)}
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                                    aria-label="Delete segment template"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleApplySegmentTemplate(template)}
                                  className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-primary/10 text-xs font-bold text-primary transition-colors hover:bg-primary/15"
                                >
                                  <CopyPlus className="h-3.5 w-3.5" />
                                  Add to {dayOffsetLabel(dayOffset)}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                          <CalendarDays className="h-4 w-4 text-primary" />
                          Day Templates
                        </div>
                        <form onSubmit={handleSaveDayTemplate} className="flex gap-2">
                          <input
                            type="text"
                            value={dayTemplateName}
                            onChange={(event) => setDayTemplateName(event.target.value)}
                            placeholder="Work day, rest day, deep focus day..."
                            className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                          <button
                            type="submit"
                            disabled={!dayTemplateName.trim()}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
                            aria-label="Save day template"
                          >
                            <Save className="h-4 w-4" />
                          </button>
                        </form>

                        {templatesLoading ? (
                          <div className="h-20 animate-pulse rounded-xl border border-border/50 bg-muted/45" />
                        ) : dayTemplates.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                            Save the current plan as a day template when it is ready.
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {dayTemplates.map((template) => (
                              <div key={template.id} className="rounded-xl border border-border/60 bg-background/45 p-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <h3 className="truncate text-sm font-bold text-foreground">{template.name}</h3>
                                    <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                                      {template.segments.length} segments - {template.wishlistHabits?.length ?? 0} wishlist
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteDayTemplate(template.id)}
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                                    aria-label="Delete day template"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleApplyDayTemplate(template)}
                                  className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-primary/10 text-xs font-bold text-primary transition-colors hover:bg-primary/15"
                                >
                                  <CopyPlus className="h-3.5 w-3.5" />
                                  Apply to {dayOffsetLabel(dayOffset)}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
                </section>
              </motion.div>
            </div>

            <section className="rounded-3xl border border-border/70 bg-card/55 p-4 shadow-sm backdrop-blur-xl sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Daily blocks</p>
                  <h2 className="mt-1 font-serif text-xl font-semibold text-foreground">{format(selectedDate, 'EEEE, MMM d')}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Edit blocks and track their habits here. View the timeline in Schedule.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setTrackingAllDay(true)} className="h-10 rounded-xl border border-border/70 bg-background/60 px-3 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-primary/10">All-day habits · {allDayHabits.filter((habit) => !habit.archivedAt).length}</button>
                  <button type="button" onClick={() => { setEditingSegment(null); setIsModalOpen(true); }} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground shadow-md shadow-primary/20 transition hover:bg-primary/90"><Plus className="h-4 w-4" /> Add block</button>
                </div>
              </div>

              {loading ? (
                <div className="grid gap-3 md:grid-cols-2"><div className="h-36 animate-pulse rounded-2xl bg-muted/50" /><div className="h-36 animate-pulse rounded-2xl bg-muted/50" /></div>
              ) : segments.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {segments.map((segment, index) => (
                    <div key={segment.id} className="min-h-[150px]">
                      <SegmentCard
                        segment={segment}
                        colorClass={['from-cyan-400 via-sky-500 to-indigo-500', 'from-emerald-400 via-teal-500 to-cyan-500', 'from-amber-300 via-orange-400 to-rose-400', 'from-fuchsia-400 via-pink-500 to-rose-500'][index % 4]}
                        tasks={getTasksForSegmentToday(segment.id)}
                        habitStates={Object.fromEntries(segment.habits.map((habit) => [habit.id, historyLogs[habit.id]?.[selectedDateId] ?? { status: 'pending' }]))}
                        onEdit={(item) => { setEditingSegment(item); setIsModalOpen(true); }}
                        onTrack={setTrackingSegment}
                        onDelete={handleDeleteSegment}
                        onSaveTemplate={handleSaveSegmentAsTemplate}
                        onMoveToTomorrow={handleMoveSegmentToTomorrow}
                        onSplit={handleSplitSegment}
                        onDuplicate={handleDuplicateSegment}
                        onToggleTask={toggleTaskStatus}
                        onStartFocusTask={(task) => setLocation(`/focus?taskId=${task.id}`)}
                        onQuickAddTask={(segId, segName) => { setQuickAddSegment({ id: segId, name: segName }); setQuickAddOpen(true); }}
                      />
                      {segment.isDefaultSleep && <button type="button" onClick={() => setLocation('/settings?category=plannerTasks#sleep-block-settings')} className="mt-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-indigo-300 transition hover:bg-indigo-400/10 hover:text-indigo-200">Default sleep settings →</button>}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-border/70 bg-background/30 px-4 py-8 text-center text-sm text-muted-foreground">No blocks planned for this day. Add a block to start your daily rhythm.</div>
              )}

              {previousDaySegments.length > 0 && (
                <div className="mt-5 border-t border-border/50 pt-4">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Continuing from last night</p>
                  <div className="flex flex-wrap gap-2">{previousDaySegments.map((segment) => <span key={segment.id} className="rounded-full border border-border/60 bg-background/45 px-3 py-1.5 text-xs text-muted-foreground">{segment.name} · until {segment.endTime}</span>)}</div>
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      <SegmentModal
        isOpen={isModalOpen}
        segment={editingSegment}
        onSave={handleCreateSegment}
        onUpdate={handleUpdateSegment}
        onDelete={handleDeleteSegment}
        availableHabits={savedHabits}
        availableGoals={goals}
        onClose={() => {
          setIsModalOpen(false);
          setEditingSegment(null);
        }}
      />

      <SegmentModal
        isOpen={isTemplateModalOpen}
        segment={null}
        onSave={handleCreateSegmentTemplate}
        availableHabits={savedHabits}
        availableGoals={goals}
        onClose={() => setIsTemplateModalOpen(false)}
        title="New Segment Template"
        description="Save a reusable block with its default habits."
        createLabel="Save Template"
      />

      <HabitTrackingModal
        isOpen={Boolean(trackingSegment)}
        title={trackingSegment?.name ?? 'Track Habits'}
        subtitle={trackingSegment ? `${trackingSegment.startTime} - ${trackingSegment.endTime}` : undefined}
        habits={trackingSegment?.habits ?? []}
        historyLogs={historyLogs}
        dateId={selectedDateId}
        onUpdateState={async (habitId, state) => {
          if (!trackingSegment) return;
          await updateHabitState(trackingSegment.id, habitId, state);
        }}
        tasks={trackingSegment ? getTasksForSegment(trackingSegment.id).filter((task) => task.dateId === selectedDateId) : undefined}
        onAddTask={
          trackingSegment
            ? (values) => handleAddTask(trackingSegment.id, trackingSegment.name, values)
            : undefined
        }
        onEditTask={handleEditTask}
        onToggleTask={toggleTaskStatus}
        onDeleteTask={handleDeleteTask}
        trackingSegmentRange={
          trackingSegment
            ? {
                id: trackingSegment.id,
                name: trackingSegment.name,
                startTime: trackingSegment.startTime,
                endTime: trackingSegment.endTime,
              }
            : undefined
        }
        notes={
          trackingSegment
            ? segments.find((item) => item.id === trackingSegment.id)?.notes ?? ''
            : undefined
        }
        onUpdateNotes={
          trackingSegment
            ? (nextNotes) => updateSegment(trackingSegment.id, { notes: nextNotes })
            : undefined
        }
        onClose={() => setTrackingSegment(null)}
      />

      <HabitTrackingModal
        isOpen={trackingAllDay}
        title="All-Day Habits"
        subtitle={format(selectedDate, 'EEEE, MMM d')}
        habits={allDayHabits}
        historyLogs={historyLogs}
        dateId={selectedDateId}
        onUpdateState={updateAllDayHabitState}
        onClose={() => setTrackingAllDay(false)}
      />

      <GlobalQuickAddModal
        isOpen={quickAddOpen}
        defaultDateId={selectedDateId}
        defaultSegmentId={quickAddSegment?.id}
        onClose={() => {
          setQuickAddOpen(false);
          setQuickAddSegment(null);
        }}
      />
    </div>
  );
}
