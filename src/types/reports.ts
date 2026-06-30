export interface SavedAnalysisReport {
  id: string;
  userId: string;
  title: string;
  content: string;
  timestamp: string;
  type: 'weekly' | 'monthly' | 'custom';
  generatedOffline?: boolean;
}
