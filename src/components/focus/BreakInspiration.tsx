import { deviceStateStorage } from '@/lib/storage/deviceState';
import { shortcutHint, useShortcutHints } from '@/hooks/useKeyboardShortcuts';
import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Copy, ImagePlus, Settings2, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { prepareCommitmentImage, type CommitmentImage } from '@/utils/commitmentImages';
import {
  OPEN_INSPIRATION_EVENT, TOGGLE_IMMERSIVE_INSPIRATION_EVENT, BREAK_INSPIRATION_CHANGED_EVENT,
  breakInspirationStorageKey,
  hasInspirationContent,
  readBreakInspiration,
  resolveActiveInspirationScope,
  type BreakInspirationData,
  type BreakInspirationScope,
  type BreakType,
} from '@/utils/breakInspiration';
import { toast } from '@/lib/toast';

function readFromStorage(key: string): BreakInspirationData {
  try {
    return readBreakInspiration(deviceStateStorage.getItem(key));
  } catch {
    return { images: [], quote: '' };
  }
}

function useInspiration(scope: BreakInspirationScope) {
  const { user } = useAuth();
  const key = breakInspirationStorageKey(user?.uid, scope);
  const [stored, setStored] = useState(() => ({ key, value: readFromStorage(key) }));
  const currentKey = useRef(key);
  currentKey.current = key;
  const value = stored.key === key ? stored.value : readFromStorage(key);

  useEffect(() => {
    const refresh = () => setStored({ key, value: readFromStorage(key) });
    const storage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) refresh();
    };
    refresh();
    window.addEventListener(BREAK_INSPIRATION_CHANGED_EVENT, refresh);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener(BREAK_INSPIRATION_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', storage);
    };
  }, [key]);

  const save = (next: BreakInspirationData) => {
    if (currentKey.current !== key) return false;
    try {
      deviceStateStorage.setItem(key, JSON.stringify(next));
      setStored({ key, value: next });
      window.dispatchEvent(new Event(BREAK_INSPIRATION_CHANGED_EVENT));
      return true;
    } catch {
      toast.error('Could not save break inspiration. Device storage may be full.');
      return false;
    }
  };

  return { value, save, key };
}

export function BreakInspirationButton() {
  const { settings } = useSettings();
  const showHints = useShortcutHints(settings);
  const binding = showHints ? shortcutHint(settings, 'inspiration') : '';
  return <button type="button" aria-haspopup="dialog" title={binding ? `Break inspiration (${binding})` : 'Break inspiration'}
    onClick={event => window.dispatchEvent(new CustomEvent(OPEN_INSPIRATION_EVENT, { detail: event.currentTarget }))}
    className="focus-utility-pill whitespace-nowrap shrink-0">
    <Settings2 aria-hidden="true" className="size-3.5" />Break inspiration
  </button>;
}

export function BreakInspirationDialogHost() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const show = (event: Event) => setOpener((event as CustomEvent<HTMLElement>).detail ?? document.body);
    window.addEventListener(OPEN_INSPIRATION_EVENT, show);
    return () => window.removeEventListener(OPEN_INSPIRATION_EVENT, show);
  }, []);
  return opener ? <BreakInspirationSettings opener={opener} close={() => setOpener(null)} /> : null;
}

