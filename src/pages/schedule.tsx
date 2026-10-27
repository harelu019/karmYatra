import * as React from 'react';
import { useState, useMemo } from 'react';
import {
  format,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  addDays,
  subDays,
  addWeeks,
  subWeeks,
  addMonths,
  subMonths,
  isSameDay,
  parseISO,
} from 'date-fns';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  CheckCircle2,
  Timer,
  Tag,
  Sparkles,
} from 'lucide-react';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { useHabits, getTodayId } from '@/hooks/useHabits';
import { FocusSession } from '@/types/focus';

type ScheduleViewMode = 'day' | 'week' | 'month';

function formatMinutes(mins: number): string {
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export default function SchedulePage() {
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<ScheduleViewMode>('day');

  const { sessions } = useFocusSessions();
  const { allTasks } = useTasks();
  const { categories } = useCategories();
  const { segments } = useHabits();

  // Navigation handlers
  const handlePrev = () => {
    if (viewMode === 'day') setSelectedDate((d) => subDays(d, 1));
    else if (viewMode === 'week') setSelectedDate((d) => subWeeks(d, 1));
    else setSelectedDate((d) => subMonths(d, 1));
  };

  const handleNext = () => {
    if (viewMode === 'day') setSelectedDate((d) => addDays(d, 1));
    else if (viewMode === 'week') setSelectedDate((d) => addWeeks(d, 1));
    else setSelectedDate((d) => addMonths(d, 1));
  };

  const handleToday = () => {
    setSelectedDate(new Date());
  };

  const selectedDateId = format(selectedDate, 'yyyy-MM-dd');

  // Filter sessions and tasks for current selected day
  const daySessions = useMemo(() => {
    return sessions.filter((s) => {
      try {
        const sessionDate = s.startedAt ? format(parseISO(s.startedAt), 'yyyy-MM-dd') : s.attributedDayId;
        return sessionDate === selectedDateId;
      } catch {
        return false;
      }
    });
  }, [sessions, selectedDateId]);

  const dayTasks = useMemo(() => {
    return allTasks.filter((t) => t.dateId === selectedDateId);
  }, [allTasks, selectedDateId]);

  const totalDayFocusMins = useMemo(() => {
    return Math.round(daySessions.reduce((acc, s) => acc + s.durationSeconds, 0) / 60);
  }, [daySessions]);

  // Week days interval
  const weekDays = useMemo(() => {
    const start = startOfWeek(selectedDate, { weekStartsOn: 1 });
    const end = endOfWeek(selectedDate, { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [selectedDate]);

  // Month days interval
  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(selectedDate), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(selectedDate), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [selectedDate]);

  // Hours for timeline (06:00 to 23:00)
  const HOURS = Array.from({ length: 18 }, (_, i) => i + 6);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 select-none">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/50">
        <div>
          <div className="flex items-center gap-2">
            <CalendarDays className="w-6 h-6 text-primary" />
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Schedule & Timeline
            </h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Visual calendar showing all your completed study sprints, Pomodoros, and scheduled tasks.
          </p>
        </div>

        {/* View Switcher & Date Controls */}
        <div className="flex items-center gap-3 flex-wrap">
          {/* Day / Week / Month Switcher */}
          <div className="flex rounded-xl bg-muted/60 p-1 border border-border/50 text-xs font-semibold">
            {(['day', 'week', 'month'] as ScheduleViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`capitalize px-3 py-1.5 rounded-lg transition-all ${
                  viewMode === mode
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* Date Navigator */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrev}
              className="p-1.5 rounded-xl border border-border/60 bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleToday}
              className="px-2.5 py-1.5 rounded-xl border border-border/60 bg-card hover:bg-muted text-xs font-bold text-foreground transition-colors"
            >
              Today
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="p-1.5 rounded-xl border border-border/60 bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Date Range Subheader */}
      <div className="flex items-center justify-between text-sm font-bold text-foreground">
        <span>
          {viewMode === 'day' && format(selectedDate, 'EEEE, MMMM d, yyyy')}
          {viewMode === 'week' &&
            `${format(weekDays[0], 'MMM d')} – ${format(weekDays[6], 'MMM d, yyyy')}`}
          {viewMode === 'month' && format(selectedDate, 'MMMM yyyy')}
        </span>

        {viewMode === 'day' && (
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Timer className="w-3.5 h-3.5 text-primary" />
            <span>Total Focused:</span>
            <span className="font-mono text-foreground font-bold">{formatMinutes(totalDayFocusMins)}</span>
          </div>
        )}
      </div>

      {/* ── VIEW 1: DAY HOURLY TIMELINE ── */}
      {viewMode === 'day' && (
        <div className="rounded-2xl border border-border/60 bg-card/60 backdrop-blur-xl p-4 sm:p-6 space-y-4">
          <div className="space-y-3">
            {HOURS.map((hour) => {
              const hourStr = `${String(hour).padStart(2, '0')}:00`;

              // Find focus sessions starting around this hour
              const sessionsInHour = daySessions.filter((s) => {
                try {
                  const d = parseISO(s.startedAt);
                  return d.getHours() === hour;
                } catch {
                  return false;
                }
              });

              return (
                <div key={hour} className="flex gap-4 items-start min-h-[44px]">
                  {/* Hour label */}
                  <span className="w-12 text-xs font-mono font-semibold text-muted-foreground/70 shrink-0 pt-0.5">
                    {hourStr}
                  </span>

                  {/* Hourly Track */}
                  <div className="flex-1 min-h-[40px] border-t border-border/40 pt-1 space-y-1.5">
                    {sessionsInHour.map((sess) => {
                      const cat = categories.find((c) => c.id === sess.categoryId);
                      const startFmt = (() => {
                        try { return format(parseISO(sess.startedAt), 'HH:mm'); } catch { return ''; }
                      })();
                      const endFmt = (() => {
                        try { return format(parseISO(sess.endedAt), 'HH:mm'); } catch { return ''; }
                      })();
                      const durMins = Math.round(sess.durationSeconds / 60);

                      return (
                        <div
                          key={sess.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-primary/30 bg-primary/10 shadow-xs text-xs"
                          style={{
                            borderLeftWidth: '4px',
                            borderLeftColor: cat?.color || '#6366f1',
                          }}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-bold text-foreground">
                              {startFmt} - {endFmt}
                            </span>
                            <span className="text-foreground font-semibold truncate">
                              {sess.taskTitle || 'Focused Study Session'}
                            </span>
                            {cat && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-background/80 text-muted-foreground border border-border/60">
                                {cat.name}
                              </span>
                            )}
                          </div>

                          <span className="font-mono font-bold text-primary tabular-nums shrink-0">
                            {durMins}m
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── VIEW 2: WEEK VIEW ── */}
      {viewMode === 'week' && (
        <div className="grid grid-cols-1 sm:grid-cols-7 gap-2.5">
          {weekDays.map((day) => {
            const dateId = format(day, 'yyyy-MM-dd');
            const isToday = isSameDay(day, new Date());
            const daySess = sessions.filter((s) => s.startedAt?.startsWith(dateId) || s.attributedDayId === dateId);
            const totalSecs = daySess.reduce((acc, s) => acc + s.durationSeconds, 0);
            const focusHours = (totalSecs / 3600).toFixed(1);

            return (
              <div
                key={dateId}
                onClick={() => {
                  setSelectedDate(day);
                  setViewMode('day');
                }}
                className={`rounded-2xl border p-3 flex flex-col justify-between min-h-[220px] transition-all cursor-pointer hover:border-primary/50 ${
                  isToday
                    ? 'border-primary/50 bg-primary/5 shadow-xs'
                    : 'border-border/60 bg-card/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between pb-2 border-b border-border/40">
                    <span className="text-xs font-bold text-foreground">
                      {format(day, 'EEE')}
                    </span>
                    <span
                      className={`text-xs font-mono font-bold px-1.5 py-0.5 rounded-full ${
                        isToday ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      {format(day, 'd')}
                    </span>
                  </div>

                  <div className="mt-2 text-[11px] font-mono font-bold text-emerald-500">
                    {Number(focusHours) > 0 ? `${focusHours}h focus` : '-'}
                  </div>

                  <div className="mt-2 space-y-1">
                    {daySess.slice(0, 3).map((s) => (
                      <div
                        key={s.id}
                        className="text-[10px] truncate p-1 rounded bg-muted/40 text-foreground border border-border/40"
                      >
                        {s.taskTitle || 'Focus Session'}
                      </div>
                    ))}
                    {daySess.length > 3 && (
                      <span className="text-[9px] text-muted-foreground block text-center">
                        +{daySess.length - 3} more
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── VIEW 3: MONTH VIEW ── */}
      {viewMode === 'month' && (
        <div className="rounded-2xl border border-border/60 bg-card/60 backdrop-blur-xl p-4">
          <div className="grid grid-cols-7 gap-1 text-center font-bold text-xs text-muted-foreground pb-2 border-b border-border/40">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 pt-2">
            {monthDays.map((day) => {
              const dateId = format(day, 'yyyy-MM-dd');
              const isToday = isSameDay(day, new Date());
              const daySess = sessions.filter((s) => s.startedAt?.startsWith(dateId) || s.attributedDayId === dateId);
              const totalSecs = daySess.reduce((acc, s) => acc + s.durationSeconds, 0);
              const totalMins = Math.round(totalSecs / 60);

              return (
                <div
                  key={dateId}
                  onClick={() => {
                    setSelectedDate(day);
                    setViewMode('day');
                  }}
                  className={`min-h-[72px] p-1.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                    isToday
                      ? 'border-primary bg-primary/10 shadow-xs'
                      : totalMins > 0
                      ? 'border-border/60 bg-card hover:border-primary/40'
                      : 'border-transparent hover:bg-muted/30 text-muted-foreground/60'
                  }`}
                >
                  <span className={`text-[11px] font-mono font-bold ${isToday ? 'text-primary' : 'text-foreground'}`}>
                    {format(day, 'd')}
                  </span>

                  {totalMins > 0 && (
                    <span className="text-[10px] font-mono font-bold text-emerald-500 truncate">
                      {formatMinutes(totalMins)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
