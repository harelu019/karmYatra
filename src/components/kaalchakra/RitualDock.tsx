import { useActivityDay } from '@/hooks/useActivityDay';
import * as React from 'react';
import { motion, useMotionValue } from 'framer-motion';
import { ArrowUp, Check, RotateCcw, X } from 'lucide-react';
import { assertTodayRitual } from '@/utils/kaalchakra';

export function RitualDock({ todayId, state, targetRef, onPrepare, onReturnToday, onReset, onHover }: {
  todayId: string; state: 'ready' | 'prepared' | 'closed' | 'pending' | 'unavailable'; targetRef: React.RefObject<HTMLButtonElement>;
  onPrepare: (dateId: string) => void; onReturnToday: () => void; onReset?: () => void; onHover: (hover: boolean) => void;
}) {
  const { boundaryHour } = useActivityDay();
  const x = useMotionValue(0), y = useMotionValue(0);
  const pointer = React.useRef<{ id: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = React.useState(false), [message, setMessage] = React.useState('');
  const hoverRef = React.useRef(onHover); hoverRef.current = onHover;
  const cancel = React.useCallback(() => { pointer.current = null; setDragging(false); x.set(0); y.set(0); hoverRef.current(false); }, [x, y]);
  React.useEffect(() => { cancel(); return () => { pointer.current = null; hoverRef.current(false); }; }, [todayId, state, cancel]);
  React.useEffect(() => { const blur = () => cancel(); window.addEventListener('blur', blur); return () => window.removeEventListener('blur', blur); }, [cancel]);
  const overToday = (clientX: number, clientY: number) => {
    const rect = targetRef.current?.getBoundingClientRect();
    return Boolean(rect && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom);
  };
  const prepare = () => {
    try { assertTodayRitual(todayId, new Date(), boundaryHour); setMessage('Today is prepared. Complete your evening review to save the cross.'); onPrepare(todayId); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Please return to today.'); }
  };
  return <div className="kc-ritual-dock" data-dragging={dragging}>
    <motion.button type="button" aria-label="Drag the cross onto today, or press to cross today" disabled={state !== 'ready'} style={{ x, y }} className="kc-cross-token" data-dragging={dragging}
      onClick={event => { if (event.detail === 0 && state === 'ready') prepare(); }}
      onPointerDown={event => {
        if (state !== 'ready' || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }; setDragging(true); setMessage('Only today accepts this cross.');
      }}
      onPointerMove={event => { const start = pointer.current; if (!start || start.id !== event.pointerId) return; x.set(event.clientX - start.x); y.set(event.clientY - start.y); onHover(overToday(event.clientX, event.clientY)); }}
      onPointerUp={event => { if (pointer.current?.id !== event.pointerId) return; const valid = overToday(event.clientX, event.clientY); cancel(); if (valid) prepare(); else setMessage('Place the cross on today only. Use Return to today to bring it into view.'); }}
      onPointerCancel={cancel} onLostPointerCapture={() => { if (pointer.current) cancel(); }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancel(); } }}>
      {state === 'closed' ? <Check className="h-6 w-6" /> : <X className="h-7 w-7" strokeWidth={1.5} />}
    </motion.button>
    {state === 'ready' && <button type="button" onClick={prepare} className="kc-secondary">Cross today</button>}
    {state === 'prepared' && onReset && <button type="button" onClick={onReset} className="kc-secondary gap-2"><RotateCcw className="h-3.5 w-3.5" />Remove cross</button>}
    {state !== 'ready' && <span className="text-xs text-muted-foreground">{state === 'prepared' ? 'Cross chosen · saved with your review' : state === 'closed' ? 'Your cross is saved' : state === 'pending' ? 'Review waiting to save' : 'Only today can be crossed'}</span>}
    <button type="button" onClick={onReturnToday} className="kc-icon-button" aria-label={state === 'unavailable' ? 'Return to reviewed day' : 'Return to today'}><ArrowUp className="h-4 w-4" /></button>
    <span className="sr-only" role="status" aria-live="polite">{message}</span>
  </div>;
}
