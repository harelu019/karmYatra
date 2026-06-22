// ─── Goal Stack Types ───────────────────────────────────────────────
// Feature 1: Persistent sidebar goals for Lumina

export type GoalType = 'examDate' | 'rankTarget' | 'dailyTarget';

export interface Goal {
  id: string;
  type: GoalType;
  title: string;
  targetDate?: string;   // ISO 8601 — used for examDate type
  targetValue?: number;  // AIR rank target — used for rankTarget type
  completed?: boolean;   // checkbox state — used for dailyTarget type
  createdAt: string;     // ISO 8601 timestamp
}

// Omit id & createdAt when creating a new goal (Firestore generates them)
export type NewGoal = Omit<Goal, 'id' | 'createdAt'>;

// Partial for updates (only send changed fields)
export type GoalUpdate = Partial<Omit<Goal, 'id' | 'createdAt'>>;
