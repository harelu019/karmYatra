import { useState, useRef } from 'react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Copy, ImagePlus, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { prepareCommitmentImage, type CommitmentImage } from '@/utils/commitmentImages';
import {
  hasInspirationContent,
  type BreakInspirationScope,
  type BreakType,
} from '@/utils/breakInspiration';
import { useInspiration } from './BreakInspiration';

export function BreakInspirationSettings({ opener, close }: { opener: HTMLElement; close: () => void }) {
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
        onCloseAutoFocus={event => { event.preventDefault(); if (opener.isConnected) opener.focus({ preventScroll: true }); }} overlayClassName="z-[10030] bg-[var(--app-scrim-bg)]"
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
