import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Clock,
  Coffee,
  Copy,
  FileText,
  Flame,
  ListChecks,
  RefreshCw,
  Star,
} from 'lucide-react';
import { useSearch } from 'wouter';
import { Skeleton } from '@/components/ui/skeleton';
import { DateField } from '@/components/ui/date-field';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { WeeklyAnalysisButton } from '@/components/WeeklyAnalysisButton';
import { AnalysisOverviewTab } from '@/components/analysis/AnalysisOverviewTab';
import { AnalysisTrendsTab } from '@/components/analysis/AnalysisTrendsTab';
import { AnalysisReportsTab } from '@/components/analysis/AnalysisReportsTab';
import { DayDrilldownModal } from '@/components/analysis/DayDrilldownModal';
import { useSettings } from '@/context/SettingsContext';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useAnalysisReports } from '@/hooks/useAnalysisReports';
import { useCategories } from '@/hooks/useCategories';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useCoreWhyNote } from '@/hooks/useCoreWhyNote';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useGoals } from '@/hooks/useGoals';
import { useHabits } from '@/hooks/useHabits';
import { useReflections } from '@/hooks/useReflections';
import { useTasks } from '@/hooks/useTasks';
import { useWeeklyReview } from '@/hooks/useWeeklyReview';
import { toast } from '@/lib/toast';
import type { AnalysisRangePreset } from '@/types/reports';
import { computeAnalysisTelemetry, resolveAnalysisWindow } from '@/utils/analysisTelemetry';
import { formatDurationSeconds } from '@/utils/focusTime';
import { generateMemorySnapshot } from '@/utils/generateAnalysisPrompt';
import { analysisWindowNeedsFullHistory } from '@/utils/analysisHistoryWindow';

type AnalysisTabId = 'overview' | 'trends' | 'reports';

const RANGE_PRESETS: Array<{ id: AnalysisRangePreset; label: string }> = [
  { id: '7d', label: '7 Days' },
  { id: '7w', label: '7 Weeks' },
  { id: '30d', label: '30 Days' },
  { id: 'custom', label: 'Custom' },
];

function formatDeltaDuration(secondsDelta: number): string {
  if (secondsDelta === 0) return '0m';
  const sign = secondsDelta > 0 ? '+' : '-';
  return `${sign}${formatDurationSeconds(Math.abs(secondsDelta))}`;
}

function parseTabParam(search: string): AnalysisTabId | null {
  const params = new URLSearchParams(search);
  const raw = params.get('tab');
  if (raw === 'overview' || raw === 'trends' || raw === 'reports') return raw;
  return null;
}

