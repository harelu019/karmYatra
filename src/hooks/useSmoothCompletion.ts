import { useEffect, useRef, useState } from 'react';
import { toast } from '@/lib/toast';
import { CompletionQueue } from '@/lib/smoothCompletion';
import { fireConfettiAtElement, playCompletionChime } from '@/lib/confetti';

/** Keep persistence in the caller so recurrence, undo and focus links stay intact. */
export function useSmoothCompletion(scopeKey?: string) {
  const [completingTaskIds, setIds] = useState<Set<string>>(new Set());
  const [reopeningTaskIds, setReopeningIds] = useState<Set<string>>(new Set());
  const mounted = useRef(false);
  const queue = useRef<CompletionQueue>();
  if (!queue.current) queue.current = new CompletionQueue(
    () => { if (mounted.current) { setIds(queue.current!.ids()); setReopeningIds(queue.current!.reopeningIds()); } },
    (error) => { if (mounted.current) toast.error(error instanceof Error ? error.message : 'Could not save completion. Please try again.'); },
  );
  useEffect(() => {
    mounted.current = true;
    setIds(queue.current!.ids());
    setReopeningIds(queue.current!.reopeningIds());
    return () => { mounted.current = false; queue.current!.clear(); };
  }, [scopeKey]);

  return {
    completingTaskIds,
    reopeningTaskIds,
    isCompleting: (id: string) => completingTaskIds.has(id),
    isReopening: (id: string) => reopeningTaskIds.has(id),
    isSaving: (id: string) => queue.current!.isSaving(id),
    toggleCompletion: (id: string, completed: boolean, element: Element | null, commit: () => void | Promise<void>) => {
      if (queue.current!.toggle(id, completed, commit)) {
        fireConfettiAtElement(element);
        playCompletionChime();
      }
    },
  };
}
