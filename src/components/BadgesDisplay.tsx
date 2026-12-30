import { useState, useMemo, useEffect } from "react";
import { ResponsivePopup } from "@/components/ui/ResponsivePopup";
import { useExitRetainedValue } from "@/components/ui/use-exit-retained-value";
import { format, parseISO } from "date-fns";
import {
  Trophy,
  Star,
  Search,
  Award,
  Sparkles,
  CheckCircle2,
  Lock,
  ArrowRight,
  TrendingUp,
  Flame,
  Calendar,
  BookOpen,
  Target,
  FileText,
  Loader2,
  X,
  Timer
} from "lucide-react";
import { useBadges } from "@/hooks/useBadges";
import type { BadgeState, BadgeCategory, BadgeTier } from "@/types/badges";

const CATEGORY_LABELS: Record<BadgeCategory, string> = {
  consistency: "Consistency 🔥",
  goals_promises: "Goals & Promises 🎯",
  reflection_growth: "Reflection & Growth 🧠",
  focus: "Focus ⏱️",
  special: "Special Trophies 🌟",
};

const TIER_COLORS: Record<BadgeTier, { bg: string; text: string; border: string; glow: string }> = {
  bronze: {
    bg: "bg-amber-600/10 dark:bg-amber-500/5",
    text: "text-amber-700 dark:text-amber-400",
    border: "border-amber-500/20 dark:border-amber-500/15",
    glow: "shadow-amber-500/5",
  },
  silver: {
    bg: "bg-slate-400/10 dark:bg-slate-400/5",
    text: "text-slate-700 dark:text-slate-300",
    border: "border-slate-400/20 dark:border-slate-400/15",
    glow: "shadow-slate-400/5",
  },
  gold: {
    bg: "bg-yellow-500/10 dark:bg-yellow-500/5",
    text: "text-yellow-700 dark:text-yellow-400",
    border: "border-yellow-500/25 dark:border-yellow-500/15",
    glow: "shadow-yellow-500/10",
  },
  platinum: {
    bg: "bg-cyan-500/10 dark:bg-cyan-500/5",
    text: "text-cyan-700 dark:text-cyan-400",
    border: "border-cyan-500/25 dark:border-cyan-500/15",
    glow: "shadow-cyan-500/15",
  },
  special: {
    bg: "bg-violet-500/10 dark:bg-violet-500/5",
    text: "text-violet-700 dark:text-violet-400",
    border: "border-violet-500/25 dark:border-violet-500/15",
    glow: "shadow-violet-500/15",
  },
};

const CATEGORY_ICONS: Record<BadgeCategory, any> = {
  consistency: Flame,
  goals_promises: Target,
  reflection_growth: FileText,
  focus: Timer,
  special: Star,
};

function StatPill({ label, value, icon: Icon }: { label: string; value: string | number; icon?: any }) {
  return (
    <div className="app-glass-surface flex-1 min-w-[140px] rounded-2xl border border-border/60 bg-card px-4 py-4 flex items-center gap-3.5 shadow-sm">
      {Icon && (
        <div className="w-9 h-9 rounded-xl bg-primary/5 flex items-center justify-center text-primary shrink-0">
          <Icon className="w-4.5 h-4.5" />
        </div>
      )}
      <div className="flex flex-col gap-0.5 min-w-0">
        <span className="text-xl font-bold text-foreground tabular-nums tracking-tight leading-none">{value}</span>
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-[0.08em] mt-1 truncate">{label}</span>
      </div>
    </div>
  );
}

