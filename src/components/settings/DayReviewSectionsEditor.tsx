import { useEffect, useRef, useState } from 'react';
import { Reorder, useDragControls } from 'framer-motion';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { DAY_REVIEW_SECTIONS, MIN_DAY_REVIEW_SECTIONS, type DayReviewSection } from '@/utils/dayReviewSections';
import { Button } from '@/components/ui/button';

const sections = Object.keys(DAY_REVIEW_SECTIONS) as DayReviewSection[];

function SectionRow({ id, index, count, onMove, onRemove, onDragEnd }: {
  id: DayReviewSection; index: number; count: number;
  onMove: (offset: number) => void; onRemove: () => void; onDragEnd: () => void;
}) {
  const controls = useDragControls();
  const name = DAY_REVIEW_SECTIONS[id];
  return <Reorder.Item value={id} dragListener={false} dragControls={controls} onDragEnd={onDragEnd}
    className="relative flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5">
    <button type="button" aria-label={'Drag to reorder ' + name} className="touch-none cursor-grab rounded p-2 text-muted-foreground focus-visible:outline-ring"
      onPointerDown={(event) => { if (event.button === 0) controls.start(event); }}><GripVertical aria-hidden="true" className="size-4" /></button>
    <span className="mr-auto text-xs font-medium">{name}</span>
    <Button type="button" size="icon" variant="ghost" disabled={index === 0} aria-label={'Move ' + name + ' up'} onClick={() => onMove(-1)}><ArrowUp aria-hidden="true" /></Button>
    <Button type="button" size="icon" variant="ghost" disabled={index === count - 1} aria-label={'Move ' + name + ' down'} onClick={() => onMove(1)}><ArrowDown aria-hidden="true" /></Button>
    <Button type="button" size="sm" variant="ghost" disabled={count <= MIN_DAY_REVIEW_SECTIONS} aria-label={'Hide ' + name} onClick={onRemove}>Hide</Button>
  </Reorder.Item>;
}

export function DayReviewSectionsEditor({ value, onChange }: { value: DayReviewSection[]; onChange: (sections: DayReviewSection[]) => void }) {
  const [order, setOrder] = useState(value);
  const current = useRef(value);
  const valueKey = value.join(':');
  useEffect(() => { current.current = value; setOrder(value); }, [valueKey]);
  const preview = (next: DayReviewSection[]) => { current.current = next; setOrder(next); };
  const commit = (next: DayReviewSection[]) => {
    preview(next);
    if (next.join(':') !== valueKey) onChange(next);
  };
  const hidden = sections.filter((id) => !order.includes(id));

  return <div className="min-w-0 flex-1 space-y-2">
    <Reorder.Group as="ol" axis="y" values={order} onReorder={preview} className="space-y-1" aria-label="Visible Day Closure sections">
      {order.map((id, index) => <SectionRow key={id} id={id} index={index} count={order.length}
        onDragEnd={() => commit(current.current)} onRemove={() => commit(order.filter((item) => item !== id))}
        onMove={(offset) => {
          const next = [...order];
          [next[index], next[index + offset]] = [next[index + offset], next[index]];
          commit(next);
        }} />)}
    </Reorder.Group>
    {hidden.length > 0 && <div className="flex flex-wrap gap-1.5">
      {hidden.map((id) => <Button key={id} type="button" size="sm" variant="outline" onClick={() => commit([...order, id])}>+ {DAY_REVIEW_SECTIONS[id]}</Button>)}
    </div>}
  </div>;
}
