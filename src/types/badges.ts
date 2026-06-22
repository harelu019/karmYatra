// ─── Badges & Streaks Types ─────────────────────────────────────────
// Feature 5: Milestones & Badges for Lumina
//
// Design note: badge/streak state is *derived live* from existing
// `reflections` + `goals` Firestore data rather than stored separately.
// This means there is nothing extra to keep in sync — open the app on
// any device, on any browser, and the same reflections produce the
// exact same badges, streaks, and earned dates every time. Zero extra
// Firestore writes, zero risk of badge data drifting from real entries.

export type BadgeId =
  | "firstReflection"
  | "sevenDayStreak"
  | "thirtyDayMaster"
  | "centuryClub"
  | "perfectWeek"
  | "comebackKing"
  | "nightOwl"
  | "goalCrusher";

export type BadgeRarity =
  | "Common"
  | "Uncommon"
  | "Rare"
  | "Epic"
  | "Special"
  | "Unique"
  | "Varies";

export interface BadgeDefinition {
  id: BadgeId;
  emoji: string;
  name: string;
  description: string;
  rarity: BadgeRarity;
}

export interface BadgeState extends BadgeDefinition {
  earned: boolean;
  earnedAt?: string; // ISO date string — derived from the data itself
  progress: number;
  target: number;
  count?: number; // number of times this badge condition has been met
}

export interface UserStats {
  totalEntries: number;
  currentStreak: number;
  longestStreak: number;
  lastEntryDate: string | null;
  totalBadgesEarned: number;
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  {
    id: "firstReflection",
    emoji: "🌱",
    name: "First Reflection",
    description: "Complete your very first journal entry.",
    rarity: "Common",
  },
  {
    id: "sevenDayStreak",
    emoji: "🔥",
    name: "7-Day Streak",
    description: "Journal for 7 consecutive days.",
    rarity: "Uncommon",
  },
  {
    id: "thirtyDayMaster",
    emoji: "💪",
    name: "30-Day Master",
    description: "Journal for 30 consecutive days.",
    rarity: "Rare",
  },
  {
    id: "centuryClub",
    emoji: "🏆",
    name: "Century Club",
    description: "Reach 100 total entries, all-time.",
    rarity: "Epic",
  },
  {
    id: "perfectWeek",
    emoji: "⭐",
    name: "Perfect Week",
    description: "Fill all 3 fields for 7 consecutive days.",
    rarity: "Special",
  },
  {
    id: "comebackKing",
    emoji: "📈",
    name: "Comeback King",
    description: "Resume journaling after a 3+ day break, following a 10+ day streak.",
    rarity: "Rare",
  },
  {
    id: "nightOwl",
    emoji: "🌙",
    name: "Night Owl",
    description: "Log 7 reflections after 9 PM.",
    rarity: "Unique",
  },
  {
    id: "goalCrusher",
    emoji: "🎯",
    name: "Goal Crusher",
    description: "Complete a goal from your Goal Stack.",
    rarity: "Varies",
  },
];
