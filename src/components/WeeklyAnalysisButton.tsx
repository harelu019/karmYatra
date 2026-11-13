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
        className="ui-control flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary transition-colors hover:border-primary/50 hover:bg-primary/15"
        aria-label={label}
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0" />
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
