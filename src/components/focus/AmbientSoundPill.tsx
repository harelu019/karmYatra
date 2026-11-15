import { surfaceMotion } from '@/lib/uiMotion';
import { useEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { motion } from 'framer-motion';
import { Headphones } from 'lucide-react';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { FocusSoundController } from './FocusSoundController';

export function AmbientSoundPill({ immersive = false, kind = 'focus' }: { immersive?: boolean; kind?: 'focus' | 'break' }) {
  const timer = useFocusTimer();
  const resting = kind === 'break';
  const sound = resting ? timer.chillSound : timer.currentSound;
  const playing = resting ? timer.chillSoundPlaying : timer.soundPlaying;
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const returningFocus = useRef(false);
  const focusInPanel = useRef(false);
  const [open, setOpen] = useState(false);
  const cancelClose = () => { if (closeTimer.current) clearTimeout(closeTimer.current); };
  const show = () => { cancelClose(); setOpen(true); };
  const closeSoon = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      if (document.activeElement !== trigger.current && !content.current?.contains(document.activeElement)) setOpen(false);
    }, 140);
  };
  useEffect(() => () => cancelClose(), []);
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild><button ref={trigger} type="button" onMouseEnter={show} onMouseLeave={closeSoon} onFocus={() => { if (!returningFocus.current) show(); }} onBlur={closeSoon} onClick={event => { event.preventDefault(); show(); }} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); show(); requestAnimationFrame(() => content.current?.querySelector<HTMLButtonElement>('button')?.focus()); } }} className="focus-utility-pill" data-immersive={immersive || undefined}><Headphones className="h-3 w-3" />{playing ? sound.replace(/_/g, ' ') : 'Ambient sound'}</button></Popover.Trigger>
    <Popover.Portal>
      <Popover.Content aria-label="Ambient sound options" ref={content} side="top" align="center" sideOffset={10} collisionPadding={12} onMouseEnter={show} onMouseLeave={closeSoon} onFocusCapture={() => { focusInPanel.current = true; cancelClose(); }} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) focusInPanel.current = false; closeSoon(); }} onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => {
        event.preventDefault();
        if (focusInPanel.current) { returningFocus.current = true; trigger.current?.focus({ preventScroll: true }); queueMicrotask(() => { returningFocus.current = false; }); }
        focusInPanel.current = false;
      }} className={`app-popup-surface rounded-2xl z-[10012] w-[min(340px,calc(100vw-24px))] outline-none ${immersive ? 'dark focus-immersive-controls' : ''}`}>
        <motion.div {...surfaceMotion()} className="app-glass-surface max-h-[min(55dvh,var(--radix-popover-content-available-height))] overflow-y-auto rounded-2xl border border-border bg-card text-foreground shadow-2xl"><FocusSoundController canPlay={resting ? Boolean(timer.chill) : !timer.chill} currentSound={sound} isPlaying={playing} onSelectSound={resting ? timer.selectChillSound : timer.setCurrentSound} onTogglePlay={resting ? timer.toggleChillSound : timer.setSoundPlaying} preference={resting ? "chill" : undefined} /></motion.div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
