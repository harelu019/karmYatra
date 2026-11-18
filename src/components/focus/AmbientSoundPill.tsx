import { useEffect, useRef, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Headphones } from 'lucide-react';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { FocusSoundController } from './FocusSoundController';
import { ImmersivePopover } from './ImmersivePopover';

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
  const controller = <FocusSoundController canPlay={resting ? Boolean(timer.chill) : !timer.chill} currentSound={sound} isPlaying={playing} onSelectSound={resting ? timer.selectChillSound : timer.setCurrentSound} onTogglePlay={resting ? timer.toggleChillSound : timer.setSoundPlaying} preference={resting ? "chill" : undefined} />;
  if (immersive) return <ImmersivePopover label="Ambient sound options" trigger={<><Headphones className="h-3 w-3" />{playing ? sound.replace(/_/g, ' ') : 'Ambient sound'}</>}>
    {controller}
  </ImmersivePopover>;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><button ref={trigger} type="button" onMouseEnter={show} onMouseLeave={closeSoon} onFocus={() => { if (!returningFocus.current) show(); }} onBlur={closeSoon} onClick={event => { event.preventDefault(); show(); }} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); show(); requestAnimationFrame(() => content.current?.querySelector<HTMLButtonElement>('button')?.focus()); } }} className="focus-utility-pill"><Headphones className="h-3 w-3" />{playing ? sound.replace(/_/g, ' ') : 'Ambient sound'}</button></PopoverTrigger>
    <PopoverContent aria-label="Ambient sound options" ref={content} side="top" align="center" sideOffset={10} collisionPadding={12} onMouseEnter={show} onMouseLeave={closeSoon} onFocusCapture={() => { focusInPanel.current = true; cancelClose(); }} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) focusInPanel.current = false; closeSoon(); }} onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => {
        event.preventDefault();
        if (focusInPanel.current) { returningFocus.current = true; trigger.current?.focus({ preventScroll: true }); queueMicrotask(() => { returningFocus.current = false; }); }
        focusInPanel.current = false;
      }} className="z-[10012] w-[min(340px,calc(100vw-24px))] p-0">
      <div className="max-h-[min(55dvh,var(--radix-popover-content-available-height))] overflow-y-auto">{controller}</div>
    </PopoverContent>
  </Popover>;
}
