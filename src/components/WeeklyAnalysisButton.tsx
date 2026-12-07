import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { AnalysisRangePreset } from '@/types/reports';
import type { AnalysisTelemetrySnapshot } from '@/utils/analysisTelemetry';
import { AnalysisPromptModal } from './AnalysisPromptModal';

interface WeeklyAnalysisButtonProps {
  initialPreset?: AnalysisRangePreset;
  initialCustomStart?: string;
  initialCustomEnd?: string;
  externalTelemetry?: AnalysisTelemetrySnapshot;
  label?: string;
  onSavedAiResponse?: () => void;
}

export function WeeklyAnalysisButton({
  initialPreset = '7d',
  initialCustomStart,
  initialCustomEnd,
  externalTelemetry,
  label = 'Open AI Coaching Prompt',
  onSavedAiResponse,
}: WeeklyAnalysisButtonProps) {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setModalOpen(true)}
        className="ui-control flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-border/70 bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition-[background-color,border-color] hover:border-primary/30 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        aria-label={label}
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span>{label}</span>
      </button>

      <AnalysisPromptModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        initialPreset={initialPreset}
        initialCustomStart={initialCustomStart}
        initialCustomEnd={initialCustomEnd}
        externalTelemetry={externalTelemetry}
        onSavedAiResponse={onSavedAiResponse}
      />
    </>
  );
}
