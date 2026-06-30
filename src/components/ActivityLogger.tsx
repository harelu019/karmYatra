import { useState } from 'react';
import { useActivityLogs, ActivityType } from '@/hooks/useActivityLogs';
import { format, subDays } from 'date-fns';
import { Sparkles, Calendar, BookOpen, Star, Trash2, ShieldCheck, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';

export function ActivityLogger() {
  const { addActivityLog, clearAllActivityLogs, activityLogs } = useActivityLogs();
  const [isExpanded, setIsExpanded] = useState(false);
  const [logging, setLogging] = useState(false);

  // Form states
  const [focusSubject, setFocusSubject] = useState('Math');
  const [focusDuration, setFocusDuration] = useState(60);
  const [focusRating, setFocusRating] = useState(8);
  const [focusDistractions, setFocusDistractions] = useState(0);
  const [focusTopic, setFocusTopic] = useState('Integration');

  const [habitName, setHabitName] = useState('Study Mathematics');
  const [habitDaysBack, setHabitDaysBack] = useState(0);

  const [disciplineScore, setDisciplineScore] = useState(85);
  const [disciplineWeeksBack, setDisciplineWeeksBack] = useState(0);

  const todayStr = format(new Date(), 'yyyy-MM-dd');

  const handleLogFocus = async () => {
    setLogging(true);
    try {
      const date = todayStr;
      await addActivityLog({
        type: 'focus_session',
        date,
        subject: focusSubject,
        durationMinutes: Number(focusDuration),
        focusRating: Number(focusRating),
        distractions: Number(focusDistractions),
        topic: focusTopic,
      });
      toast.success(`Logged ${focusDuration}m focus session in ${focusSubject}!`, { icon: '⏱️' });
    } catch (err) {
      toast.error('Failed to log focus session');
    } finally {
      setLogging(false);
    }
  };

  const handleLogHabit = async () => {
    setLogging(true);
    try {
      const targetDate = format(subDays(new Date(), habitDaysBack), 'yyyy-MM-dd');
      await addActivityLog({
        type: 'habit_check',
        date: targetDate,
        habitId: habitName.replace(/\s+/g, '-').toLowerCase(),
        habitName,
      });
      toast.success(`Checked off "${habitName}" for ${targetDate}!`, { icon: '✅' });
    } catch (err) {
      toast.error('Failed to log habit check');
    } finally {
      setLogging(false);
    }
  };

  const handleQuickStreak = async (days: number) => {
    setLogging(true);
    try {
      toast.loading(`Simulating ${days}-day streak...`);
      for (let i = days - 1; i >= 0; i--) {
        const targetDate = format(subDays(new Date(), i), 'yyyy-MM-dd');
        await addActivityLog({
          type: 'habit_check',
          date: targetDate,
          habitId: habitName.replace(/\s+/g, '-').toLowerCase(),
          habitName,
        });
      }
      toast.dismiss();
      toast.success(`Simulated ${days}-day streak for "${habitName}"!`, { icon: '🔥' });
    } catch (err) {
      toast.dismiss();
      toast.error('Failed to simulate streak');
    } finally {
      setLogging(false);
    }
  };

  const handleLogDiscipline = async () => {
    setLogging(true);
    try {
      const targetDate = format(subDays(new Date(), disciplineWeeksBack * 7), 'yyyy-MM-dd');
      await addActivityLog({
        type: 'discipline_score',
        date: targetDate,
        score: Number(disciplineScore),
      });
      toast.success(`Logged score of ${disciplineScore} for ${targetDate}!`, { icon: '📊' });
    } catch (err) {
      toast.error('Failed to log score');
    } finally {
      setLogging(false);
    }
  };

  const handleQuickWeeksDiscipline = async (scores: number[]) => {
    setLogging(true);
    try {
      toast.loading(`Simulating ${scores.length} weeks of scores...`);
      for (let i = 0; i < scores.length; i++) {
        const targetDate = format(subDays(new Date(), (scores.length - 1 - i) * 7), 'yyyy-MM-dd');
        await addActivityLog({
          type: 'discipline_score',
          date: targetDate,
          score: scores[i],
        });
      }
      toast.dismiss();
      toast.success(`Simulated ${scores.length} weekly scores!`, { icon: '📈' });
    } catch (err) {
      toast.dismiss();
      toast.error('Failed to simulate weekly scores');
    } finally {
      setLogging(false);
    }
  };



  const handleClearAll = async () => {
    if (window.confirm('Are you sure you want to delete all simulated activity logs? This resets streaks, hours, scores, and tests.')) {
      setLogging(true);
      try {
        await clearAllActivityLogs();
        toast.success('All simulated activity logs cleared.');
      } catch (err) {
        toast.error('Failed to clear logs');
      } finally {
        setLogging(false);
      }
    }
  };

  return (
    <div className="rounded-2xl border border-primary/20 bg-card/65 backdrop-blur-xl shadow-md overflow-hidden transition-all duration-300">
      {/* Trigger Header */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-muted/30 transition-colors"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
            <ShieldCheck className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Activity Simulator & Logger</h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Simulate actions to test streaks, focus, scores, and unlock trophies. ({activityLogs.length} logs active)
            </p>
          </div>
        </div>
        {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
      </button>

      {isExpanded && (
        <div className="border-t border-border/50 px-5 py-5 flex flex-col gap-6 bg-muted/15">
          
          {/* SECTION 1: FOCUS SESSION */}
          <div className="flex flex-col gap-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-primary/70" />
              1. Log Focus Session
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="flex flex-col gap-1.5 col-span-1">
                <label className="text-[10px] font-semibold text-muted-foreground">Subject</label>
                <select
                  value={focusSubject}
                  onChange={(e) => setFocusSubject(e.target.value)}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="Math">Mathematics</option>
                  <option value="Physics">Physics</option>
                  <option value="Chemistry">Chemistry</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5 col-span-1">
                <label className="text-[10px] font-semibold text-muted-foreground">Duration (Min)</label>
                <select
                  value={focusDuration}
                  onChange={(e) => setFocusDuration(Number(e.target.value))}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value={30}>30 mins</option>
                  <option value={60}>1 hour</option>
                  <option value={120}>2 hours</option>
                  <option value={180}>3 hours (Marathon)</option>
                  <option value={240}>4 hours (Record)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5 col-span-1">
                <label className="text-[10px] font-semibold text-muted-foreground">Focus Rating</label>
                <select
                  value={focusRating}
                  onChange={(e) => setFocusRating(Number(e.target.value))}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value={5}>5/10</option>
                  <option value={7}>7/10</option>
                  <option value={8}>8/10 (High)</option>
                  <option value={9}>9/10 (Perfect)</option>
                  <option value={10}>10/10 (Flow)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5 col-span-1">
                <label className="text-[10px] font-semibold text-muted-foreground">Phone Distractions</label>
                <select
                  value={focusDistractions}
                  onChange={(e) => setFocusDistractions(Number(e.target.value))}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value={0}>0 (Distraction-Free)</option>
                  <option value={1}>1 distraction</option>
                  <option value={3}>3 distractions</option>
                  <option value={5}>5 distractions</option>
                </select>
              </div>

              <div className="flex items-end col-span-2 sm:col-span-1">
                <button
                  onClick={handleLogFocus}
                  disabled={logging}
                  className="w-full h-9 rounded-lg bg-primary hover:bg-primary/95 text-white font-bold text-xs transition-all flex items-center justify-center gap-1.5 shadow-sm shadow-primary/20"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Log Session
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 2: HABIT CHECK */}
          <div className="flex flex-col gap-3 pt-3 border-t border-border/40">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-primary/70" />
              2. Check Habits & Streaks
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="flex flex-col gap-1.5 col-span-1">
                <label className="text-[10px] font-semibold text-muted-foreground">Habit</label>
                <select
                  value={habitName}
                  onChange={(e) => setHabitName(e.target.value)}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="Study Mathematics">Study Mathematics</option>
                  <option value="Daily Reflection">Daily Reflection</option>
                  <option value="Morning Meditation">Morning Meditation</option>
                  <option value="Exercise">Physical Workout</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5 col-span-1">
                <label className="text-[10px] font-semibold text-muted-foreground">Logging Date</label>
                <select
                  value={habitDaysBack}
                  onChange={(e) => setHabitDaysBack(Number(e.target.value))}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value={0}>Today</option>
                  <option value={1}>Yesterday</option>
                  <option value={2}>2 days ago</option>
                  <option value={7}>1 week ago</option>
                </select>
              </div>

              <div className="flex items-end gap-1.5 col-span-2">
                <button
                  onClick={handleLogHabit}
                  disabled={logging}
                  className="flex-1 h-9 rounded-lg border border-primary/20 hover:border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary font-bold text-xs transition-all flex items-center justify-center gap-1"
                >
                  Check Habit
                </button>
                <button
                  onClick={() => handleQuickStreak(7)}
                  disabled={logging}
                  className="px-2.5 h-9 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-bold text-xs transition-all flex items-center justify-center gap-1 shadow-sm"
                  title="Simulate a 7-day streak backdated"
                >
                  +7d Streak
                </button>
                <button
                  onClick={() => handleQuickStreak(30)}
                  disabled={logging}
                  className="px-2.5 h-9 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-xs transition-all flex items-center justify-center gap-1 shadow-sm"
                  title="Simulate a 30-day streak backdated"
                >
                  +30d Streak
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 3: DISCIPLINE SCORE */}
          <div className="flex flex-col gap-3 pt-3 border-t border-border/40">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-primary/70" />
              3. Log Discipline Scores
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="flex flex-col gap-1.5 col-span-1">
                <label className="text-[10px] font-semibold text-muted-foreground">Discipline Score</label>
                <select
                  value={disciplineScore}
                  onChange={(e) => setDisciplineScore(Number(e.target.value))}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value={45}>45 (Red - Struggles)</option>
                  <option value={75}>75 (Good Start)</option>
                  <option value={82}>82 (Consistent)</option>
                  <option value={92}>92 (Precision Performer)</option>
                  <option value={99}>99 (Perfection)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5 col-span-1">
                <label className="text-[10px] font-semibold text-muted-foreground">Week Offset</label>
                <select
                  value={disciplineWeeksBack}
                  onChange={(e) => setDisciplineWeeksBack(Number(e.target.value))}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value={0}>This week</option>
                  <option value={1}>1 week ago</option>
                  <option value={2}>2 weeks ago</option>
                  <option value={3}>3 weeks ago</option>
                  <option value={4}>4 weeks ago</option>
                </select>
              </div>

              <div className="flex items-end gap-1.5 col-span-2">
                <button
                  onClick={handleLogDiscipline}
                  disabled={logging}
                  className="flex-1 h-9 rounded-lg border border-primary/20 hover:border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary font-bold text-xs transition-all flex items-center justify-center gap-1"
                >
                  Log Score
                </button>
                <button
                  onClick={() => handleQuickWeeksDiscipline([75, 78, 82, 85])}
                  disabled={logging}
                  className="px-3 h-9 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs transition-all flex items-center justify-center gap-1 shadow-sm"
                  title="Simulate 4 consecutive weekly score increases"
                >
                  Simulate 4w Trend
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 4: RESET */}
          <div className="flex items-center justify-end pt-3 border-t border-border/40">
            {/* Clear All */}
            <div className="shrink-0">
              <button
                onClick={handleClearAll}
                disabled={logging || activityLogs.length === 0}
                className="w-full sm:w-auto h-9 px-4 rounded-lg border border-destructive/20 hover:border-destructive/40 bg-destructive/5 hover:bg-destructive/10 text-destructive font-bold text-xs transition-all flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Simulator Logs
              </button>
            </div>
          </div>

        </div>
      )}
    </div>
  );
}
