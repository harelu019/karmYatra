import { DateField } from '@/components/ui/date-field';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import type { HabitSchedule, HabitScheduleType } from '../types/habits';
import { getTodayId } from '../hooks/useHabits';

const DAY_OPTIONS = [
  { label: 'Mon', value: 1 },
  { label: 'Tue', value: 2 },
  { label: 'Wed', value: 3 },
  { label: 'Thu', value: 4 },
  { label: 'Fri', value: 5 },
  { label: 'Sat', value: 6 },
  { label: 'Sun', value: 0 },
];

interface SchedulePickerProps {
  schedule: HabitSchedule;
  onChange: (schedule: HabitSchedule) => void;
}

export function SchedulePicker({ schedule, onChange }: SchedulePickerProps) {
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const activityTodayId = dayCycle?.activeDayId ?? clockTodayId;
  function handleTypeChange(type: HabitScheduleType) {
    const base: HabitSchedule = { type };
    if (type === 'weekly_frequency') base.targetCount = 3;
    if (type === 'specific_days') base.daysOfWeek = [1, 2, 3, 4, 5];
    if (type === 'interval') {
      base.intervalPeriod = 2;
      base.anchorDate = activityTodayId;
    }
    onChange(base);
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <label className="w-16 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          Schedule
        </label>
        <select
          value={schedule.type}
          onChange={(e) => handleTypeChange(e.target.value as HabitScheduleType)}
          className="h-9 flex-1 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
        >
          <option value="daily">Daily</option>
          <option value="weekly_frequency">Weekly frequency</option>
          <option value="specific_days">Specific days</option>
          <option value="interval">Every N days</option>
        </select>
      </div>

      {schedule.type === 'weekly_frequency' && (
        <div className="flex items-center gap-2">
          <label className="w-16 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            Target
          </label>
          <input
            type="number"
            min={1}
            max={7}
            value={schedule.targetCount ?? 3}
            onChange={(e) => onChange({ ...schedule, targetCount: Math.min(7, Math.max(1, Number(e.target.value))) })}
            className="h-9 w-16 rounded-lg border border-border bg-muted/50 px-2 text-center text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
          <span className="text-xs text-muted-foreground">times per week</span>
        </div>
      )}

      {schedule.type === 'specific_days' && (
        <div className="flex flex-wrap gap-1.5 pl-[72px]">
          {DAY_OPTIONS.map((day) => {
            const selected = schedule.daysOfWeek?.includes(day.value) ?? false;
            return (
              <button
                key={day.value}
                type="button"
                onClick={() => {
                  const current = schedule.daysOfWeek ?? [];
                  const next = selected
                    ? current.filter((d) => d !== day.value)
                    : [...current, day.value].sort((a, b) => a - b);
                  onChange({ ...schedule, daysOfWeek: next });
                }}
                className={`h-8 w-10 rounded-lg text-[11px] font-bold transition-colors ${
                  selected
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                }`}
              >
                {day.label}
              </button>
            );
          })}
        </div>
      )}

      {schedule.type === 'interval' && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <label className="w-16 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              Every
            </label>
            <input
              type="number"
              min={2}
              max={365}
              value={schedule.intervalPeriod ?? 2}
              onChange={(e) => onChange({ ...schedule, intervalPeriod: Math.max(2, Number(e.target.value)) })}
              className="h-9 w-16 rounded-lg border border-border bg-muted/50 px-2 text-center text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
            />
            <span className="text-xs text-muted-foreground">days</span>
          </div>
          <div className="flex items-center gap-2">
            <label className="w-16 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              Start
            </label>
            <DateField
              value={schedule.anchorDate ?? activityTodayId}
              onChange={(e) => onChange({ ...schedule, anchorDate: e.target.value || activityTodayId })}
              className="h-9 flex-1 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>
      )}
    </div>
  );
}
