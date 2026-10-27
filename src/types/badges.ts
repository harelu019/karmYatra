// ─── Badges & Streaks Types ─────────────────────────────────────────
// Feature 5: Milestones & Badges for Lumina

export type BadgeCategory =
  | "consistency"
  | "goals_promises"
  | "reflection_growth"
  | "focus"
  | "special";

export type BadgeTier = "bronze" | "silver" | "gold" | "platinum" | "special";

export type BadgeRarity =
  | "Common"
  | "Uncommon"
  | "Rare"
  | "Legendary"
  | "Mythic";

export interface BadgeDefinition {
  id: string;
  emoji: string;
  name: string;
  description: string;
  category: BadgeCategory;
  tier: BadgeTier;
  rarity: BadgeRarity;
  target: number;
  points: number;
}

export interface BadgeState extends BadgeDefinition {
  earned: boolean;
  earnedAt?: string; // ISO date string or yyyy-MM-dd
  progress: number;
  count?: number; // number of times condition met
}

export interface UserStats {
  totalEntries: number;
  currentStreak: number;
  longestStreak: number;
  lastEntryDate: string | null;
  totalBadgesEarned: number;
  totalPoints: number;
  totalFocusSeconds?: number;
  focusStreak?: number;
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  // ─── 1. CONSISTENCY TROPHIES 🔥 ───
  { id: "weekWarrior", emoji: "🥉", name: "Streak Starter", description: "Maintain a journaling streak of 7 consecutive days", category: "consistency", tier: "bronze", rarity: "Common", target: 7, points: 10 },
  { id: "thirtyDayGrind", emoji: "🥈", name: "Thirty Day Grind", description: "Maintain a journaling streak of 30 consecutive days", category: "consistency", tier: "silver", rarity: "Uncommon", target: 30, points: 25 },
  { id: "unstoppableForce", emoji: "🥇", name: "Unstoppable Force", description: "Maintain a journaling streak of 100 consecutive days", category: "consistency", tier: "gold", rarity: "Rare", target: 100, points: 50 },
  { id: "earlyBirdJournal", emoji: "🥉", name: "Early Bird", description: "Log 7 reflections in a single week", category: "consistency", tier: "bronze", rarity: "Common", target: 7, points: 10 },
  { id: "consistentWriter", emoji: "🥈", name: "Consistent Writer", description: "Write 30 reflections in a single month", category: "consistency", tier: "silver", rarity: "Uncommon", target: 30, points: 25 },
  { id: "centuryClub", emoji: "🥇", name: "Century Club", description: "Write 100 reflections lifetime", category: "consistency", tier: "gold", rarity: "Rare", target: 100, points: 50 },
  { id: "deepThinker", emoji: "🥉", name: "Deep Thinker", description: "Write 300+ words in a single reflection entry", category: "consistency", tier: "bronze", rarity: "Common", target: 300, points: 10 },
  { id: "reflectionMaster", emoji: "💎", name: "Reflection Master", description: "Write 10,000+ words total across all reflections", category: "consistency", tier: "platinum", rarity: "Legendary", target: 10000, points: 100 },

  // ─── 2. GOALS & PROMISES TROPHIES 🎯 ───
  { id: "firstGoal", emoji: "🥉", name: "First Goal", description: "Create your first goal", category: "goals_promises", tier: "bronze", rarity: "Common", target: 1, points: 10 },
  { id: "goalGetter", emoji: "🥈", name: "Goal Getter", description: "Create goals across 3+ different horizons", category: "goals_promises", tier: "silver", rarity: "Uncommon", target: 3, points: 25 },
  { id: "firstVictory", emoji: "🥉", name: "First Victory", description: "Complete your first goal", category: "goals_promises", tier: "bronze", rarity: "Common", target: 1, points: 10 },
  { id: "goalMaster", emoji: "🥈", name: "Goal Master", description: "Complete 10 goals total", category: "goals_promises", tier: "silver", rarity: "Uncommon", target: 10, points: 25 },
  { id: "goalCrusher", emoji: "🥇", name: "Goal Crusher", description: "Complete 25 goals total", category: "goals_promises", tier: "gold", rarity: "Rare", target: 25, points: 50 },
  { id: "promiseMaker", emoji: "🥉", name: "Promise Maker", description: "Create your first promise", category: "goals_promises", tier: "bronze", rarity: "Common", target: 1, points: 10 },
  { id: "promiseKeeper", emoji: "🥈", name: "Promise Keeper", description: "Keep 5 promises", category: "goals_promises", tier: "silver", rarity: "Uncommon", target: 5, points: 25 },
  { id: "promiseLegend", emoji: "🥇", name: "Promise Legend", description: "Keep 20 promises", category: "goals_promises", tier: "gold", rarity: "Rare", target: 20, points: 50 },

