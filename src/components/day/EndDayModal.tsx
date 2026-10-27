import React, { useState, useMemo } from "react";
import {
  MoonStar,
  CheckCircle2,
  Clock,
  Sparkles,
  Target,
  X,
  Star,
  BookOpen,
  Calendar,
  AlertTriangle,
  RotateCcw,
  Inbox,
  XCircle,
  Sun,
  Flame,
} from "lucide-react";
import { useDayCycle } from "../../hooks/useDayCycle";
import { useTasks } from "../../hooks/useTasks";
import { useFocusSessions } from "../../hooks/useFocusSessions";
import { useFocusTimer } from "../../hooks/useFocusTimer";
import { useCategories } from "../../hooks/useCategories";
import { useReflections, ReflectionEntry } from "../../hooks/useReflections";
import { useHabits, getTodayId } from "../../hooks/useHabits";
import { TimeSegment, HabitDefinition } from "../../types/habits";
import { formatDurationSeconds } from "../../utils/focusTime";
import { DaySummarySnapshot } from "../../types/dayCycle";
import { SegmentTask, TaskStatus } from "../../types/tasks";
import { toast } from "sonner";
import { AutoResizeTextarea } from "../ui/auto-resize-textarea";
import { format, parseISO } from "date-fns";

interface EndDayModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const RATING_DESCRIPTIONS = [
  "Tap to rate your day",
  "Rough day – faced friction, but showed up",
  "Okay day – made steady progress",
  "Good day – focused and productive",
  "Great day – executed on major priorities",
  "Amazing day – peak flow & conquered goals!",
];

