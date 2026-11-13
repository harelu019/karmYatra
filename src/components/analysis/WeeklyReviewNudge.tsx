import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { Link } from 'wouter';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useAnalysisReports } from '@/hooks/useAnalysisReports';
import { useWeeklyReview } from '@/hooks/useWeeklyReview';
import { surfaceMotion } from '@/lib/uiMotion';
import { shouldShowWeeklyReviewNudge } from '@/utils/coachingFollowUp';

const DISMISS_STORAGE_PREFIX = 'karmyatra:weekly-nudge-dismissed:v1:';

function readDismissedWeek(uid: string): string | null {
  try {
    return localStorage.getItem(`${DISMISS_STORAGE_PREFIX}${uid || 'device'}`);
  } catch {
    return null;
  }
}

export function WeeklyReviewNudge() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { todayId } = useActivityDay();
  const { settings } = useSettings();
  const { reports, aiResponses } = useAnalysisReports();
  const { allReviews } = useWeeklyReview();

  const [dismissedWeekId, setDismissedWeekId] = useState<string | null>(() => readDismissedWeek(uid));

  useEffect(() => {
    setDismissedWeekId(readDismissedWeek(uid));
  }, [uid]);

  const nudge = useMemo(
    () =>
      shouldShowWeeklyReviewNudge({
        todayId,
        weekStartsOn: settings.weekStartsOn,
        reports,
        aiResponses,
        weeklyReviews: allReviews,
        dismissedWeekStartId: dismissedWeekId,
      }),
    [todayId, settings.weekStartsOn, reports, aiResponses, allReviews, dismissedWeekId],
  );

  function handleDismiss() {
    setDismissedWeekId(nudge.weekStartId);
    try {
      localStorage.setItem(`${DISMISS_STORAGE_PREFIX}${uid || 'device'}`, nudge.weekStartId);
    } catch {
      // Ignore storage failures
    }
  }

  return (
    <AnimatePresence initial={false}>
      {nudge.show && (
        <motion.aside
          key={`weekly-nudge-${nudge.weekStartId}`}
          aria-label="End-of-week reflection and coaching prompt"
          {...surfaceMotion()}
          className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/[.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary sm:mt-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground">
                End-of-week check-in ready ({nudge.weekLabel})
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Save a 5-pillar digest or copy your weekly coaching prompt while this week is still fresh.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
            <Link
              href="/analysis?tab=reports"
              className="ui-control inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <span>Open Analysis → Reports</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss weekly review reminder for this week"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
