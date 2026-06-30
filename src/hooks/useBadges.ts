// ─── useBadges Hook ──────────────────────────────────────────────────
// Wraps refs + goals + promises + activityLogs + reports and derives 
// all 137 badges + stats in real-time.

import { useMemo } from "react";
import { useReflections } from "@/hooks/useReflections";
import { useGoals } from "@/hooks/useGoals";
import { usePromises } from "@/hooks/usePromises";
import { useActivityLogs } from "@/hooks/useActivityLogs";
import { useAnalysisReports } from "@/hooks/useAnalysisReports";
import { computeBadgeState } from "@/utils/badgeEngine";
import type { BadgeState, UserStats } from "@/types/badges";

interface UseBadgesReturn {
  badges: BadgeState[];
  stats: UserStats;
  loading: boolean;
}

export function useBadges(): UseBadgesReturn {
  const { reflections, isLoaded } = useReflections();
  const { goals, loading: goalsLoading } = useGoals();
  const { promises, loading: promisesLoading } = usePromises();
  const { activityLogs, loading: logsLoading } = useActivityLogs();
  const { reports, loading: reportsLoading } = useAnalysisReports();

  const { badges, stats } = useMemo(
    () => {
      return computeBadgeState(reflections, goals, promises, activityLogs, reports);
    },
    [reflections, goals, promises, activityLogs, reports]
  );

  return {
    badges,
    stats,
    loading: !isLoaded || goalsLoading || promisesLoading || logsLoading || reportsLoading,
  };
}
