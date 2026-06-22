// ─── useBadges Hook ──────────────────────────────────────────────────
// Wraps the existing useReflections + useGoals hooks (both already
// real-time/Firestore-backed) and derives badges + stats with the
// pure badgeEngine. No new Firestore collections, no new writes —
// open this on a new device and the exact same badges appear, because
// they're computed from data that's already synced.

import { useMemo } from "react";
import { useReflections } from "@/hooks/useReflections";
import { useGoals } from "@/hooks/useGoals";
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

  const { badges, stats } = useMemo(
    () => computeBadgeState(reflections, goals),
    [reflections, goals]
  );

  return {
    badges,
    stats,
    loading: !isLoaded || goalsLoading,
  };
}
