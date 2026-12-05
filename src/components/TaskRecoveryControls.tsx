import { Suspense, lazy, useEffect, useState } from 'react';

const LazyTaskRecoveryDialog = lazy(() =>
  import('./TaskRecoveryDialog').then((module) => ({ default: module.TaskRecoveryDialog })),
);

export function TaskRecoveryControls() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = (event: Event) => {
      setOpener(event instanceof CustomEvent && event.detail instanceof HTMLElement ? event.detail : null);
      setOpen(true);
    };
    window.addEventListener('lumina_open_task_trash', show);
    return () => window.removeEventListener('lumina_open_task_trash', show);
  }, []);

  if (!open) return null;

  return (
    <Suspense fallback={null}>
      <LazyTaskRecoveryDialog open={open} onOpenChange={setOpen} opener={opener} />
    </Suspense>
  );
}
