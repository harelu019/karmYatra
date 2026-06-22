// ─── AnalysisPromptModal ─────────────────────────────────────────
// Shows the generated AI analysis prompt in a copyable modal.
// No API keys required — user copies the prompt and pastes into
// any AI (Claude.ai, ChatGPT, Gemini, etc.)

import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Copy,
  Check,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Save,
  Loader2,
} from 'lucide-react';
import { collection, addDoc } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { db } from '@/lib/firebase'; // 👈 adjust to your firebase init path
import { generateAnalysisPrompt } from '../utils/generateAnalysisPrompt';
import type { Reflection } from '../hooks/useWeeklyEntries';

// ── AI service links ──────────────────────────────────────────────

const AI_SERVICES = [
  {
    name: 'Claude',
    url: 'https://claude.ai',
    color: 'text-orange-400',
    bg: 'hover:bg-orange-500/10',
    border: 'hover:border-orange-400/50',
  },
  {
    name: 'ChatGPT',
    url: 'https://chatgpt.com',
    color: 'text-emerald-400',
    bg: 'hover:bg-emerald-500/10',
    border: 'hover:border-emerald-400/50',
  },
  {
    name: 'Gemini',
    url: 'https://gemini.google.com',
    color: 'text-blue-400',
    bg: 'hover:bg-blue-500/10',
    border: 'hover:border-blue-400/50',
  },
  {
    name: 'Perplexity',
    url: 'https://www.perplexity.ai',
    color: 'text-violet-400',
    bg: 'hover:bg-violet-500/10',
    border: 'hover:border-violet-400/50',
  },
] as const;

// ── Props ─────────────────────────────────────────────────────────

interface AnalysisPromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  entries: Reflection[];
  weekRange: string; // e.g. "Jun 15–21"
}

// ── Component ─────────────────────────────────────────────────────

