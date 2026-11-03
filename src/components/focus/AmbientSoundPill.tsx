import { useId, useRef, useState } from 'react';
import { Headphones } from 'lucide-react';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { FocusSoundController } from './FocusSoundController';

export function AmbientSoundPill({ immersive = false }: { immersive?: boolean }) {
  const timer = useFocusTimer();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  return <div ref={root} onMouseEnter={() => setOpen(true)} onMouseLeave={() => { if (!root.current?.contains(document.activeElement)) setOpen(false); }} onFocusCapture={() => setOpen(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); } }} className="relative mx-auto w-fit">
    {open && <div id={id} className={`absolute bottom-full left-1/2 z-30 w-[min(340px,calc(100vw-32px))] -translate-x-1/2 pb-3 ${immersive ? 'dark' : ''}`}><div className="max-h-[55dvh] overflow-y-auto rounded-2xl border border-border bg-card text-foreground shadow-2xl"><FocusSoundController currentSound={timer.currentSound} isPlaying={timer.soundPlaying} onSelectSound={timer.setCurrentSound} onTogglePlay={timer.setSoundPlaying} /></div></div>}
    <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(true)} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] transition-colors ${immersive ? 'border-white/10 text-white/35 hover:text-white/70' : 'border-border/50 text-muted-foreground hover:text-foreground'}`}><Headphones className="h-3 w-3" />{timer.soundPlaying ? timer.currentSound.replace(/_/g, ' ') : 'Ambient sound'}</button>
  </div>;
}
