import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CalendarRange, TrendingUp } from 'lucide-react';
import type { AnalysisTelemetrySnapshot } from '@/utils/analysisTelemetry';
import { formatDurationSeconds } from '@/utils/focusTime';

interface AnalysisTrendsTabProps {
  telemetry: AnalysisTelemetrySnapshot;
  onOpenDay?: (dateId: string) => void;
}

const HEATMAP_BLOCK_LABELS = ['00–04', '04–08', '08–12', '12–16', '16–20', '20–24'] as const;

export function AnalysisTrendsTab({ telemetry, onOpenDay }: AnalysisTrendsTabProps) {
  const { window, dailySeries, weeklySeries, focus } = telemetry;
  const canToggleCohort = weeklySeries.length > 1;
  const [bucketView, setBucketView] = useState<'auto' | 'daily' | 'weekly'>('auto');
  const [hoveredHeatmapCell, setHoveredHeatmapCell] = useState<{ day: string; block: string; minutes: number } | null>(null);

  const effectiveBucket =
    bucketView === 'daily'
      ? 'daily'
      : bucketView === 'weekly' && canToggleCohort
        ? 'weekly'
        : window.preset === '7w' || window.dayCount > 35
          ? 'weekly'
          : 'daily';

  const chartSeries = useMemo(() => {
    if (effectiveBucket === 'weekly') {
      return weeklySeries.map((wk) => ({
        dateId: null as string | null,
        label: `W${wk.weekIndex} (${wk.weekLabel})`,
        rangeLabel: wk.rangeLabel,
        focusMinutes: wk.focusMinutes,
        chillMinutes: wk.chillMinutes,
        habitRate: wk.habitRate,
        dayRating: wk.avgDayRating,
        sessions: wk.sessionsCount,
      }));
    }
    return dailySeries.map((d) => ({
      dateId: d.dateId,
      label: d.shortLabel,
      rangeLabel: d.fullLabel,
      focusMinutes: d.focusMinutes,
      chillMinutes: d.chillMinutes,
      habitRate: d.habitRate,
      dayRating: d.dayRating,
      sessions: d.sessionsCount,
    }));
  }, [effectiveBucket, weeklySeries, dailySeries]);

  const handleChartClick = (
    state: { activePayload?: Array<{ payload?: { dateId?: string | null } }>; activeTooltipIndex?: number } | null | undefined,
  ) => {
    const clickedDateId =
      state?.activePayload?.[0]?.payload?.dateId ??
      (typeof state?.activeTooltipIndex === 'number' ? chartSeries[state.activeTooltipIndex]?.dateId : null);
    if (clickedDateId && onOpenDay) {
      onOpenDay(clickedDateId);
    }
  };

  const hasAnyTimeData = chartSeries.some((p) => p.focusMinutes > 0 || p.chillMinutes > 0);
  const hasAnyConsistencyData = chartSeries.some((p) => p.habitRate !== null || p.dayRating !== null);

  return (
    <div className="flex flex-col gap-4">
      {/* Header + Granularity switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <TrendingUp className="h-4 w-4 text-primary" />
            <span>
              {effectiveBucket === 'weekly' ? `${weeklySeries.length}-Week Trajectory` : `${window.dayCount}-Day Trajectory`}
            </span>
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Focus cadence, recovery balance, habit consistency, and peak-hour patterns
          </p>
        </div>

        {canToggleCohort && (
          <div role="group" aria-label="Trend bucket resolution" className="inline-flex rounded-xl border border-border/60 bg-muted/40 p-1">
            {(
              [
                { id: 'weekly', label: 'By Week' },
                { id: 'daily', label: 'By Day' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBucketView(opt.id)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                  effectiveBucket === opt.id ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Focus vs Chill Chart */}
        <section className="flex flex-col gap-3 rounded-2xl border border-border/60 app-panel-fill p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Focus vs. Break Minutes</h4>
              <p className="text-xs text-muted-foreground">
                {effectiveBucket === 'weekly' ? 'Weekly work vs. recovery volume' : 'Daily work vs. recovery volume'}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
                Focus
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-teal-500" />
                Break
              </span>
            </div>
          </div>

          {hasAnyTimeData ? (
            <div className={`h-64 w-full ${effectiveBucket === 'daily' && onOpenDay ? 'cursor-pointer' : ''}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartSeries} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} onClick={handleChartClick}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.45} vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="hsl(var(--muted-foreground))"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    stroke="hsl(var(--muted-foreground))"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `${v}m`}
                  />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted))', opacity: 0.35 }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload;
                      return (
                        <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs font-mono tabular-nums shadow-md">
                          <p className="mb-1 font-sans font-semibold text-foreground">{row.rangeLabel}</p>
                          <p className="text-primary">Focus: {row.focusMinutes}m ({row.sessions} sess)</p>
                          <p className="text-teal-600 dark:text-teal-400">Break: {row.chillMinutes}m</p>
                          {row.dateId && onOpenDay && (
                            <p className="mt-1 font-sans text-[10px] text-primary">Click to inspect day timeline &amp; journal</p>
                          )}
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="focusMinutes"
                    fill="hsl(var(--primary))"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="chillMinutes"
                    fill="#14b8a6"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-border/70 text-xs text-muted-foreground">
              No focus or break sessions recorded in this timeframe.
            </div>
          )}
        </section>

        {/* Habit Adherence % & Day Rating Line Chart */}
        <section className="flex flex-col gap-3 rounded-2xl border border-border/60 app-panel-fill p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Habits % & Day Rating</h4>
              <p className="text-xs text-muted-foreground">Consistency alongside subjective mood (1–5)</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Habits
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Rating
              </span>
            </div>
          </div>

          {hasAnyConsistencyData ? (
            <div className={`h-64 w-full ${effectiveBucket === 'daily' && onOpenDay ? 'cursor-pointer' : ''}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartSeries} margin={{ top: 8, right: 0, left: -18, bottom: 0 }} onClick={handleChartClick}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.45} vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="hsl(var(--muted-foreground))"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    yAxisId="pct"
                    domain={[0, 100]}
                    stroke="hsl(var(--muted-foreground))"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <YAxis
                    yAxisId="rating"
                    orientation="right"
                    domain={[1, 5]}
                    hide
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload;
                      return (
                        <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs font-mono tabular-nums shadow-md">
                          <p className="mb-1 font-sans font-semibold text-foreground">{row.rangeLabel}</p>
                          <p className="text-emerald-600 dark:text-emerald-400">
                            Habits: {row.habitRate !== null ? `${row.habitRate}%` : '—'}
                          </p>
                          <p className="text-amber-600 dark:text-amber-400">
                            Day Rating: {row.dayRating !== null ? `${row.dayRating} / 5` : '—'}
                          </p>
                          {row.dateId && onOpenDay && (
                            <p className="mt-1 font-sans text-[10px] text-primary">Click to inspect day timeline &amp; journal</p>
                          )}
                        </div>
                      );
                    }}
                  />
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="habitRate"
                    stroke="#10b981"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="rating"
                    type="monotone"
                    dataKey="dayRating"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-border/70 text-xs text-muted-foreground">
              Log habits or reflection ratings to see consistency trends.
            </div>
          )}
        </section>
      </div>

      {/* Clickable Day Strip (Links Trends directly to Day Journal & Timeline Drilldown) */}
      {onOpenDay && dailySeries.length > 0 && (
        <section className="rounded-2xl border border-border/60 app-panel-fill px-4 py-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Inspect Any Day Side-by-Side (Journal + Timeline)
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              Click any recorded day or chart point
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {dailySeries
              .filter((d) => d.focusMinutes > 0 || d.dayRating !== null || d.hasReflection || d.habitRate !== null)
              .slice(-21)
              .map((d) => (
                <button
                  key={d.dateId}
                  type="button"
                  onClick={() => onOpenDay(d.dateId)}
                  className="ui-control inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-card px-2.5 py-1 font-mono text-[11px] tabular-nums text-foreground transition-colors hover:border-primary/60 hover:text-primary"
                >
                  <span>{d.shortLabel}</span>
                  {d.dayRating !== null && (
                    <span className="text-amber-500">★{d.dayRating}</span>
                  )}
                  {d.focusMinutes > 0 && (
                    <span className="text-muted-foreground">{d.focusMinutes}m</span>
                  )}
                </button>
              ))}
          </div>
        </section>
      )}

      {/* CPU-Cheap CSS Grid Focus Rhythm Heatmap (Day of Week x 4h Window) */}
      <section className="rounded-2xl border border-border/60 app-panel-fill p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <CalendarRange className="h-4 w-4 text-primary" />
              <span>Focus Rhythm Heatmap</span>
            </h4>
            <p className="text-xs text-muted-foreground">
              Total minutes focused by weekday and 4-hour local window
            </p>
          </div>
          <div className="font-mono text-xs tabular-nums text-muted-foreground">
            {hoveredHeatmapCell
              ? `${hoveredHeatmapCell.day} (${hoveredHeatmapCell.block}): ${hoveredHeatmapCell.minutes}m`
              : focus.peakWindowLabel
                ? `Peak window: ${focus.peakWindowLabel}`
                : 'Hover any cell for exact minutes'}
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[420px]">
            {/* Header row */}
            <div className="mb-1.5 grid grid-cols-[52px_repeat(6,minmax(0,1fr))_60px] gap-1.5 text-center font-mono text-[11px] text-muted-foreground">
              <span />
              {HEATMAP_BLOCK_LABELS.map((blockLabel) => (
                <span key={blockLabel}>{blockLabel}</span>
              ))}
              <span className="text-right">Total</span>
            </div>

            {/* Matrix rows */}
            <div className="space-y-1.5">
              {focus.heatmap.map((row) => (
                <div
                  key={row.dayIndex}
                  className="grid grid-cols-[52px_repeat(6,minmax(0,1fr))_60px] items-center gap-1.5"
                >
                  <span className="text-xs font-medium text-muted-foreground">{row.dayLabel}</span>
                  {row.blocks.map((minutes, blockIdx) => {
                    const ratio = focus.maxHeatmapBlockMinutes > 0 ? minutes / focus.maxHeatmapBlockMinutes : 0;
                    const opacityStyle = minutes === 0 ? 0.08 : 0.22 + ratio * 0.78;
                    return (
                      <div
                        key={blockIdx}
                        onMouseEnter={() =>
                          setHoveredHeatmapCell({
                            day: row.dayLabel,
                            block: HEATMAP_BLOCK_LABELS[blockIdx],
                            minutes,
                          })
                        }
                        onMouseLeave={() => setHoveredHeatmapCell(null)}
                        title={`${row.dayLabel} ${HEATMAP_BLOCK_LABELS[blockIdx]}: ${minutes}m`}
                        className="flex h-7 items-center justify-center rounded-md border border-border/40 font-mono text-[11px] tabular-nums transition-transform hover:scale-[1.03]"
                        style={{
                          backgroundColor:
                            minutes > 0 ? `hsl(var(--primary) / ${opacityStyle.toFixed(2)})` : 'hsl(var(--muted) / 0.4)',
                          color: ratio > 0.55 ? 'hsl(var(--primary-foreground))' : 'hsl(var(--muted-foreground))',
                        }}
                      >
                        {minutes > 0 ? `${minutes}m` : '·'}
                      </div>
                    );
                  })}
                  <span className="text-right font-mono text-xs font-semibold tabular-nums text-foreground">
                    {row.totalMinutes > 0 ? formatDurationSeconds(row.totalMinutes * 60) : '0m'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Week-by-Week Cohort Table */}
      {weeklySeries.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border/60 app-panel-fill">
          <div className="border-b border-border/50 px-5 py-3.5">
            <h4 className="text-sm font-semibold text-foreground">
              {weeklySeries.length > 1 ? 'Week-by-Week Cohort Breakdown' : 'Weekly Breakdown'}
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border/50 bg-muted/25 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Week</th>
                  <th className="px-3 py-2.5 text-right">Focus</th>
                  <th className="px-3 py-2.5 text-right">Break</th>
                  <th className="px-3 py-2.5 text-right">Sessions</th>
                  <th className="px-3 py-2.5 text-right">Habits %</th>
                  <th className="px-3 py-2.5 text-right">Tasks</th>
                  <th className="px-3 py-2.5 text-right">Journal</th>
                  <th className="px-4 py-2.5 text-right">Avg ★</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 font-mono tabular-nums">
                {weeklySeries.map((wk) => (
                  <tr key={wk.weekIndex} className="h-10 transition-colors hover:bg-muted/20">
                    <td className="px-4 py-2 font-sans">
                      <span className="font-semibold text-foreground">W{wk.weekIndex}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{wk.rangeLabel}</span>
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-foreground">
                      {formatDurationSeconds(wk.focusSeconds)}
                    </td>
                    <td className="px-3 py-2 text-right text-teal-600 dark:text-teal-400">
                      {wk.chillSeconds > 0 ? formatDurationSeconds(wk.chillSeconds) : '0m'}
                    </td>
                    <td className="px-3 py-2 text-right text-muted-foreground">{wk.sessionsCount}</td>
                    <td className="px-3 py-2 text-right">
                      {wk.habitRate !== null ? (
                        <span
                          className={
                            wk.habitRate >= 80
                              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                              : wk.habitRate >= 50
                                ? 'text-foreground'
                                : 'text-rose-500'
                          }
                        >
                          {wk.habitRate}%
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-foreground">
                      {wk.tasksPlanned > 0 ? `${wk.tasksCompleted}/${wk.tasksPlanned}` : '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-muted-foreground">{wk.reflectionsCount}d</td>
                    <td className="px-4 py-2 text-right text-amber-600 dark:text-amber-400">
                      {wk.avgDayRating !== null ? wk.avgDayRating : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
