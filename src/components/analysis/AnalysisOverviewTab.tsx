import { useEffect, useRef, useState } from 'react';
import { journalFields, journalRatingScale } from '@/utils/journalMethods';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  FolderInput,
  ListChecks,
  MessageSquareText,
  Star,
  Target,
  Zap,
} from 'lucide-react';
import { CssCollapse } from '@/components/ui/css-motion';
import type { Category } from '@/types/categories';
import type { AnalysisTelemetrySnapshot } from '@/utils/analysisTelemetry';
import { formatDurationSeconds } from '@/utils/focusTime';
import { buildAnalysisInsights } from '@/utils/analysisInsights';

interface AnalysisOverviewTabProps {
  telemetry: AnalysisTelemetrySnapshot;
  categories?: readonly Category[];
  onReassignCategory?: (
    sessionIds: readonly string[],
    targetCategory: { id: string; name: string },
  ) => Promise<void>;
  onOpenDay?: (dateId: string) => void;
}

export function AnalysisOverviewTab({
  telemetry,
  categories = [],
  onReassignCategory,
  onOpenDay,
}: AnalysisOverviewTabProps) {
  const { window, focus, chill, tasks, habits, goals, reflections } = telemetry;
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [reassignOpenKey, setReassignOpenKey] = useState<string | null>(null);
  const [reassigning, setReassigning] = useState(false);
  const reassignMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!reassignOpenKey) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (reassignMenuRef.current && !reassignMenuRef.current.contains(event.target as Node)) {
        setReassignOpenKey(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setReassignOpenKey(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [reassignOpenKey]);

  const totalFocusAndChill = focus.totalSeconds + chill.totalSeconds;
  const focusSharePct = totalFocusAndChill > 0 ? Math.round((focus.totalSeconds / totalFocusAndChill) * 100) : 0;
  const chillSharePct = totalFocusAndChill > 0 ? 100 - focusSharePct : 0;
  const insights = buildAnalysisInsights(telemetry);

  const visibleCategories = showAllCategories || focus.categories.length <= 6
    ? focus.categories
    : focus.categories.slice(0, 6);

  async function handleAssignTarget(sessionIds: readonly string[] | undefined, target: Category) {
    if (!onReassignCategory || !sessionIds?.length || reassigning) return;
    setReassigning(true);
    try {
      await onReassignCategory(sessionIds, { id: target.id, name: target.name });
      setReassignOpenKey(null);
    } finally {
      setReassigning(false);
    }
  }

  return (
    <div className="space-y-4">
      <section aria-labelledby="analysis-direction-title" className="space-y-3 rounded-2xl border border-border/60 app-panel-fill p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="analysis-direction-title" className="text-sm font-semibold text-foreground">Direction at a glance</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {window.startDateId}–{window.endDateId} · Compared with your personal baseline {window.baselineStartDateId}–{window.baselineEndDateId}
            </p>
          </div>
          <span className="rounded-full border border-border/60 bg-muted/30 px-2.5 py-1 text-[10px] font-mono tabular-nums text-muted-foreground">{window.dayCount} activity days</span>
        </div>
        <p className="max-w-4xl text-sm leading-relaxed text-foreground">{insights.directionSummary}</p>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {insights.cards.map(card => (
            <article key={card.id} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border/55 bg-card/65 p-3.5 transition-colors hover:border-primary/25">
              <h3 className="text-xs font-semibold text-foreground">{card.title}</h3>
              <p className="text-xs font-medium leading-relaxed text-foreground">{card.observation}</p>
              <div className="space-y-1.5 border-t border-border/45 pt-2 text-[11px] leading-relaxed text-muted-foreground">
                <p><strong className="font-semibold text-foreground">Evidence:</strong> {card.evidence}</p>
                <p><strong className="font-semibold text-foreground">Coverage:</strong> {card.coverage}</p>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground"><strong className="font-semibold text-foreground">Confidence:</strong> {card.confidence}</p>
              <p className="text-[11px] leading-relaxed text-muted-foreground">{card.interpretation}</p>
              {card.experiment && <details className="group border-t border-border/45 pt-2">
                <summary className="cursor-pointer list-none text-[11px] font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                  <span>Optional small experiment</span><span aria-hidden="true" className="ml-1 inline-block transition-transform group-open:rotate-90">›</span>
                </summary>
                <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{card.experiment}</p>
              </details>}
            </article>
          ))}
        </div>
        <p className="text-[10px] leading-relaxed text-muted-foreground">These comparisons describe records in Karmyatra. Missing entries are unknown; a relationship between signals does not establish cause.</p>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* 1. Focus & Chill Energy Allocation */}
      <section className="flex flex-col gap-4 rounded-2xl border border-border/60 app-panel-fill p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Clock className="h-4 w-4 text-primary" />
              <span>Focus & Break Balance</span>
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Work sprints vs. intentional recovery across {window.dayCount} days
            </p>
          </div>
          {telemetry.kpis.avgSessionRating !== null && (
            <div className="text-right font-mono tabular-nums">
              <span className="inline-flex items-center gap-1 text-sm font-bold text-foreground">
                <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500" />
                {telemetry.kpis.avgSessionRating}
                <span className="text-xs font-normal text-muted-foreground">/ 5</span>
              </span>
              <p className="text-[11px] text-muted-foreground">{telemetry.kpis.ratedSessionsCount} rated</p>
            </div>
          )}
        </div>

        {/* Focus vs Chill proportion bar */}
        {totalFocusAndChill > 0 ? (
          <div className="space-y-2">
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted/60">
              <div
                className="h-full bg-primary transition-[width] duration-300"
                style={{ width: `${focusSharePct}%` }}
                title={`Focus: ${focusSharePct}%`}
              />
              <div
                className="h-full bg-teal-500 transition-[width] duration-300"
                style={{ width: `${chillSharePct}%` }}
                title={`Break: ${chillSharePct}%`}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-foreground">
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-primary" />
                Focus {formatDurationSeconds(focus.totalSeconds)} ({focusSharePct}%)
              </span>
              <span className="text-teal-700 dark:text-teal-300">
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-teal-500" />
                Break {chill.totalSeconds > 0 && chill.totalSeconds < 60 ? `${chill.totalSeconds}s` : formatDurationSeconds(chill.totalSeconds)} ({chillSharePct}%)
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border/70 px-4 py-5 text-center text-xs text-muted-foreground">
            No focus or break sessions logged in this period.
          </div>
        )}

        {/* Mode split + Peak highlights */}
        <div className="grid grid-cols-3 gap-3 border-t border-border/50 pt-3.5 text-xs">
          {(['pomodoro', 'ultradian', 'flow'] as const).map((mode) => {
            const item = focus.modeBreakdown[mode];
            return (
              <div key={mode}>
                <p className="text-[11px] font-medium capitalize text-muted-foreground">{mode}</p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {formatDurationSeconds(item.seconds)}
                </p>
                <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {item.count} sess · {item.sharePercent}%
                </p>
              </div>
            );
          })}
        </div>

        {/* Category breakdown */}
        {focus.categories.length > 0 && (
          <div className="space-y-2 border-t border-border/50 pt-3.5">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <span>Categories</span>
              <span>
                {focus.peakWindowLabel ? `Peak: ${focus.peakWindowLabel} (${focus.bestWeekdayLabel ?? ''})` : ''}
              </span>
            </div>
            <div className="space-y-1.5">
              {visibleCategories.map((cat) => {
                const isArchivedGroup = cat.kind === 'archived_group' && (cat.archivedItems?.length ?? 0) > 0;
                const isUncategorized = cat.kind === 'uncategorized';
                const canReassign = Boolean(isUncategorized && onReassignCategory && cat.sessionIds?.length);
                const menuOpen = reassignOpenKey === cat.categoryId;

                return (
                  <div key={cat.categoryId} className="space-y-1">
                    <div className="flex items-center gap-2.5 text-xs">
                      {isArchivedGroup ? (
                        <Archive className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                      ) : (
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: cat.color }} />
                      )}

                      <div className="flex w-32 shrink-0 items-center gap-1 min-w-0">
                        {isArchivedGroup ? (
                          <button
                            type="button"
                            onClick={() => setArchivedExpanded((prev) => !prev)}
                            aria-expanded={archivedExpanded}
                            className="inline-flex items-center gap-1 truncate font-medium text-foreground hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                          >
                            <span className="truncate">
                              {cat.name} ({cat.archivedItems?.length ?? 0})
                            </span>
                            {archivedExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            )}
                          </button>
                        ) : (
                          <span className="truncate text-foreground" title={cat.name}>
                            {cat.name}
                          </span>
                        )}
                      </div>

                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted/50">
                        <div
                          className="h-full rounded-full transition-[width] duration-300"
                          style={{ width: `${cat.sharePercent}%`, backgroundColor: cat.color }}
                        />
                      </div>

                      {canReassign && (
                        <div className="relative shrink-0" ref={menuOpen ? reassignMenuRef : undefined}>
                          <button
                            type="button"
                            disabled={categories.length === 0 || reassigning}
                            onClick={() => setReassignOpenKey(menuOpen ? null : cat.categoryId)}
                            aria-expanded={menuOpen}
                            title={categories.length === 0 ? 'Create an active category first' : 'Reassign these sessions to a category'}
                            className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:border-primary/40 hover:text-foreground disabled:opacity-45 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <FolderInput className="h-3 w-3" aria-hidden="true" />
                            <span>Reassign</span>
                          </button>
                          {menuOpen && categories.length > 0 && (
                            <div
                              role="menu"
                              aria-label="Reassign uncategorized sessions"
                              className="app-popup-surface absolute right-0 top-full z-30 mt-1.5 w-48 rounded-xl border border-border/75 bg-popover p-1 shadow-xl"
                            >
                              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Move {cat.sessionIds?.length ?? 0} {cat.sessionIds?.length === 1 ? 'session' : 'sessions'} to
                              </p>
                              <div className="max-h-48 overflow-y-auto">
                                {categories.map((target) => (
                                  <button
                                    key={target.id}
                                    type="button"
                                    role="menuitem"
                                    disabled={reassigning}
                                    onClick={() => void handleAssignTarget(cat.sessionIds, target)}
                                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-popover-foreground hover:bg-muted transition-colors disabled:opacity-50"
                                  >
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: target.color }}
                                    />
                                    <span className="truncate">{target.name}</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <span className="w-16 shrink-0 text-right font-mono tabular-nums text-muted-foreground">
                        {formatDurationSeconds(cat.seconds)}
                      </span>
                      <span className="w-9 shrink-0 text-right font-mono tabular-nums text-foreground font-semibold">
                        {cat.sharePercent}%
                      </span>
                    </div>

                    {isArchivedGroup && (
                      <CssCollapse open={archivedExpanded} innerClassName="pl-5 pt-1 space-y-1">
                        {cat.archivedItems?.map((item) => (
                          <div key={item.categoryId} className="flex items-center gap-2.5 text-[11px] text-muted-foreground">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                            <span className="w-28 shrink-0 truncate" title={item.name}>
                              {item.name} <span className="opacity-70">(Archived)</span>
                            </span>
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted/40">
                              <div
                                className="h-full rounded-full opacity-75"
                                style={{ width: `${item.sharePercent}%`, backgroundColor: item.color }}
                              />
                            </div>
                            <span className="w-16 shrink-0 text-right font-mono tabular-nums">
                              {formatDurationSeconds(item.seconds)}
                            </span>
                            <span className="w-9 shrink-0 text-right font-mono tabular-nums">
                              {item.sharePercent}%
                            </span>
                          </div>
                        ))}
                      </CssCollapse>
                    )}
                  </div>
                );
              })}
            </div>
            {focus.categories.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllCategories((prev) => !prev)}
                className="text-[11px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                {showAllCategories ? 'Show fewer' : `Show all (${focus.categories.length})`}
              </button>
            )}
          </div>
        )}
      </section>

      {/* 2. Task Execution & Estimate Calibration */}
      <section className="flex flex-col gap-4 rounded-2xl border border-border/60 app-panel-fill p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <ListChecks className="h-4 w-4 text-primary" />
              <span>Tasks & Estimate Reality</span>
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Completion funnel, overdue carryover, and focus-to-estimate accuracy
            </p>
          </div>
          {tasks.completionRate !== null && (
            <span className="font-mono text-lg font-bold tabular-nums text-foreground">
              {tasks.completionRate}%
            </span>
          )}
        </div>

        {tasks.planned > 0 ? (
          <>
            <div className="grid grid-cols-4 gap-2 border-y border-border/50 py-3 text-center font-mono tabular-nums">
              <div>
                <p className="text-[11px] font-sans text-muted-foreground">Planned</p>
                <p className="mt-0.5 text-base font-bold text-foreground">{tasks.planned}</p>
              </div>
              <div>
                <p className="text-[11px] font-sans text-muted-foreground">Finished</p>
                <p className="mt-0.5 text-base font-bold text-emerald-600 dark:text-emerald-400">{tasks.finished}</p>
              </div>
              <div>
                <p className="text-[11px] font-sans text-muted-foreground">Pending</p>
                <p className="mt-0.5 text-base font-bold text-amber-600 dark:text-amber-400">
                  {tasks.pending}
                  {tasks.overduePending > 0 && (
                    <span className="block text-[10px] font-normal">({tasks.overduePending} overdue)</span>
                  )}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-sans text-muted-foreground">Dropped</p>
                <p className="mt-0.5 text-base font-bold text-muted-foreground">{tasks.dropped}</p>
              </div>
            </div>

            {/* Priority breakdown */}
            <div className="grid grid-cols-3 gap-3 text-xs">
              {([1, 2, 3] as const).map((p) => {
                const row = tasks.byPriority[p];
                const pct = row.planned > 0 ? Math.round((row.finished / row.planned) * 100) : null;
                return (
                  <div key={p} className="flex items-baseline justify-between border-b border-border/40 pb-1.5">
                    <span className="font-medium text-muted-foreground">
                      {p === 1 ? 'P1 High' : p === 2 ? 'P2 Med' : 'P3 Low'}
                    </span>
                    <span className="font-mono tabular-nums text-foreground">
                      {row.finished}/{row.planned}
                      {pct !== null && <span className="ml-1 text-[11px] text-muted-foreground">({pct}%)</span>}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Estimation Accuracy */}
            <div className="space-y-2 border-t border-border/50 pt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Estimate Calibration
                </span>
                {tasks.estimation.calibratedCount > 0 ? (
                  <span className="font-mono tabular-nums font-semibold text-foreground">
                    {tasks.estimation.avgAccuracyRatioPercent}% actual / est
                    {tasks.estimation.avgDeltaMinutes !== null && (
                      <span className="ml-1.5 text-muted-foreground">
                        ({tasks.estimation.avgDeltaMinutes > 0 ? '+' : ''}
                        {tasks.estimation.avgDeltaMinutes}m avg)
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-[11px] text-muted-foreground">Link focus sessions to estimated tasks</span>
                )}
              </div>

              {tasks.estimation.examples.length > 0 && (
                <div className="divide-y divide-border/40 text-xs">
                  {tasks.estimation.examples.slice(0, 4).map((ex) => (
                    <div key={ex.taskId} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="truncate text-foreground">{ex.title}</span>
                      <span className="shrink-0 font-mono tabular-nums text-[11px] text-muted-foreground">
                        est {ex.estimatedMinutes}m →{' '}
                        <strong
                          className={
                            ex.deltaMinutes > 5
                              ? 'text-amber-600 dark:text-amber-400'
                              : ex.deltaMinutes < -5
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-foreground'
                          }
                        >
                          {ex.actualMinutes}m
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-xl border border-dashed border-border/70 px-4 py-8 text-center text-xs text-muted-foreground">
            No scheduled tasks recorded in this date window.
          </div>
        )}
      </section>

      {/* 3. Habit Adherence & Goal Momentum */}
      <section className="flex flex-col gap-4 rounded-2xl border border-border/60 app-panel-fill p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Flame className="h-4 w-4 text-emerald-500" />
              <span>Habits & Goal Momentum</span>
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Scheduled habit adherence, active streaks, and goal check-in health
            </p>
          </div>
          {habits.adherenceRate !== null && (
            <span className="font-mono text-lg font-bold tabular-nums text-foreground">
              {habits.adherenceRate}%
            </span>
          )}
        </div>

        {habits.perHabit.length > 0 ? (
          <div className="divide-y divide-border/40 text-xs">
            {habits.perHabit.slice(0, 6).map((h) => (
              <div key={h.habitId} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">{h.name}</p>
                  <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {h.completed}/{h.scheduled} completed · {h.currentStreak}d streak (best {h.bestStreak}d)
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted/60">
                    <div
                      className={`h-full rounded-full ${
                        h.adherenceRate >= 80
                          ? 'bg-emerald-500'
                          : h.adherenceRate >= 50
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.min(100, h.adherenceRate)}%` }}
                    />
                  </div>
                  <span className="w-10 text-right font-mono font-semibold tabular-nums text-foreground">
                    {h.adherenceRate}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border/70 px-4 py-5 text-center text-xs text-muted-foreground">
            No scheduled habits logged during this period.
          </div>
        )}

        {/* Goal health snapshot */}
        <div className="space-y-2.5 border-t border-border/50 pt-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Target className="h-3.5 w-3.5 text-primary" />
              <span>Goal Portfolio ({goals.activeCount} Active)</span>
            </span>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {goals.onTrackCount} on-track ·{' '}
              <span className={goals.atRiskCount > 0 ? 'text-rose-500 font-semibold' : ''}>
                {goals.atRiskCount} at-risk
              </span>
            </span>
          </div>

          {goals.recentCheckInNotes.length > 0 ? (
            <div className="divide-y divide-border/40 text-xs">
              {goals.recentCheckInNotes.slice(0, 3).map((item, i) => (
                <div key={`${item.goalId}-${i}`} className="py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-foreground">{item.goalTitle}</span>
                    <span
                      className={`shrink-0 font-mono text-[10px] font-semibold uppercase ${
                        item.health === 'at-risk' ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {item.health} · {item.date}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">{item.note}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              {goals.completedInWindowCount > 0
                ? `${goals.completedInWindowCount} goal(s) completed in this window.`
                : 'No goal check-in notes logged inside this window.'}
            </p>
          )}
        </div>
      </section>

      {/* 4. Friction, Distractions & Reflection Pulse */}
      <section className="flex flex-col gap-4 rounded-2xl border border-border/60 app-panel-fill p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Zap className="h-4 w-4 text-amber-500" />
              <span>Distractions & Reflection Pulse</span>
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Mid-session parking lot interrupts and evening reflection cadence
            </p>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">
            {reflections.daysJournaled}/{window.dayCount}d journaled ({reflections.cadenceRate}%)
          </span>
        </div>

        {/* Distractions list */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Recurring Distractions</span>
            <span className="font-mono tabular-nums">{focus.distractionsTotal} logged</span>
          </div>

          {focus.distractions.length > 0 ? (
            <div className="divide-y divide-border/40 text-xs">
              {focus.distractions.slice(0, 5).map((item, idx) => (
                <div key={idx} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="flex items-center gap-2 truncate text-foreground">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                    {item.count}×
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-border/70 px-3 py-3 text-xs text-muted-foreground">
              No distractions captured during focus sessions in this range.
            </p>
          )}
        </div>

        {/* Recent journal & weekly review signal */}
        <div className="space-y-2 border-t border-border/50 pt-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <MessageSquareText className="h-3.5 w-3.5 text-primary" />
              <span>Recent Wins & Reflections</span>
            </span>
            <span className="font-mono tabular-nums">{reflections.totalWords.toLocaleString()} words</span>
          </div>

          {reflections.entriesInWindow.length > 0 ? (
            <div className="divide-y divide-border/40 text-xs">
              {reflections.entriesInWindow
                .slice(-4)
                .reverse()
                .map((entry) => {
                  const snippet = journalFields(entry).find(field => field.text.trim())?.text || 'Entry logged';
                  return (
                    <button
                      key={entry.date}
                      type="button"
                      onClick={() => onOpenDay?.(entry.date)}
                      className="block w-full py-2 text-left transition-colors hover:bg-muted/25 rounded-lg px-1.5 -mx-1.5"
                    >
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
                        <span className="font-semibold text-primary">{entry.date}</span>
                        {entry.rating && entry.rating > 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-amber-500">
                            <Star className="h-3 w-3 fill-amber-500" />
                            {entry.rating}/{journalRatingScale(entry)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-foreground">{snippet}</p>
                    </button>
                  );
                })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No reflection entries recorded in this window.</p>
          )}

          {reflections.weeklyReviewsInWindow.length > 0 && (
            <div className="flex items-center gap-1.5 pt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{reflections.weeklyReviewsInWindow.length} Weekly Review(s) completed in window</span>
            </div>
          )}
        </div>
      </section>
      </div>
    </div>
  );
}
