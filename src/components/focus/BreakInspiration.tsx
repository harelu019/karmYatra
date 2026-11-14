import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, ImagePlus, Settings2, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { prepareCommitmentImage, normalizeCommitmentImages, type CommitmentImage } from '@/utils/commitmentImages';
import { toast } from '@/lib/toast';

type Inspiration = { images: CommitmentImage[]; quote: string };
const CHANGED = 'karmyatra:break-inspiration';
function read(key: string): Inspiration {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    return { images: normalizeCommitmentImages(data.images), quote: typeof data.quote === 'string' ? data.quote.slice(0, 600) : '' };
  } catch { return { images: [], quote: '' }; }
}
function useInspiration() {
  const { user } = useAuth();
  const key = `karmyatra:break-inspiration:v1:${user?.uid ?? 'signed-out'}`;
  const [stored, setStored] = useState(() => ({ key, value: read(key) }));
  const currentKey = useRef(key); currentKey.current = key;
  const value = stored.key === key ? stored.value : read(key);
  useEffect(() => {
    const refresh = () => setStored({ key, value: read(key) });
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) refresh(); };
    refresh(); window.addEventListener(CHANGED, refresh); window.addEventListener('storage', storage);
    return () => { window.removeEventListener(CHANGED, refresh); window.removeEventListener('storage', storage); };
  }, [key]);
  const save = (next: Inspiration) => {
    if (currentKey.current !== key) return false;
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setStored({ key, value: next }); window.dispatchEvent(new Event(CHANGED)); return true;
    } catch { toast.error('Could not save break inspiration. Device storage may be full.'); return false; }
  };
  return { value, save, key };
}

export function BreakInspirationSettings() {
  const { value, save, key } = useInspiration();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(value); latest.current = value;
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger asChild><button type="button" className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"><Settings2 className="h-4 w-4" />Break inspiration</button></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-[10030] bg-black/60" />
      <Dialog.Content className="app-popup-surface fixed left-1/2 top-1/2 z-[10031] max-h-[90dvh] w-[min(94vw,600px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl border border-border bg-card p-6 text-foreground shadow-2xl">
        <div className="flex items-start justify-between gap-4"><div><Dialog.Title className="font-serif text-2xl font-semibold">A moment to recharge</Dialog.Title><Dialog.Description className="mt-2 text-sm text-muted-foreground">Add 1–3 pictures, a quote, or both. They appear beside your timer only during immersive breaks. Saved on this device for your account.</Dialog.Description></div><Dialog.Close aria-label="Close break settings" className="rounded-full p-2 hover:bg-muted"><X className="h-4 w-4" /></Dialog.Close></div>
        <div className="mt-6 grid grid-cols-3 gap-3">{value.images.map(image => <div key={image.id} className="relative aspect-square overflow-hidden rounded-2xl border border-border"><img src={image.src} alt={image.alt} className="h-full w-full object-cover" /><button disabled={busy} type="button" onClick={() => save({ ...value, images: value.images.filter(item => item.id !== image.id) })} aria-label={`Remove ${image.alt || 'picture'}`} className="absolute right-1 top-1 rounded-full bg-black/70 p-1.5 text-white"><X className="h-3.5 w-3.5" /></button></div>)}
        {value.images.length < 3 && <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/40 bg-primary/5 text-center text-xs font-semibold text-primary ${busy ? 'pointer-events-none opacity-50' : 'hover:bg-primary/10'}`}><ImagePlus className="h-6 w-6" />{busy ? 'Preparing…' : 'Add pictures'}<input disabled={busy} type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" onChange={async event => {
          const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = '';
          if (!files.length) return;
          setError('');
          if (files.length > 3 - value.images.length) { setError(`Choose at most ${3 - value.images.length} more pictures.`); return; }
          setBusy(true);
          try {
            const images: CommitmentImage[] = [];
            for (const file of files) images.push(await prepareCommitmentImage(file));
            save({ ...latest.current, images: [...latest.current.images, ...images].slice(0, 3) });
          } catch (cause) { setError(cause instanceof Error ? cause.message : 'These pictures could not be prepared.'); }
          finally { setBusy(false); }
        }} /></label>}</div>
        {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
        <label className="mt-6 block text-sm font-semibold">Your break quote<textarea key={key} value={value.quote} maxLength={600} onChange={event => save({ ...value, quote: event.target.value })} placeholder="Rest is part of the work." rows={4} className="mt-2 w-full resize-y rounded-2xl border border-border bg-background/50 p-3 text-sm font-medium outline-none focus:border-primary" /></label>
        <p className="mt-2 text-xs text-muted-foreground">{value.quote.length}/600 · Images are compressed for offline use. Remove all pictures and clear the quote to restore the usual break view.</p>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function ImmersiveBreakLayout({ resting, children }: { resting: boolean; children: React.ReactNode }) {
  const { value } = useInspiration();
  const { settings } = useSettings();
  const reduced = useReducedMotion() || settings.reduceMotion;
  const enabled = resting && Boolean(value.images.length || value.quote.trim());
  const [expanded, setExpanded] = useState(true);
  const [index, setIndex] = useState(0);
  useEffect(() => { if (!resting) setExpanded(true); }, [resting]);
  useEffect(() => {
    setIndex(0);
    if (!enabled || reduced || value.images.length < 2) return;
    const id = window.setInterval(() => { if (!document.hidden) setIndex(current => (current + 1) % value.images.length); }, 12000);
    return () => window.clearInterval(id);
  }, [enabled, reduced, value.images.length]);
  const image = value.images[index % Math.max(1, value.images.length)];
  return <div className="flex min-h-0 flex-1 flex-col">
    {enabled && <div className="flex shrink-0 justify-end px-4 pt-2 sm:px-8">
      <button type="button" onClick={() => setExpanded(current => !current)} aria-expanded={expanded} aria-controls="break-inspiration-panel" className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
        {expanded ? 'Hide inspiration' : 'Show inspiration'} {expanded ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </button>
    </div>}
    <div data-inspiration={enabled && expanded} className="immersive-break-layout flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
    <div className="immersive-break-timer flex min-h-[260px] flex-1 flex-col">{children}</div>
    {enabled && <aside id="break-inspiration-panel" aria-label="Break inspiration" aria-hidden={!expanded} className={`shrink-0 overflow-hidden ${reduced ? '' : 'transition-[width,max-height,opacity] duration-500 ease-in-out'} ${expanded ? 'max-h-[1000px] opacity-100 md:w-[42%]' : 'max-h-0 opacity-0 md:w-0'} md:min-w-0 md:max-h-none`}>
      <div className="flex min-h-[220px] flex-col justify-center gap-6 px-6 pb-6 md:h-full md:py-8 md:pr-10">
      {image && <div className="relative min-h-[180px] flex-1 overflow-hidden rounded-3xl border border-white/10 bg-white/5 md:max-h-[65dvh]">
        <AnimatePresence initial={false}>{<motion.img key={image.id} src={image.src} alt={image.alt} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .8 }} className="absolute inset-0 h-full w-full object-contain" />}</AnimatePresence>
      </div>}
      {value.quote.trim() && <blockquote className="whitespace-pre-wrap break-words font-serif text-[clamp(18px,2.4vw,30px)] font-semibold leading-relaxed text-white/90">{value.quote}</blockquote>}
      </div>
    </aside>}
    </div>
  </div>;
}
