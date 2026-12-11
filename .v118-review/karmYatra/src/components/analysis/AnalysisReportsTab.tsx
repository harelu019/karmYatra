import { FileText, RefreshCw } from 'lucide-react';
import { AnalysisReports } from '@/components/AnalysisReports';
import type { SavedAiCoachingResponse, SavedAnalysisReport } from '@/types/reports';
import type { AnalysisTelemetrySnapshot } from '@/utils/analysisTelemetry';

interface AnalysisReportsTabProps {
  telemetry: AnalysisTelemetrySnapshot;
  reports: SavedAnalysisReport[];
  aiResponses: SavedAiCoachingResponse[];
  loading: boolean;
  generatingDigest: boolean;
  onCompileDigest: () => Promise<void>;
  onDeleteReport: (id: string) => Promise<void>;
  onDeleteAiResponse: (id: string) => Promise<void>;
}

export function AnalysisReportsTab({
  telemetry,
  reports,
  aiResponses,
  loading,
  generatingDigest,
  onCompileDigest,
  onDeleteReport,
  onDeleteAiResponse,
}: AnalysisReportsTabProps) {
  const presetLabel =
    telemetry.window.preset === '7w'
      ? '7-Week'
      : telemetry.window.preset === '30d'
        ? '30-Day'
        : telemetry.window.preset === 'custom'
          ? 'Custom'
          : 'Weekly';

  return (
    <div className="flex flex-col gap-5">
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border/60 app-panel-fill p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <h3 className="text-sm font-semibold text-foreground">
                Compile {presetLabel} Five-Pillar Digest
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Snapshots all recorded signals—focus & break totals, category distribution, habit adherence, task completion, goal health, and journal entries—into a factual Markdown summary. Works completely offline without external AI.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border/50 pt-3">
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {telemetry.window.label}
            </span>
            <button
              type="button"
              onClick={() => void onCompileDigest()}
              disabled={generatingDigest}
              className="ui-control flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
            >
              {generatingDigest && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              <span>{generatingDigest ? 'Compiling…' : `Save ${presetLabel} Digest`}</span>
            </button>
          </div>
        </section>

      {/* Unified Reports & Saved AI Coaching Archive */}
      <section className="flex flex-col gap-3 pt-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">
            Saved Digests & AI Coaching Archive
          </h3>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {reports.length + aiResponses.length} total items
          </span>
        </div>

        <AnalysisReports
          reports={reports}
          aiResponses={aiResponses}
          loading={loading}
          onDeleteReport={onDeleteReport}
          onDeleteAiResponse={onDeleteAiResponse}
        />
      </section>
    </div>
  );
}
