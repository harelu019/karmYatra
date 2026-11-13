import { useEffect, useRef, useState } from 'react';
import { Clock3, GripVertical, Pencil, Save, Scissors, Copy, ArrowRight, Settings2, ListChecks } from 'lucide-react';
import type { TimeSegment } from '@/types/habits';
import type { CSSProperties } from 'react';

const DAY_MINUTES = 1440;
const SNAP_MINUTES = 5;

function minutes(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

function clock(value: number): string {
  const wrapped = ((value % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

function duration(segment: TimeSegment): number {
  const start = minutes(segment.startTime);
  const end = minutes(segment.endTime);
  return Math.max(SNAP_MINUTES, (segment.endsNextDay || end <= start ? DAY_MINUTES : 0) + end - start);
}

/** Match the card's rendered bounds when packing it with other timeline tiles. */
export function segmentTimelineBounds(segment: TimeSegment, hourHeight: number) {
  const start = minutes(segment.startTime);
  const length = duration(segment);
  return segmentBounds(start, length, hourHeight);
}

function segmentBounds(start: number, length: number, hourHeight: number) {
  const remaining = (DAY_MINUTES - start) / 60 * hourHeight;
  const inset = Math.min(3, remaining / 2);
  return { top: start / 60 * hourHeight + inset, height: Math.min(Math.max(34, Math.min(length, DAY_MINUTES - start) / 60 * hourHeight - 6), remaining - inset) };
}

type Gesture = { pointerId: number; y: number; start: number; length: number; mode: 'move' | 'resize-start' | 'resize-end' };

interface Props {
  segment: TimeSegment;
  hourHeight: number;
  interactive: boolean;
  onEdit: () => void;
  onChange: (updates: Partial<TimeSegment>) => Promise<void>;
  onAction: (action: 'duplicate' | 'split' | 'tomorrow' | 'template' | 'track') => void;
  children?: React.ReactNode;
  goalTitles?: string[];
  horizontalStyle?: CSSProperties;
}

export function ScheduleSegmentCard({ segment, hourHeight, interactive, onEdit, onChange, onAction, goalTitles = [], children, horizontalStyle }: Props) {
  const [preview, setPreview] = useState<{ start: number; length: number } | null>(null);
  const previewRef = useRef<{ start: number; length: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const start = preview?.start ?? minutes(segment.startTime);
  const length = preview?.length ?? duration(segment);

  useEffect(() => { previewRef.current = null; setPreview(null); }, [segment.startTime, segment.endTime, segment.endsNextDay]);

  function showPreview(value: { start: number; length: number } | null) {
    previewRef.current = value;
    setPreview(value);
  }

  function begin(event: React.PointerEvent<HTMLButtonElement>, mode: Gesture['mode']) {
    if (!interactive || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { pointerId: event.pointerId, y: event.clientY, start: minutes(segment.startTime), length: duration(segment), mode };
    setMenuOpen(false);
  }

  function update(event: React.PointerEvent<HTMLButtonElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const delta = Math.round(((event.clientY - active.y) / hourHeight * 60) / SNAP_MINUTES) * SNAP_MINUTES;
    if (active.mode === 'move') {
      showPreview({ start: Math.max(0, Math.min(DAY_MINUTES - SNAP_MINUTES, active.start + delta)), length: active.length });
    } else if (active.mode === 'resize-start') {
      const end = active.start + active.length;
      const nextStart = Math.max(0, end - DAY_MINUTES, Math.min(DAY_MINUTES - SNAP_MINUTES, end - SNAP_MINUTES, active.start + delta));
      showPreview({ start: nextStart, length: end - nextStart });
    } else {
      showPreview({ start: active.start, length: Math.max(SNAP_MINUTES, Math.min(DAY_MINUTES, active.length + delta)) });
    }
  }

  function finish(event: React.PointerEvent<HTMLButtonElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.stopPropagation();
    gesture.current = null;
    const finalPreview = previewRef.current;
    if (!finalPreview || (finalPreview.start === active.start && finalPreview.length === active.length)) { showPreview(null); return; }
    const end = finalPreview.start + finalPreview.length;
    void onChange({ startTime: clock(finalPreview.start), endTime: clock(end), endsNextDay: end >= DAY_MINUTES }).finally(() => showPreview(null));
  }

  function nudge(delta: number) {
    const nextStart = Math.max(0, Math.min(DAY_MINUTES - SNAP_MINUTES, minutes(segment.startTime) + delta));
    const end = nextStart + duration(segment);
    void onChange({ startTime: clock(nextStart), endTime: clock(end), endsNextDay: end >= DAY_MINUTES });
  }

  return (
    <div
      className={`absolute rounded-2xl border border-amber-300/35 bg-amber-300/12 text-amber-100 shadow-sm surface-tint transition-[top,height,box-shadow,border-color] duration-75 ease-out hover:border-amber-300/60 hover:shadow-lg ${menuOpen ? 'z-30' : 'z-[2]'} ${interactive ? 'group' : ''}`}
      style={{ left: 8, right: 8, ...horizontalStyle, ...segmentBounds(start, length, hourHeight) }}
      onClick={(event) => event.stopPropagation()}
    >
      {interactive && <button type="button" aria-label={`Resize start of ${segment.name}`} title="Drag to change start time" onPointerDown={(event) => begin(event, 'resize-start')} onPointerMove={update} onPointerUp={finish} onPointerCancel={finish} className="absolute inset-x-1 top-0 z-10 flex h-2 touch-none cursor-ns-resize items-center justify-center rounded-t-xl hover:bg-amber-300/20"><span className="h-0.5 w-8 rounded-full bg-amber-200/40" /></button>}
      <div className="flex h-8 items-center gap-1 px-1.5">
        {interactive && <button type="button" aria-label={`Move ${segment.name}; arrow keys move by 5 minutes`} title="Drag to move · Arrow keys move by 5 minutes" onPointerDown={(event) => begin(event, 'move')} onPointerMove={update} onPointerUp={finish} onPointerCancel={finish} onKeyDown={(event) => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); nudge((event.key === 'ArrowUp' ? -1 : 1) * (event.shiftKey ? 60 : 5)); } }} className="flex h-6 w-6 shrink-0 touch-none items-center justify-center rounded-lg text-amber-200/70 transition hover:bg-amber-300/15 hover:text-amber-100 cursor-grab active:cursor-grabbing"><GripVertical className="h-3.5 w-3.5" /></button>}
        <button type="button" onClick={onEdit} className="min-w-0 flex-1 truncate text-left text-[11px] font-semibold hover:underline"><span className="mr-1.5 font-mono text-amber-200/70">{clock(start)}</span>{segment.name}</button>
        {interactive && <>
          {segment.habits.length > 0 && <button type="button" onClick={() => onAction('track')} aria-label={`Track habits in ${segment.name}`} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-amber-200/70 transition hover:bg-amber-300/15 hover:text-amber-100"><ListChecks className="h-3.5 w-3.5" /></button>}
          <button type="button" onClick={onEdit} aria-label={`Edit ${segment.name}`} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-amber-200/70 transition hover:bg-amber-300/15 hover:text-amber-100"><Pencil className="h-3 w-3" /></button>
          <button type="button" onClick={() => setMenuOpen((value) => !value)} aria-label={`More actions for ${segment.name}`} aria-expanded={menuOpen} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-amber-200/70 transition hover:bg-amber-300/15 hover:text-amber-100"><Settings2 className="h-3.5 w-3.5" /></button>
        </>}
      </div>
      {length >= 45 && <div className="px-2.5 text-[10px] text-amber-100/65"><Clock3 className="mr-1 inline h-3 w-3" />{clock(start)}–{clock(start + length)}{start + length >= DAY_MINUTES ? ' tomorrow' : ''}</div>}
      {length >= 65 && goalTitles.length > 0 && <div className="truncate px-2.5 text-[10px] text-amber-100/75" title={goalTitles.join(', ')}>Goals: {goalTitles.join(', ')}</div>}
      {length >= 65 && <div className="mt-1 space-y-1 overflow-hidden px-2 pb-4">{children}</div>}
      {interactive && <button type="button" aria-label={`Resize end of ${segment.name}`} title="Drag to change end time" onPointerDown={(event) => begin(event, 'resize-end')} onPointerMove={update} onPointerUp={finish} onPointerCancel={finish} className="absolute inset-x-1 bottom-0 flex h-3 touch-none cursor-ns-resize items-center justify-center rounded-b-xl hover:bg-amber-300/15"><span className="h-0.5 w-8 rounded-full bg-amber-200/50" /></button>}
      {menuOpen && <div className="absolute right-0 top-8 z-50 w-44 rounded-xl border border-border bg-popover p-1.5 text-foreground shadow-xl">
        {([['track', ListChecks, 'Track habits & tasks'], ['duplicate', Copy, 'Duplicate block'], ['split', Scissors, 'Split block'], ['tomorrow', ArrowRight, 'Move to tomorrow'], ['template', Save, 'Save as template']] as const).map(([action, Icon, label]) => <button key={action} type="button" onClick={() => { setMenuOpen(false); onAction(action); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[11px] font-semibold hover:bg-muted"><Icon className="h-3.5 w-3.5 text-primary" />{label}</button>)}
      </div>}
    </div>
  );
}
