import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import type { CommitmentImage } from '@/utils/commitmentImages';
import { useImmersiveActive } from '@/hooks/useImmersiveActive';

/** Off-screen and reduced-motion carousels remain still; manual navigation always works. */
export function CommitmentCarousel({ images, title, broken = false, className = '' }: {
  images: CommitmentImage[]; title: string; broken?: boolean; className?: string;
}) {
  const { settings } = useSettings();
  const immersiveActive = useImmersiveActive();
  const root = useRef<HTMLDivElement>(null);
  const signature = images.map(image => image.id).join(':');
  const order = useMemo(() => {
    const ids = signature.split(':').filter(Boolean);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    return ids;
  }, [signature]);
  const [position, setPosition] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [foreground, setForeground] = useState(document.visibilityState === 'visible');
  const [systemReduced, setSystemReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const reduced = settings.reduceMotion || systemReduced;
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.1 });
    if (root.current) observer.observe(root.current);
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const motion = () => setSystemReduced(media.matches);
    const visibility = () => setForeground(document.visibilityState === 'visible');
    media.addEventListener('change', motion); document.addEventListener('visibilitychange', visibility);
    return () => { observer.disconnect(); media.removeEventListener('change', motion); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  useEffect(() => {
    if (images.length < 2 || paused || hovered || focused || reduced || !onScreen || !foreground || immersiveActive) return;
    const interval = window.setInterval(() => setPosition(value => value + 1), 7000);
    return () => window.clearInterval(interval);
  }, [images.length, paused, hovered, focused, reduced, onScreen, foreground, immersiveActive]);
  if (!images.length) return null;
  const currentId = order[((position % order.length) + order.length) % order.length];
  const current = Math.max(0, images.findIndex(image => image.id === currentId));
  const control = 'flex h-6 w-6 items-center justify-center rounded-full border border-white/25 bg-black/65 text-white transition-colors hover:bg-black/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';
  return <div ref={root} role="region" aria-roledescription="carousel" aria-label={`${title} images`} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }} className={`relative isolate shrink-0 overflow-hidden rounded-lg bg-transparent ${className}`}>
    {images.map((image, index) => <img key={image.id} src={image.src} alt={image.alt || `${title}, inspiration ${index + 1}`} aria-hidden={index !== current} loading="lazy" decoding="async" draggable={false} className={`absolute inset-0 h-full w-full object-contain ${reduced ? '' : 'transition-opacity duration-1000 ease-in-out'} ${index === current ? 'opacity-100' : 'opacity-0'} ${broken ? 'grayscale brightness-50' : ''}`} />)}
    {images.length > 1 && <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/60 to-transparent px-2 pb-2 pt-5">
      <span className="rounded-full bg-black/50 px-1.5 py-0.5 font-mono text-[9px] text-white/90" aria-live="off">{current + 1} / {images.length}</span>
      <div className="flex gap-1"><button type="button" aria-label={`Previous image for ${title}`} onClick={() => { setPosition(value => value - 1); setPaused(true); }} className={control}><ChevronLeft className="h-3.5 w-3.5" /></button>
        {!reduced && <button type="button" aria-label={`${paused ? 'Play' : 'Pause'} slideshow for ${title}`} onClick={() => setPaused(value => !value)} className={control}>{paused ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />}</button>}
        <button type="button" aria-label={`Next image for ${title}`} onClick={() => { setPosition(value => value + 1); setPaused(true); }} className={control}><ChevronRight className="h-3.5 w-3.5" /></button></div>
    </div>}
  </div>;
}