  // ─── 3. REFLECTION & GROWTH TROPHIES 🧠 ───
  { id: "selfAware", emoji: "🥉", name: "Self Aware", description: "Complete 5 weekly analysis reviews", category: "reflection_growth", tier: "bronze", rarity: "Common", target: 5, points: 10 },
  { id: "introspective", emoji: "🥈", name: "Introspective", description: "Complete 20 weekly analysis reviews", category: "reflection_growth", tier: "silver", rarity: "Uncommon", target: 20, points: 25 },
  { id: "thePhilosopher", emoji: "🥇", name: "The Philosopher", description: "Complete 50 weekly analysis reviews", category: "reflection_growth", tier: "gold", rarity: "Rare", target: 50, points: 50 },
  { id: "honestReflection", emoji: "🥉", name: "Honest Reflection", description: "Document a setback or mistake in your journal", category: "reflection_growth", tier: "bronze", rarity: "Common", target: 1, points: 10 },
  { id: "resilient", emoji: "🥈", name: "Resilient", description: "Document recovery or improvements for 5+ setbacks", category: "reflection_growth", tier: "silver", rarity: "Uncommon", target: 5, points: 25 },

  // ─── 4. SPECIAL TROPHIES 🌟 ───
  { id: "first100Days", emoji: "🎉", name: "First 100 Days", description: "Use the app for 100 days", category: "special", tier: "special", rarity: "Mythic", target: 100, points: 75 },
  { id: "halfYearClub", emoji: "🎉", name: "Half Year Club", description: "Use the app for 6 months", category: "special", tier: "special", rarity: "Mythic", target: 180, points: 75 },
  { id: "yearOne", emoji: "🎉", name: "Year One", description: "Use the app for 1 full year", category: "special", tier: "special", rarity: "Mythic", target: 365, points: 75 },
  { id: "mostGoalsActive", emoji: "🏅", name: "Goal Oriented", description: "Have 5+ goals active simultaneously", category: "special", tier: "special", rarity: "Mythic", target: 5, points: 75 },
  { id: "mostPromisesActive", emoji: "🏅", name: "Man of His Word", description: "Have 5+ promises active simultaneously", category: "special", tier: "special", rarity: "Mythic", target: 5, points: 75 },

  // ─── 5. FOCUS & DEEP WORK TROPHIES ⏱️ ───
  { id: "focusNovice", emoji: "🥉", name: "Deep Work Initiate", description: "Complete your first 25-minute focus session", category: "focus", tier: "bronze", rarity: "Common", target: 1, points: 10 },
  { id: "deepWorkSprint", emoji: "🥈", name: "Ultradian Warrior", description: "Complete a full 90-minute Ultradian deep work sprint", category: "focus", tier: "silver", rarity: "Uncommon", target: 1, points: 25 },
  { id: "focusStreak3", emoji: "🥉", name: "Flow Habit", description: "Maintain a focus session streak of 3 consecutive days", category: "focus", tier: "bronze", rarity: "Common", target: 3, points: 15 },
  { id: "focusStreak7", emoji: "🥈", name: "Flow State Master", description: "Maintain a focus session streak of 7 consecutive days", category: "focus", tier: "silver", rarity: "Uncommon", target: 7, points: 30 },
  { id: "focusHour10", emoji: "🥈", name: "Ten-Hour Focus Club", description: "Log 10 hours total focused deep work time", category: "focus", tier: "silver", rarity: "Uncommon", target: 10, points: 25 },
  { id: "focusHour50", emoji: "🥇", name: "Master of Attention", description: "Log 50 hours total focused deep work time", category: "focus", tier: "gold", rarity: "Rare", target: 50, points: 50 },
  { id: "focusHour100", emoji: "💎", name: "Centurion of Deep Work", description: "Log 100 hours total focused deep work time", category: "focus", tier: "platinum", rarity: "Legendary", target: 100, points: 100 },
  { id: "mindfulPacer", emoji: "🥉", name: "Mindful Pacer", description: "Complete 10 mindful rest breaks to sustain cognitive stamina", category: "focus", tier: "bronze", rarity: "Common", target: 10, points: 10 },
];
