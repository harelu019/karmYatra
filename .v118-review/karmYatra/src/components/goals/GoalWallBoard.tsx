import { PromiseScars } from '@/components/PromiseScars';
import { promiseHealLimit, promiseHealCount } from '@/utils/promiseHealing';
import { CommitmentCarousel } from './CommitmentCarousel';
import { useEffect, useMemo, useRef, useState, type PointerEvent as Pointer } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Expand, GripVertical } from 'lucide-react';
import { goalSize, packGoalWall, WALL_COLUMNS, type WallItem } from '../../utils/goalWall';

interface Drag {
  id: string; x: number; y: number; offsetX: number; offsetY: number;
  width: number; height: number; column: number; ids: string[]; inside: boolean;
  pointerId: number;
}
export function GoalWallBoard<T extends WallItem>({ goals, onExpand, onDrop, kind = 'goal' }: {
  goals: T[]; onExpand: (goal: T) => void; kind?: 'goal' | 'promise';
  onDrop: (ids: string[], placement: { goalId: string; column: number }) => Promise<void>;
}) {
  const board = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [saving, setSaving] = useState(false);
  const dragContext = useRef({ goals, base: packGoalWall(goals, undefined, kind), cell: 80, onDrop, kind });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    if (board.current) observer.observe(board.current);
    return () => observer.disconnect();
  }, []);
  const cell = width / WALL_COLUMNS;
  const goalMap = useMemo(() => new Map(goals.map(goal => [goal.id, goal])), [goals]);
  const base = useMemo(() => packGoalWall(goals, undefined, kind), [goals, kind]);
  dragContext.current = { goals, base, cell, onDrop, kind };
  useEffect(() => {
    if (dragRef.current && !goalMap.has(dragRef.current.id)) { dragRef.current = null; setDrag(null); }
  }, [goalMap]);
  const validDrag = drag && goalMap.has(drag.id) ? drag : null;
  const ordered = validDrag ? validDrag.ids.map(id => goalMap.get(id)!).filter(Boolean) : goals;
  const layout = validDrag?.inside ? packGoalWall(ordered, { id: validDrag.id, column: validDrag.column }, kind) : base;
  const cancel = () => { dragRef.current = null; setDrag(null); };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const start = (goal: T, event: Pointer<HTMLButtonElement>) => {
    if (saving || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    const rect = event.currentTarget.closest('article')!.getBoundingClientRect();
    const next: Drag = { id: goal.id, x: event.clientX, y: event.clientY, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, width: rect.width, height: rect.height, column: base.blocks.find(block => block.id === goal.id)?.x ?? 0, ids: goals.map(item => item.id), inside: true, pointerId: event.pointerId };
    dragRef.current = next; setDrag(next);
  };
  useEffect(() => {
    const update = (event: globalThis.PointerEvent) => {
      const current = dragRef.current;
      const { goals: currentGoals, base: currentBase, cell: currentCell, kind: currentKind } = dragContext.current;
      if (!current || current.pointerId !== event.pointerId || !board.current) return;
      const rect = board.current.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      const source = currentGoals.find(goal => goal.id === current.id);
      if (!source) return;
      const x = (event.clientX - rect.left) / currentCell;
      const y = (event.clientY - rect.top) / currentCell;
      const column = Math.max(0, Math.min(WALL_COLUMNS - goalSize(source, currentKind).width, Math.round((event.clientX - current.offsetX - rect.left) / currentCell)));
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
  const source = drag ? goalMap.get(drag.id) : undefined;
  return <div data-keyboard-primary tabIndex={-1} className="overflow-x-auto rounded-xl" aria-label={`${kind === 'goal' ? 'Goals' : 'Promises'} wall. Drag a block by its handle; press Escape to cancel.`}>
    <p id={`${kind}-wall-drag-help`} className="sr-only">Drag to place a block. Arrow left and right change its column. Arrow up and down change its priority. Escape cancels a drag.</p>
    <p className="mb-3 px-1 text-[10px] text-muted-foreground" role="status">{saving ? 'Saving your wall…' : 'Build your world, one commitment at a time. Drag a handle to rearrange.'}</p>
    <div ref={board} className="goal-cartesian relative min-w-[680px]" style={{ height: layout.rows * cell, backgroundSize: `${cell}px ${cell}px` }}>
      {layout.blocks.map(position => {
        const goal = goalMap.get(position.id)!;
        const completed = goal.status === 'completed';
        const broken = goal.status === 'broken';
        const risk = ['at-risk', 'off-track', 'medium'].includes(goal.health);
        const label = broken ? 'Broken' : completed ? 'Completed' : risk ? 'At risk' : 'On track';
        const area = position.width * position.height;
        const sizeRange = goal.term === 'long' ? { min: 16, max: 35, titleMin: 18, titleMax: 26, noteMin: 15, noteMax: 18 } : { min: 4, max: 12, titleMin: 14, titleMax: 19, noteMin: 13, noteMax: 16 };
        const sizeProgress = Math.max(0, Math.min(1, (area - sizeRange.min) / (sizeRange.max - sizeRange.min)));
        const titleStyle = { fontSize: `${sizeRange.titleMin + sizeProgress * (sizeRange.titleMax - sizeRange.titleMin)}px`, lineHeight: `${1.08 + sizeProgress * 0.16}` };
        const noteStyle = { marginTop: `${6 + sizeProgress * 10}px`, fontSize: `${sizeRange.noteMin + sizeProgress * (sizeRange.noteMax - sizeRange.noteMin)}px`, lineHeight: `${1.35 + sizeProgress * 0.15}` };
        const box = { left: position.x * cell + 5, top: position.y * cell + 5, width: position.width * cell - 10, height: position.height * cell - 10, opacity: drag?.id === goal.id ? 0 : 1 };
        return <article key={goal.id} data-goal-id={goal.id} style={box} data-wall-status={goal.status} className={`commitment-block group absolute flex flex-col justify-between overflow-hidden rounded-[var(--app-radius-item)] border p-3 transition-[left,top,width,height,opacity] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${broken ? 'commitment-block-broken border-zinc-500/40 bg-zinc-950 text-zinc-200' : completed ? 'border-emerald-500/40 bg-gradient-to-br from-emerald-500/20 via-card to-teal-500/10' : risk ? 'border-red-400/70 bg-gradient-to-br from-red-500/25 via-card to-orange-500/15 shadow-lg shadow-red-500/15' : 'border-amber-400/45 bg-gradient-to-br from-amber-400/20 via-card to-yellow-500/10'}`}>
          <div className="relative z-10 flex min-h-0 flex-1 flex-col"><div className="mb-1 flex h-6 shrink-0 items-center justify-end gap-1">
            <span className="mr-auto flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider opacity-70">{completed && <CheckCircle2 className="h-3 w-3" />}{goal.term === 'long' ? 'Long quest' : goal.type === 'stretch' ? 'Stretch quest' : kind === 'promise' ? 'Promise' : 'Short quest'}</span>
            <button type="button" data-keyboard-item={goal.id} onClick={() => onExpand(goal)} aria-label={`Expand ${goal.title}`} className="goal-expand-control rounded p-1 transition-opacity hover:bg-foreground/10"><Expand className="h-4 w-4" /></button>
            <button type="button" disabled={saving} aria-label={`Drag ${goal.title}`} aria-describedby={`${kind}-wall-drag-help`} onPointerDown={event => start(goal, event)} onKeyDown={event => {
              if (saving || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
              event.preventDefault();
              const ids = goals.map(item => item.id);
              let column = position.x;
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') column = Math.max(0, Math.min(WALL_COLUMNS - position.width, column + (event.key === 'ArrowLeft' ? -1 : 1)));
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
          </div>{!!goal.images?.length && <CommitmentCarousel images={goal.images} title={goal.title} broken={broken} className="mb-2 h-[38%] min-h-[72px] max-h-44" />}<h3 style={titleStyle} className="line-clamp-2 shrink-0 font-serif font-bold">{goal.title}</h3>{goal.description && <p style={noteStyle} className={`min-h-0 flex-1 overflow-hidden whitespace-pre-wrap ${broken ? 'text-zinc-400' : 'text-muted-foreground'}`}>{goal.description}</p>}</div>
          {goal.targetValue != null && goal.targetValue > 0 && <div role="progressbar" aria-label={`${goal.title} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, Math.max(0, (goal.currentValue ?? 0) / goal.targetValue * 100)))} className="relative z-10 mt-2 h-1 shrink-0 overflow-hidden rounded-full bg-foreground/10"><div className={`h-full rounded-full ${broken ? 'bg-zinc-500' : completed ? 'bg-emerald-400' : 'bg-amber-400'}`} style={{ width: `${Math.min(100, Math.max(0, (goal.currentValue ?? 0) / goal.targetValue * 100))}%` }} /></div>}
          <div className="relative z-10 mt-2 flex shrink-0 items-center justify-between gap-2 text-[10px] font-semibold"><span className={broken ? 'text-zinc-400' : completed ? 'text-emerald-700 dark:text-emerald-300' : risk ? 'text-red-700 dark:text-red-300' : 'text-amber-800 dark:text-amber-300'}>{label}</span>{goal.deadline && <span className={broken ? 'text-zinc-400' : 'text-muted-foreground'}>{goal.deadline}</span>}</div>
          {kind === 'promise' && <PromiseScars breakCount={goal.breakCount} broken={broken} />}
          {kind === 'promise' && promiseHealCount(goal) > 0 && <span className="relative z-10 mt-2 self-start rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">Healed {promiseHealCount(goal)}/{promiseHealLimit(goal)}</span>}
          {broken && kind !== 'promise' && <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full opacity-30" viewBox="0 0 200 200" preserveAspectRatio="none"><path d="M122 0 103 43 119 66 82 105 99 130 61 200 M119 66 158 84 200 73 M82 105 45 89 0 103 M99 130 140 157 132 200" fill="none" stroke="currentColor" strokeWidth="1.2" vectorEffect="non-scaling-stroke" /></svg>}
        </article>;
      })}
      {validDrag?.inside && (() => {
        const slot = layout.blocks.find(block => block.id === validDrag.id)!;
        return <div aria-hidden="true" className="pointer-events-none absolute rounded-xl border-2 border-dashed border-violet-300 bg-violet-400/20 shadow-inner transition-[left,top,width,height] duration-150 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none" style={{ left: slot.x * cell + 5, top: slot.y * cell + 5, width: slot.width * cell - 10, height: slot.height * cell - 10 }} />;
      })()}
    </div>
    {drag && source && createPortal(<div className="app-glass-surface pointer-events-none fixed z-[100] overflow-hidden rounded-xl border border-violet-300/70 bg-card/90 p-3 shadow-2xl shadow-black/40 surface-tint" style={{ left: drag.x - drag.offsetX, top: drag.y - drag.offsetY, width: drag.width, height: drag.height, transform: 'rotate(1.5deg)' }}><h3 className="font-serif text-lg font-bold">{source.title}</h3><p className="mt-2 text-xs text-muted-foreground">{source.description}</p></div>, document.body)}
  </div>;
}
