import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addDays, format, startOfWeek } from 'date-fns';
import { AlertTriangle, Archive, Check, Download, Flame, Hash, LineChart, Minus, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import type { HabitDefinition, HabitHistory, HabitState, HabitTrackerBackup } from '../types/habits';
import {
  calculateScheduledStreak,
  getHabitStreakStats,
  getWeeklyTargetStatus,
  isScheduledOnDate,
} from '../utils/habitSchedule';

interface LoopHabitTrackerProps {
  habits: HabitDefinition[];
  /** Habit name-keys (lowercased) in the order they appear in today's day-plan; drives the default sort. */
  plannedHabitOrder?: string[];
  historyLogs: HabitHistory;
  onUpdateHistory: (habitId: string, date: string, state: HabitState) => Promise<void>;
  onArchive?: (habitId: string) => Promise<void>;
  exportBackup: () => HabitTrackerBackup;
  restoreBackup: (backup: unknown) => Promise<void>;
}

interface NumericEditor {
  habit: HabitDefinition;
  date: string;
}

function dateIdFromOffset(offset: number): string {
  return format(addDays(new Date(), -offset), 'yyyy-MM-dd');
}

function getState(habit: HabitDefinition, historyLogs: HabitHistory, date: string): HabitState {
  return historyLogs[habit.id]?.[date] ?? { status: 'pending' };
}

function getIntensity(habit: HabitDefinition, state: HabitState): number {
  if (state.status === 'skipped') return 0.25;
  if (habit.type === 'checkmark') return state.status === 'finished' ? 1 : 0;

  const value = state.value ?? 0;
  const target = habit.targetAtLeast ?? 1;
  if (target <= 0) return value > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, value / target));
}

function nextCheckState(state: HabitState): HabitState {
  if (state.status === 'finished') return { status: 'skipped' };
  if (state.status === 'skipped') return { status: 'pending' };
  return { status: 'finished' };
}

function numericState(habit: HabitDefinition, value: number): HabitState {
  const targetAtLeast = habit.targetAtLeast ?? 0;
  const targetAtMost = habit.targetAtMost;
  const finished = value >= targetAtLeast && (targetAtMost === undefined || value <= targetAtMost);
  return { status: finished ? 'finished' : 'pending', value };
}

function completionPercent(habit: HabitDefinition, historyLogs: HabitHistory, dates: string[]): number {
  if (dates.length === 0) return 0;
  const done = dates.filter((date) => getIntensity(habit, getState(habit, historyLogs, date)) >= 1).length;
  return Math.round((done / dates.length) * 100);
}

function scoreDelta(habit: HabitDefinition, historyLogs: HabitHistory, current: string[], previous: string[]): number {
  return completionPercent(habit, historyLogs, current) - completionPercent(habit, historyLogs, previous);
}

function heatColor(intensity: number): string {
  if (intensity >= 1) return 'bg-emerald-500';
  if (intensity >= 0.66) return 'bg-emerald-400/80';
  if (intensity >= 0.33) return 'bg-primary/55';
  if (intensity > 0) return 'bg-amber-400/65';
  return 'bg-muted';
}

function streakEmoji(streak: number): string {
  if (streak >= 100) return '\u{1F48E}';
  if (streak >= 30) return '\u{1F3C6}';
  if (streak >= 14) return '\u26A1';
  if (streak >= 1) return '\u{1F525}';
  return '\u25CB';
}

function MiniTrend({ values }: { values: number[] }) {
  const points = values.map((value, index) => {
    const x = (index / Math.max(1, values.length - 1)) * 240;
    const y = 72 - value * 62;
    return `${x},${y}`;
  }).join(' ');

  return (
    <svg viewBox="0 0 240 80" className="h-24 w-full overflow-visible">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="3" className="text-primary" />
      <line x1="0" x2="240" y1="72" y2="72" className="stroke-border" strokeWidth="1" />
    </svg>
  );
}

