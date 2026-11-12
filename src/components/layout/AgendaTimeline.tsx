import type { ActiveChill, ChillSession } from '@/types/chill';
import * as React from 'react';
import { calendarFocusBlocks } from '@/utils/calendarFocusBlocks';
import type { FocusSession } from '@/types/focus';
import { useSettings } from '@/context/SettingsContext';
import { Bell } from 'lucide-react';
import { useWallClock } from '@/hooks/useWallClock';
import type { SegmentTask } from '@/types/tasks';
import type { CalendarEvent } from '@/hooks/useCalendarEvents';
import type { TimeSegment } from '@/types/habits';

const minute = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
const label = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const MIME = 'application/x-karmyatra-task';

export function AgendaTimeline({ tasks, events, segments, sessions, chillSessions, activeChill, dateId, onFocusChoose, onChillChoose, onChillOpen, onChoose, onSchedule, onDragTask }: {
  sessions: FocusSession[]; chillSessions: ChillSession[]; activeChill: ActiveChill | null; dateId: string;
  onChillChoose: (session: ChillSession) => void; onChillOpen: () => void; onFocusChoose: (session: FocusSession) => void;
  tasks: SegmentTask[]; events: CalendarEvent[]; segments: TimeSegment[];
  onChoose: (task: SegmentTask) => void;
  onSchedule: (id: string, time: string) => void;
  onDragTask: (event: React.DragEvent, task: SegmentTask) => void;
}) {
  const { settings } = useSettings();
  const now = new Date(useWallClock(60_000));
  const scroll = React.useRef<HTMLDivElement>(null);
  const grid = React.useRef<HTMLDivElement>(null);
  const [preview, setPreview] = React.useState<number | null>(null);
  const [dragId, setDragId] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = Math.max(0, new Date().getHours() * 60 - 90);
    const clear = () => { setPreview(null); setDragId(null); };
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => { window.removeEventListener('dragend', clear); window.removeEventListener('drop', clear); };
  }, []);
  const blocks = [
    ...tasks.filter(t => t.scheduledTime).map(task => ({ id: task.id, title: task.title, start: minute(task.scheduledTime!), duration: task.estimatedMinutes || 30, task, kind: 'task', chill: undefined, session: undefined as FocusSession | undefined })),
    ...events.filter(e => !e.isAllDay).map(e => ({ id: `event:${e.id}`, title: e.title, start: minute(e.startTime), duration: minute(e.endTime) - minute(e.startTime), task: undefined, kind: 'event', chill: undefined, session: undefined as FocusSession | undefined })),
    ...calendarFocusBlocks(sessions, dateId, chillSessions, activeChill, now.getTime()).map(block => ({ ...block, task: undefined })),
  ].filter(b => Number.isFinite(b.start) && b.start >= 0 && b.start < 1440)
    .map(b => ({ ...b, end: Math.min(1440, b.start + Math.max(3, Number.isFinite(b.duration) ? b.duration : 30)) }))
    .sort((a, b) => a.start - b.start);
  // Divide overlapping blocks into lanes so titles remain selectable.
  const positioned: (typeof blocks[number] & { lane: number; lanes: number })[] = [];
  let group: typeof positioned = [], groupEnd = 0;
  const finish = () => { const lanes = Math.max(1, ...group.map(b => b.lane + 1)); group.forEach(b => { b.lanes = lanes; positioned.push(b); }); group = []; };
  for (const block of blocks) {
    if (group.length && block.start >= groupEnd) finish();
    const occupied = new Set(group.filter(b => b.end > block.start).map(b => b.lane));
    let lane = 0; while (occupied.has(lane)) lane++;
    if (!group.length) groupEnd = block.end; else groupEnd = Math.max(groupEnd, block.end);
    group.push({ ...block, lane, lanes: 1 });
  }
  finish();
  const dropMinute = (y: number) => Math.min(1425, Math.max(0, Math.round((y - (grid.current?.getBoundingClientRect().top ?? y)) / 15) * 15));
  const duration = Math.max(15, tasks.find(task => task.id === dragId)?.estimatedMinutes || 30);
  return <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3" onDragOver={event => {
    if (!event.dataTransfer.types.includes(MIME) && !event.dataTransfer.types.includes('text/plain')) return;
    event.preventDefault(); event.dataTransfer.dropEffect = 'move';
    setPreview(dropMinute(event.clientY));
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientY < bounds.top + 40) event.currentTarget.scrollTop -= 15;
    else if (event.clientY > bounds.bottom - 40) event.currentTarget.scrollTop += 15;
  }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPreview(null); }} onDrop={event => {
    event.preventDefault();
    const id = event.dataTransfer.getData(MIME) || event.dataTransfer.getData('text/plain');
    onSchedule(id, label(dropMinute(event.clientY))); setPreview(null);
  }}>
    <div ref={grid} className="relative ml-11 h-[1440px] border-l border-border/60">
      {Array.from({ length: 24 }, (_, hour) => <div key={hour} className="pointer-events-none absolute inset-x-0 h-[60px] border-t border-border/60" style={{ top: hour * 60 }}><time className="absolute -left-11 -top-1.5 w-9 text-right font-mono text-[10px] text-muted-foreground">{label(hour * 60)}</time><div className="absolute inset-x-0 top-[30px] border-t border-dashed border-border/25" /></div>)}
      {settings.sleepBlockEnabled && (() => {
        const a = minute(settings.sleepBlockStart), b = minute(settings.sleepBlockEnd);
        const ranges = b <= a ? [[0, b], [a, 1440]] : [[a, b]];
        return ranges.filter(([from, to]) => Number.isFinite(from) && to > from).map(([from, to], index) => <div key={`sleep:${index}`} className="pointer-events-none absolute inset-x-0 overflow-hidden border-y border-indigo-500/20 bg-indigo-500/10 px-1 text-[10px] font-semibold text-muted-foreground" style={{ top: from, height: to - from }}>Sleep</div>);
      })()}
      {segments.map(block => { const start = minute(block.startTime), end = block.endsNextDay ? 1440 : minute(block.endTime); return Number.isFinite(start) && end > start ? <div key={block.id} className="pointer-events-none absolute inset-x-0 overflow-hidden border-l-2 border-emerald-500/40 bg-emerald-500/5 px-1 text-[9px] text-emerald-700 dark:text-emerald-300" style={{ top: start, height: end - start }}>{block.name}</div> : null; })}
      {positioned.map(block => {
        const style = { top: block.start, height: block.end - block.start - 1, left: `${block.lane / block.lanes * 100}%`, width: `${100 / block.lanes}%` };
        const cls = 'absolute z-10 overflow-hidden rounded-md border px-1.5 py-1 text-left text-[10px] font-semibold leading-tight';
        const content = <><span className="block truncate font-mono opacity-70">{label(Math.floor(block.start))}{block.task?.reminderEnabled && <Bell className="ml-1 inline h-2.5 w-2.5" aria-label="Reminder enabled" />}</span><span className="block truncate font-semibold">{block.title}</span></>;
        return block.task ? <button key={block.id} type="button" style={style} draggable={block.task.status === 'pending'} onDragStart={event => { setDragId(block.id); onDragTask(event, block.task!); }} onClick={() => onChoose(block.task!)} title={`${label(Math.floor(block.start))} · ${block.title}`} className={`${cls} cursor-grab border-primary/35 bg-popover text-foreground shadow-sm hover:border-primary active:cursor-grabbing`}>{content}</button> : block.chill || block.kind === 'chill-running' ? <button key={block.id} type="button" style={style} onClick={() => block.chill ? onChillChoose(block.chill) : onChillOpen()} aria-label={`${block.title} at ${label(Math.floor(block.start))}`} className={`${cls} border-teal-600/45 bg-teal-100 text-teal-900 hover:border-teal-600 dark:bg-teal-950 dark:text-teal-200 ${block.kind === 'chill-running' ? 'border-dashed' : ''}`}>{content}</button> : block.session ? <button key={block.id} type="button" style={style} onClick={() => onFocusChoose(block.session!)} title={`${label(Math.floor(block.start))} · ${block.title}`} className={`${cls} border-amber-500/40 bg-popover text-amber-800 hover:border-amber-500 dark:text-amber-200`}>{content}</button> : <div key={block.id} style={style} title={block.title} className={`${cls} ${block.kind === 'break' ? 'border-slate-400/30 bg-popover text-muted-foreground' : 'border-sky-500/30 bg-popover text-sky-700 dark:text-sky-300'}`}>{content}</div>;
      })}
      {preview !== null && <div className="pointer-events-none absolute inset-x-0 z-30 rounded-lg border-2 border-dashed border-primary bg-primary/15 p-1.5 text-[11px] font-bold text-primary" style={{ top: preview, height: Math.min(duration, 1440 - preview) }}>Drop at {label(preview)}</div>}
      <div className="pointer-events-none absolute inset-x-0 z-20 border-t border-rose-500" style={{ top: now.getHours() * 60 + now.getMinutes() }}><span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-rose-500" /></div>
    </div>
  </div>;
}
