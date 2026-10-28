export type GoalHorizon =
  | 'ultimate'
  | 'yearly'
  | 'halfYearly'
  | 'quarterly'
  | 'monthly'
  | 'weekly';

export type GoalStatus = 'active' | 'completed' | 'archived' | 'wishlist';

export type GoalHealth =
  | 'on-track'
  | 'medium'
  | 'at-risk'
  | 'off-track'
  | 'completed';

export type GoalCommitmentType = 'committed' | 'stretch';

export interface Goal {
  id: string;
  userId: string;
  horizon: GoalHorizon;
  title: string;
  description?: string;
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

export type NewGoal = Omit<Goal, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'order'>;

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
  medium: number;
  atRisk: number;
  offTrack: number;
  total: number;
  winRate: number;
}

export const HORIZON_CONFIG: Record<
  GoalHorizon,
  { label: string; maxGoals: number; description: string; shortLabel: string }
> = {
  ultimate: {
    label: 'Ultimate Destination',
    shortLabel: 'Ultimate',
    description: 'Your long-term dream',
    maxGoals: 1,
  },
  yearly: {
    label: 'Yearly',
    shortLabel: 'Yearly',
    description: 'Annual targets',
    maxGoals: 3,
  },
  halfYearly: {
    label: 'Half-Yearly',
    shortLabel: '6-Month',
    description: '6-month milestones',
    maxGoals: 3,
  },
  quarterly: {
    label: 'Quarterly',
    shortLabel: 'Quarterly',
    description: '3-month sprints',
    maxGoals: 3,
  },
  monthly: {
    label: 'Monthly',
    shortLabel: 'Monthly',
    description: 'Monthly targets',
    maxGoals: 3,
  },
  weekly: {
    label: 'Weekly',
    shortLabel: 'Weekly',
    description: 'Weekly micro-goals',
    maxGoals: 3,
  },
};

export const HEALTH_CONFIG: Record<
  GoalHealth,
  { label: string; color: string; bg: string; border: string; dot: string }
> = {
  'on-track': {
    label: 'On-Track',
    color: 'text-emerald-500',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    dot: 'bg-emerald-500',
  },
  medium: {
    label: 'Medium',
    color: 'text-amber-500',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    dot: 'bg-amber-500',
  },
  'at-risk': {
    label: 'At-Risk',
    color: 'text-red-500',
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    dot: 'bg-red-500',
  },
  'off-track': {
    label: 'Off-Track',
    color: 'text-slate-500',
    bg: 'bg-slate-500/10',
    border: 'border-slate-500/20',
    dot: 'bg-slate-500',
  },
  completed: {
    label: 'Completed',
    color: 'text-violet-500',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/20',
    dot: 'bg-violet-500',
  },
};

export const HORIZONS: GoalHorizon[] = [
  'weekly',
  'monthly',
  'quarterly',
  'halfYearly',
  'yearly',
  'ultimate',
];