function BreakInspirationSettings({ opener, close }: { opener: HTMLElement; close: () => void }) {
  const { settings, updateSetting } = useSettings();
  const inspirationEnabled = settings.breakInspirationEnabled !== false;
  const inspirationMode = settings.breakInspirationMode === 'separate' ? 'separate' : 'shared';
  const [separateTab, setSeparateTab] = useState<BreakType>('cycle-break');
  const activeScope: BreakInspirationScope = inspirationMode === 'separate' ? separateTab : 'shared';

  const { value, save, key } = useInspiration(activeScope);
  const { value: sharedValue } = useInspiration('shared');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(value);
  latest.current = value;

  const canCopyShared =
    inspirationMode === 'separate' &&
    !hasInspirationContent(value) &&
    hasInspirationContent(sharedValue);

  return (
    <Dialog open onOpenChange={next => { if (!next) close(); }}>
      <DialogContent contextual={opener !== document.body} hideClose anchorElement={opener}
        onCloseAutoFocus={event => { event.preventDefault(); if (opener.isConnected) opener.focus({ preventScroll: true }); }} overlayClassName="z-[10030] bg-black/60"
        className="z-[10031] flex max-h-[88dvh] w-[calc(100vw-1.5rem)] max-w-[620px] flex-col gap-4 overflow-y-auto overscroll-contain rounded-3xl p-4 sm:gap-5 sm:p-6 [--contextual-max-width:620px]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DialogTitle className="font-serif text-xl font-semibold leading-tight sm:text-2xl">
                A moment to recharge
              </DialogTitle>
              <DialogDescription className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:mt-2 sm:text-sm">
                Add 1–3 pictures, a quote, or both. They appear beside your timer during session breaks and manual breaks in Zen mode. You can also view them during Focus Zen. Saved on this device for your account.
              </DialogDescription>
            </div>
            <DialogClose aria-label="Close break inspiration settings" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </DialogClose>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-muted/25 p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">Show automatically during Break Zen</p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                  Turn off anytime to keep a minimal break timer screen.
                </p>
              </div>
              <label className="relative inline-flex min-h-[44px] shrink-0 cursor-pointer items-center pl-2">
                <input
                  type="checkbox"
                  aria-label="Show break inspiration automatically during Break Zen"
                  checked={inspirationEnabled}
                  onChange={(event) => void updateSetting('breakInspirationEnabled', event.target.checked)}
                  className="sr-only peer"
                />
                <span className="relative h-6 w-11 rounded-full bg-muted transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-border after:bg-background after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-5 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary" />
              </label>
            </div>

            <div className="flex flex-col gap-2 border-t border-border/50 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs font-semibold text-foreground">Break scope</span>
              <div role="group" aria-label="Break inspiration mode" className="grid w-full grid-cols-2 rounded-xl border border-border/70 bg-background/60 p-0.5 text-xs font-semibold sm:inline-flex sm:w-auto sm:text-[11px]">
                <button
                  type="button"
                  aria-pressed={inspirationMode === 'shared'}
                  onClick={() => void updateSetting('breakInspirationMode', 'shared')}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 transition-colors sm:min-h-[30px] sm:px-2.5 sm:py-1 ${
                    inspirationMode === 'shared'
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Same for both
                </button>
                <button
                  type="button"
                  aria-pressed={inspirationMode === 'separate'}
                  onClick={() => void updateSetting('breakInspirationMode', 'separate')}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 transition-colors sm:min-h-[30px] sm:px-2.5 sm:py-1 ${
                    inspirationMode === 'separate'
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Separate
                </button>
              </div>
            </div>

            {inspirationMode === 'separate' && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-3">
                <div role="group" aria-label="Select break type to edit" className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    aria-pressed={separateTab === 'cycle-break'}
                    onClick={() => setSeparateTab('cycle-break')}
                    className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-[32px] ${
                      separateTab === 'cycle-break'
                        ? 'border-primary/45 bg-primary/12 text-primary'
                        : 'border-border/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Session breaks
                  </button>
                  <button
                    type="button"
                    aria-pressed={separateTab === 'standalone-break'}
                    onClick={() => setSeparateTab('standalone-break')}
                    className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-[32px] ${
                      separateTab === 'standalone-break'
                        ? 'border-primary/45 bg-primary/12 text-primary'
                        : 'border-border/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Manual breaks
                  </button>
                </div>
                {canCopyShared && (
                  <button
                    type="button"
                    onClick={() => save(sharedValue)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Copy className="h-3 w-3" />
                    Copy from shared
                  </button>
                )}
              </div>
            )}
          </div>

          <div className={`flex flex-col gap-4 transition-opacity ${inspirationEnabled ? 'opacity-100' : 'opacity-65'}`}>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
              {value.images.map((image) => (
                <div key={image.id} className="relative aspect-square overflow-hidden rounded-2xl border border-border bg-muted/20">
                  <img src={image.src} alt={image.alt} className="h-full w-full object-cover" />
                  <button
                    disabled={busy}
                    type="button"
                    onClick={() => save({ ...value, images: value.images.filter((item) => item.id !== image.id) })}
                    aria-label={`Remove ${image.alt || 'picture'}`}
                    className="absolute right-1.5 top-1.5 inline-flex size-8 items-center justify-center rounded-full bg-black/75 text-white shadow-sm transition-colors hover:bg-black/90 sm:size-7"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {value.images.length < 3 && (
                <label
                  className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-3 text-center text-xs font-semibold text-primary transition-colors ${
                    busy ? 'pointer-events-none opacity-50' : 'hover:bg-primary/10'
                  }`}
                >
                  <ImagePlus className="h-6 w-6" />
                  <span>{busy ? 'Preparing…' : 'Add pictures'}</span>
                  <input
                    disabled={busy}
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    className="sr-only"
                    onChange={async (event) => {
                      const files = Array.from(event.currentTarget.files ?? []);
                      event.currentTarget.value = '';
                      if (!files.length) return;
                      setError('');
                      if (files.length > 3 - value.images.length) {
                        setError(`Choose at most ${3 - value.images.length} more pictures.`);
                        return;
                      }
                      setBusy(true);
                      try {
                        const images: CommitmentImage[] = [];
                        for (const file of files) images.push(await prepareCommitmentImage(file));
                        save({ ...latest.current, images: [...latest.current.images, ...images].slice(0, 3) });
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : 'These pictures could not be prepared.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </label>
              )}
            </div>
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <label className="block text-sm font-semibold">
              {inspirationMode === 'separate'
                ? separateTab === 'cycle-break'
                  ? 'Session break quote'
                  : 'Manual break quote'
                : 'Your break quote'}
              <textarea
                key={key}
                value={value.quote}
                maxLength={600}
                onChange={(event) => save({ ...value, quote: event.target.value })}
                placeholder="Rest is part of the work."
                rows={4}
                className="mt-2 w-full resize-y rounded-2xl border border-border bg-background/50 p-3 text-sm font-medium outline-none focus:border-primary"
              />
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {value.quote.length}/600 · Images are compressed for offline use. Remove all pictures and clear the quote to restore the usual break view.
            </p>
          </div>
        </DialogContent>
    </Dialog>
  );
}

export function ImmersiveBreakLayout({
  resting,
  open = true,
  breakKey = '',
  mode = 'cycle-break',
  children,
}: {
  resting: boolean;
  open?: boolean;
  breakKey?: string;
  mode?: BreakType;
  children: React.ReactNode;
}) {
  const { settings } = useSettings();
  const showHints = useShortcutHints(settings);
  const activeScope = resolveActiveInspirationScope(settings.breakInspirationMode, mode);
  const { value } = useInspiration(activeScope);
  const reduced = useReducedMotion() || settings.reduceMotion;
  const automatic = resting && settings.breakInspirationEnabled !== false && hasInspirationContent(value);
  const [override, setOverride] = useState<boolean | null>(null);
  const expanded = override ?? automatic;
  const panelId = useId();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setOverride(null);
  }, [resting, mode, breakKey, open]);
  useEffect(() => {
    const toggle = () => setOverride(current => !(current ?? automatic));
    window.addEventListener(TOGGLE_IMMERSIVE_INSPIRATION_EVENT, toggle);
    return () => window.removeEventListener(TOGGLE_IMMERSIVE_INSPIRATION_EVENT, toggle);
  }, [automatic]);

  useEffect(() => {
    setIndex(0);
    if (!expanded || reduced || value.images.length < 2) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setIndex((current) => (current + 1) % value.images.length);
    }, 12000);
    return () => window.clearInterval(id);
  }, [expanded, reduced, value.images.length, activeScope]);

  const image = value.images[index % Math.max(1, value.images.length)];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 justify-end px-4 pt-2 sm:px-8">
          <button
            type="button"
            onClick={() => setOverride(!expanded)}
            title={showHints ? shortcutHint(settings, 'inspiration') || undefined : undefined}
            aria-expanded={expanded}
            aria-controls={panelId}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--immersion-border)] px-3 py-1.5 text-xs text-[var(--immersion-ink-muted)] transition-colors hover:bg-white/5 hover:text-[var(--immersion-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
          >
            {expanded ? 'Hide inspiration' : 'Show inspiration'}{' '}
            {expanded ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>
      <div
        data-inspiration={expanded}
        className="immersive-break-layout flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden"
      >
        <div className="immersive-break-timer flex min-h-[260px] flex-1 flex-col">{children}</div>
          <aside
            id={panelId}
            aria-label="Break inspiration"
            aria-hidden={!expanded}
            className={`shrink-0 overflow-hidden ${
              reduced ? '' : 'transition-[width,max-height,opacity] duration-300 ease-out'
            } ${expanded ? 'max-h-[1000px] opacity-100 md:w-[42%]' : 'max-h-0 opacity-0 md:w-0'} md:min-w-0 md:max-h-none`}
          >
            <div className="flex min-h-[220px] flex-col justify-center gap-6 px-6 pb-6 md:h-full md:py-8 md:pr-10">
              {!hasInspirationContent(value) && <p className="text-sm">Add a quote or picture in Focus → Break inspiration.</p>}
              {image && (
                <div className="relative min-h-[180px] flex-1 overflow-hidden rounded-3xl border border-[var(--immersion-border)] bg-white/5 md:max-h-[65dvh]">
                  <AnimatePresence initial={false}>
                    <motion.img
                      key={image.id}
                      src={image.src}
                      alt={image.alt}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: reduced ? 0 : 0.6 }}
                      className="absolute inset-0 h-full w-full object-contain"
                    />
                  </AnimatePresence>
                </div>
              )}
              {value.quote.trim() && (
                <blockquote className="whitespace-pre-wrap break-words font-serif text-[clamp(18px,2.4vw,30px)] font-semibold leading-relaxed text-[var(--immersion-ink)]">
                  {value.quote}
                </blockquote>
              )}
            </div>
          </aside>
      </div>
    </div>
  );
}

