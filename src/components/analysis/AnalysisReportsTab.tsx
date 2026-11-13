import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, FileText, RefreshCw, Sparkles } from 'lucide-react';
import { CoachingStudioPanel } from '@/components/AnalysisPromptModal';
import { AnalysisReports } from '@/components/AnalysisReports';
import { collapseMotion } from '@/lib/uiMotion';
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
  const [studioExpanded, setStudioExpanded] = useState(true);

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
      {/* Dual Weekly Summary Plans Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Plan 1: Deterministic Five-Pillar Digest */}
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border/60 app-panel-fill p-5 lg:col-span-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <h3 className="text-sm font-semibold text-foreground">
                Compile {presetLabel} Five-Pillar Digest
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Snapshots all recorded signals—focus & chill totals, category distribution, habit adherence, task completion, goal health, and journal entries—into a factual Markdown summary. Works completely offline without external AI.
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

        {/* Plan 2: External AI Coaching Summary Banner */}
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border/60 app-panel-fill p-5 lg:col-span-7">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Sparkles className="h-4 w-4 text-primary" />
                <span>7-Week AI Coaching Studio</span>
              </h3>
              <button
                type="button"
                onClick={() => setStudioExpanded((v) => !v)}
                aria-expanded={studioExpanded}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10"
              >
                <span>{studioExpanded ? 'Collapse Studio' : 'Expand Studio'}</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${studioExpanded ? 'rotate-180' : ''}`} />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Generates a structured week-by-week coaching prompt (including focus ratings, logged distractions, estimation drift, habit streaks, goals, and journal reflections) to copy into Claude, ChatGPT, Gemini, or Perplexity—and saves the response right back into your archive below.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3 text-xs font-mono tabular-nums text-muted-foreground">
            <span>{telemetry.weeklySeries.length} week cohort(s) ready</span>
            <span>{aiResponses.length} saved AI coaching session(s)</span>
          </div>
        </section>
      </div>

      {/* Collapsible Inline Coaching Studio */}
      <AnimatePresence initial={false}>
        {studioExpanded && (
          <motion.section
            {...collapseMotion()}
            className="overflow-hidden rounded-2xl border border-border/60 app-panel-fill"
          >
            <div className="p-5">
              <CoachingStudioPanel
                initialPreset={telemetry.window.preset}
                initialCustomStart={telemetry.window.startDateId}
                initialCustomEnd={telemetry.window.endDateId}
                externalTelemetry={telemetry}
                compact
              />
            </div>
          </motion.section>
        )}
      </AnimatePresence>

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