export function EndDayModal({ isOpen, onClose }: EndDayModalProps) {
  const { openDay, todayId, endDay, todayRecord } = useDayCycle();
  const { todayTasks, editTask, setTaskStatus } = useTasks();
  const { sessions } = useFocusSessions();
  const { activeSession } = useFocusTimer();
  const { categories } = useCategories();
  const { segments, historyLogs } = useHabits();
  const { reflections, saveReflection } = useReflections();

  const [dayRating, setDayRating] = useState<number>(4);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Journal reflection states
  const targetDateId = openDay?.dateId || todayId;
  const existingReflection = useMemo(
    () => reflections.find((e: ReflectionEntry) => e.date === targetDateId),
    [reflections, targetDateId]
  );

  const [goodText, setGoodText] = useState(existingReflection?.good || "");
  const [wrongText, setWrongText] = useState(existingReflection?.wrong || "");
  const [improveText, setImproveText] = useState(existingReflection?.improve || "");

  // Triage state: map of taskId -> 'carry' | 'inbox' | 'drop'
  const pendingTasks = useMemo(
    () => todayTasks.filter((t) => t.status === "pending"),
    [todayTasks]
  );
  const [triageActions, setTriageActions] = useState<
    Record<string, "carry" | "inbox" | "drop">
  >({});

  if (!isOpen) return null;

  // Active Timer Guard
  if (activeSession?.status === "running") {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
        <div className="w-full max-w-md rounded-3xl border border-rose-500/30 bg-card p-6 shadow-2xl space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-foreground">
            Focus Timer Running
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            A focus session is currently in progress. Please stop or complete
            the timer before ending your day so all minutes are properly
            accounted for.
          </p>
          <button
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition shadow-md"
          >
            Return to Focus
          </button>
        </div>
      </div>
    );
  }

  // Calculate stats for today
  const daySessions = sessions.filter(
    (s) => s.attributedDayId === targetDateId || s.startedAt.startsWith(targetDateId)
  );

  const totalFocusSeconds = daySessions.reduce(
    (acc, s) => acc + s.durationSeconds,
    0
  );

  const longestSessionSeconds = daySessions.reduce(
    (max, s) => Math.max(max, s.durationSeconds),
    0
  );

  // Group focus time by category
  const focusTimePerCategory: Record<string, number> = {};
  daySessions.forEach((s) => {
    const catId = s.categoryId || "cat_general";
    focusTimePerCategory[catId] =
      (focusTimePerCategory[catId] || 0) + s.durationSeconds;
  });

  // Calculate best focus hour
  const hourCounts: Record<number, number> = {};
  daySessions.forEach((s) => {
    const h = new Date(s.startedAt).getHours();
    hourCounts[h] = (hourCounts[h] || 0) + s.durationSeconds;
  });
  let bestFocusHour: number | null = null;
  let maxHourSecs = 0;
  Object.entries(hourCounts).forEach(([hStr, secs]) => {
    if (secs > maxHourSecs) {
      maxHourSecs = secs;
      bestFocusHour = Number(hStr);
    }
  });

  // Tasks numbers
  const tasksPlanned = todayTasks.length;
  const tasksCompleted = todayTasks.filter((t) => t.status === "finished").length;

  // Habits numbers
  const allHabits = (segments || []).flatMap((s: TimeSegment) => s.habits);
  const habitsTotal = allHabits.length;
  const dayLogs = historyLogs?.[targetDateId] || {};
  const habitsCompleted = allHabits.filter(
    (h: HabitDefinition) => dayLogs[h.id]?.status === "finished"
  ).length;

  // Top priorities
  const priorities = todayRecord?.topPriorities || [];
  const topPrioritiesTotal = priorities.length;
  const topPrioritiesCompleted = todayTasks.filter(
    (t) => priorities.includes(t.id) && t.status === "finished"
  ).length;

  // Compute tomorrow ID
  const [y, m, d] = targetDateId.split("-").map(Number);
  const nextDate = new Date(y, m - 1, d);
  nextDate.setDate(nextDate.getDate() + 1);
  const tomorrowId = `${nextDate.getFullYear()}-${String(
    nextDate.getMonth() + 1
  ).padStart(2, "0")}-${String(nextDate.getDate()).padStart(2, "0")}`;

  // Execute triage actions
  const applyTriage = async () => {
    for (const task of pendingTasks) {
      const action = triageActions[task.id] || "carry"; // default carry to tomorrow
      if (action === "carry") {
        await editTask(task.id, { dateId: tomorrowId, isInbox: false });
      } else if (action === "inbox") {
        await editTask(task.id, { isInbox: true, dateId: "inbox" });
      } else if (action === "drop") {
        await setTaskStatus(task.id, "dropped");
      }
    }
  };

  const handleCarryAll = () => {
    const newActions: Record<string, "carry" | "inbox" | "drop"> = {};
    pendingTasks.forEach((t) => {
      newActions[t.id] = "carry";
    });
    setTriageActions(newActions);
    toast.success("All unfinished tasks set to carry forward to tomorrow");
  };

  const handleFinishEndDay = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      // 1. Apply triage decisions
      await applyTriage();

      // 2. Save reflection / journal
      if (goodText || wrongText || improveText || dayRating) {
        await saveReflection({
          date: targetDateId,
          good: goodText,
          wrong: wrongText,
          improve: improveText,
          rating: dayRating,
          createdAt: existingReflection?.createdAt || new Date().toISOString(),
        });
      }

      // 3. Snapshot summary with safe null fallbacks
      const snapshot: DaySummarySnapshot = {
        totalFocusSeconds,
        sessionsCount: daySessions.length,
        longestSessionSeconds,
        bestFocusHour: bestFocusHour ?? null,
        focusTimePerCategory,
        tasksPlanned,
        tasksCompleted,
        habitsCompleted,
        habitsTotal,
        topPrioritiesCompleted,
        topPrioritiesTotal,
        rating: dayRating,
      };

      // 4. Close day
      await endDay({
        dateId: targetDateId,
        intentionsForTomorrow: improveText,
        snapshot,
      });

      toast.success("Day ended successfully. Rest well and recharge for tomorrow!");
      onClose();
    } catch (e: any) {
      console.error("[EndDayModal] Failed to end day:", e);
      toast.error(e?.message || "Failed to end day");
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeRating = hoverRating !== null ? hoverRating : dayRating;

  let formattedDate = targetDateId;
  try {
    formattedDate = format(parseISO(targetDateId), "EEEE, MMMM d, yyyy");
  } catch {}

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-background/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-3xl max-h-[92vh] flex flex-col rounded-3xl border border-border/80 bg-card shadow-2xl overflow-hidden select-none">
        
        {/* ── Sticky Header ── */}
        <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-border/50 bg-card/95 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-indigo-500/15 text-indigo-400 shadow-xs">
              <MoonStar className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-foreground tracking-tight">
                Evening Review & Day Closure
              </h2>
              <p className="text-xs text-muted-foreground">
                {formattedDate} • Reflect, triage, and wrap up your day
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ── Scrollable Single Ultimate Column Body ── */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-7">
          
          {/* Section 1: Focus & Productivity Metrics */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Today's Focus & Productivity
              </h3>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {/* Focus Time */}
              <div className="p-3.5 rounded-2xl bg-card border border-border/60 shadow-xs">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Focus Time
                </span>
                <span className="font-mono text-lg sm:text-xl font-bold text-foreground block mt-0.5">
                  {formatDurationSeconds(totalFocusSeconds)}
                </span>
                <span className="text-[10px] text-muted-foreground mt-0.5 block">
                  {daySessions.length} {daySessions.length === 1 ? "session" : "sessions"}
                </span>
              </div>

              {/* Tasks */}
              <div className="p-3.5 rounded-2xl bg-card border border-border/60 shadow-xs">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Tasks Finished
                </span>
                <span className="font-mono text-lg sm:text-xl font-bold text-emerald-500 block mt-0.5">
                  {tasksCompleted} / {tasksPlanned}
                </span>
                <span className="text-[10px] text-muted-foreground mt-0.5 block">
                  {tasksPlanned > 0
                    ? `${Math.round((tasksCompleted / tasksPlanned) * 100)}% completion`
                    : "0 tasks"}
                </span>
              </div>

              {/* Habits */}
              <div className="p-3.5 rounded-2xl bg-card border border-border/60 shadow-xs">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Habits Done
                </span>
                <span className="font-mono text-lg sm:text-xl font-bold text-indigo-400 block mt-0.5">
                  {habitsCompleted} / {habitsTotal}
                </span>
                <span className="text-[10px] text-muted-foreground mt-0.5 block">
                  {habitsTotal > 0
                    ? `${Math.round((habitsCompleted / habitsTotal) * 100)}% habits`
                    : "No habits"}
                </span>
              </div>

              {/* Longest Sprint */}
              <div className="p-3.5 rounded-2xl bg-card border border-border/60 shadow-xs">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Peak Sprint
                </span>
                <span className="font-mono text-lg sm:text-xl font-bold text-amber-500 block mt-0.5">
                  {longestSessionSeconds > 0
                    ? formatDurationSeconds(longestSessionSeconds)
                    : "0m"}
                </span>
                <span className="text-[10px] text-muted-foreground mt-0.5 block">
                  {bestFocusHour !== null ? `Best: ${bestFocusHour}:00` : "Single run"}
                </span>
              </div>
            </div>

            {/* Category Focus Distribution Chips */}
            {Object.keys(focusTimePerCategory).length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Subject breakdown:
                </span>
                {Object.entries(focusTimePerCategory).map(([catId, secs]) => {
                  const cat = categories.find((c) => c.id === catId);
                  return (
                    <span
                      key={catId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border border-border/60 bg-muted/30"
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: cat?.color || "#818cf8" }}
                      />
                      <span>{cat?.name || "General"}:</span>
                      <strong className="font-mono font-bold text-foreground">
                        {Math.round(secs / 60)}m
                      </strong>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 2: Unfinished Tasks Triage */}
          <div className="space-y-3 pt-3 border-t border-border/50">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-amber-500" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Unfinished Tasks Triage ({pendingTasks.length})
                </h3>
              </div>
              {pendingTasks.length > 0 && (
                <button
                  type="button"
                  onClick={handleCarryAll}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold transition-all"
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Carry All to Tomorrow</span>
                </button>
              )}
            </div>

            {pendingTasks.length === 0 ? (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-3">
                <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-500 shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-foreground">
                    All planned tasks conquered today! 🎉
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Your desk is clean. No open tasks require triaging tonight.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {pendingTasks.map((task) => {
                  const currentAction = triageActions[task.id] || "carry";
                  const category = categories.find((c) => c.id === task.categoryId);

                  return (
                    <div
                      key={task.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-2xl border border-border/60 bg-muted/20 hover:bg-muted/30 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {category && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: category.color || "#6366f1" }}
                          />
                        )}
                        <span className="text-xs font-semibold text-foreground truncate">
                          {task.title}
                        </span>
                        {task.estimatedMinutes && (
                          <span className="text-[10px] text-muted-foreground font-mono">
                            ~{task.estimatedMinutes}m
                          </span>
                        )}
                      </div>

                      {/* Triage 3-Way Choice */}
                      <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setTriageActions((prev) => ({
                              ...prev,
                              [task.id]: "carry",
                            }))
                          }
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all border ${
                            currentAction === "carry"
                              ? "bg-amber-500/20 text-amber-500 border-amber-500/40 shadow-xs"
                              : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <Sun className="w-3 h-3" />
                          <span>Tomorrow</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setTriageActions((prev) => ({
                              ...prev,
                              [task.id]: "inbox",
                            }))
                          }
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all border ${
                            currentAction === "inbox"
                              ? "bg-primary/20 text-primary border-primary/40 shadow-xs"
                              : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <Inbox className="w-3 h-3" />
                          <span>Inbox</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setTriageActions((prev) => ({
                              ...prev,
                              [task.id]: "drop",
                            }))
                          }
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all border ${
                            currentAction === "drop"
                              ? "bg-rose-500/20 text-rose-500 border-rose-500/40 shadow-xs"
                              : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <XCircle className="w-3 h-3" />
                          <span>Drop</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 3: Rate Today */}
          <div className="space-y-3 pt-3 border-t border-border/50 text-center sm:text-left">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Rate Your Day
                </h3>
              </div>
              <span className="text-xs font-semibold text-amber-500">
                {RATING_DESCRIPTIONS[activeRating] || ""}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-card border border-border/60 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setDayRating(star)}
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(null)}
                    className="p-1 rounded-xl hover:scale-110 active:scale-95 transition-transform"
                  >
                    <Star
                      className={`w-8 h-8 transition-colors ${
                        star <= activeRating
                          ? "fill-amber-400 text-amber-400 drop-shadow-sm"
                          : "text-muted-foreground/30 hover:text-amber-300"
                      }`}
                    />
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground max-w-xs text-center sm:text-right">
                Honest ratings build self-awareness and power your long-term focus analytics.
              </p>
            </div>
          </div>

          {/* Section 4: Deep Evening Journaling */}
          <div className="space-y-4 pt-3 border-t border-border/50">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-primary" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Daily Reflection & Commitments
              </h3>
            </div>

            <div className="space-y-4">
              {/* Card 1: Where I fell short */}
              <div className="p-4 rounded-2xl border border-rose-500/25 bg-rose-500/5 space-y-2">
                <div className="flex items-center gap-2 text-rose-500 dark:text-rose-400">
                  <span className="text-sm">💭</span>
                  <label className="text-xs font-bold uppercase tracking-wider">
                    Where I Fell Short / What Went Wrong
                  </label>
                </div>
                <AutoResizeTextarea
                  value={wrongText}
                  onChange={(e) => setWrongText(e.target.value)}
                  placeholder="What distracted you today? Did you procrastinate on certain topics? Any lessons learned?"
                  minHeight={76}
                  className="w-full bg-background/60 border border-rose-500/20 rounded-xl p-3 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-rose-500/60 focus:ring-1 focus:ring-rose-500/20 transition leading-relaxed"
                />
              </div>

              {/* Card 2: What I'm proud of */}
              <div className="p-4 rounded-2xl border border-amber-500/25 bg-amber-500/5 space-y-2">
                <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                  <span className="text-sm">⭐</span>
                  <label className="text-xs font-bold uppercase tracking-wider">
                    What I'm Proud Of / Wins
                  </label>
                </div>
                <AutoResizeTextarea
                  value={goodText}
                  onChange={(e) => setGoodText(e.target.value)}
                  placeholder="What did you execute well? Concepts grasped, deep focus moments, or consistency wins?"
                  minHeight={76}
                  className="w-full bg-background/60 border border-amber-500/20 rounded-xl p-3 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/20 transition leading-relaxed"
                />
              </div>

              {/* Card 3: Tomorrow's intentions */}
              <div className="p-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/5 space-y-2">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <span className="text-sm">🌱</span>
                  <label className="text-xs font-bold uppercase tracking-wider">
                    Tomorrow's Intentions & Commitments
                  </label>
                </div>
                <AutoResizeTextarea
                  value={improveText}
                  onChange={(e) => setImproveText(e.target.value)}
                  placeholder="What is your #1 non-negotiable target tomorrow? At what time will you begin your first sprint?"
                  minHeight={76}
                  className="w-full bg-background/60 border border-emerald-500/20 rounded-xl p-3 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/20 transition leading-relaxed"
                />
              </div>
            </div>
          </div>
        </div>

        {/* ── Sticky Footer ── */}
        <div className="shrink-0 flex items-center justify-between px-6 py-4 border-t border-border/50 bg-card/95 backdrop-blur-md">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleFinishEndDay}
            disabled={isSubmitting}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold shadow-lg shadow-primary/25 hover:shadow-xl hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-50"
          >
            <MoonStar className="w-4 h-4" />
            <span>{isSubmitting ? "Saving & Closing..." : "🌙 Complete Day & Rest"}</span>
          </button>
        </div>

      </div>
    </div>
  );
}
