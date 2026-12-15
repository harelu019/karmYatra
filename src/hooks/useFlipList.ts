import { useCallback, useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from '@/lib/confetti';

interface RectSnapshot {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Lightweight compositor-only FLIP transition controller for dynamic lists/grids
 * (e.g. tasks sliding smoothly from pending to completed while siblings reflow).
 * Disabled cleanly under reduce-motion or performance-mode.
 */
export function useFlipList<T extends HTMLElement = HTMLElement>(dependencyKey: string) {
  const containerRef = useRef<T | null>(null);
  const previousRectsRef = useRef<Map<string, RectSnapshot> | null>(null);
  const previousStatusesRef = useRef<Map<string, string>>(new Map());
  const activeAnimationsRef = useRef<Map<HTMLElement, () => void>>(new Map());

  const captureSnapshot = useCallback(() => {
    const root = containerRef.current;
    if (!root || typeof window === 'undefined') return;
    if (prefersReducedMotion() || document.documentElement.classList.contains('performance-mode')) {
      previousRectsRef.current = null;
      return;
    }

    const rects = new Map<string, RectSnapshot>();
    const statuses = new Map<string, string>();
    root.querySelectorAll<HTMLElement>('[data-flip-id]').forEach((el) => {
      const id = el.dataset.flipId;
      if (!id) return;
      const box = el.getBoundingClientRect();
      if (box.width <= 0 && box.height <= 0) return;
      rects.set(id, { left: box.left, top: box.top, width: box.width, height: box.height });
      statuses.set(id, el.dataset.flipGroup ?? '');
    });
    previousRectsRef.current = rects;
    previousStatusesRef.current = statuses;
  }, []);

  useLayoutEffect(() => {
    const prevRects = previousRectsRef.current;
    previousRectsRef.current = null;
    const root = containerRef.current;
    if (!root || !prevRects || prevRects.size === 0) return;
    if (prefersReducedMotion() || document.documentElement.classList.contains('performance-mode')) return;

    const elements = Array.from(root.querySelectorAll<HTMLElement>('[data-flip-id]'));
    const pendingAnimations: Array<{
      el: HTMLElement;
      dx: number;
      dy: number;
      sx: number;
      sy: number;
      movedGroup: boolean;
    }> = [];

    for (const el of elements) {
      const id = el.dataset.flipId;
      if (!id) continue;
      const before = prevRects.get(id);
      if (!before) continue;

      // Cancel any running transition cleanly before measuring destination rect.
      activeAnimationsRef.current.get(el)?.();

      const after = el.getBoundingClientRect();
      if (after.width <= 0 || after.height <= 0) continue;

      const dx = before.left - after.left;
      const dy = before.top - after.top;
      const sx = before.width / after.width;
      const sy = before.height / after.height;
      const movedGroup = (previousStatusesRef.current.get(id) ?? '') !== (el.dataset.flipGroup ?? '');

      const hasDelta =
        Math.abs(dx) > 0.75 ||
        Math.abs(dy) > 0.75 ||
        Math.abs(sx - 1) > 0.02 ||
        Math.abs(sy - 1) > 0.02;

      if (!hasDelta && !movedGroup) continue;
      pendingAnimations.push({ el, dx, dy, sx, sy, movedGroup });
    }

    if (pendingAnimations.length === 0) return;

    // 1. Apply inverse transform synchronously before first paint (First -> Last -> Invert).
    for (const item of pendingAnimations) {
      const { el, dx, dy, sx, sy, movedGroup } = item;
      el.style.transition = 'none';
      el.style.transformOrigin = 'top left';
      el.style.willChange = 'transform, opacity';
      el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      if (movedGroup) {
        el.style.opacity = '0.86';
        el.style.zIndex = '4';
      }
    }

    // Force style recalc once so browser latches initial inverted transform.
    void root.offsetHeight;

    // 2. Play on compositor in the next frame.
    const raf = window.requestAnimationFrame(() => {
      for (const { el, movedGroup } of pendingAnimations) {
        const duration = movedGroup ? 320 : 250;
        el.style.transition = `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(duration * 0.8)}ms ease`;
        el.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
        if (movedGroup) {
          el.style.opacity = '1';
        }

        let cleaned = false;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          el.removeEventListener('transitionend', onEnd);
          window.clearTimeout(fallbackTimer);
          el.style.transition = '';
          el.style.transform = '';
          el.style.transformOrigin = '';
          el.style.willChange = '';
          el.style.opacity = '';
          el.style.zIndex = '';
          activeAnimationsRef.current.delete(el);
        };
        const onEnd = (event: TransitionEvent) => {
          if (event.target === el && event.propertyName === 'transform') cleanup();
        };
        const fallbackTimer = window.setTimeout(cleanup, duration + 90);
        el.addEventListener('transitionend', onEnd);
        activeAnimationsRef.current.set(el, cleanup);
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [dependencyKey]);

  return { containerRef, captureSnapshot };
}
