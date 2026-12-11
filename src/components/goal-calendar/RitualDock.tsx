import { useActivityDay } from '@/hooks/useActivityDay';
import * as React from 'react';
import { RotateCcw, X } from 'lucide-react';
import { assertTodayRitual } from '@/utils/goalCalendar';

export function RitualDock({ todayId, state, targetRef, onPrepare, onReset, onHover }: {
  todayId: string; state: 'ready' | 'prepared' | 'closed' | 'pending' | 'unavailable'; targetRef: React.RefObject<HTMLButtonElement>;
  onPrepare: (dateId: string) => void; onReset?: () => void; onHover: (hover: boolean) => void;
}) {
  const { boundaryHour } = useActivityDay();
  const tokenRef = React.useRef<HTMLButtonElement>(null);
  const pointer = React.useRef<{ id: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = React.useState(false), [message, setMessage] = React.useState('');
  const hoverRef = React.useRef(onHover); hoverRef.current = onHover;
  const resetTokenTransform = () => {
    if (tokenRef.current) tokenRef.current.style.transform = '';
  };
  const cancel = React.useCallback(() => { pointer.current = null; setDragging(false); resetTokenTransform(); hoverRef.current(false); }, []);
  React.useEffect(() => { cancel(); return () => { pointer.current = null; hoverRef.current(false); }; }, [todayId, state, cancel]);
  React.useEffect(() => { const blur = () => cancel(); window.addEventListener('blur', blur); return () => window.removeEventListener('blur', blur); }, [cancel]);
  const overToday = (clientX: number, clientY: number) => {
    const rect = targetRef.current?.getBoundingClientRect();
    return Boolean(rect && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom);
  };
  const prepare = () => {
    try { assertTodayRitual(todayId, new Date(), boundaryHour); setMessage('Cross selected.'); onPrepare(todayId); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Please return to today.'); }
  };
  if (state !== 'ready' && state !== 'prepared') return null;
  return <div className="kc-ritual-dock" data-dragging={dragging}>
    {state === 'ready' && <button ref={tokenRef} type="button" aria-label="Drag the cross onto today, or press to cross today" title="Cross today" className="kc-cross-token" data-dragging={dragging}
      onClick={event => { if (event.detail === 0 && state === 'ready') prepare(); }}
      onPointerDown={event => {
        if (state !== 'ready' || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }; setDragging(true); setMessage('Only today accepts this cross.');
      }}
      onPointerMove={event => {
        const start = pointer.current;
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (tokenRef.current) tokenRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        onHover(overToday(event.clientX, event.clientY));
      }}
      onPointerUp={event => {
        const start = pointer.current;
        if (!start || start.id !== event.pointerId) return;
        const tapped = Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6;
        const valid = overToday(event.clientX, event.clientY);
        cancel();
        if (valid || tapped) prepare();
        else setMessage('Place the cross on today.');
      }}
      onPointerCancel={cancel} onLostPointerCapture={() => { if (pointer.current) cancel(); }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancel(); } }}>
      <X className="h-5 w-5" strokeWidth={1.5} />
    </button>}
    {state === 'prepared' && onReset && <button type="button" onClick={onReset} className="kc-cross-token" aria-label="Remove selected cross" title="Remove cross"><RotateCcw className="h-4 w-4" /></button>}
    <span className="sr-only" role="status" aria-live="polite">{message}</span>
  </div>;
}
