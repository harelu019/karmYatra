import * as React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Coffee, Pause, Play, SkipForward } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { isDesktopApp } from '@/lib/platform/runtime';
import { formatDigitalTimer } from '@/utils/focusTime';

const DISMISSED_KEY = 'karmyatra:break-immersion-dismissed:v1';

export function BreakImmersiveOverlay() {
  const timer = useFocusTimer();
  const { activeSession, remainingSeconds } = timer;
  const breakPhase = Boolean(activeSession && activeSession.phase !== 'focus');
  const phaseKey = activeSession ? `${activeSession.sessionId}:${activeSession.phase}:${activeSession.startedAt}` : '';
  const [dismissedKey, setDismissedKey] = React.useState(() => {
    try { return localStorage.getItem(DISMISSED_KEY) ?? ''; } catch { return ''; }
  });
  const [visible, setVisible] = React.useState(false);
  const isDesktop = isDesktopApp();

  React.useEffect(() => {
    const syncDismissal = (event?: StorageEvent) => {
      if (!event || event.key === DISMISSED_KEY) {
        try { setDismissedKey(localStorage.getItem(DISMISSED_KEY) ?? ''); } catch { setDismissedKey(''); }
      }
    };
    window.addEventListener('storage', syncDismissal);
    return () => window.removeEventListener('storage', syncDismissal);
  }, []);

  React.useEffect(() => {
    if (!breakPhase || dismissedKey === phaseKey) { setVisible(false); return; }
    const showIfForeground = () => {
      if (document.visibilityState === 'visible') setVisible(true);
    };
    showIfForeground();
    document.addEventListener('visibilitychange', showIfForeground);
    return () => document.removeEventListener('visibilitychange', showIfForeground);
  }, [breakPhase, phaseKey, dismissedKey]);

  const leave = React.useCallback(() => {
    try { localStorage.setItem(DISMISSED_KEY, phaseKey); } catch { /* Current tab can still dismiss. */ }
    setDismissedKey(phaseKey);
    setVisible(false);
    if (isDesktop) void invoke('restore_main_window_after_break').catch(() => {});
  }, [phaseKey, isDesktop]);

  React.useEffect(() => {
    if (!isDesktop || breakPhase) return;
    void invoke('restore_main_window_after_break').catch(() => {});
  }, [isDesktop, breakPhase]);

  React.useEffect(() => {
    if (!visible) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') leave(); };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [visible, leave]);

  return <AnimatePresence>
    {visible && breakPhase && !timer.pendingRatingSession && <motion.div
      role="dialog" aria-modal="true" aria-labelledby="focus-break-title"
      data-break-immersive-overlay="true"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[10000] flex min-h-[100dvh] flex-col items-center justify-center gap-7 overflow-y-auto bg-[#090b10] px-6 py-10 text-center text-white"
    >
      <div className="flex h-20 w-20 items-center justify-center rounded-full border border-teal-300/20 bg-teal-300/10 text-teal-200"><Coffee className="h-9 w-9" /></div>
      <div className="max-w-lg">
        <p className="text-[11px] font-bold uppercase tracking-[.24em] text-teal-200/70">Karmyatra · Rest</p>
        <h2 id="focus-break-title" className="mt-3 font-serif text-3xl font-semibold sm:text-4xl">Take a breath</h2>
        <p className="mt-2 text-sm text-white/55">Focus block {Math.max(1, activeSession?.completedFocusCycles ?? activeSession?.round ?? 1)} is complete. Let your attention recover before the next one.</p>
      </div>
      <div className="font-mono text-6xl font-light tracking-tight text-teal-100 sm:text-7xl">{formatDigitalTimer(remainingSeconds)}</div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {activeSession?.status === 'running'
          ? <button type="button" onClick={timer.pauseTimer} className="rounded-xl bg-teal-200 px-5 py-3 text-sm font-semibold text-slate-950"><Pause className="mr-2 inline h-4 w-4" />Pause break</button>
          : <button type="button" onClick={timer.resumeTimer} className="rounded-xl bg-teal-200 px-5 py-3 text-sm font-semibold text-slate-950"><Play className="mr-2 inline h-4 w-4 fill-current" />Start break</button>}
        <button type="button" onClick={timer.skipPhase} className="rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white/80"><SkipForward className="mr-2 inline h-4 w-4" />Skip break</button>
        <button type="button" onClick={leave} className="rounded-xl px-4 py-3 text-sm text-white/55">Leave immersion</button>
      </div>
      <p className="text-[11px] text-white/35">Esc leaves this screen. Your timer keeps its saved time.</p>
    </motion.div>}
  </AnimatePresence>;
}