export default function Analysis() {
  const search = useSearch();
  const { settings } = useSettings();
  const { todayId, boundaryHour } = useActivityDay();
  const {
    reports,
    aiResponses,
    loading: reportsLoading,
    aiLoading,
    acquireFullHistory: acquireReportsHistory,
    error: reportsError,
    deleteReport,
    deleteAiResponse,
    generateAndSave,
  } = useAnalysisReports();

  const { reflections, isLoaded: reflectionsLoaded, error: reflectionsError, acquireFullHistory: acquireReflectionsHistory } = useReflections();
  const { sessions: focusSessions, loading: focusLoading, acquireFullHistory: acquireFocusHistory, assignCategoryToSessions } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { allTasks, trashedTasks, loading: tasksLoading, acquireFullHistory: acquireTasksHistory } = useTasks();
  const { savedHabits, allHabitRecords, historyLogs, savedHabitsLoading } = useHabits();
  const { goals, loading: goalsLoading } = useGoals();
  const { allReviews } = useWeeklyReview();
  const { dayRecords } = useDayCycle();
  const { categories, allCategories } = useCategories();
  const { coreWhyNote, updateCoreWhyNote } = useCoreWhyNote();

  const [preset, setPreset] = useState<AnalysisRangePreset>('7d');
  const [loadingRequiredHistory, setLoadingRequiredHistory] = useState(false);
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [activeTab, setActiveTab] = useState<AnalysisTabId>(() => parseTabParam(search) ?? 'overview');
  const [generatingDigest, setGeneratingDigest] = useState(false);
  const [copiedContextCard, setCopiedContextCard] = useState(false);
  const [contextModalOpen, setContextModalOpen] = useState(false);
  const [editableWhy, setEditableWhy] = useState(coreWhyNote);
  useEffect(() => {
    setEditableWhy(coreWhyNote);
  }, [coreWhyNote]);
  const [inspectingDateId, setInspectingDateId] = useState<string | null>(null);

  useEffect(() => {
    const requested = parseTabParam(search);
    if (requested) {
      setActiveTab(requested);
    }
  }, [search]);

  useEffect(() => {
    if (activeTab !== 'reports') return;
    const lease = acquireReportsHistory();
    return () => lease.release();
  }, [activeTab, acquireReportsHistory]);

  useEffect(() => {
    const clear = () => {
      setPreset('7d');
      setCustomStart('');
      setCustomEnd('');
    };
    window.addEventListener('karmyatra:clear-filters', clear);
    return () => window.removeEventListener('karmyatra:clear-filters', clear);
  }, []);

  const windowSpec = useMemo(
    () =>
      resolveAnalysisWindow({
        preset,
        todayId,
        weekStartsOn: settings.weekStartsOn,
        customStart,
        customEnd,
      }),
    [preset, todayId, settings.weekStartsOn, customStart, customEnd],
  );

  const needsFullHistory = useMemo(
    () => analysisWindowNeedsFullHistory(windowSpec.baselineStartDateId),
    [windowSpec.baselineStartDateId],
  );

  useEffect(() => {
    if (!needsFullHistory) {
      setLoadingRequiredHistory(false);
      return;
    }
    let active = true;
    setLoadingRequiredHistory(true);
    const leases = [acquireReflectionsHistory(), acquireFocusHistory(), acquireTasksHistory()];
    void Promise.all(leases.map((lease) => lease.promise)).finally(() => {
      if (active) setLoadingRequiredHistory(false);
    });
    return () => {
      active = false;
      leases.forEach((lease) => lease.release());
    };
  }, [needsFullHistory, acquireReflectionsHistory, acquireFocusHistory, acquireTasksHistory]);

  const telemetry = useMemo(
    () =>
      computeAnalysisTelemetry({
        window: windowSpec,
        todayId,
        dayBoundaryHour: boundaryHour,
        weekStartsOn: settings.weekStartsOn,
        focusSessions,
        chillSessions,
        tasks: allTasks,
        trashedTasks,
        habits: savedHabits,
        allHabitRecords,
        habitHistory: historyLogs,
        goals,
        reflections,
        weeklyReviews: allReviews,
        dayRecords,
        categories: allCategories,
      }),
    [
      windowSpec,
      todayId,
      boundaryHour,
      settings.weekStartsOn,
      focusSessions,
      chillSessions,
      allTasks,
      trashedTasks,
      savedHabits,
      allHabitRecords,
      historyLogs,
      goals,
      reflections,
      allReviews,
      dayRecords,
      allCategories,
    ],
  );

  const isBootstrapping = loadingRequiredHistory ||
    (!reflectionsLoaded && focusLoading && tasksLoading && savedHabitsLoading && goalsLoading);

  const digestType =
    preset === '7w'
      ? '7weeks'
      : preset === '30d'
        ? 'monthly'
        : preset === 'custom'
          ? 'custom'
          : 'weekly';

  const periodTitleLabel =
    preset === '7w'
      ? '7-Week'
      : preset === '30d'
        ? '30-Day'
        : preset === 'custom'
          ? 'Custom'
          : 'Weekly';

  async function handleCompileDigest() {
    setGeneratingDigest(true);
    try {
      await generateAndSave({
        type: digestType,
        periodLabel: periodTitleLabel,
        telemetry,
      });
      toast.success(`${periodTitleLabel} five-pillar digest saved to Reports.`);
      setActiveTab('reports');
    } catch (err) {
      console.error(err);
      toast.error('Failed to compile digest.');
    } finally {
      setGeneratingDigest(false);
    }
  }

  async function handleCopyContextCard() {
    const card = generateMemorySnapshot({ telemetry, goals, coreWhyNote: editableWhy });
    try {
      await navigator.clipboard.writeText(card);
      setCopiedContextCard(true);
      toast.success('Personal Context Card copied — paste into any new AI chat.');
      window.setTimeout(() => setCopiedContextCard(false), 2200);
    } catch {
      toast.error('Clipboard copy unavailable.');
    }
  }

  const { kpis, deltas } = telemetry;
  const archiveCount = reports.length + aiResponses.length;

  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">
      <main className="workspace-page relative flex-1 w-full">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 sm:gap-5 pb-8 sm:pb-10">
          {/* Top Telemetry Control Bar */}
          <header className="flex flex-col gap-2.5 sm:gap-3 rounded-xl sm:rounded-2xl border border-border/60 app-panel-fill p-3 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="text-lg font-bold tracking-tight text-foreground">
                    Telemetry & Coaching
                  </h1>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {windowSpec.label} · {windowSpec.dayCount} days
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Cross-pillar patterns across focus sessions, habits, tasks, goals, and journal reflections.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => { setEditableWhy(coreWhyNote); setContextModalOpen(true); }}
                  title="View and edit your Personal Context Card snapshot"
                  className="ui-control flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-border/70 bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                >
                  <FileText className="h-3.5 w-3.5 text-primary" />
                  <span>Context Card</span>
                </button>

                <WeeklyAnalysisButton
                  initialPreset={preset}
                  initialCustomStart={windowSpec.startDateId}
                  initialCustomEnd={windowSpec.endDateId}
                  externalTelemetry={telemetry}
                  label="AI Coaching Prompt"
                  onSavedAiResponse={() => setActiveTab('reports')}
                />

                <button
                  type="button"
                  data-keyboard-analysis-digest onClick={() => void handleCompileDigest()}
                  disabled={generatingDigest}
                  className="ui-control flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-border/70 bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                >
                  {generatingDigest ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  )}
                  <span>Save Digest</span>
                </button>
              </div>
            </div>

            {/* Period Switcher + Custom Date Inputs */}
            <div className="flex flex-col gap-2.5 border-t border-border/50 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="group"
                aria-label="Analysis time range" data-keyboard-primary data-keyboard-filter-bar data-keyboard-tabs tabIndex={-1}
                onKeyDown={event => {
                  if (event.key === 'Escape' && event.target instanceof HTMLElement) {
                    event.target.blur();
                    return;
                  }
                  if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
                  const items = Array.from(event.currentTarget.querySelectorAll('button'));
                  const index = items.indexOf(event.target as HTMLButtonElement);
                  if (index < 0) return;
                  event.preventDefault();
                  items[(index + (event.key === 'ArrowLeft' ? -1 : 1) + items.length) % items.length]?.focus();
                }}
                className="inline-flex max-w-full overflow-x-auto w-fit rounded-xl border border-border/60 bg-muted/35 p-1"
              >
                {RANGE_PRESETS.map((item) => (
                  <button
                    key={item.id}
                    data-keyboard-item={item.id}
                    data-active-filter={preset === item.id ? 'true' : undefined}
                    type="button"
                    aria-pressed={preset === item.id}
                    onClick={() => setPreset(item.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      preset === item.id
                        ? 'bg-card text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {preset === 'custom' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <DateField
                    value={customStart || windowSpec.startDateId}
                    max={todayId}
                    onChange={(e) => setCustomStart(e.target.value)}
                    aria-label="Analysis start date"
                    className="h-8 w-36 py-1 font-mono text-xs"
                  />
                  <span className="text-xs text-muted-foreground">to</span>
                  <DateField
                    value={customEnd || windowSpec.endDateId}
                    max={todayId}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    aria-label="Analysis end date"
                    className="h-8 w-36 py-1 font-mono text-xs"
                  />
                </div>
              ) : (
                <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  Baseline comparison: {windowSpec.comparisonLabel} ({windowSpec.baselineStartDateId} → {windowSpec.baselineEndDateId})
                </p>
              )}
            </div>
          </header>

          {/* Anchored 5-Metric KPI Telemetry Strip */}
          {isBootstrapping ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-24 rounded-2xl border border-border/60 bg-card" />
              ))}
            </div>
          ) : (
            <section
              aria-label="Key telemetry metrics"
              className="grid grid-cols-2 gap-2.5 sm:gap-3 sm:grid-cols-3 lg:grid-cols-5"
            >
              {/* KPI 1: Focus Time */}
              <div className="flex flex-col justify-between rounded-xl sm:rounded-2xl border border-border/60 app-panel-fill p-2.5 sm:p-4 min-w-0">
                <div className="flex items-center justify-between gap-1 text-muted-foreground">
                  <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider truncate">Focus Time</span>
                  <Clock className="h-3.5 w-3.5 shrink-0 text-primary" />
                </div>
                <div className="mt-1.5 sm:mt-2">
                  <p className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-foreground">
                    {formatDurationSeconds(kpis.focusSeconds)}
                  </p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                    <span
                      className={
                        deltas.focusSecondsDelta > 0
                          ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                          : deltas.focusSecondsDelta < 0
                            ? 'font-semibold text-rose-500'
                            : ''
                      }
                    >
                      {formatDeltaDuration(deltas.focusSecondsDelta)}
                    </span>{' '}
                    · {kpis.sessionsCount} sess
                  </p>
                </div>
              </div>

              {/* KPI 2: Chill Recovery */}
              <div className="flex flex-col justify-between rounded-xl sm:rounded-2xl border border-border/60 app-panel-fill p-2.5 sm:p-4 min-w-0">
                <div className="flex items-center justify-between gap-1 text-muted-foreground">
                  <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider truncate">Break Time</span>
                  <Coffee className="h-3.5 w-3.5 shrink-0 text-teal-500" />
                </div>
                <div className="mt-1.5 sm:mt-2">
                  <p className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-300">
                    {kpis.chillSeconds > 0 && kpis.chillSeconds < 60
                      ? `${kpis.chillSeconds}s`
                      : formatDurationSeconds(kpis.chillSeconds)}
                  </p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {kpis.chillSharePercent !== null ? `${kpis.chillSharePercent}% of tracked` : 'No tracked ratio'}
                  </p>
                </div>
              </div>

              {/* KPI 3: Habit Consistency */}
              <div className="flex flex-col justify-between rounded-xl sm:rounded-2xl border border-border/60 app-panel-fill p-2.5 sm:p-4 min-w-0">
                <div className="flex items-center justify-between gap-1 text-muted-foreground">
                  <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider truncate">Habits</span>
                  <Flame className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                </div>
                <div className="mt-1.5 sm:mt-2">
                  <p className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-foreground">
                    {kpis.habitAdherenceRate !== null ? `${kpis.habitAdherenceRate}%` : '—'}
                  </p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {deltas.habitRateDelta !== null ? (
                      <span
                        className={
                          deltas.habitRateDelta > 0
                            ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                            : deltas.habitRateDelta < 0
                              ? 'font-semibold text-rose-500'
                              : ''
                        }
                      >
                        {deltas.habitRateDelta > 0 ? `+${deltas.habitRateDelta}` : deltas.habitRateDelta} pts ·{' '}
                      </span>
                    ) : null}
                    {kpis.habitCompleted}/{kpis.habitScheduled}
                  </p>
                </div>
              </div>

              {/* KPI 4: Task Completion */}
              <div className="flex flex-col justify-between rounded-xl sm:rounded-2xl border border-border/60 app-panel-fill p-2.5 sm:p-4 min-w-0">
                <div className="flex items-center justify-between gap-1 text-muted-foreground">
                  <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider truncate">Tasks Done</span>
                  <ListChecks className="h-3.5 w-3.5 shrink-0 text-primary" />
                </div>
                <div className="mt-1.5 sm:mt-2">
                  <p className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-foreground">
                    {kpis.taskCompletionRate !== null ? `${kpis.taskCompletionRate}%` : '—'}
                  </p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {deltas.taskRateDelta !== null ? (
                      <span
                        className={
                          deltas.taskRateDelta > 0
                            ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                            : deltas.taskRateDelta < 0
                              ? 'font-semibold text-rose-500'
                              : ''
                        }
                      >
                        {deltas.taskRateDelta > 0 ? `+${deltas.taskRateDelta}` : deltas.taskRateDelta} pts ·{' '}
                      </span>
                    ) : null}
                    {kpis.tasksCompleted}/{kpis.tasksPlanned}
                  </p>
                </div>
              </div>

              {/* KPI 5: Day & Focus Rating */}
              <div className="col-span-2 flex flex-col justify-between rounded-xl sm:rounded-2xl border border-border/60 app-panel-fill p-2.5 sm:p-4 sm:col-span-1 min-w-0">
                <div className="flex items-center justify-between gap-1 text-muted-foreground">
                  <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider truncate">Avg Rating</span>
                  <Star className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                </div>
                <div className="mt-1.5 sm:mt-2">
                  <p className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-foreground">
                    {kpis.avgDayRating !== null ? kpis.avgDayRating : kpis.avgSessionRating ?? '—'}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">/ 5</span>
                  </p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {kpis.daysJournaled} journaled · {kpis.ratedSessionsCount} focus★
                  </p>
                </div>
              </div>
            </section>
          )}

          {(reflectionsError || reportsError) && (
            <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-200">
              {reflectionsError || reportsError}
            </div>
          )}

          {/* Sub-Navigation Tabs: Overview | Trends | Reports */}
          <div className="flex items-center justify-between border-b border-border/60">
            <nav role="tablist" data-keyboard-tabs data-keyboard-tabs-primary aria-label="Analysis views" className="flex items-center gap-1">
              {(
                [
                  { id: 'overview', label: 'Overview', icon: Activity },
                  { id: 'trends', label: 'Trends', icon: BarChart3 },
                  { id: 'reports', label: `Reports (${archiveCount})`, icon: FileText },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex items-center gap-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
                      active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="tabular-nums">{tab.label}</span>
                    {active && (
                      <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Tab Panels */}
          <div key={activeTab} className="ui-enter-surface">
            {activeTab === 'overview' && (
              <AnalysisOverviewTab
                telemetry={telemetry}
                categories={categories}
                onReassignCategory={async (sessionIds, target) => {
                  const count = await assignCategoryToSessions(sessionIds, target);
                  toast.success(
                    `Reassigned ${count} ${count === 1 ? 'session' : 'sessions'} to ${target.name}`,
                  );
                }}
                onOpenDay={setInspectingDateId}
              />
            )}
            {activeTab === 'trends' && (
              <AnalysisTrendsTab telemetry={telemetry} onOpenDay={setInspectingDateId} />
            )}
            {activeTab === 'reports' && (
              <AnalysisReportsTab
                telemetry={telemetry}
                reports={reports}
                aiResponses={aiResponses}
                loading={reportsLoading || aiLoading}
                generatingDigest={generatingDigest}
                onCompileDigest={handleCompileDigest}
                onDeleteReport={deleteReport}
                onDeleteAiResponse={deleteAiResponse}
              />
            )}
          </div>
        </div>
      </main>

      <DayDrilldownModal
        dateId={inspectingDateId}
        onClose={() => setInspectingDateId(null)}
      />

      <Dialog open={contextModalOpen} onOpenChange={setContextModalOpen}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%-1.25rem)] max-w-2xl overflow-y-auto rounded-2xl sm:rounded-3xl p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Personal Context Card</DialogTitle>
            <DialogDescription>
              View your compact snapshot and edit your Core Why & Identity Anchor below. Copy the snapshot to seed any new AI chat.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div>
              <label htmlFor="context-card-anchor" className="text-xs font-semibold text-foreground">Core Why & Identity Anchor</label>
              <textarea
                id="context-card-anchor"
                value={editableWhy}
                onChange={e => setEditableWhy(e.target.value)}
                placeholder="What are you truly fighting for?"
                rows={3}
                className="mt-1.5 w-full rounded-xl border border-border bg-background p-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    updateCoreWhyNote(editableWhy, { immediate: true });
                    toast.success('Core Why updated');
                  }}
                  className="rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:bg-primary/90"
                >
                  Save Core Why
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">Generated Snapshot Markdown</label>
                <button
                  type="button"
                  onClick={() => void handleCopyContextCard()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  {copiedContextCard ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedContextCard ? 'Copied' : 'Copy Card'}</span>
                </button>
              </div>
              <pre className="mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-border bg-muted/40 p-3 font-mono text-[11px] text-foreground whitespace-pre-wrap">
                {generateMemorySnapshot({ telemetry, goals, coreWhyNote: editableWhy })}
              </pre>
            </div>
          </div>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setContextModalOpen(false)}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold hover:bg-muted"
            >
              Close
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
