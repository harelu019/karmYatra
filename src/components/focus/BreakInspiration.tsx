import { deviceStateStorage } from '@/lib/storage/deviceState';
import { shortcutHint, useShortcutHints } from '@/hooks/useKeyboardShortcuts';
import { useEffect, useId, useRef, useState, lazy, Suspense } from 'react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { ChevronLeft, ChevronRight, Settings2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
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

export function useInspiration(scope: BreakInspirationScope) {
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
    <Settings2 aria-hidden="true" className="size-3.5 shrink-0" /><span className="focus-utility-pill-label">Break inspiration</span>
  </button>;
}

const LazyBreakInspirationSettings = lazy(() =>
  import('./BreakInspirationSettings').then((m) => ({ default: m.BreakInspirationSettings }))
);

export function BreakInspirationDialogHost() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const show = (event: Event) => setOpener((event as CustomEvent<HTMLElement>).detail ?? document.body);
    window.addEventListener(OPEN_INSPIRATION_EVENT, show);
    return () => window.removeEventListener(OPEN_INSPIRATION_EVENT, show);
  }, []);
  return opener ? (
    <Suspense fallback={null}>
      <LazyBreakInspirationSettings opener={opener} close={() => setOpener(null)} />
    </Suspense>
  ) : null;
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
  const reduced = usePrefersReducedMotion() || settings.reduceMotion;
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

  const [foreground, setForeground] = useState(() => typeof document === 'undefined' || !document.hidden);
  useEffect(() => {
    const onVisibility = () => setForeground(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    setIndex(0);
  }, [activeScope]);

  useEffect(() => {
    if (!expanded || reduced || !foreground || value.images.length < 2) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % value.images.length);
    }, 12000);
    return () => window.clearInterval(id);
  }, [expanded, reduced, foreground, value.images.length, activeScope]);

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
                  <img
                    key={image.id}
                    src={image.src}
                    alt={image.alt}
                    className="ui-enter-fade absolute inset-0 h-full w-full object-contain"
                  />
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

