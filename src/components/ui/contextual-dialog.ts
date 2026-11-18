import { useCallback, useRef, type ForwardedRef } from 'react';
import { contextualPanelGeometry } from '@/utils/contextualPanelGeometry';

export function useContextualDialog(ref: ForwardedRef<HTMLDivElement>, anchor: HTMLElement | null | undefined) {
  const cleanup = useRef<() => void>();
  return useCallback((node: HTMLDivElement | null) => {
    cleanup.current?.();
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
    if (!node) return;

    const active = document.activeElement;
    const trigger = anchor ?? (active instanceof HTMLElement &&
      node.id && active.getAttribute('aria-controls') === node.id ? active : null);
    const viewport = window.visualViewport;
    let frame = 0;
    let clipped = false;
    let stopPositioning: (() => void) | undefined;

    const position = () => {
      frame = 0;
      if (node.dataset.state !== 'open') return;
      const rect = trigger?.isConnected && !clipped && trigger.checkVisibility?.() !== false
        ? trigger.getBoundingClientRect() : null;
      const geometry = contextualPanelGeometry(rect, {
        left: viewport?.offsetLeft ?? 0,
        top: viewport?.offsetTop ?? 0,
        width: viewport?.width ?? window.innerWidth,
        height: viewport?.height ?? window.innerHeight,
      }, {
        width: node.offsetWidth,
        height: Math.max(node.offsetHeight, node.scrollHeight + node.offsetHeight - node.clientHeight),
      });
      node.dataset.contextualSide = geometry.side ?? 'center';
      node.style.setProperty('--contextual-left', `${geometry.left}px`);
      node.style.setProperty('--contextual-top', `${geometry.top}px`);
      node.style.setProperty('--contextual-height', `${geometry.maxHeight}px`);
      node.style.setProperty('--contextual-width', `max(1px, ${(viewport?.width ?? window.innerWidth) - 24}px)`);
      node.style.setProperty('--overlay-marker-x', `${geometry.marker}px`);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(position); };

    const sync = () => {
      if (node.dataset.state !== 'open') {
        stopPositioning?.();
        stopPositioning = undefined;
      } else if (!stopPositioning) {
        position();
        const resize = new ResizeObserver(schedule);
        const observeContent = () => {
          resize.disconnect();
          resize.observe(node);
          if (trigger) resize.observe(trigger);
          for (const child of node.children) resize.observe(child);
        };
        observeContent();
        const children = new MutationObserver(() => { observeContent(); schedule(); });
        children.observe(node, { childList: true });
        const intersection = trigger && new IntersectionObserver(([entry]) => {
          clipped = !entry.isIntersecting;
          schedule();
        });
        if (trigger && intersection) intersection.observe(trigger);
        window.addEventListener('resize', schedule);
        window.addEventListener('scroll', schedule, { capture: true, passive: true });
        viewport?.addEventListener('resize', schedule);
        viewport?.addEventListener('scroll', schedule);
        stopPositioning = () => {
          resize.disconnect();
          children.disconnect();
          intersection?.disconnect();
          window.removeEventListener('resize', schedule);
          window.removeEventListener('scroll', schedule, true);
          viewport?.removeEventListener('resize', schedule);
          viewport?.removeEventListener('scroll', schedule);
          cancelAnimationFrame(frame);
          frame = 0;
          clipped = false;
        };
      }
    };
    const state = new MutationObserver(sync);
    state.observe(node, { attributes: true, attributeFilter: ['data-state'] });
    sync();
    cleanup.current = () => {
      state.disconnect();
      stopPositioning?.();
    };
  }, [anchor, ref]);
}
