import { UI_TRANSITION } from '@/lib/uiMotion';
import { useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/** Follow the row, while anchoring the marker to the panel rather than its inset list. */
export function SidebarSelectionMarker({ route, collapsed, reduceMotion }: { route: string; collapsed: boolean; reduceMotion: boolean }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState({ top: 0, visible: false });
  const reduced = useReducedMotion() || reduceMotion;
  useLayoutEffect(() => {
    const panel = marker.current?.parentElement;
    const navigation = panel?.querySelector<HTMLElement>('.sidebar-navigation');
    if (!panel || !navigation) return;
    const update = () => {
      const row = panel.querySelector<HTMLElement>('.sidebar-link[aria-current="page"]');
      const bounds = panel.getBoundingClientRect();
      if (!row || !bounds.height) { setPosition(current => current.visible ? { ...current, visible: false } : current); return; }
      const rect = row.getBoundingClientRect();
      const viewport = row.closest('.sidebar-navigation') ? navigation.getBoundingClientRect() : bounds;
      const visible = rect.top + rect.height / 2 >= viewport.top && rect.top + rect.height / 2 <= viewport.bottom;
      const top = rect.top - bounds.top + (rect.height - 19) / 2;
      setPosition(current => current.top === top && current.visible === visible ? current : { top, visible });
    };
    update();
    const observer = new ResizeObserver(update); observer.observe(panel); observer.observe(navigation);
    navigation.addEventListener('scroll', update, { passive: true });
    return () => { observer.disconnect(); navigation.removeEventListener('scroll', update); };
  }, [route, collapsed]);
  return <motion.span ref={marker} aria-hidden="true" initial={false} style={{ top: 0 }} animate={{ y: position.top, opacity: position.visible ? 1 : 0 }} transition={{ ...UI_TRANSITION, duration: reduced ? 0 : UI_TRANSITION.duration }} className="pointer-events-none absolute left-0 z-20 h-[19px] w-[3px] rounded-r-full bg-primary" />;
}
