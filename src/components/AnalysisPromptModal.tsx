import { useChillSessions } from '@/hooks/useChillSessions';
// ─── AnalysisPromptModal ─────────────────────────────────────────
// Shows the generated AI analysis prompt in a copyable modal.
// No API keys required — user copies the prompt and pastes into
// any AI (Claude.ai, ChatGPT, Gemini, etc.)

import { useState, useRef, useEffect, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from '@/lib/toast';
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
import { collection, addDoc, doc, getDoc } from '@/lib/dataStore';
import { db } from '@/lib/firebase'; // 👈 adjust to your firebase init path
import { useAuth } from '../context/AuthContext';
import { useGoals } from '../hooks/useGoals';
import { usePromises } from '../hooks/usePromises';
import { getLocalTodayId } from '@/utils/localDate';
import { useReflections } from '../hooks/useReflections';
import { useFocusSessions } from '../hooks/useFocusSessions';
import { generateAnalysisPrompt } from '../utils/generateAnalysisPrompt';
import { isDesktopApp } from '@/lib/platform/runtime';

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
}

// ── Component ─────────────────────────────────────────────────────

export function AnalysisPromptModal({
  isOpen,
  onClose,
}: AnalysisPromptModalProps) {
  const [copied, setCopied] = useState(false);
  const [showPasteBack, setShowPasteBack] = useState(false);
  const [aiResponse, setAiResponse] = useState('');
  const [savingResponse, setSavingResponse] = useState(false);
  const [savedResponse, setSavedResponse] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const { user, isPINVerified } = useAuth();
  const { goals } = useGoals();
  const { promises } = usePromises();
  const { reflections, isLoaded: reflectionsLoaded } = useReflections();
  const { sessions } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();

  const [timeframe, setTimeframe] = useState<'week' | 'month' | 'all'>('week');
  const [includeGoals, setIncludeGoals] = useState(true);
  const [includePromises, setIncludePromises] = useState(true);
  const [includeFocus, setIncludeFocus] = useState(true);
  const [includeChill, setIncludeChill] = useState(false);
  const [hasPIN, setHasPIN] = useState<boolean | null>(null);

  const uid = user?.uid ?? '';

  // Check if PIN settings exist in database
  useEffect(() => {
    if (!uid || !isOpen) return;
    const securityRef = doc(db, 'users', uid, 'userSettings', 'security');
    getDoc(securityRef).then((snap) => {
      if (snap.exists() && snap.data().pinHash) {
        setHasPIN(true);
      } else {
        setHasPIN(false);
      }
    }).catch(err => {
      console.error('[AnalysisPromptModal] Error checking security PIN:', err);
      setHasPIN(false);
    });
  }, [uid, isOpen]);

  // Filter reflections based on timeframe
  const now = new Date();
  const filteredEntries = reflections.filter((entry) => {
    try {
      const entryDate = new Date(entry.date);
      if (isNaN(entryDate.getTime())) return false;

      if (timeframe === 'week') {
        const weekAgo = new Date();
        weekAgo.setDate(now.getDate() - 7);
        return entryDate >= weekAgo;
      }
      if (timeframe === 'month') {
        const monthAgo = new Date();
        monthAgo.setDate(now.getDate() - 30);
        return entryDate >= monthAgo;
      }
      return true; // all-time
    } catch {
      return false;
    }
  });

  const filteredFocusSessions = sessions.filter((s) => {
    try {
      const sessionDate = new Date(s.startedAt);
      if (isNaN(sessionDate.getTime())) return false;
      if (timeframe === 'week') {
        const weekAgo = new Date();
        weekAgo.setDate(now.getDate() - 7);
        return sessionDate >= weekAgo;
      }
      if (timeframe === 'month') {
        const monthAgo = new Date();
        monthAgo.setDate(now.getDate() - 30);
        return sessionDate >= monthAgo;
      }
      return true;
    } catch {
      return false;
    }
  });

  // Sort chronologically (oldest -> newest) for prompt presentation
  const sortedEntries = [...filteredEntries].sort((a, b) => a.date.localeCompare(b.date));
  const hasEnoughEntries = sortedEntries.length >= 2;

  // Determine if goals and promises should be shown/filtered
  const activeGoals = goals.filter(g => g.status === 'active');
  const activePromises = promises.filter(p => p.status === 'active');
  const promisesLocked = hasPIN === true && !isPINVerified;

  const finalGoals = includeGoals ? activeGoals : [];
  const finalPromises = (includePromises && !promisesLocked) ? activePromises : [];

  const chillRangeStart = new Date(now);
  if (timeframe !== 'all') chillRangeStart.setDate(chillRangeStart.getDate() - (timeframe === 'week' ? 7 : 30));
  const chillStart = timeframe === 'week' || timeframe === 'month' ? chillRangeStart.getTime() : 0;
  const selectedChill = chillSessions.filter(session => Date.parse(session.endedAt) > chillStart && Date.parse(session.startedAt) < now.getTime());

  const timeframeLabel = timeframe === 'week' ? 'past week' : timeframe === 'month' ? 'past month' : 'all-time';
  const prompt = generateAnalysisPrompt(
    sortedEntries,
    finalGoals,
    finalPromises,
    timeframeLabel,
    includeFocus ? filteredFocusSessions : [],
    includeChill ? { sessions: selectedChill, start: chillStart, end: now.getTime() } : undefined
  );

  const dateRangeStr = (() => {
    if (sortedEntries.length === 0) return 'No entries';
    const first = new Date(sortedEntries[0].date);
    const last = new Date(sortedEntries[sortedEntries.length - 1].date);
    const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
    if (isNaN(first.getTime()) || isNaN(last.getTime())) return '';
    return `${first.toLocaleDateString(undefined, options)} – ${last.toLocaleDateString(undefined, options)}`;
  })();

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
      setIncludeGoals(true);
      setIncludePromises(true);
      setTimeframe('week');
    }
  }, [isOpen]);

  // ── Copy to clipboard ──────────────────────────────────────────
  async function handleCopy() {
    if (!hasEnoughEntries) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      promptRef.current?.select();
    }
  }

  async function handleProviderLink(event: MouseEvent<HTMLAnchorElement>, url: string) {
    if (!isDesktopApp()) return;
    event.preventDefault();
    try {
      const opener = window.__TAURI__?.opener;
      if (!opener) throw new Error('Desktop browser integration is unavailable.');
      await opener.openUrl(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not open the AI provider');
    }
  }

  // ── Save AI response to Firebase ──────────────────────────────
  async function handleSaveResponse() {
    if (!aiResponse.trim() || !uid) return;

    setSavingResponse(true);
    try {
      const weekId = `${timeframe}-${getLocalTodayId()}`;
      const historyRef = collection(db, 'users', uid, 'analysisHistory');
      await addDoc(historyRef, {
        weekId,
        weekRange: timeframe === 'all' ? 'All-Time' : dateRangeStr,
        entryCount: sortedEntries.length,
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

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            className="fixed inset-0 z-50 bg-black/70 surface-tint"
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
            className="app-popup-surface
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
                    AI Analysis Prompt Generator
                  </h2>
                  <span className="text-xs text-[hsl(var(--muted-foreground))] bg-[hsl(var(--muted))] px-2.5 py-0.5 rounded-full font-medium">
                    {timeframe === 'all' ? 'All-Time' : dateRangeStr}
                  </span>
                </div>
                <p className="text-xs text-[hsl(var(--muted-foreground))]">
                  Select timeframe, adjust options, and paste the prompt into any AI.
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
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 min-h-0 scrollbar-thin">

              {/* Timeframe Selector */}
              <div className="flex flex-col gap-2 bg-[hsl(var(--muted))]/30 border border-[hsl(var(--border))] p-3.5 rounded-xl">
                <p className="text-xs font-semibold text-[hsl(var(--foreground))]">
                  Select Timeframe:
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(['week', 'month', 'all'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTimeframe(t)}
                      className={`
                        py-2 rounded-lg text-xs font-semibold transition-all border capitalize cursor-pointer
                        ${
                          timeframe === t
                            ? 'bg-violet-600 border-violet-500 text-white shadow-sm shadow-violet-500/20'
                            : 'bg-[hsl(var(--card))] border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] hover:bg-[hsl(var(--muted))]/50'
                        }
                      `}
                    >
                      {t === 'week' ? 'Past Week' : t === 'month' ? 'Past Month' : 'All-Time'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Toggles */}
              <div className="flex flex-wrap items-center gap-3 bg-[hsl(var(--muted))]/30 border border-[hsl(var(--border))] p-3.5 rounded-xl">
                <p className="text-xs font-semibold text-[hsl(var(--foreground))] w-full">
                  Include in AI Analysis:
                </p>
                
                {/* Goals Toggle */}
                <label className="flex items-center gap-2 text-xs text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeGoals}
                    onChange={(e) => setIncludeGoals(e.target.checked)}
                    className="
                      rounded border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-violet-600
                      focus:ring-violet-500/20 focus:ring-offset-0 focus:outline-none cursor-pointer w-4 h-4
                    "
                  />
                  <span>Active Goals</span>
                  <span className="text-[10px] bg-[hsl(var(--muted))] border border-[hsl(var(--border))] px-1.5 py-0.5 rounded text-[hsl(var(--muted-foreground))]">
                    {activeGoals.length}
                  </span>
                </label>

                {/* Promises Toggle */}
                <div className="flex items-center gap-2">
                  <label className={`flex items-center gap-2 text-xs select-none ${promisesLocked ? 'text-[hsl(var(--muted-foreground))]/40 cursor-not-allowed' : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      disabled={promisesLocked}
                      checked={!promisesLocked && includePromises}
                      onChange={(e) => setIncludePromises(e.target.checked)}
                      className="
                        rounded border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-violet-600
                        focus:ring-violet-500/20 focus:ring-offset-0 focus:outline-none cursor-pointer w-4 h-4
                        disabled:opacity-40 disabled:cursor-not-allowed
                      "
                    />
                    <span>Active Promises</span>
                    <span className="text-[10px] bg-[hsl(var(--muted))] border border-[hsl(var(--border))] px-1.5 py-0.5 rounded text-[hsl(var(--muted-foreground))] shrink-0">
                      {activePromises.length}
                    </span>
                  </label>
                  {promisesLocked && (
                    <span className="text-[10px] text-amber-500/80 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded flex items-center gap-1 shrink-0">
                      🔒 PIN Locked (verify in Promises tab)
                    </span>
                  )}
                </div>

                {/* Focus Study Time Toggle */}
                <label className="flex items-center gap-2 text-xs text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeFocus}
                    onChange={(e) => setIncludeFocus(e.target.checked)}
                    className="
                      rounded border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-violet-600
                      focus:ring-violet-500/20 focus:ring-offset-0 focus:outline-none cursor-pointer w-4 h-4
                    "
                  />
                  <span>Focus Time</span>
                  <span className="text-[10px] bg-[hsl(var(--muted))] border border-[hsl(var(--border))] px-1.5 py-0.5 rounded text-[hsl(var(--muted-foreground))]">
                    {filteredFocusSessions.length}
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={includeChill} onChange={event => setIncludeChill(event.target.checked)} />
                  <span>Chill Time</span><span className="rounded border border-border px-1.5 text-[10px]">{selectedChill.length}</span>
                </label>
              </div>

              {/* Prompt textarea or warning nudge */}
              <div className="relative">
                {reflectionsLoaded && !hasEnoughEntries ? (
                  <div className="flex flex-col items-center justify-center text-center p-8 rounded-xl border border-dashed border-amber-500/30 bg-amber-500/5 min-h-[220px]">
                    <Sparkles className="w-8 h-8 text-amber-500/80 mb-2" />
                    <p className="text-sm font-semibold text-[hsl(var(--foreground))]">
                      Not Enough Reflections
                    </p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1 max-w-[320px] leading-relaxed">
                      You need at least 2 reflections logged during this timeframe to generate an AI analysis prompt. Currently found: <span className="font-bold text-amber-500">{sortedEntries.length} entries</span>.
                    </p>
                  </div>
                ) : (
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
                )}
                {/* Entry count badge */}
                {hasEnoughEntries && (
                  <div className="absolute top-2.5 right-2.5">
                    <span className="text-[10px] text-[hsl(var(--muted-foreground))] bg-[hsl(var(--card))] border border-[hsl(var(--border))] px-2 py-0.5 rounded-full font-medium">
                      {sortedEntries.length} {sortedEntries.length === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>
                )}
              </div>

              {/* Copy button */}
              <motion.button
                onClick={handleCopy}
                disabled={!hasEnoughEntries}
                whileTap={hasEnoughEntries ? { scale: 0.98 } : undefined}
                className={`
                  w-full flex items-center justify-center gap-2 py-3 rounded-xl
                  font-medium text-sm transition-all
                  ${hasEnoughEntries 
                    ? 'bg-violet-600 hover:bg-violet-500 text-white cursor-pointer' 
                    : 'bg-[hsl(var(--muted))] border border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] cursor-not-allowed opacity-50'}
                `}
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
                      onClick={(event) => void handleProviderLink(event, service.url)}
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
    </AnimatePresence>,
    document.body
  );
}