function TrophyCard({ badge, onClick }: { badge: BadgeState; onClick: () => void }) {
  const tierStyle = TIER_COLORS[badge.tier];

  return (
    <button
      onClick={onClick}
      className={`ui-enter-surface text-left rounded-2xl border p-4 flex flex-col justify-between gap-3.5 [content-visibility:auto] [contain-intrinsic-size:auto_156px] transition-[transform,border-color,opacity,background-color] duration-300 hover:scale-[1.015] ${
        badge.earned
          ? `${tierStyle.border} bg-card ${tierStyle.glow} hover:border-primary/45`
          : "border-border/40 bg-muted/15 opacity-75 hover:opacity-100 hover:border-border/80"
      }`}
    >
      {/* Icon + Rarity Tag */}
      <div className="flex items-start justify-between w-full gap-2">
        <div
          className={`w-11 h-11 rounded-xl flex items-center justify-center text-2xl shrink-0 ${
            badge.earned ? tierStyle.bg : "bg-muted text-muted-foreground/30"
          }`}
        >
          <span className={badge.earned ? "" : "grayscale opacity-40"}>{badge.emoji}</span>
        </div>
        <span
          className={`text-[9px] font-bold uppercase tracking-[0.1em] px-2 py-0.5 rounded-full shrink-0 ${
            badge.earned ? `${tierStyle.bg} ${tierStyle.text}` : "bg-muted text-muted-foreground/50 border border-border/30"
          }`}
        >
          {badge.tier}
        </span>
      </div>

      {/* Name + Description */}
      <div className="min-w-0 flex-1 flex flex-col justify-center">
        <p className={`text-xs sm:text-sm font-bold leading-tight truncate ${badge.earned ? "text-foreground" : "text-muted-foreground"}`}>
          {badge.name}
        </p>
        <p className="text-[11px] text-muted-foreground/80 mt-1 leading-snug line-clamp-2 min-h-[32px]">
          {badge.description}
        </p>
      </div>

      {/* Progress / Earned Date */}
      <div className="w-full shrink-0 pt-1">
        {badge.earned ? (
          <div className="flex items-center gap-1.5 text-[10px] font-bold text-primary">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Unlocked</span>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 w-full">
            <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
              <div
                className="h-full bg-primary/50 rounded-full transition-[width] duration-300"
                style={{ width: `${Math.min(100, (badge.progress / badge.target) * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[9px] font-semibold text-muted-foreground tabular-nums">
              <span>{Math.round((badge.progress / badge.target) * 100)}%</span>
              <span>
                {badge.progress}/{badge.target}
              </span>
            </div>
          </div>
        )}
      </div>
    </button>
  );
}

// Next trophy helper chain
const TROPHY_CHAINS: string[][] = [
  ["weekWarrior", "thirtyDayGrind", "unstoppableForce"],
  ["earlyBirdJournal", "consistentWriter", "centuryClub"],
  ["deepThinker", "reflectionMaster"],
  ["firstVictory", "goalMaster", "goalCrusher"],
  ["promiseMaker", "promiseKeeper", "promiseLegend"],
  ["selfAware", "introspective", "thePhilosopher"],
  ["honestReflection", "resilient"],
  ["first100Days", "halfYearClub", "yearOne"],
  ["focusNovice", "deepWorkSprint"],
  ["focusStreak3", "focusStreak7"],
  ["focusHour10", "focusHour50", "focusHour100"],
];

export function BadgesDisplay() {
  const { badges, stats, loading } = useBadges();
  
  // Filters state
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [activeTier, setActiveTier] = useState<string>("all");
  const [activeStatus, setActiveStatus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  
  // Details modal state
  const [selectedTrophy, setSelectedTrophy] = useState<BadgeState | null>(null);
  const renderedTrophy = useExitRetainedValue(selectedTrophy);

  // Pagination state — start with 10, each load-more adds 20
  const [visibleCount, setVisibleCount] = useState(10);

  // Reset to 10 whenever the filtered list changes (filter/search tweak)
  useEffect(() => {
    setVisibleCount(10);
  }, [activeCategory, activeTier, activeStatus, searchQuery]);

  const filteredBadges = useMemo(() => {
    return badges.filter((b) => {
      const matchesCategory = activeCategory === "all" || b.category === activeCategory;
      const matchesTier = activeTier === "all" || b.tier === activeTier;
      const matchesStatus =
        activeStatus === "all" ||
        (activeStatus === "unlocked" && b.earned) ||
        (activeStatus === "locked" && !b.earned);
      const matchesQuery =
        b.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        b.description.toLowerCase().includes(searchQuery.toLowerCase());
      
      return matchesCategory && matchesTier && matchesStatus && matchesQuery;
    });
  }, [badges, activeCategory, activeTier, activeStatus, searchQuery]);

  // Find next related trophy
  const nextTrophyInChain = useMemo(() => {
    if (!selectedTrophy) return null;
    for (const chain of TROPHY_CHAINS) {
      const idx = chain.indexOf(selectedTrophy.id);
      if (idx !== -1 && idx < chain.length - 1) {
        const nextId = chain[idx + 1];
        return badges.find((b) => b.id === nextId) || null;
      }
    }
    return null;
  }, [selectedTrophy, badges]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2.5 py-24 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="text-sm font-medium">Syncing accomplishments & calculating streaks…</span>
      </div>
    );
  }

  const focusHours = stats.totalFocusSeconds ? (stats.totalFocusSeconds / 3600).toFixed(1) : "0";

  return (
    <div className="flex flex-col gap-6">
      
      {/* ── Stats Summary Panel ── */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatPill label="Trophy Score" value={`${stats.totalPoints} pts`} icon={Trophy} />
        <StatPill label="Unlocked Trophies" value={`${stats.totalBadgesEarned}/${badges.length}`} icon={Award} />
        <StatPill label="Journal Streak" value={`${stats.currentStreak} days`} icon={Flame} />
        <StatPill label="Focus Streak" value={`${stats.focusStreak ?? 0} days`} icon={Timer} />
        <StatPill label="Focus" value={`${focusHours} hrs`} icon={Sparkles} />
      </div>

      {/* ── Filters & Search Control ── */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border/50 app-panel-fill p-4">
        {/* Search Bar */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search trophies by name or criteria..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 h-10 rounded-xl border border-border bg-background/50 text-sm focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary placeholder:text-muted-foreground/60 transition-colors"
          />
        </div>

        {/* Filter categories scrollable bar */}
        <div className="flex flex-col gap-2">
          <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Category</label>
          <div className="flex gap-1.5 overflow-x-auto pb-1 shrink-0 scrollbar-none">
            <button
              onClick={() => setActiveCategory("all")}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                activeCategory === "all" ? "bg-primary text-white" : "bg-muted/65 hover:bg-muted text-muted-foreground"
              }`}
            >
              All Categories
            </button>
            {Object.entries(CATEGORY_LABELS).map(([key, val]) => (
              <button
                key={key}
                onClick={() => setActiveCategory(key)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                  activeCategory === key ? "bg-primary text-white" : "bg-muted/65 hover:bg-muted text-muted-foreground"
                }`}
              >
                {val}
              </button>
            ))}
          </div>
        </div>

        {/* Tier and Status Selectors */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Tier</label>
            <select
              value={activeTier}
              onChange={(e) => setActiveTier(e.target.value)}
              className="h-9.5 rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="all">All Tiers (Bronze, Silver, Gold, Platinum, Special)</option>
              <option value="bronze">Bronze (Bronze Tier - Easy)</option>
              <option value="silver">Silver (Silver Tier - Medium)</option>
              <option value="gold">Gold (Gold Tier - Hard)</option>
              <option value="platinum">Platinum (Platinum Tier - Legend)</option>
              <option value="special">Special (Special Celebrations / Rare)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Status</label>
            <select
              value={activeStatus}
              onChange={(e) => setActiveStatus(e.target.value)}
              className="h-9.5 rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="all">All Statuses (Unlocked + Locked)</option>
              <option value="unlocked">Unlocked Only</option>
              <option value="locked">Locked / In Progress</option>
            </select>
          </div>
        </div>
      </div>

      {/* ── Trophy Grid Display ── */}
      {filteredBadges.length === 0 ? (
        <div className="app-glass-surface text-center py-16 rounded-2xl border border-dashed border-border/60 bg-muted/5 flex flex-col items-center gap-2">
          <Trophy className="w-10 h-10 text-muted-foreground/30 stroke-1" />
          <p className="text-sm font-semibold text-muted-foreground">No matching trophies found</p>
          <p className="text-xs text-muted-foreground/70">Try adjusting your filters or search terms</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {filteredBadges.slice(0, visibleCount).map((badge) => (
              <TrophyCard
                key={badge.id}
                badge={badge}
                onClick={() => setSelectedTrophy(badge)}
              />
            ))}
          </div>

          {/* ── Load More / Progress counter ── */}
          <div className="flex flex-col items-center gap-3 py-2">
            <p className="text-[11px] font-semibold text-muted-foreground tabular-nums">
              Showing {Math.min(visibleCount, filteredBadges.length)} of {filteredBadges.length} trophies
            </p>
            {visibleCount < filteredBadges.length && (
              <button
                onClick={() => setVisibleCount((c) => c + 20)}
                className="h-10 px-6 rounded-xl border border-primary/25 hover:border-primary/50 bg-primary/5 hover:bg-primary/10 text-primary text-xs font-bold transition-colors duration-200 flex items-center gap-2 group"
              >
                <span>Load More</span>
                <span className="text-muted-foreground font-normal group-hover:text-primary transition-colors">
                  ({filteredBadges.length - visibleCount} remaining)
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Trophy Details Overlay Modal ── */}
      <ResponsivePopup.Root
        open={Boolean(selectedTrophy)}
        onOpenChange={(next) => {
          if (!next) setSelectedTrophy(null);
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            aria-describedby={undefined}
            className="z-50 items-end p-0 sm:items-center sm:p-5"
          >
            {renderedTrophy && (
              <div className="ui-presence-surface app-popup-surface flex max-h-[85dvh] w-full max-w-md flex-col gap-5 overflow-y-auto overscroll-contain rounded-t-3xl border border-border bg-popover p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:pb-6">
                {/* Header: Close button, Icon */}
                <div className="flex w-full items-start justify-between">
                  <div
                    className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-3xl ${
                      renderedTrophy.earned
                        ? TIER_COLORS[renderedTrophy.tier].bg
                        : "bg-muted text-muted-foreground/30"
                    }`}
                  >
                    <span className={renderedTrophy.earned ? "" : "opacity-35 grayscale"}>
                      {renderedTrophy.emoji}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTrophy(null)}
                    aria-label="Close trophy details"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-muted/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Title & Metadata */}
                <div>
                  <ResponsivePopup.Title className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-foreground">
                    {renderedTrophy.name}
                    {renderedTrophy.earned && (
                      <CheckCircle2 className="h-5 w-5 shrink-0 fill-emerald-500/10 text-emerald-500" aria-hidden="true" />
                    )}
                  </ResponsivePopup.Title>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <span
                      className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                        TIER_COLORS[renderedTrophy.tier].bg
                      } ${TIER_COLORS[renderedTrophy.tier].text}`}
                    >
                      {renderedTrophy.tier} Tier
                    </span>
                    <span className="text-[10px] font-semibold text-muted-foreground bg-muted border border-border/50 px-2 py-0.5 rounded-full">
                      {CATEGORY_LABELS[renderedTrophy.category]}
                    </span>
                    <span className="text-[10px] font-semibold text-muted-foreground bg-muted border border-border/50 px-2 py-0.5 rounded-full">
                      +{renderedTrophy.points} pts
                    </span>
                  </div>
                </div>

                {/* Description */}
                <div className="app-glass-surface rounded-xl bg-muted/30 p-4 border border-border/30">
                  <p className="text-sm font-semibold text-foreground">Unlock criteria:</p>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    "{renderedTrophy.description}"
                  </p>
                </div>

                {/* Status Info */}
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Status</p>
                  {renderedTrophy.earned ? (
                    <div className="flex flex-col gap-1.5 p-3.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5">
                      <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">✅ UNLOCKED</p>
                      {renderedTrophy.earnedAt && (
                        <p className="text-[11px] text-muted-foreground">
                          Earned on {format(parseISO(renderedTrophy.earnedAt), "MMMM d, yyyy")}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="app-glass-surface flex flex-col gap-3 p-4 rounded-xl border border-border bg-muted/20">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-muted-foreground flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" /> LOCKED
                        </span>
                        <span className="font-bold text-foreground">
                          {renderedTrophy.progress} / {renderedTrophy.target} ({Math.round((renderedTrophy.progress / renderedTrophy.target) * 100)}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full bg-primary/70 rounded-full transition-[width] duration-300"
                          style={{ width: `${(renderedTrophy.progress / renderedTrophy.target) * 100}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Next Related Trophy */}
                {nextTrophyInChain && (
                  <div className="flex flex-col gap-2.5 border-t border-border/50 pt-4 mt-1">
                    <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Next Tier Achievement</p>
                    <button
                      onClick={() => setSelectedTrophy(nextTrophyInChain)}
                      className="flex items-center justify-between w-full p-3 rounded-xl border border-border/80 bg-card hover:bg-muted/40 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">{nextTrophyInChain.emoji}</span>
                        <div>
                          <p className="text-xs font-bold text-foreground">{nextTrophyInChain.name}</p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">{nextTrophyInChain.tier} Tier · {nextTrophyInChain.points} pts</p>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-muted-foreground" />
                    </button>
                  </div>
                )}

              </div>
            )}
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>
      
    </div>
  );
}
