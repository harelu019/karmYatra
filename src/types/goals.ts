import type { CommitmentImage } from '@/utils/commitmentImages';

export type GoalHorizon =
  | 'ultimate'
  | 'yearly'
  | 'halfYearly'
  | 'quarterly'
  | 'monthly'
  | 'weekly';

export type GoalTerm = 'short' | 'long';

export function termFromHorizon(horizon?: GoalHorizon): GoalTerm {
  return horizon === 'ultimate' || horizon === 'yearly' || horizon === 'halfYearly' ? 'long' : 'short';
}

export type GoalStatus = 'active' | 'completed' | 'archived' | 'wishlist' | 'broken';

export type GoalHealth = 'on-track' | 'at-risk' | 'completed';

export function normalizeGoalHealth(health: unknown): GoalHealth {
  if (health === 'completed') return 'completed';
  return health === 'at-risk' || health === 'medium' || health === 'off-track' ? 'at-risk' : 'on-track';
}

export type GoalCommitmentType = 'committed' | 'stretch';

export interface Goal {
  id: string;
  userId: string;
  horizon: GoalHorizon;
  term: GoalTerm;
  showInHeader?: boolean;
  showInGoalCalendar?: boolean;
  /** Latest explicit pin wins; deadlines remain on the existing goal. */
  goalCalendarPinnedAt?: string;
  wallColumn?: number;
  workHistory?: Record<string, GoalWorkTrace>;
  title: string;
  description?: string;
  images?: CommitmentImage[];
  type: GoalCommitmentType;
  status: GoalStatus;
  health: GoalHealth;
  deadline?: string;
  /** Optional alignment to a goal with a longer horizon. */
  parentGoalId?: string;
  /** Optional measurable outcome; progress is shown only when both values exist. */
  currentValue?: number;
  targetValue?: number;
  progressUnit?: string;
  order: number;
  completedAt?: string;
  archivedAt?: string;
  checkInNotes?: GoalCheckInNote[];
  createdAt: string;
  updatedAt: string;
}

export interface GoalWorkTrace {
  id: string;
  kind: 'task' | 'habit';
  title: string;
  notes: string;
  completedDates: string[];
  deletedAt: string;
}

export type NewGoal = Omit<Goal, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'order' | 'horizon'>;

export interface CheckInEntry {
  goalId: string;
  goalTitle?: string;
  health: Exclude<GoalHealth, 'completed'>;
  notes?: string;
}

export interface GoalCheckInNote {
  id: string;
  date: string;
  note: string;
  health: Exclude<GoalHealth, 'completed'>;
  createdAt: string;
}

export interface WeeklyCheckIn {
  id: string;
  userId: string;
  weekEndDate: string;
  checkIns: CheckInEntry[];
  winRate: number;
  completedAt: string;
}

export interface CheckInSummary {
  onTrack: number;
  atRisk: number;
  total: number;
  winRate: number;
}

export const HEALTH_CONFIG: Record<
  GoalHealth,
  { label: string; color: string; bg: string; border: string; dot: string }
> = {
  'on-track': {
    label: 'On track',
    color: 'text-amber-700 dark:text-amber-300',
    bg: 'bg-amber-500/15',
    border: 'border-amber-500/40',
    dot: 'bg-amber-400',
  },
  'at-risk': {
    label: 'At risk',
    color: 'text-red-700 dark:text-red-300',
    bg: 'bg-red-500/20',
    border: 'border-red-500/60',
    dot: 'bg-red-500',
  },
  completed: {
    label: 'Completed',
    color: 'text-violet-500',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/20',
    dot: 'bg-violet-500',
  },
};
