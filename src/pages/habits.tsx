import { isScheduledOnDate } from '@/utils/habitSchedule';
import { dailyBlockGradient } from '@/components/DailyBlockAppearance';
import { Skeleton } from '@/components/ui/skeleton';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { collapseMotion, surfaceMotion, UI_TRANSITION } from '@/lib/uiMotion';
import { toast } from '@/lib/toast';
import { HabitTrackingModal } from '@/components/HabitTrackingModal';
import { SegmentCard } from '@/components/SegmentCard';
import { SegmentModal } from '@/components/SegmentModal';
import { GlobalQuickAddModal } from '@/components/capture/GlobalQuickAddModal';
import { Kbd } from '@/components/ui/kbd';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useHabits } from '@/hooks/useHabits';
import { useGoals } from '@/hooks/useGoals';
import { useTasks } from '@/hooks/useTasks';
import { isTypingTarget, shortcutBinding, shortcutMatches, useShortcutHints, openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { parseLocalDateId } from '@/utils/localDate';
import type { BlockTaskLinkChange } from '@/utils/blockTaskLinks';
import type {
  DayTemplate,
  HabitDefinition,
  NewTimeSegment,
  SegmentTemplate,
  TimeSegment,
} from '@/types/habits';
import { CalendarDays, ChevronDown, CopyPlus, LayoutTemplate, Moon, Pencil, Plus, Save, Trash2 } from 'lucide-react';

function dayOffsetLabel(offset: number): string {
  if (offset === -1) return 'Yesterday';
  if (offset === 0) return 'Today';
  return offset === 1 ? 'Tomorrow' : 'selected day';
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
  const { todayId } = useActivityDay();
  const search = useSearch();
  const requestedDate = parseLocalDateId(new URLSearchParams(search).get('date') ?? '');
  const [dayOffset, setDayOffset] = useState(() => requestedDate
    ? differenceInCalendarDays(requestedDate, new Date(`${todayId}T12:00:00`)) : 0);
  const dayOptions = [{ label: 'Yesterday', offset: -1 }, { label: 'Today', offset: 0 }, { label: 'Tomorrow', offset: 1 }];
  const selectedDate = useMemo(() => addDays(new Date(`${todayId}T12:00:00`), dayOffset), [todayId, dayOffset]);
  const selectedDateId = format(selectedDate, 'yyyy-MM-dd');
  const { settings } = useSettings();
  const hasKeyboard = useShortcutHints(settings);

  // Arrow-key day switching: ← Today, → Tomorrow. Mirrors the two-state
  // toggle below and stays local to this page since it's the only place
  // "day view" navigation makes sense.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!settings.enableShortcuts || e.defaultPrevented || isTypingTarget(e.target)) return;
      if (e.isComposing || e.getModifierState('AltGraph') || openKeyboardOverlay()) return;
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
  }, [settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings]);

  useEffect(() => {
    const onNew = () => {
      setEditingSegment(null);
      setIsModalOpen(true);
    };
    window.addEventListener('karmyatra:new-item', onNew);
    return () => window.removeEventListener('karmyatra:new-item', onNew);
  }, []);

  const { savedHabits: habitLibrary,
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
    getTasksForDate,
    toggleTaskStatus,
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

    habitLibrary.forEach(addHabit);
    wishlistHabits.forEach((name) => addHabit(wishlistHabitDefinition(name)));

    return Array.from(map.values());
  }, [habitLibrary, wishlistHabits]);

  async function handleCreateSegment(segment: NewTimeSegment, links?: BlockTaskLinkChange[]) {
    try {
      await createSegment(segment, links);
      toast.success('Segment added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add segment');
      throw err;
    }
  }

  async function handleUpdateSegment(id: string, updates: Partial<TimeSegment>, links?: BlockTaskLinkChange[]) {
    try {
      await updateSegment(id, updates, links);
      toast.success('Segment updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update segment');
      throw err;
    }
  }

  type HabitsConfirmAction =
    | { kind: 'delete-segment'; id: string; name: string }
    | { kind: 'apply-day-template'; template: DayTemplate }
    | { kind: 'delete-segment-template'; id: string; name: string }
    | { kind: 'delete-day-template'; id: string; name: string };
  const [confirmAction, setConfirmAction] = useState<HabitsConfirmAction | null>(null);

  function handleDeleteSegment(id: string) {
    const segment = segments.find((item) => item.id === id);
    setConfirmAction({ kind: 'delete-segment', id, name: segment?.name ?? 'this segment' });
  }

  async function handleDeleteSegmentImmediate(id: string) {
    try {
      await deleteSegment(id);
      toast.success('Segment deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete segment');
      throw err;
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
    if (segments.length > 0) {
      setConfirmAction({ kind: 'apply-day-template', template });
      return;
    }
    try {
      await applyDayTemplate(template);
      toast.success(`Applied ${template.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not apply day template');
    }
  }

  function handleDeleteSegmentTemplate(id: string) {
    const template = segmentTemplates.find((item) => item.id === id);
    setConfirmAction({ kind: 'delete-segment-template', id, name: template?.name ?? 'this template' });
  }

  function handleDeleteDayTemplate(id: string) {
    const template = dayTemplates.find((item) => item.id === id);
    setConfirmAction({ kind: 'delete-day-template', id, name: template?.name ?? 'this template' });
  }

  async function runConfirmedAction() {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    if (action.kind === 'delete-segment') {
      try {
        await deleteSegment(action.id);
        toast.success('Segment deleted');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not delete segment');
      }
      return;
    }
    if (action.kind === 'apply-day-template') {
      try {
        await applyDayTemplate(action.template);
        toast.success(`Applied ${action.template.name}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not apply day template');
      }
      return;
    }
    if (action.kind === 'delete-segment-template') {
      try {
        await deleteSegmentTemplate(action.id);
        toast.success('Segment template deleted');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not delete segment template');
      }
      return;
    }
    try {
      await deleteDayTemplate(action.id);
      toast.success('Day template deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete day template');
    }
  }

  return (
    <div className="app-glass-canvas flex flex-col bg-background lumina-mesh-bg">
      <main className="workspace-page relative flex-1">
        <div className="flex w-full flex-col gap-4 sm:gap-6">
          <motion.div
            {...surfaceMotion()}
            className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
          >
            <div className="min-w-0">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Schedule · Daily blocks
              </p>
              <p className="font-serif text-xl font-semibold tracking-tight text-foreground">Daily blocks</p>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">Manage today's blocks and habits. The daily timeline lives in Schedule.</p>
            </div>

            <div className="flex flex-col items-end gap-1.5 sm:w-[260px]">
              <div
                className={`app-glass-surface grid w-full gap-2 rounded-2xl border border-border bg-card/60 p-1.5 shadow-sm surface-tint ${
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
              <section className="rounded-2xl border border-border app-panel-fill p-4 shadow-sm">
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
                {...surfaceMotion()}
                className="flex flex-col gap-4"
              >
            <section id="habit-templates" hidden className="scroll-mt-4 overflow-hidden rounded-2xl border border-border app-panel-fill">
              <button
                type="button"
                onClick={() => setTemplatesExpanded((current) => !current)}
                aria-expanded={templatesExpanded}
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
                  <span className="rounded-md bg-primary/12 px-2 py-0.5 text-[10px] font-bold tabular-nums text-primary">
                    {segmentTemplates.length + dayTemplates.length}
                  </span>
                  <motion.div animate={{ rotate: templatesExpanded ? 180 : 0 }} transition={UI_TRANSITION}>
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  </motion.div>
                </div>
              </button>

              <AnimatePresence initial={false}>
                {templatesExpanded && (
                  <motion.div
                    {...collapseMotion()}
                    className="overflow-hidden"
                  >
                    <div className="grid gap-4 px-4 py-4 md:grid-cols-2">
                      <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                          <LayoutTemplate className="h-4 w-4 text-primary" />
                          Segment Templates
                        </div>
                        {templatesLoading ? (
                          <Skeleton className="h-20 rounded-xl border border-border/50 bg-muted/45" />
                        ) : segmentTemplates.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                            No segment templates yet.
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {segmentTemplates.map((template) => (
                              <div key={template.id} className="app-glass-surface rounded-xl border border-border/60 bg-background/45 p-3">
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
                          <Skeleton className="h-20 rounded-xl border border-border/50 bg-muted/45" />
                        ) : dayTemplates.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                            Save the current plan as a day template when it is ready.
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {dayTemplates.map((template) => (
                              <div key={template.id} className="app-glass-surface rounded-xl border border-border/60 bg-background/45 p-3">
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

            <section className="rounded-3xl border border-border/70 app-panel-fill p-4 shadow-sm sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Daily blocks</p>
                  <h2 className="mt-1 font-serif text-xl font-semibold text-foreground">{format(selectedDate, 'EEEE, MMM d')}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Edit blocks and track their habits here. View the timeline in Schedule.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setTrackingAllDay(true)} className="h-10 rounded-xl border border-border/70 bg-background/60 px-3 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-primary/10">All-day habits · {allDayHabits.filter((habit) => !habit.archivedAt).length}</button>
                  <button type="button" data-keyboard-fallback onClick={() => { setEditingSegment(null); setIsModalOpen(true); }} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground shadow-md shadow-primary/20 transition hover:bg-primary/90"><Plus className="h-4 w-4" /> Add block</button>
                </div>
              </div>

              {loading ? (
                <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-36 rounded-2xl bg-muted/50" /><Skeleton className="h-36 rounded-2xl bg-muted/50" /></div>
              ) : segments.length > 0 ? (
                <div data-keyboard-primary tabIndex={-1} className="grid gap-3 outline-none md:grid-cols-2 xl:grid-cols-3">
                  {segments.map((segment, index) => (
                    <div key={segment.id} className="min-h-[150px]">
                      <SegmentCard
                        segment={segment}
                        colorClass={dailyBlockGradient(index)}
                        tasks={getTasksForSegmentToday(segment.id)}
                        habitStates={Object.fromEntries(segment.habits.map((habit) => [habit.id, historyLogs[habit.id]?.[selectedDateId] ?? { status: 'pending' }]))}
                        onEdit={(item) => { setEditingSegment(item); setIsModalOpen(true); }}
                        onTrack={setTrackingSegment}
                        habitCanToggle={habit => isScheduledOnDate(habit, selectedDate)}
                        onToggleHabit={(habit, state) => updateHabitState(segment.id, habit.id, state)}
                        onDelete={handleDeleteSegment}
                        onSaveTemplate={handleSaveSegmentAsTemplate}
                        onMoveToTomorrow={handleMoveSegmentToTomorrow}
                        onSplit={handleSplitSegment}
                        onDuplicate={handleDuplicateSegment}
                        onToggleTask={toggleTaskStatus}
                        onStartFocusTask={(task) => setLocation(`/focus?taskId=${task.id}`)}
                        onQuickAddTask={(segId, segName) => { setQuickAddSegment({ id: segId, name: segName }); setQuickAddOpen(true); }}
                      />
                      {segment.isDefaultSleep && <button type="button" onClick={() => setLocation('/settings?category=dayTime#sleep-block-settings')} className="mt-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-indigo-300 transition hover:bg-indigo-400/10 hover:text-indigo-200">Day & sleep settings →</button>}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="app-glass-surface rounded-2xl border border-dashed border-border/70 bg-background/30 px-4 py-8 text-center text-sm text-muted-foreground">No blocks planned for this day. Add a block to start your daily rhythm.</div>
              )}

              {previousDaySegments.length > 0 && (
                <div className="mt-5 border-t border-border/50 pt-4">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Continuing from last night</p>
                  <div className="flex flex-wrap gap-2">{previousDaySegments.map((segment) => <span key={segment.id} className="rounded-lg border border-border/60 bg-background/45 px-2.5 py-1 text-xs tabular-nums text-muted-foreground">{segment.name} · until {segment.endTime}</span>)}</div>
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
        onDelete={handleDeleteSegmentImmediate}
        availableTasks={getTasksForDate(selectedDateId)}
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

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => { if (!open) setConfirmAction(null); }}
        title={
          confirmAction?.kind === 'apply-day-template'
            ? `Apply “${confirmAction.template.name}”?`
            : confirmAction?.kind === 'delete-segment'
              ? `Delete segment “${confirmAction.name}”?`
              : confirmAction
                ? `Delete template “${confirmAction.name}”?`
                : ''
        }
        description={
          confirmAction?.kind === 'apply-day-template'
            ? 'Replace this day with the selected day template?'
            : 'This action cannot be undone.'
        }
        confirmLabel={confirmAction?.kind === 'apply-day-template' ? 'Replace day' : 'Delete'}
        destructive={confirmAction?.kind !== 'apply-day-template'}
        onConfirm={runConfirmedAction}
      />
    </div>
  );
}