export function AnalysisPromptModal({
  isOpen,
  onClose,
  entries,
  weekRange,
}: AnalysisPromptModalProps) {
  const [copied, setCopied] = useState(false);
  const [showPasteBack, setShowPasteBack] = useState(false);
  const [aiResponse, setAiResponse] = useState('');
  const [savingResponse, setSavingResponse] = useState(false);
  const [savedResponse, setSavedResponse] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const prompt = generateAnalysisPrompt(entries);

  // Close on Escape
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setCopied(false);
      setShowPasteBack(false);
      setAiResponse('');
      setSavedResponse(false);
    }
  }, [isOpen]);

  // ── Copy to clipboard ──────────────────────────────────────────
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback: select textarea text
      promptRef.current?.select();
    }
  }

  // ── Save AI response to Firebase ──────────────────────────────
  async function handleSaveResponse() {
    if (!aiResponse.trim()) return;

    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) return;

    setSavingResponse(true);
    try {
      const weekId = `week-${new Date().toISOString().split('T')[0]}`;
      const historyRef = collection(db, 'users', user.uid, 'analysisHistory');
      await addDoc(historyRef, {
        weekId,
        weekRange,
        entryCount: entries.length,
        generatedPrompt: prompt,
        aiResponse: aiResponse.trim(),
        createdAt: new Date().toISOString(),
      });
      setSavedResponse(true);
    } catch (err) {
      console.error('[AnalysisPromptModal] Error saving response:', err);
    } finally {
      setSavingResponse(false);
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          {/* Modal */}
          <motion.div
            key="modal"
            role="dialog"
            aria-modal="true"
            aria-label="AI analysis prompt"
            className="
              fixed z-50
              inset-0 sm:inset-auto sm:top-1/2 sm:left-1/2
              sm:-translate-x-1/2 sm:-translate-y-1/2
              sm:w-full sm:max-w-2xl sm:max-h-[90vh]
              flex flex-col
              bg-[hsl(var(--card))] border border-[hsl(var(--border))]
              sm:rounded-2xl shadow-2xl overflow-hidden
            "
            initial={{ opacity: 0, scale: 0.96, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            {/* ── Header ─────────────────────────────────────── */}
            <div className="flex items-start justify-between px-5 pt-5 pb-4 border-b border-[hsl(var(--border))] shrink-0">
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <Sparkles className="w-4 h-4 text-violet-400" />
                  <h2 className="text-base font-semibold text-[hsl(var(--foreground))]">
                    Analysis Prompt
                  </h2>
                  <span className="text-xs text-[hsl(var(--muted-foreground))] bg-[hsl(var(--muted))] px-2 py-0.5 rounded-full">
                    {weekRange}
                  </span>
                </div>
                <p className="text-xs text-[hsl(var(--muted-foreground))]">
                  Copy and paste into any AI — Claude, ChatGPT, Gemini, or Perplexity.
                </p>
              </div>
              <button
                onClick={onClose}
                aria-label="Close modal"
                className="
                  w-8 h-8 flex items-center justify-center rounded-lg shrink-0 ml-3
                  text-[hsl(var(--muted-foreground))]
                  hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))]
                  transition-colors
                "
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* ── Scrollable body ─────────────────────────────── */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 min-h-0">

              {/* Prompt textarea */}
              <div className="relative">
                <textarea
                  ref={promptRef}
                  readOnly
                  value={prompt}
                  aria-label="Generated analysis prompt"
                  className="
                    w-full h-56 sm:h-72 px-3 py-3 rounded-xl text-xs leading-relaxed
                    font-mono resize-none
                    bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                    text-[hsl(var(--foreground))]
                    focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                    scrollbar-thin
                  "
                />
                {/* Entry count badge */}
                <div className="absolute top-2.5 right-2.5">
                  <span className="text-[10px] text-[hsl(var(--muted-foreground))] bg-[hsl(var(--card))] border border-[hsl(var(--border))] px-2 py-0.5 rounded-full">
                    {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
              </div>

              {/* Copy button */}
              <motion.button
                onClick={handleCopy}
                whileTap={{ scale: 0.98 }}
                className="
                  w-full flex items-center justify-center gap-2 py-3 rounded-xl
                  font-medium text-sm transition-all
                  bg-violet-600 hover:bg-violet-500 text-white
                "
              >
                <AnimatePresence mode="wait">
                  {copied ? (
                    <motion.span
                      key="copied"
                      className="flex items-center gap-2"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                    >
                      <Check className="w-4 h-4" />
                      Copied! Now paste into your AI
                    </motion.span>
                  ) : (
                    <motion.span
                      key="copy"
                      className="flex items-center gap-2"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                    >
                      <Copy className="w-4 h-4" />
                      Copy Prompt to Clipboard
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>

              {/* Open in AI service buttons */}
              <div>
                <p className="text-[11px] text-[hsl(var(--muted-foreground))] mb-2 text-center">
                  Or open an AI directly — paste the copied prompt there
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {AI_SERVICES.map((service) => (
                    <a
                      key={service.name}
                      href={service.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`
                        flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl
                        text-xs font-medium border border-[hsl(var(--border))]
                        ${service.color} ${service.bg} ${service.border}
                        transition-colors
                      `}
                    >
                      <ExternalLink className="w-3 h-3" />
                      {service.name}
                    </a>
                  ))}
                </div>
              </div>

              {/* ── Paste-back section ─────────────────────────── */}
              <div className="border border-[hsl(var(--border))] rounded-xl overflow-hidden">
                <button
                  onClick={() => setShowPasteBack((v) => !v)}
                  className="
                    w-full flex items-center justify-between px-4 py-3
                    text-sm text-[hsl(var(--muted-foreground))]
                    hover:text-[hsl(var(--foreground))] hover:bg-[hsl(var(--muted))/50]
                    transition-colors
                  "
                >
                  <span className="font-medium">Save AI's response (optional)</span>
                  {showPasteBack ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>

                <AnimatePresence>
                  {showPasteBack && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-4 space-y-3 border-t border-[hsl(var(--border))]">
                        <p className="text-xs text-[hsl(var(--muted-foreground))] pt-3">
                          Paste the AI's full response below to save it to your history.
                        </p>
                        <textarea
                          value={aiResponse}
                          onChange={(e) => setAiResponse(e.target.value)}
                          placeholder="Paste the AI's analysis here..."
                          rows={6}
                          className="
                            w-full px-3 py-2.5 rounded-lg text-xs leading-relaxed resize-none
                            bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                            text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))]
                            focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                            transition-colors
                          "
                        />
                        <button
                          onClick={handleSaveResponse}
                          disabled={!aiResponse.trim() || savingResponse || savedResponse}
                          className="
                            flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium
                            bg-violet-600 hover:bg-violet-500 text-white
                            disabled:opacity-50 disabled:cursor-not-allowed
                            transition-colors
                          "
                        >
                          {savingResponse ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : savedResponse ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          {savedResponse ? 'Saved to history!' : 'Save to my history'}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* ── Footer ─────────────────────────────────────── */}
            <div className="px-5 py-3 border-t border-[hsl(var(--border))] shrink-0">
              <p className="text-[11px] text-center text-[hsl(var(--muted-foreground))]">
                Your reflections never leave your device — no data is sent to any AI automatically.
              </p>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
