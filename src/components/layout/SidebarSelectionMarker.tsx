import { useLayoutEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

/** Follow the row, while anchoring the marker to the panel rather than its inset list. */
export function SidebarSelectionMarker({ route, collapsed, reduceMotion }: { route: string; collapsed: boolean; reduceMotion: boolean }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState({ top: 0, visible: false });
  const reduced = usePrefersReducedMotion() || reduceMotion;
  useLayoutEffect(() => {
    const panel = marker.current?.parentElement;
    const navigation = panel?.querySelector<HTMLElement>('.sidebar-navigation');
    if (!panel || !navigation) return;
    const update = () => {
      const row = panel.querySelector<HTMLElement>('.sidebar-link[aria-current="page"]');
      const bounds = panel.getBoundingClientRect();
      if (!row || !bounds.height) { setPosition(current => current.visible ? { ...current, visible: false } : current); return; }
      const collapsedAncestor = row.closest<HTMLElement>('[data-state="closed"], [aria-hidden="true"]');
      if (collapsedAncestor) {
        setPosition(current => current.visible ? { ...current, visible: false } : current);
        return;
      }
      const rect = row.getBoundingClientRect();
      if (rect.height < 1) {
        setPosition(current => current.visible ? { ...current, visible: false } : current);
        return;
      }
      const viewport = row.closest('.sidebar-navigation') ? navigation.getBoundingClientRect() : bounds;
      const visible = rect.top + rect.height / 2 >= viewport.top && rect.top + rect.height / 2 <= viewport.bottom;
      const top = rect.top - bounds.top + (rect.height - 19) / 2;
      setPosition(current => current.top === top && current.visible === visible ? current : { top, visible });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    observer.observe(navigation);
    navigation.querySelectorAll<HTMLElement>('[data-state]').forEach((node) => observer.observe(node));
    const mutationObserver = new MutationObserver(update);
    mutationObserver.observe(navigation, { attributes: true, subtree: true, attributeFilter: ['data-state', 'aria-expanded', 'aria-hidden'] });
    navigation.addEventListener('scroll', update, { passive: true });
    navigation.addEventListener('transitionend', update);
    return () => {
      observer.disconnect();
      mutationObserver.disconnect();
      navigation.removeEventListener('scroll', update);
      navigation.removeEventListener('transitionend', update);
    };
  }, [route, collapsed]);
  return (
    <span
      ref={marker}
      aria-hidden="true"
      style={{
        top: 0,
        transform: `translateY(${position.top}px)`,
        opacity: position.visible ? 1 : 0,
      }}
      className={`pointer-events-none absolute left-0 z-20 h-[19px] w-[3px] rounded-r-full bg-primary ${reduced ? '' : 'transition-[transform,opacity] duration-200 ease-[cubic-bezier(.2,.8,.2,1)]'}`}
    />
  );
}
