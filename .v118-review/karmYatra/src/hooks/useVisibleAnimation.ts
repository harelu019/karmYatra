import { useEffect, useRef, useState } from 'react';

// Loading decorations share one observer and visibility listener, with no timers.
const watchers = new Map<Element, { visible: boolean; notify: (active: boolean) => void }>();
let observer: IntersectionObserver | undefined;
function refresh() {
  const foreground = document.visibilityState !== 'hidden';
  watchers.forEach(watcher => watcher.notify(foreground && watcher.visible));
}
export function useVisibleAnimation<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (!watchers.size) {
      document.addEventListener('visibilitychange', refresh);
      if (typeof IntersectionObserver !== 'undefined') observer = new IntersectionObserver(entries => {
        entries.forEach(entry => { const watcher = watchers.get(entry.target); if (watcher) watcher.visible = entry.isIntersecting; });
        refresh();
      });
    }
    watchers.set(element, { visible: !observer, notify: setActive });
    observer?.observe(element);
    refresh();
    return () => {
      observer?.unobserve(element);
      watchers.delete(element);
      if (!watchers.size) {
        observer?.disconnect(); observer = undefined;
        document.removeEventListener('visibilitychange', refresh);
      }
    };
  }, []);
  return { ref, active };
}
