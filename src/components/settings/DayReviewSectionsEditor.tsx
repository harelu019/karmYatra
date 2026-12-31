import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { DAY_REVIEW_SECTIONS, MIN_DAY_REVIEW_SECTIONS, type DayReviewSection } from '@/utils/dayReviewSections';
import { Button } from '@/components/ui/button';

const sections = Object.keys(DAY_REVIEW_SECTIONS) as DayReviewSection[];

function SectionRow({
  id,
  index,
  count,
  dragging,
  onMove,
  onRemove,
  onStartDrag,
}: {
  id: DayReviewSection;
  index: number;
  count: number;
  dragging: boolean;
  onMove: (offset: number) => void;
  onRemove: () => void;
  onStartDrag: (id: DayReviewSection, pointerId: number) => void;
}) {
  const name = DAY_REVIEW_SECTIONS[id];
  return (
    <li
      data-section-id={id}
      className={`relative flex flex-wrap items-center gap-1 rounded-lg border bg-card px-2 py-1.5 transition-[border-color,background-color] ${dragging ? 'border-primary/60 bg-primary/5 shadow-sm' : 'border-border'}`}
    >
      <button
        type="button"
        aria-label={'Drag to reorder ' + name}
        className="touch-none cursor-grab rounded p-2 text-muted-foreground focus-visible:outline-ring active:cursor-grabbing"
        onPointerDown={(event) => {
          if (event.button === 0) {
            event.preventDefault();
            onStartDrag(id, event.pointerId);
          }
        }}
      >
        <GripVertical aria-hidden="true" className="size-4" />
      </button>
      <span className="mr-auto text-xs font-medium">{name}</span>
      <Button type="button" size="icon" variant="ghost" disabled={index === 0} aria-label={'Move ' + name + ' up'} onClick={() => onMove(-1)}><ArrowUp aria-hidden="true" /></Button>
      <Button type="button" size="icon" variant="ghost" disabled={index === count - 1} aria-label={'Move ' + name + ' down'} onClick={() => onMove(1)}><ArrowDown aria-hidden="true" /></Button>
      <Button type="button" size="sm" variant="ghost" disabled={count <= MIN_DAY_REVIEW_SECTIONS} aria-label={'Hide ' + name} onClick={onRemove}>Hide</Button>
    </li>
  );
}

export function DayReviewSectionsEditor({ value, onChange }: { value: DayReviewSection[]; onChange: (sections: DayReviewSection[]) => void }) {
  const [order, setOrder] = useState(value);
  const [draggingId, setDraggingId] = useState<DayReviewSection | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const dragRef = useRef<{ id: DayReviewSection; pointerId: number } | null>(null);
  const current = useRef(value);
  const valueRef = useRef(value);
  valueRef.current = value;
  const valueKey = value.join(':');
  useEffect(() => {
    current.current = valueRef.current;
    setOrder(valueRef.current);
  }, [valueKey]);
  const preview = (next: DayReviewSection[]) => { current.current = next; setOrder(next); };
  const commit = (next: DayReviewSection[]) => {
    preview(next);
    if (next.join(':') !== valueKey) onChange(next);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const hidden = sections.filter((id) => !order.includes(id));

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId || !listRef.current) return;
      const items = Array.from(listRef.current.querySelectorAll<HTMLLIElement>('li[data-section-id]'));
      const currentOrder = current.current;
      const fromIndex = currentOrder.indexOf(drag.id);
      if (fromIndex < 0) return;

      let targetIndex = fromIndex;
      for (let i = 0; i < items.length; i++) {
        const rect = items[i].getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        if (event.clientY < midY) {
          targetIndex = i;
          break;
        }
        targetIndex = i;
      }
      if (targetIndex !== fromIndex) {
        const next = [...currentOrder];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(targetIndex, 0, moved);
        preview(next);
      }
    };

    const onUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragRef.current = null;
      setDraggingId(null);
      commitRef.current(current.current);
    };

    const onCancel = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragRef.current = null;
      setDraggingId(null);
      preview(valueRef.current);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, []);

  return (
    <div className="min-w-0 flex-1 space-y-2">
      <ol ref={listRef} className="space-y-1" aria-label="Visible Day Closure sections">
        {order.map((id, index) => (
          <SectionRow
            key={id}
            id={id}
            index={index}
            count={order.length}
            dragging={draggingId === id}
            onStartDrag={(sectionId, pointerId) => {
              dragRef.current = { id: sectionId, pointerId };
              setDraggingId(sectionId);
            }}
            onRemove={() => commit(order.filter((item) => item !== id))}
            onMove={(offset) => {
              const next = [...order];
              [next[index], next[index + offset]] = [next[index + offset], next[index]];
              commit(next);
            }}
          />
        ))}
      </ol>
      {hidden.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {hidden.map((id) => (
            <Button key={id} type="button" size="sm" variant="outline" onClick={() => commit([...order, id])}>
              + {DAY_REVIEW_SECTIONS[id]}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