export function LoopHabitTracker({
  habits,
  plannedHabitOrder = [],
  historyLogs,
  onUpdateHistory,
  onArchive,
  exportBackup,
  restoreBackup,
}: LoopHabitTrackerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dayCount, setDayCount] = useState(45);
  const [selectedHabit, setSelectedHabit] = useState<HabitDefinition | null>(null);
  const [numericEditor, setNumericEditor] = useState<NumericEditor | null>(null);
  const [overrideEditor, setOverrideEditor] = useState<NumericEditor | null>(null);

  const dates = useMemo(
    () => Array.from({ length: dayCount }, (_, index) => dateIdFromOffset(index)),
    [dayCount]
  );
  const monthDates = useMemo(() => Array.from({ length: 30 }, (_, index) => dateIdFromOffset(index)), []);
  const previousMonthDates = useMemo(() => Array.from({ length: 30 }, (_, index) => dateIdFromOffset(index + 30)), []);
  const yearDates = useMemo(() => Array.from({ length: 365 }, (_, index) => dateIdFromOffset(index)), []);
  const selectedHabitStats = selectedHabit ? getHabitStreakStats(selectedHabit, historyLogs) : null;
  const selectedHabitWeeklyStatus = selectedHabit ? getWeeklyTargetStatus(selectedHabit, historyLogs) : 'not_applicable';

  const orderedHabits = useMemo(() => {
    const seen = new Set<string>();
    const deduped = habits.filter((habit) => {
      if (habit.archivedAt) return false;
      const key = typeof habit.name === 'string' ? habit.name.trim().toLowerCase() : '';
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (plannedHabitOrder.length === 0) return deduped;

    const planIndex = new Map(plannedHabitOrder.map((key, index) => [key, index]));
    return [...deduped].sort((a, b) => {
      const aKey = a.name.trim().toLowerCase();
      const bKey = b.name.trim().toLowerCase();
      const aIndex = planIndex.get(aKey);
      const bIndex = planIndex.get(bKey);
      if (aIndex === undefined && bIndex === undefined) return 0;
      if (aIndex === undefined) return 1;
      if (bIndex === undefined) return -1;
      return aIndex - bIndex;
    });
  }, [habits, plannedHabitOrder]);

  async function handleCellClick(habit: HabitDefinition, date: string) {
    if (!isScheduledOnDate(habit, new Date(`${date}T00:00:00`))) return;
    const state = getState(habit, historyLogs, date);
    if (habit.type === 'numerical') {
      if (state.status === 'finished') {
        await onUpdateHistory(habit.id, date, { status: 'skipped' });
        return;
      }
      if (state.status === 'skipped') {
        await onUpdateHistory(habit.id, date, { status: 'pending' });
        return;
      }
      setNumericEditor({ habit, date });
      return;
    }

    await onUpdateHistory(habit.id, date, nextCheckState(state));
  }

  function handleExport() {
    const payload = exportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `loop_backup_${format(new Date(), 'yyyy-MM-dd')}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function handleImport(file: File | undefined) {
    if (!file) return;

    try {
      const text = await file.text();
      await restoreBackup(JSON.parse(text));
      toast.success('Backup Restored Successfully');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not restore backup');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  const numericEditorState = numericEditor ? getState(numericEditor.habit, historyLogs, numericEditor.date) : null;

  return (
    <section className="flex min-h-[calc(100svh-15rem)] flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card/45 backdrop-blur-xl">
      <div className="flex items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
            Habit Tracker
          </p>
          <p className="truncate text-xs text-muted-foreground">
            Loop-style history with inline editing
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Export habit backup"
          >
            <Upload className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Import habit backup"
          >
            <Download className="h-4 w-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(event) => handleImport(event.target.files?.[0])}
          />
        </div>
      </div>

      <div
        className="flex-1 overflow-auto overscroll-x-contain"
        onScroll={(event) => {
          const target = event.currentTarget;
          if (target.scrollLeft + target.clientWidth > target.scrollWidth - 240) {
            setDayCount((current) => Math.min(current + 30, 720));
          }
        }}
      >
        <div
          className="min-w-max"
          style={{ display: 'grid', gridTemplateColumns: `minmax(172px, 220px) repeat(${dates.length}, 44px)` }}
        >
          <div className="sticky left-0 z-20 border-b border-r border-border bg-card/95 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground backdrop-blur">
            Habit
          </div>
          {dates.map((date, index) => (
            <div key={date} className="border-b border-border px-1 py-2 text-center">
              <p className="text-[10px] font-bold text-foreground">{index === 0 ? 'Today' : format(new Date(`${date}T00:00:00`), 'd')}</p>
              <p className="text-[9px] font-semibold text-muted-foreground">{format(new Date(`${date}T00:00:00`), 'EEE')}</p>
            </div>
          ))}

          {orderedHabits.length === 0 ? (
            <div className="col-span-full px-4 py-8 text-center text-xs text-muted-foreground">
              Add habits to segments or all-day habits to populate the tracker.
            </div>
          ) : (
            orderedHabits.map((habit) => {
              const streakStats = getHabitStreakStats(habit, historyLogs);
              const weeklyStatus = getWeeklyTargetStatus(habit, historyLogs);
              const isWeeklyAtRisk = weeklyStatus === 'at_risk';
              const isWeeklyBroken = weeklyStatus === 'broken';

              return (
                <div key={habit.id} className="contents">
                  <button
                    type="button"
                    onClick={() => setSelectedHabit(habit)}
                    className={`sticky left-0 z-10 flex min-h-11 items-center gap-2 border-b border-r border-border bg-card/95 px-3 text-left backdrop-blur transition-colors hover:bg-muted ${
                      isWeeklyBroken ? 'ring-1 ring-red-400/70' : isWeeklyAtRisk ? 'ring-1 ring-amber-400/70' : ''
                    }`}
                  >
                    {habit.type === 'numerical' ? <Hash className="h-3.5 w-3.5 text-primary" /> : <Flame className="h-3.5 w-3.5 text-primary" />}
                    <span
                      className="flex h-7 min-w-12 shrink-0 items-center justify-center gap-1 rounded-lg border border-border bg-background/55 px-1.5 text-[11px] font-bold text-foreground"
                      title={`${streakStats.current} day streak`}
                      aria-label={`${habit.name} streak ${streakStats.current} days`}
                    >
                      <span aria-hidden="true">{streakEmoji(streakStats.current)}</span>
                      <span>{streakStats.current}</span>
                    </span>
                    {isWeeklyBroken || isWeeklyAtRisk ? (
                      <span
                        className={`flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[10px] font-bold uppercase tracking-[0.12em] ${
                          isWeeklyBroken
                            ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-200'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-200'
                        }`}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {isWeeklyBroken ? 'Broken' : 'At risk'}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">{habit.name}</span>
                  </button>
                  {dates.map((date) => {
                    const scheduled = isScheduledOnDate(habit, new Date(`${date}T00:00:00`));
                    const state = getState(habit, historyLogs, date);
                    const intensity = getIntensity(habit, state);

                    return (
                      <div key={`${habit.id}-${date}`} className="border-b border-border p-1">
                        <button
                          type="button"
                          disabled={!scheduled}
                          onClick={() => handleCellClick(habit, date)}
                          className={`flex h-9 w-9 items-center justify-center rounded-lg text-[11px] font-bold transition-colors ${
                            scheduled ? heatColor(intensity) : 'bg-transparent opacity-35'
                          }`}
                          aria-label={scheduled ? `Edit ${habit.name} on ${date}` : `${habit.name} is not scheduled on ${date}`}
                        >
                          {scheduled
                            ? habit.type === 'numerical'
                              ? state.status === 'skipped' ? <Minus className="h-4 w-4" /> : state.value ?? ''
                              : state.status === 'finished'
                                ? <Check className="h-4 w-4" />
                                : state.status === 'skipped'
                                  ? <Minus className="h-4 w-4" />
                                  : null
                            : null}
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      </div>

      {numericEditor && numericEditorState && createPortal((
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 px-3 py-6 backdrop-blur-lg" onClick={() => setNumericEditor(null)}>
          <div
            className="flex max-h-[86svh] w-full max-w-md flex-col rounded-2xl border border-border bg-popover p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary/80">Numerical Habit</p>
                <h3 className="truncate text-lg font-bold text-foreground">{numericEditor.habit.name}</h3>
                <p className="text-xs font-semibold text-muted-foreground">
                  {numericEditor.date}
                  {numericEditor.habit.unit ? ` - ${numericEditor.habit.unit}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNumericEditor(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close numerical habit editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 flex-col justify-center gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateHistory(numericEditor.habit.id, numericEditor.date, numericState(numericEditor.habit, Math.max(0, (numericEditorState.value ?? 0) - 1)))}
                  className="h-12 w-12 rounded-xl border border-border text-base font-bold"
                >
                  -
                </button>
                <input
                  type="number"
                  min={0}
                  value={numericEditorState.value ?? 0}
                  onChange={(event) => onUpdateHistory(numericEditor.habit.id, numericEditor.date, numericState(numericEditor.habit, Number(event.target.value)))}
                  className="h-12 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-center text-lg font-bold outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => onUpdateHistory(numericEditor.habit.id, numericEditor.date, numericState(numericEditor.habit, (numericEditorState.value ?? 0) + 1))}
                  className="h-12 w-12 rounded-xl bg-primary text-base font-bold text-primary-foreground"
                >
                  +
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateHistory(numericEditor.habit.id, numericEditor.date, { status: 'skipped' });
                    setNumericEditor(null);
                  }}
                  className="h-11 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Skip Day
                </button>
                <button
                  type="button"
                  onClick={() => setNumericEditor(null)}
                  className="h-11 rounded-xl bg-primary text-xs font-bold text-primary-foreground"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      ), document.body)}

      {selectedHabit && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xl" onClick={() => setSelectedHabit(null)}>
          <aside
            className="ml-auto flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-border bg-popover shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-popover/95 px-4 py-4 backdrop-blur">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Analytics</p>
                <h2 className="truncate text-lg font-bold text-foreground">{selectedHabit.name}</h2>
                {selectedHabit.type === 'numerical' && (
                  <p className="text-xs font-semibold text-muted-foreground">
                    Target {selectedHabit.targetAtLeast ?? 0}{selectedHabit.unit ? ` ${selectedHabit.unit}` : ''}
                    {selectedHabit.targetAtMost !== undefined
                      ? ` to ${selectedHabit.targetAtMost}${selectedHabit.unit ? ` ${selectedHabit.unit}` : ''}`
                      : ''}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {onArchive && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onArchive(selectedHabit.id);
                      setSelectedHabit(null);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-amber-500/10 hover:text-amber-600"
                    aria-label="Archive habit"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedHabit(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="Close analytics"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-4 px-4 py-4">
              {selectedHabitWeeklyStatus !== 'not_applicable' && (
                <div
                  className={`rounded-xl border p-3 text-xs font-semibold ${
                    selectedHabitWeeklyStatus === 'broken'
                      ? 'border-red-500/30 bg-red-500/10 text-red-200'
                      : selectedHabitWeeklyStatus === 'at_risk'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-bold">
                        {selectedHabitWeeklyStatus === 'broken'
                          ? 'Weekly target broken'
                          : selectedHabitWeeklyStatus === 'at_risk'
                            ? 'Weekly target at risk'
                            : 'Weekly target met'}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed opacity-90">
                        {selectedHabitWeeklyStatus === 'broken'
                          ? 'Not enough remaining time this week to meet the target.'
                          : 'This week has no slack left. One missed completion will break the target.'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {[
                  ['Score', `${completionPercent(selectedHabit, historyLogs, monthDates)}%`],
                  ['MoM', `${scoreDelta(selectedHabit, historyLogs, monthDates, previousMonthDates)}%`],
                  ['YoY', `${scoreDelta(selectedHabit, historyLogs, yearDates.slice(0, 90), yearDates.slice(90, 180))}%`],
                  ['Logs', `${Object.keys(historyLogs[selectedHabit.id] ?? {}).length}`],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-border bg-background/45 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
                    <p className="mt-1 text-2xl font-bold text-foreground">{value}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-border bg-background/45 p-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  Streak History
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-border bg-background/45 p-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Current</p>
                    <p className="mt-1 text-xl font-bold text-foreground">
                      {selectedHabitStats?.current ?? calculateScheduledStreak(selectedHabit, historyLogs)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background/45 p-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Best</p>
                    <p className="mt-1 text-xl font-bold text-foreground">{selectedHabitStats?.best ?? 0}</p>
                  </div>
                  <div className="rounded-lg border border-border bg-background/45 p-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Last break</p>
                    <p className="mt-1 text-[11px] font-bold text-foreground">
                      {selectedHabitStats?.lastBrokenDate
                        ? format(new Date(`${selectedHabitStats.lastBrokenDate}T00:00:00`), 'dd MMM')
                        : 'Never'}
                    </p>
                  </div>
                </div>
              </div>

              <section className="rounded-xl border border-border bg-background/45 p-3">
                <div className="mb-2 flex items-center gap-2 text-xs font-bold text-foreground">
                  <LineChart className="h-4 w-4 text-primary" />
                  Trend
                </div>
                <MiniTrend values={monthDates.slice().reverse().map((date) => getIntensity(selectedHabit, getState(selectedHabit, historyLogs, date)))} />
              </section>

              <section className="rounded-xl border border-border bg-background/45 p-3">
                <p className="mb-3 text-xs font-bold text-foreground">Frequency</p>
                <div className="grid grid-cols-7 items-end gap-1">
                  {Array.from({ length: 7 }, (_, day) => {
                    const dayDates = yearDates.filter((date) => new Date(`${date}T00:00:00`).getDay() === day);
                    const value = completionPercent(selectedHabit, historyLogs, dayDates) / 100;
                    return (
                      <div key={day} className="flex flex-col items-center gap-1">
                        <div className="w-full rounded-t-lg bg-primary/70" style={{ height: 12 + value * 72 }} />
                        <span className="text-[9px] font-bold text-muted-foreground">
                          {format(addDays(startOfWeek(new Date()), day), 'EEEEE')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-xl border border-border bg-background/45 p-3">
                <p className="mb-3 text-xs font-bold text-foreground">Year Heatmap</p>
                <div className="grid grid-flow-col grid-rows-7 gap-1 overflow-x-auto pb-2">
                  {yearDates.slice().reverse().map((date) => {
                    const state = getState(selectedHabit, historyLogs, date);
                    const intensity = getIntensity(selectedHabit, state);
                    return (
                      <button
                        key={date}
                        type="button"
                        onClick={() => {
                          setOverrideEditor({ habit: selectedHabit, date });
                        }}
                        className={`h-3 w-3 rounded-[3px] ${heatColor(intensity)}`}
                        aria-label={`Edit ${selectedHabit.name} on ${date}`}
                      />
                    );
                  })}
                </div>
              </section>
            </div>
          </aside>
        </div>
      )}

      {overrideEditor && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 px-4 backdrop-blur-lg" onClick={() => setOverrideEditor(null)}>
          <div
            className="w-full max-w-xs rounded-2xl border border-border bg-popover p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary/80">
                  Override
                </p>
                <h3 className="truncate text-sm font-bold text-foreground">{overrideEditor.habit.name}</h3>
                <p className="text-xs font-semibold text-muted-foreground">{overrideEditor.date}</p>
              </div>
              <button
                type="button"
                onClick={() => setOverrideEditor(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close override editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {overrideEditor.habit.type === 'checkmark' ? (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateHistory(overrideEditor.habit.id, overrideEditor.date, { status: 'finished' })}
                  className="h-10 rounded-xl bg-primary text-xs font-bold text-primary-foreground"
                >
                  Check
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateHistory(overrideEditor.habit.id, overrideEditor.date, { status: 'skipped' })}
                  className="h-10 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Skip
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateHistory(overrideEditor.habit.id, overrideEditor.date, { status: 'pending' })}
                  className="h-10 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Uncheck
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const state = getState(overrideEditor.habit, historyLogs, overrideEditor.date);
                      onUpdateHistory(overrideEditor.habit.id, overrideEditor.date, numericState(overrideEditor.habit, Math.max(0, (state.value ?? 0) - 1)));
                    }}
                    className="h-10 w-10 rounded-xl border border-border text-sm font-bold"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={0}
                    value={getState(overrideEditor.habit, historyLogs, overrideEditor.date).value ?? 0}
                    onChange={(event) => onUpdateHistory(overrideEditor.habit.id, overrideEditor.date, numericState(overrideEditor.habit, Number(event.target.value)))}
                    className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-center text-sm font-bold outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const state = getState(overrideEditor.habit, historyLogs, overrideEditor.date);
                      onUpdateHistory(overrideEditor.habit.id, overrideEditor.date, numericState(overrideEditor.habit, (state.value ?? 0) + 1));
                    }}
                    className="h-10 w-10 rounded-xl bg-primary text-sm font-bold text-primary-foreground"
                  >
                    +
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateHistory(overrideEditor.habit.id, overrideEditor.date, { status: 'skipped' })}
                    className="h-10 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Skip
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateHistory(overrideEditor.habit.id, overrideEditor.date, { status: 'pending' })}
                    className="h-10 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
