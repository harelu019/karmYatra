// ─── WeeklyAnalysisButton ─────────────────────────────────────────
// Renders the "Analyze This Week" button on the home page.
//
// • Hidden when < 2 entries exist for the week
// • Shows entry count as context ("5 entries this week")
// • Opens AnalysisPromptModal on click
//
// Drop this anywhere on your home page — it manages its own state.

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Loader2, BarChart2 } from 'lucide-react';
import { useWeeklyEntries } from '../hooks/useWeeklyEntries';
import { AnalysisPromptModal } from './AnalysisPromptModal';

const MIN_ENTRIES_REQUIRED = 2;

function formatWeekRange(start: Date, end: Date): string {
  const months = [
    'Jan','Feb','Mar','Apr','May','Jun',
    'Jul','Aug','Sep','Oct','Nov','Dec',
  ];
  const sameMonth = start.getMonth() === end.getMonth();
  return sameMonth
    ? `${months[start.getMonth()]} ${start.getDate()}–${end.getDate()}`
    : `${months[start.getMonth()]} ${start.getDate()} – ${months[end.getMonth()]} ${end.getDate()}`;
}

export function WeeklyAnalysisButton() {
  const { entries, entryCount, weekRange, loading } = useWeeklyEntries();
  const [modalOpen, setModalOpen] = useState(false);

  const weekRangeStr = formatWeekRange(weekRange.start, weekRange.end);
  const hasEnoughEntries = entryCount >= MIN_ENTRIES_REQUIRED;

  // ── Loading skeleton ─────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] w-fit">
        <Loader2 className="w-4 h-4 text-violet-400 animate-spin" />
        <span className="text-sm text-[hsl(var(--muted-foreground))]">Checking entries…</span>
      </div>
    );
  }

  // ── Not enough entries — show subtle nudge ───────────────────
  if (!hasEnoughEntries) {
    const needed = MIN_ENTRIES_REQUIRED - entryCount;
    return (
      <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-dashed border-[hsl(var(--border))] w-fit">
        <BarChart2 className="w-4 h-4 text-[hsl(var(--muted-foreground))] shrink-0" />
        <p className="text-xs text-[hsl(var(--muted-foreground))]">
          Add {needed} more {needed === 1 ? 'entry' : 'entries'} this week to unlock AI analysis.
        </p>
      </div>
    );
  }

  // ── Ready — show the main button ─────────────────────────────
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
        aria-label={`Analyze this week's ${entryCount} entries`}
      >
        <Sparkles className="w-4 h-4 shrink-0" />
        <span>Analyze This Week</span>
        <span className="
          text-[11px] font-normal text-violet-400/70
          bg-violet-500/15 px-2 py-0.5 rounded-full
        ">
          {entryCount} {entryCount === 1 ? 'entry' : 'entries'}
        </span>
      </motion.button>

      <AnalysisPromptModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        entries={entries}
        weekRange={weekRangeStr}
      />
    </>
  );
}
