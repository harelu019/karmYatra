import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import type { HabitDefinition, HabitHistory } from '@/types/habits';
import { getHabitStreakStats } from '@/utils/habitSchedule';
import {
  dailyIntensity,
  heatmapWeeks,
  numericTotals,
  weekdayCompletion,
  windowDates,
  type HeatCell,
} from '@/utils/habitAnalytics';

const RANGES = [
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
  { days: 365, label: '1y' },
] as const;

/** Trend bars group days so every range shows at most about 52 bars. */
function daysPerBar(days: number): number {
  if (days <= 30) return 1;
  if (days <= 90) return 2;
  return 7;
}

function heatClass(cell: HeatCell): string {
  if (cell.future) return 'bg-transparent';
  if (cell.intensity >= 1) return 'bg-emerald-500';
  if (cell.intensity >= 0.5) return 'bg-emerald-400/70';
  if (cell.intensity === 0.25) return 'bg-amber-400/55';
  if (cell.intensity > 0) return 'bg-emerald-300/50';
  return 'bg-muted';
}

function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-background/45 p-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-extrabold tabular-nums text-foreground sm:text-2xl">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-background/45 p-3">
      <h3 className="mb-3 text-xs font-bold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Analytics for one habit: streaks, completion for a chosen range, a trend, the weekday pattern,
 * a 12-week heatmap, and numeric totals. Built for phones first. It is one column, and tiles and
 * grids widen only when there is room. Only recorded data is shown.
 */
export function HabitAnalyticsPanel({
  habit,
  historyLogs,
  todayId,
}: {
  habit: HabitDefinition;
  historyLogs: HabitHistory;
  todayId: string;
}) {
  const [days, setDays] = useState<number>(30);
  const dates = useMemo(() => windowDates(todayId, days), [todayId, days]);
  const intensities = useMemo(() => dailyIntensity(habit, historyLogs, dates), [habit, historyLogs, dates]);
  const doneCount = intensities.filter((value) => value >= 1).length;
  const percent = dates.length === 0 ? 0 : Math.round((doneCount / dates.length) * 100);
  const streak = useMemo(
    () => (habit.trackStreaks === false ? null : getHabitStreakStats(habit, historyLogs)),
    [habit, historyLogs],
  );
  const weekdays = useMemo(() => weekdayCompletion(habit, historyLogs, dates), [habit, historyLogs, dates]);
  const heat = useMemo(() => heatmapWeeks(habit, historyLogs, todayId, 12), [habit, historyLogs, todayId]);
  const numeric = habit.type === 'checkmark' ? null : numericTotals(habit, historyLogs, dates);
  const hasHistory = Object.keys(historyLogs[habit.id] ?? {}).length > 0;

  const perBar = daysPerBar(days);
  const bars = useMemo(() => {
    const groups: { key: string; label: string; value: number }[] = [];
    for (let start = 0; start < intensities.length; start += perBar) {
      const slice = intensities.slice(start, start + perBar);
      const average = slice.reduce((sum, value) => sum + value, 0) / slice.length;
      groups.push({
        key: dates[start],
        label: format(new Date(`${dates[start]}T12:00:00`), 'd MMM'),
        value: Math.round(average * 100),
      });
    }
    return groups;
  }, [intensities, dates, perBar]);

  return (
    <div className="space-y-4">
      {!hasHistory && (
        <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          No history yet. Completed days and recorded values appear here.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile
          label="Current streak"
          value={streak ? `${streak.current}d` : 'Off'}
          hint={streak ? `Best ${streak.best}d` : 'Streak tracking is off'}
        />
        <StatTile
          label="Last break"
          value={streak?.lastBrokenDate ? format(new Date(`${streak.lastBrokenDate}T12:00:00`), 'd MMM') : '—'}
        />
        <StatTile label={`Last ${days} days`} value={`${percent}%`} hint={`${doneCount} of ${days} complete`} />
        {numeric ? (
          <StatTile
            label="Total"
            value={String(Math.round(numeric.total))}
            hint={`Avg ${numeric.average.toFixed(1)} on ${numeric.recordedDays} recorded days`}
          />
        ) : (
          <StatTile label="Days done" value={String(doneCount)} hint={`In the last ${days} days`} />
        )}
      </div>

      <div role="group" aria-label="Analytics range" className="inline-flex rounded-xl border border-border bg-background/45 p-0.5">
        {RANGES.map((range) => (
          <button
            key={range.days}
            type="button"
            aria-pressed={days === range.days}
            onClick={() => setDays(range.days)}
            className={`min-w-10 rounded-lg px-3 py-1.5 text-xs font-bold ui-control ${
              days === range.days ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {range.label}
          </button>
        ))}
      </div>

      <Card title="Completion trend">
        <div
          className="flex h-28 items-end gap-[3px] overflow-x-auto pb-1"
          role="img"
          aria-label={`Completion over the last ${days} days, ${percent}% fully complete`}
        >
          {bars.map((bar) => (
            <div
              key={bar.key}
              title={`${bar.label}: ${bar.value}%`}
              className={`min-w-[5px] flex-1 transition-[height] duration-300 ease-out motion-reduce:transition-none ${bar.value > 0 ? 'rounded-t-sm bg-primary/75' : 'border-t border-muted-foreground/45 bg-muted/40'}`}
              style={{ height: `${bar.value}%`, minHeight: bar.value > 0 ? 3 : 1 }}
            />
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground">
          <span>{bars[0]?.label ?? ''}</span>
          <span>Today</span>
        </div>
      </Card>

      <Card title="Weekday pattern">
        <ul className="space-y-2">
          {weekdays.map((day) => (
            <li key={day.label} className="grid grid-cols-[2.5rem_1fr_3rem] items-center gap-2 text-[11px]">
              <span className="font-bold text-muted-foreground">{day.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-emerald-500 transition-[width] duration-300 ease-out motion-reduce:transition-none"
                  style={{ width: `${day.percent ?? 0}%` }}
                />
              </span>
              <span className="text-right font-semibold tabular-nums text-foreground">
                {day.percent === null ? '—' : `${day.percent}%`}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[10px] text-muted-foreground">Only scheduled days count.</p>
      </Card>

      <Card title="Last 12 weeks">
        <div className="overflow-x-auto pb-1">
          <div
            role="img"
            aria-label={`Last 12 weeks completion heatmap for ${habit.name}`}
            className="grid w-max grid-flow-col grid-rows-7 gap-[3px]"
          >
            {heat.map((week, weekIndex) =>
              week.map((cell, dayIndex) =>
                cell ? (
                  <span
                    key={`${weekIndex}-${dayIndex}`}
                    title={`${format(new Date(`${cell.date}T12:00:00`), 'EEE d MMM')}${cell.future ? '' : ` · ${Math.round(cell.intensity * 100)}%`}`}
                    className={`size-3 rounded-[3px] sm:size-3.5 ${heatClass(cell)}`}
                  />
                ) : null,
              ),
            )}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-emerald-500" />Complete</span>
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-amber-400/55" />Skipped</span>
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-muted" />Empty</span>
        </div>
      </Card>
    </div>
  );
}
