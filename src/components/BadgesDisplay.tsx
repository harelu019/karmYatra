// ─── BadgesDisplay ───────────────────────────────────────────────────
// Feature 5: Renders the stats summary + badge grid.
// Pure presentation — all data comes from useBadges().

import type { ComponentType } from "react";
import { motion } from "framer-motion";
import { format, parseISO } from "date-fns";
import {
  Sprout,
  Flame,
  Dumbbell,
  Trophy,
  Star,
  TrendingUp,
  Moon,
  Target,
  Loader2,
} from "lucide-react";
import { useBadges } from "@/hooks/useBadges";
import type { BadgeId, BadgeState } from "@/types/badges";

const BADGE_ICONS: Record<BadgeId, ComponentType<{ className?: string }>> = {
  firstReflection: Sprout,
  sevenDayStreak: Flame,
  thirtyDayMaster: Dumbbell,
  centuryClub: Trophy,
  perfectWeek: Star,
  comebackKing: TrendingUp,
  nightOwl: Moon,
  goalCrusher: Target,
};

const RARITY_STYLES: Record<string, string> = {
  Common: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10",
  Uncommon: "text-orange-600 dark:text-orange-400 bg-orange-500/10",
  Rare: "text-sky-600 dark:text-sky-400 bg-sky-500/10",
  Epic: "text-violet-600 dark:text-violet-400 bg-violet-500/10",
  Special: "text-amber-600 dark:text-amber-400 bg-amber-500/10",
  Unique: "text-indigo-600 dark:text-indigo-400 bg-indigo-500/10",
  Varies: "text-rose-600 dark:text-rose-400 bg-rose-500/10",
};

function StatPill({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex-1 min-w-[100px] rounded-2xl border border-border/60 bg-card px-4 py-3.5 flex flex-col gap-0.5">
      <span className="text-2xl font-bold text-foreground tabular-nums tracking-tight">{value}</span>
      <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-[0.08em]">{label}</span>
    </div>
  );
}

function BadgeCard({ badge, index }: { badge: BadgeState; index: number }) {
  const Icon = BADGE_ICONS[badge.id];
  const rarityClass = RARITY_STYLES[badge.rarity] ?? RARITY_STYLES.Common;

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.06, 0.3) }}
      className={`rounded-2xl border p-4 flex flex-col gap-3 transition-all duration-200 ${
        badge.earned
          ? "border-primary/35 bg-card shadow-sm"
          : "border-border/50 bg-muted/25"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div
          className={`w-11 h-11 rounded-xl flex items-center justify-center text-xl shrink-0 ${
            badge.earned ? rarityClass : "bg-muted text-muted-foreground/40"
          }`}
        >
          <span className={badge.earned ? "" : "opacity-40"}>{badge.emoji}</span>
        </div>
        <span
          className={`text-[10px] font-bold uppercase tracking-[0.08em] px-2 py-1 rounded-full shrink-0 ${
            badge.earned ? rarityClass : "bg-muted text-muted-foreground/50"
          }`}
        >
          {badge.rarity}
        </span>
      </div>

      <div className="min-w-0">
        <p className={`text-sm font-bold leading-tight ${badge.earned ? "text-foreground" : "text-muted-foreground"}`}>
          {badge.name}
        </p>
        <p className="text-xs text-muted-foreground/80 mt-1 leading-snug">{badge.description}</p>
      </div>

      {badge.earned ? (
        <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Icon className="w-3.5 h-3.5" />
          <span>
            Earned{badge.earnedAt ? ` · ${format(parseISO(badge.earnedAt.slice(0, 10)), "MMM d, yyyy")}` : ""}
            {badge.count && badge.count > 1 ? ` · x${badge.count}` : ""}
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
            <div
              className="h-full bg-primary/60 rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, (badge.progress / badge.target) * 100)}%` }}
            />
          </div>
          <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
            {badge.progress}/{badge.target}
          </span>
        </div>
      )}
    </motion.div>
  );
}

export function BadgesDisplay() {
  const { badges, stats, loading } = useBadges();

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span className="text-sm">Crunching your streaks…</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ── Stats summary ── */}
      <div className="flex flex-wrap gap-3">
        <StatPill label="Total Entries" value={stats.totalEntries} />
        <StatPill label="Current Streak" value={`${stats.currentStreak}d`} />
        <StatPill label="Longest Streak" value={`${stats.longestStreak}d`} />
        <StatPill label="Badges Earned" value={`${stats.totalBadgesEarned}/${badges.length}`} />
      </div>

      {/* ── Badge grid ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {badges.map((badge, i) => (
          <BadgeCard key={badge.id} badge={badge} index={i} />
        ))}
      </div>
    </div>
  );
}
