import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CalendarClock, ExternalLink, X } from 'lucide-react';
import { format } from 'date-fns';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'wouter';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useSettings } from '@/context/SettingsContext';
import { openKeyboardOverlay, shortcutHint, useShortcutHints } from '@/hooks/useKeyboardShortcuts';
import { TODAY_AGENDA_CLOSED } from '@/utils/todayAgendaDrop';

const CompactDay = lazy(async () => ({ default: (await import('@/pages/schedule')).ScheduleWorkspace }));

export function TodayAgenda() {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<{ id: string }>();
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { todayId } = useActivityDay();
  const { settings } = useSettings();
  const showHints = useShortcutHints(settings);
  const hint = showHints ? shortcutHint(settings, 'quickSchedule') : '';
  const prefersReduced = useReducedMotion();
  const reduced = settings.reduceMotion || prefersReduced;
  const [, navigate] = useLocation();

  function close(restore = false) {
    setOpen(false);
    setRequest(undefined);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    const show = (event: Event) => {
      const id = (event as CustomEvent<{ taskId?: string }>).detail?.taskId;
      setRequest(id ? { id } : undefined);
      setOpen(true);
    };
    window.addEventListener('karmyatra:open-today-agenda', show);
    return () => window.removeEventListener('karmyatra:open-today-agenda', show);
  }, []);

  useEffect(() => {
    const toggle = () => {
      if (open) close(true);
      else {
        setOpen(true);
        requestAnimationFrame(() => panel.current?.querySelector<HTMLButtonElement>('[data-quick-close]')?.focus());
      }
    };
    window.addEventListener('karmyatra:toggle-today-agenda', toggle);
    return () => window.removeEventListener('karmyatra:toggle-today-agenda', toggle);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const current = panel.current;
    if (current) current.inert = false;
    document.documentElement.dataset.todayAgendaOpen = 'true';
    return () => {
      if (current) current.inert = true;
      delete document.documentElement.dataset.todayAgendaOpen;
      window.dispatchEvent(new Event(TODAY_AGENDA_CLOSED));
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let outsideTimer: ReturnType<typeof setTimeout> | undefined;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || openKeyboardOverlay()) return;
      close(Boolean(panel.current?.contains(document.activeElement)));
    };
    const outside = (event: MouseEvent) => {
      if (openKeyboardOverlay() || (event.target instanceof Node &&
        (panel.current?.contains(event.target) || trigger.current?.contains(event.target)))) return;
      clearTimeout(outsideTimer);
      outsideTimer = setTimeout(() => {
        if (!event.defaultPrevented && !openKeyboardOverlay()) close();
      }, 0);
    };
    window.addEventListener('keydown', escape);
    window.addEventListener('click', outside, true);
    return () => {
      clearTimeout(outsideTimer);
      window.removeEventListener('keydown', escape);
      window.removeEventListener('click', outside, true);
    };
  }, [open]);

  return <>
    <button ref={trigger} type="button" onClick={() => open ? close() : setOpen(true)} aria-expanded={open}
      aria-controls="today-agenda" aria-label="Today’s schedule" aria-keyshortcuts={hint || undefined} title={hint ? `Today’s schedule · ${hint}` : 'Today’s schedule'}
      className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/40 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
      <CalendarClock className="size-4" aria-hidden="true" />
    </button>
    {createPortal(<AnimatePresence initial={false}>
      {open && <motion.aside id="today-agenda" ref={panel} aria-label="Today’s quick schedule"
        initial={{ opacity: 0, x: reduced ? 0 : 16 }} animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: reduced ? 0 : 12, pointerEvents: 'none' }}
        transition={{ duration: reduced ? 0 : .18, ease: [0.22, 1, 0.36, 1] }}
        className="app-popup-surface fixed right-2 top-16 z-[45] flex h-[min(780px,calc(100dvh-5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-popover shadow-xl sm:right-4">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/60 px-3 py-3">
          <div><h2 className="text-sm font-bold">Today’s schedule</h2>
            <p className="mt-1 text-xs text-muted-foreground">{format(new Date(`${todayId}T12:00:00`), 'EEEE, MMMM d')}</p>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => { close(); navigate(`/schedule?date=${todayId}`); }} aria-label="Open full schedule"
              title="Open full schedule" className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><ExternalLink className="size-4" aria-hidden="true" /></button>
            <button type="button" data-quick-close onClick={() => close(true)} aria-label="Close schedule"
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" aria-hidden="true" /></button>
          </div>
        </div>
        <Suspense fallback={<p className="p-4 text-sm text-muted-foreground" role="status">Loading schedule…</p>}>
          <CompactDay quickDateId={todayId} taskRequest={request} onQuickNavigate={close} />
        </Suspense>
      </motion.aside>}
    </AnimatePresence>, document.querySelector('.lumina-app-frame') ?? document.body)}
  </>;
}
