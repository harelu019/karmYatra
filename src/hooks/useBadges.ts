// ─── useBadges Hook ──────────────────────────────────────────────────
// Wraps refs + goals + promises + activityLogs + reports and derives 
// all 137 badges + stats in real-time.

import { useMemo } from "react";
import { useReflections } from "@/hooks/useReflections";
import { useGoals } from "@/hooks/useGoals";
import { usePromises } from "@/hooks/usePromises";
import { useAnalysisReports } from "@/hooks/useAnalysisReports";
import { useFocusSessions } from "@/hooks/useFocusSessions";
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
  const { reports, loading: reportsLoading } = useAnalysisReports();
  const { sessions, loading: sessionsLoading } = useFocusSessions();

  const { badges, stats } = useMemo(
    () => {
      return computeBadgeState(reflections, goals, promises, reports, sessions);
    },
    [reflections, goals, promises, reports, sessions]
  );

  return {
    badges,
    stats,
    loading: !isLoaded || goalsLoading || promisesLoading || reportsLoading || sessionsLoading,
  };
}
