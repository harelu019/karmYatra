import { useEffect, useRef, useState } from 'react';
import { optimisticTaskOrder, taskOrderHasSettled } from '@/utils/optimisticTaskOrder';

type PendingOrder = { ids: string[]; baseline: string[]; phase: 'dragging' | 'saving' | 'confirmed' };

/** Keep one optimistic order through drop, persistence and the matching snapshot. */
export function useTaskReorder<T extends { id: string }>(items: readonly T[], scope?: string) {
  const [pending, setPending] = useState<PendingOrder | null>(null);
  const latest = useRef(pending);
  const generation = useRef(0);
  const latestItems = useRef(items);
  latestItems.current = items;

  function update(next: PendingOrder | null) {
    latest.current = next;
    setPending(next);
  }

  useEffect(() => {
    update(null);
    return () => { generation.current += 1; latest.current = null; };
  }, [scope]);

  useEffect(() => {
    if (pending?.phase === 'confirmed' && taskOrderHasSettled(items.map((item) => item.id), pending.baseline, pending.ids)) update(null);
  }, [items, pending]);

  return {
    items: optimisticTaskOrder(items, pending?.ids ?? null),
    busy: pending?.phase === 'saving' || pending?.phase === 'confirmed',
    reorder(ids: string[]) {
      if (latest.current && latest.current.phase !== 'dragging') return;
      update({ ids, baseline: latest.current?.baseline ?? latestItems.current.map((item) => item.id), phase: 'dragging' });
    },
    cancel() {
      if (latest.current?.phase === 'dragging') update(null);
    },
    async commit(save: (ids: string[], baseline: string[]) => Promise<boolean | void>) {
      const current = latest.current;
      if (!current || current.phase !== 'dragging') return;
      if (current.ids.every((id, index) => id === current.baseline[index])) { update(null); return; }
      const scopeAtStart = generation.current;
      update({ ...current, phase: 'saving' });
      try {
        const saved = await save(current.ids, current.baseline);
        if (generation.current === scopeAtStart) update(saved === false ? null : { ...current, phase: 'confirmed' });
      } catch (error) {
        if (generation.current === scopeAtStart) update(null);
        throw error;
      }
    },
  };
}
