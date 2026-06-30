// ─── WeeklyAnalysisButton ─────────────────────────────────────────
// Renders the "Generate AI Prompt" button on the Analysis page.
// The modal now manages its own data (timeframe, reflections, goals,
// promises) — this component just triggers it.

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { AnalysisPromptModal } from './AnalysisPromptModal';

export function WeeklyAnalysisButton() {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <motion.button
        onClick={() => setModalOpen(true)}
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.98 }}
        className="
          flex items-center gap-2.5 px-4 py-2.5 rounded-xl
          border border-violet-500/30 bg-violet-500/8
          text-sm font-medium text-violet-300
          hover:border-violet-400/60 hover:bg-violet-500/14 hover:text-violet-200
          transition-all w-fit
        "
        aria-label="Generate AI analysis prompt"
      >
        <Sparkles className="w-4 h-4 shrink-0" />
        <span>Generate AI Prompt</span>
      </motion.button>

      <AnalysisPromptModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}

