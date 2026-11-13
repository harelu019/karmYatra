export type AnalysisRangePreset = '7d' | '7w' | '30d' | 'custom';

export type AnalyticalCoachingStyle = 'balanced' | 'friction' | 'course_correction';

export type BrutalTruthStyle = 'brutal_ego_check' | 'brutal_witty' | 'brutal_tough_love';

export type CoachingStyle = AnalyticalCoachingStyle | BrutalTruthStyle;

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
  coachingStyle?: CoachingStyle;
  providerLabel?: string;
  title?: string;
  entryCount: number;
  generatedPrompt: string;
  aiResponse: string;
  createdAt: string;
}
