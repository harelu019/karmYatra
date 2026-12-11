export type AnalysisRangePreset = '7d' | '7w' | '30d' | 'custom';

export type AnalyticalCoachingStyle = 'balanced' | 'friction' | 'course_correction';

export type BrutalTruthStyle = 'brutal_ego_check' | 'brutal_witty' | 'brutal_tough_love';

export type CoachingStyle = AnalyticalCoachingStyle | BrutalTruthStyle;

export type CoachingAnalysisFocus = 'weekly_direction' | 'friction' | 'goal_alignment';
export type CoachingResponseTone = 'supportive' | 'candid' | 'light_witty';
export type CoachingOutputMode = 'short_conversation' | 'full_report';

export interface CoachingPlan {
  schemaVersion: 1;
  title: string;
  planDates: { start: string; end: string };
  goal: string;
  actionSteps: string[];
  successSignals: string[];
  fallback: string;
  reviewDate: string;
  evidenceReferences: string[];
}

export type CoachingPlanDraft = Omit<CoachingPlan, 'schemaVersion'>;

export type CoachingPlanStatus = 'active' | 'reviewed';

export interface CoachingPlanReview {
  result: 'helped' | 'not_helped' | 'unclear';
  note?: string;
  reviewedAt: string;
}

export interface SavedAnalysisReport {
  id: string;
  userId: string;
  title: string;
  content: string;
  timestamp: string;
  type: 'weekly' | 'monthly' | '7weeks' | 'custom';
  rangeStart?: string;
  rangeEnd?: string;
  rangeLabel?: string;
  generatedOffline?: boolean;
}

export interface SavedAiCoachingResponse {
  id: string;
  userId?: string;
  weekId: string;
  weekRange: string;
  preset?: AnalysisRangePreset;
  rangeStart?: string;
  rangeEnd?: string;
  baselineStart?: string;
  baselineEnd?: string;
  analysisFocus?: CoachingAnalysisFocus;
  /** Multiple independent coaching lenses selected for this review. */
  analysisFoci?: CoachingAnalysisFocus[];
  responseTone?: CoachingResponseTone;
  outputMode?: CoachingOutputMode;
  freeformRequest?: string;
  promptVersion?: string;
  /** Legacy field retained so existing saved responses remain readable. */
  coachingStyle?: CoachingStyle;
  providerLabel?: string;
  title?: string;
  entryCount: number;
  generatedPrompt: string;
  aiResponse: string;
  /** Parsed plan is stored separately; aiResponse remains the untouched source. */
  plan?: CoachingPlan;
  planStatus?: CoachingPlanStatus;
  planReview?: CoachingPlanReview | null;
  planReviews?: CoachingPlanReview[];
  createdAt: string;
}
