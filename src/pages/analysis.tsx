import { useChillSessions } from '@/hooks/useChillSessions';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useActivityDay } from '@/hooks/useActivityDay';
import { focusSecondsWithin, getReviewDayBounds } from '@/utils/dayReviewSummary';
import { totalChillSeconds } from '@/utils/chillTime';
import { formatDurationSeconds } from '@/utils/focusTime';
import { surfaceMotion } from '@/lib/uiMotion';
import { useMemo, useState } from "react";
import { differenceInCalendarDays, format, subDays } from "date-fns";
import { WeeklyAnalysisButton } from "@/components/WeeklyAnalysisButton";
import { useAnalysisReports } from "@/hooks/useAnalysisReports";
import { AnalysisReports } from "@/components/AnalysisReports";
import { motion } from "framer-motion";
import { Sparkles, RefreshCw, FileText, ChevronRight } from "lucide-react";
import { toast } from "@/lib/toast";
import { useReflections } from "@/hooks/useReflections";
import { getLocalTodayId, parseLocalDateId } from "@/utils/localDate";

export default function Analysis() {
  const { reports, loading, deleteReport, generateAndSave } = useAnalysisReports();
  const { reflections, isLoaded: reflectionsLoaded, error: reflectionsError } = useReflections();
  const [generating, setGenerating] = useState<'weekly' | 'monthly' | null>(null);
  const [period, setPeriod] = useState<'weekly' | 'monthly'>('weekly');
  const { todayId, boundaryHour } = useActivityDay();
  const { sessions: focusSessions } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const reportStartDay = format(subDays(new Date(`${todayId}T12:00:00`), period === 'weekly' ? 6 : 29), 'yyyy-MM-dd');
  const [periodStart] = getReviewDayBounds(reportStartDay, boundaryHour);
  const [, periodEnd] = getReviewDayBounds(todayId, boundaryHour);
  const focusTotal = focusSessions.reduce((sum, session) => sum + focusSecondsWithin(session, periodStart, periodEnd), 0);
  const chillTotal = totalChillSeconds(chillSessions, periodStart, periodEnd);
  const periodEntries = useMemo(() => {
    const today = parseLocalDateId(getLocalTodayId()) ?? new Date();
    const days = period === 'weekly' ? 7 : 30;
    return reflections.filter((entry) => {
      const date = parseLocalDateId(entry.date);
      if (!date) return false;
      const age = differenceInCalendarDays(today, date);
      return age >= 0 && age < days;
    });
  }, [period, reflections]);
  const periodWordCount = periodEntries.reduce((count, entry) => {
    const words = `${entry.good} ${entry.wrong} ${entry.improve}`.trim().split(/\s+/).filter(Boolean);
    return count + words.length;
  }, 0);
  const periodRatings = periodEntries.map((entry) => entry.rating).filter((rating): rating is number => typeof rating === 'number' && rating > 0);
  const periodAverageRating = periodRatings.length ? (periodRatings.reduce((sum, rating) => sum + rating, 0) / periodRatings.length).toFixed(1) : '—';

  const handleGenerate = async (type: 'weekly' | 'monthly') => {
    setGenerating(type);
    try {
      await generateAndSave(type, reflections);
      toast.success(`${type === 'weekly' ? 'Weekly' : 'Monthly'} reflection summary generated & saved!`, {
        icon: "📊"
      });
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate report.");
    } finally {
      setGenerating(null);
    }
  };

  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full flex flex-col gap-6 sm:gap-7">

          {/* Subtitle description */}
          <div className="pt-1">
            <p className="text-xs text-muted-foreground leading-relaxed">
              Review patterns from your journal, create a prompt to use with an AI service, or save a factual summary of your reflections.
            </p>
          </div>

          <section className="rounded-2xl border border-border/60 app-panel-fill p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Reflection snapshot</p>
                <p className="mt-0.5 text-xs text-muted-foreground">A count-based view of what you logged. No inferred scores.</p>
              </div>
              <div role="group" aria-label="Snapshot period" className="app-glass-surface flex rounded-xl border border-border/60 bg-muted/35 p-1">
                {(['weekly', 'monthly'] as const).map((value) => <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)} className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${period === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{value === 'weekly' ? 'This week' : 'This month'}</button>)}
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="app-glass-surface rounded-xl border border-border/50 bg-background/35 px-3 py-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Journal days</p><p className="mt-1 font-mono text-xl font-semibold text-foreground">{reflectionsLoaded ? periodEntries.length : '—'}</p></div>
              <div className="app-glass-surface rounded-xl border border-border/50 bg-background/35 px-3 py-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Words captured</p><p className="mt-1 font-mono text-xl font-semibold text-foreground">{reflectionsLoaded ? periodWordCount : '—'}</p></div>
              <div className="app-glass-surface rounded-xl border border-border/50 bg-background/35 px-3 py-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Average rating</p><p className="mt-1 font-mono text-xl font-semibold text-foreground">{reflectionsLoaded ? periodAverageRating : '—'}<span className="ml-1 text-xs text-muted-foreground">/ 5</span></p></div>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
              <span>Focus Time <strong className="ml-1 tabular-nums text-foreground">{formatDurationSeconds(focusTotal)}</strong></span>
              <span>Chill Time <strong className="ml-1 tabular-nums text-teal-700 dark:text-teal-300">{chillTotal > 0 && chillTotal < 60 ? `${chillTotal}s` : formatDurationSeconds(chillTotal)}</strong></span>
            </div>
            {reflectionsError && <p role="status" className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-200">{reflectionsError}</p>}
          </section>

          {/* AI Prompt Generator */}
          <motion.div
            {...surfaceMotion()}
            className="app-glass-surface rounded-2xl border border-border/60 bg-card p-6 flex flex-col gap-4 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-violet-500/10 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-violet-400" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">AI Prompt Generator</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Works with Claude, ChatGPT, Gemini, or Perplexity
                </p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Once you have at least 2 reflections logged this week, generate a structured analysis
              prompt. Copy it and paste into any AI to get personalised insights on your patterns,
              wins, and areas to improve.
            </p>

            <div className="flex justify-start">
              <WeeklyAnalysisButton />
            </div>
          </motion.div>

          {/* Generate reports in-app */}
          <motion.div
            {...surfaceMotion()}
            className="app-glass-surface rounded-2xl border border-border/60 bg-card p-6 flex flex-col gap-4 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-violet-500/10 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4 text-violet-400" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Compile a Reflection Summary</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Uses your saved journal entries; no AI service is called
                </p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Create a saved digest of wins, difficulties, intentions, and ratings from the past week or month. It keeps your notes factual and includes review questions instead of inferring advice.
            </p>

            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">Compile the current {period === 'weekly' ? '7-day' : '30-day'} view.</p>
              <button
                onClick={() => handleGenerate(period)}
                disabled={generating !== null || !reflectionsLoaded}
                className="h-10 px-4 rounded-xl border border-primary/20 hover:border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary font-bold text-xs transition-all flex items-center justify-center gap-1.5"
              >
                {generating === period && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                Save {period === 'weekly' ? 'Weekly' : 'Monthly'} Summary
              </button>
            </div>
          </motion.div>

          {/* Saved Reports History List */}
          <motion.div
            {...surfaceMotion()}
            className="flex flex-col gap-4 pb-8"
          >
            <div className="flex items-center gap-2.5 pt-3 border-t border-border/50">
              <FileText className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-sm font-bold text-foreground tracking-tight">
                Saved Reports History
              </h2>
              <span className="ml-auto text-xs font-semibold text-muted-foreground bg-muted px-2.5 py-1 rounded-full">
                {reports.length}
              </span>
            </div>

            <AnalysisReports
              reports={reports}
              loading={loading}
              onDelete={deleteReport}
            />
          </motion.div>

        </div>
      </main>
    </div>
  );
}
