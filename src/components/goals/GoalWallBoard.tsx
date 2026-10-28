import { useEffect, useMemo, useRef, useState, type PointerEvent as Pointer } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { CheckCircle2, Expand, GripVertical } from 'lucide-react';
import type { Goal } from '../../types/goals';
import { goalSize, packGoalWall, WALL_COLUMNS } from '../../utils/goalWall';

interface Drag {
  id: string; x: number; y: number; offsetX: number; offsetY: number;
  width: number; height: number; column: number; ids: string[]; inside: boolean;
  pointerId: number;
}
export function GoalWallBoard({ goals, onExpand, onDrop }: {
  goals: Goal[]; onExpand: (goal: Goal) => void;
  onDrop: (ids: string[], placement: { goalId: string; column: number }) => Promise<void>;
}) {
  const board = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [saving, setSaving] = useState(false);
  const dragContext = useRef({ goals, base: packGoalWall(goals), cell: 80, onDrop });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    if (board.current) observer.observe(board.current);
    return () => observer.disconnect();
  }, []);
  const cell = width / WALL_COLUMNS;
  const base = useMemo(() => packGoalWall(goals), [goals]);
  dragContext.current = { goals, base, cell, onDrop };
  const ordered = drag ? drag.ids.map(id => goals.find(goal => goal.id === id)!).filter(Boolean) : goals;
  const layout = drag?.inside ? packGoalWall(ordered, { id: drag.id, column: drag.column }) : base;
  const cancel = () => { dragRef.current = null; setDrag(null); };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const start = (goal: Goal, event: Pointer<HTMLButtonElement>) => {
    if (saving || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    const rect = event.currentTarget.closest('article')!.getBoundingClientRect();
    const next: Drag = { id: goal.id, x: event.clientX, y: event.clientY, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, width: rect.width, height: rect.height, column: base.blocks.find(block => block.id === goal.id)?.x ?? 0, ids: goals.map(item => item.id), inside: true, pointerId: event.pointerId };
    dragRef.current = next; setDrag(next);
  };
  useEffect(() => {
    const update = (event: globalThis.PointerEvent) => {
      const current = dragRef.current;
      const { goals: currentGoals, base: currentBase, cell: currentCell } = dragContext.current;
      if (!current || current.pointerId !== event.pointerId || !board.current) return;
      const rect = board.current.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      const source = currentGoals.find(goal => goal.id === current.id);
      if (!source) return;
      const x = (event.clientX - rect.left) / currentCell;
      const y = (event.clientY - rect.top) / currentCell;
      const column = Math.max(0, Math.min(WALL_COLUMNS - goalSize(source).width, Math.round((event.clientX - current.offsetX - rect.left) / currentCell)));
      const candidates = currentBase.blocks.filter(block => block.id !== current.id && currentGoals.find(goal => goal.id === block.id)?.status === source.status);
      const target = candidates.sort((a, b) => Math.hypot(a.x + a.width / 2 - x, a.y + a.height / 2 - y) - Math.hypot(b.x + b.width / 2 - x, b.y + b.height / 2 - y))[0];
      const ids = currentGoals.filter(goal => goal.id !== current.id).map(goal => goal.id);
      if (target) ids.splice(ids.indexOf(target.id) + (y > target.y + target.height / 2 ? 1 : 0), 0, current.id);
      else ids.push(current.id);
      const next = { ...current, x: event.clientX, y: event.clientY, column, ids, inside };
      dragRef.current = next; setDrag(next);
      if (event.clientY < 70) window.scrollBy(0, -18);
      if (event.clientY > window.innerHeight - 70) window.scrollBy(0, 18);
      const viewport = board.current.parentElement;
      if (viewport) {
        const bounds = viewport.getBoundingClientRect();
        if (event.clientX < bounds.left + 35) viewport.scrollLeft -= 15;
        if (event.clientX > bounds.right - 35) viewport.scrollLeft += 15;
      }
    };
    const finish = async (event: globalThis.PointerEvent) => {
      update(event);
      const current = dragRef.current;
      if (!current || current.pointerId !== event.pointerId) return;
      if (!current.inside) { cancel(); return; }
      setSaving(true);
      try { await dragContext.current.onDrop(current.ids, { goalId: current.id, column: current.column }); }
      catch { /* The owner displays the persistence error and the saved layout returns. */ }
      finally { cancel(); setSaving(false); }
    };
    const cancelPointer = (event: globalThis.PointerEvent) => {
      if (dragRef.current?.pointerId === event.pointerId) cancel();
    };
    window.addEventListener('pointermove', update);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancelPointer);
    return () => {
      window.removeEventListener('pointermove', update);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', cancelPointer);
    };
  }, []);
  const source = drag ? goals.find(goal => goal.id === drag.id) : undefined;
  return <div className="overflow-x-auto rounded-xl" aria-label="Goal graph. Drag a block by its handle; press Escape to cancel.">
    <p id="goal-wall-drag-help" className="sr-only">Drag to place a block. Arrow left and right change its column. Arrow up and down change its priority. Escape cancels a drag.</p>
    <div ref={board} className="goal-cartesian relative min-w-[680px]" style={{ height: layout.rows * cell, backgroundSize: `${cell}px ${cell}px` }}>
      {layout.blocks.map(position => {
        const goal = goals.find(item => item.id === position.id)!;
        const completed = goal.status === 'completed';
        const risk = goal.health === 'at-risk';
        const area = position.width * position.height;
        const sizeRange = goal.term === 'long' ? { min: 16, max: 35, titleMin: 18, titleMax: 26, noteMin: 15, noteMax: 18 } : { min: 4, max: 12, titleMin: 14, titleMax: 19, noteMin: 13, noteMax: 16 };
        const sizeProgress = Math.max(0, Math.min(1, (area - sizeRange.min) / (sizeRange.max - sizeRange.min)));
        const titleStyle = { fontSize: `${sizeRange.titleMin + sizeProgress * (sizeRange.titleMax - sizeRange.titleMin)}px`, lineHeight: `${1.08 + sizeProgress * 0.16}` };
        const noteStyle = { marginTop: `${6 + sizeProgress * 10}px`, fontSize: `${sizeRange.noteMin + sizeProgress * (sizeRange.noteMax - sizeRange.noteMin)}px`, lineHeight: `${1.35 + sizeProgress * 0.15}` };
        const box = { left: position.x * cell + 5, top: position.y * cell + 5, width: position.width * cell - 10, height: position.height * cell - 10 };
        return <motion.article key={goal.id} layoutId={`goal-block-${goal.id}`} data-goal-id={goal.id} initial={false} animate={{ ...box, opacity: drag?.id === goal.id ? 0 : completed ? 0.7 : 1 }} transition={{ type: 'spring', stiffness: 290, damping: 32 }} className={`group absolute flex flex-col justify-between overflow-hidden rounded-xl border p-3 ${completed ? 'border-slate-500/40 bg-slate-900/65 text-slate-200' : risk ? 'border-red-400/70 bg-gradient-to-br from-red-500/25 via-card to-orange-500/15 shadow-lg shadow-red-500/15' : 'border-amber-400/45 bg-gradient-to-br from-amber-400/20 via-card to-yellow-500/10'}`}>
          <div className="flex min-h-0 flex-1 flex-col"><div className="mb-1 flex h-6 shrink-0 items-center justify-end gap-1">
            {completed && <CheckCircle2 className="mr-auto h-3.5 w-3.5" />}
            <button type="button" onClick={() => onExpand(goal)} aria-label={`Expand ${goal.title}`} className="goal-expand-control rounded p-1 transition-opacity hover:bg-foreground/10"><Expand className="h-4 w-4" /></button>
            <button type="button" disabled={saving} aria-label={`Drag ${goal.title}`} aria-describedby="goal-wall-drag-help" onPointerDown={event => start(goal, event)} onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
              event.preventDefault();
              const ids = goals.map(item => item.id);
              let column = position.x;
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') column = Math.max(0, Math.min(10 - position.width, column + (event.key === 'ArrowLeft' ? -1 : 1)));
              else {
                const siblings = goals.filter(item => item.status === goal.status);
                const other = siblings[siblings.findIndex(item => item.id === goal.id) + (event.key === 'ArrowUp' ? -1 : 1)];
                if (!other) return;
                const a = ids.indexOf(goal.id), b = ids.indexOf(other.id);
                [ids[a], ids[b]] = [ids[b], ids[a]];
              }
              setSaving(true);
              void onDrop(ids, { goalId: goal.id, column }).catch(() => {}).finally(() => setSaving(false));
            }} className="touch-none cursor-grab rounded p-1 text-muted-foreground hover:bg-foreground/10 active:cursor-grabbing"><GripVertical className="h-4 w-4" /></button>
          </div><h3 style={titleStyle} className="line-clamp-2 shrink-0 font-serif font-bold">{goal.title}</h3>{goal.description && <p style={noteStyle} className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap text-muted-foreground">{goal.description}</p>}</div>
          <p className={`mt-2 text-[10px] ${completed ? 'text-slate-400' : risk ? 'text-red-300' : 'text-amber-300'}`}>{completed ? 'Completed' : risk ? 'At risk' : 'On track'}</p>
        </motion.article>;
      })}
      {drag?.inside && (() => {
        const slot = layout.blocks.find(block => block.id === drag.id)!;
        return <motion.div aria-hidden="true" className="pointer-events-none absolute rounded-xl border-2 border-dashed border-violet-300 bg-violet-400/20 shadow-inner" animate={{ left: slot.x * cell + 5, top: slot.y * cell + 5, width: slot.width * cell - 10, height: slot.height * cell - 10 }} transition={{ type: 'spring', stiffness: 350, damping: 35 }} />;
      })()}
    </div>
    {drag && source && createPortal(<div className="pointer-events-none fixed z-[100] overflow-hidden rounded-xl border border-violet-300/70 bg-card/90 p-3 shadow-2xl shadow-black/40 backdrop-blur" style={{ left: drag.x - drag.offsetX, top: drag.y - drag.offsetY, width: drag.width, height: drag.height, transform: 'rotate(1.5deg)' }}><h3 className="font-serif text-lg font-bold">{source.title}</h3><p className="mt-2 text-xs text-muted-foreground">{source.description}</p></div>, document.body)}
  </div>;
}
