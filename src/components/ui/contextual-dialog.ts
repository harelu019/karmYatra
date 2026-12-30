import { useCallback, useRef, type ForwardedRef } from 'react';
import { contextualPanelGeometry, type VerticalPanelSide } from '@/utils/contextualPanelGeometry';

export function useContextualDialog(ref: ForwardedRef<HTMLDivElement>, anchor: HTMLElement | null | undefined, preferredSide?: VerticalPanelSide) {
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
      // Include visibilityProperty so anchors hidden via `visibility: hidden` (like the
      // untracked reminder after opening its modal) fall back cleanly to viewport centering.
      const rect = trigger?.isConnected && !clipped && trigger.checkVisibility?.({ visibilityProperty: true }) !== false
        ? trigger.getBoundingClientRect() : null;
      const width = viewport?.width ?? window.innerWidth;
      node.style.setProperty('--contextual-width', `${Math.max(1, width - (width < 640 ? 16 : 24))}px`);
      const geometry = contextualPanelGeometry(rect, {
        left: viewport?.offsetLeft ?? 0,
        top: viewport?.offsetTop ?? 0,
        width,
        height: viewport?.height ?? window.innerHeight,
      }, {
        width: node.offsetWidth,
        height: Math.max(node.offsetHeight, node.scrollHeight + node.offsetHeight - node.clientHeight),
      }, preferredSide);
      node.dataset.contextualSide = geometry.side ?? preferredSide ?? 'center';
      node.style.setProperty('--contextual-left', `${geometry.left}px`);
      node.style.setProperty('--contextual-top', `${geometry.top}px`);
      node.style.setProperty('--contextual-translate', '0px 0px');
      node.style.setProperty('--contextual-height', `${geometry.maxHeight}px`);
      node.style.setProperty('--contextual-marker', `${geometry.marker}px`);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(position); };
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !node.contains(event.target)) schedule();
    };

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
        window.addEventListener('scroll', onScroll, { capture: true, passive: true });
        viewport?.addEventListener('resize', schedule);
        viewport?.addEventListener('scroll', schedule);
        stopPositioning = () => {
          resize.disconnect();
          children.disconnect();
          intersection?.disconnect();
          window.removeEventListener('resize', schedule);
          window.removeEventListener('scroll', onScroll, true);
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
  }, [anchor, preferredSide, ref]);
}
