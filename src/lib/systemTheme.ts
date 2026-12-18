import { useSyncExternalStore } from 'react';
import { isDesktopApp } from '@/lib/platform/runtime';
import { THEME_REGISTRY, type ThemeFamily, type ThemeId } from '@/lib/themes';

export interface MediaQueryListLike {
  matches: boolean;
  addEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  removeEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  addListener?: (listener: (event: { matches: boolean }) => void) => void;
  removeListener?: (listener: (event: { matches: boolean }) => void) => void;
}

const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export function normalizeSystemTheme(value: unknown): ThemeFamily | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'dark' || normalized === 'light') return normalized;
  return null;
}

/**
 * Resolves a stored preference (`'system'` or a concrete palette id) against the
 * active OS color scheme so every surface shares one consistent palette decision.
 */
export function resolveThemePreference(
  preference: string | undefined,
  systemTheme: ThemeFamily,
): ThemeId {
  if (preference && preference !== 'system') {
    const match = THEME_REGISTRY.find(entry => entry.id === preference);
    if (match) return match.id;
  }
  return systemTheme;
}

export function readBrowserSystemTheme(): ThemeFamily {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  try {
    return window.matchMedia(DARK_SCHEME_QUERY).matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/**
 * Subscribes to `prefers-color-scheme: dark` using the standard `change` event
 * with a fallback to legacy `addListener` for older embedded WebViews.
 */
export function subscribeMatchMediaTheme(
  onChange: (theme: ThemeFamily) => void,
  mediaOverride?: MediaQueryListLike,
): () => void {
  const media =
    mediaOverride ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(DARK_SCHEME_QUERY)
      : undefined);
  if (!media) return () => {};

  const handleChange = (event: { matches: boolean }) => {
    onChange(event.matches ? 'dark' : 'light');
  };

  if (typeof media.addEventListener === 'function' && typeof media.removeEventListener === 'function') {
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener?.('change', handleChange);
  }
  if (typeof media.addListener === 'function' && typeof media.removeListener === 'function') {
    media.addListener(handleChange);
    return () => media.removeListener?.(handleChange);
  }
  return () => {};
}

let browserTheme: ThemeFamily = 'light';
let nativeTheme: ThemeFamily | null = null;
let storeInitialized = false;
let teardownStore: (() => void) | null = null;
const listeners = new Set<() => void>();

function effectiveSystemTheme(): ThemeFamily {
  // Prefer the native desktop probe when available because WebKitGTK on Linux
  // frequently reports `prefers-color-scheme: light` even on dark desktops.
  return nativeTheme ?? browserTheme;
}

function notifyIfChanged(prev: ThemeFamily) {
  if (effectiveSystemTheme() !== prev) {
    listeners.forEach(listener => listener());
  }
}

function setBrowserTheme(next: ThemeFamily) {
  const prev = effectiveSystemTheme();
  browserTheme = next;
  notifyIfChanged(prev);
}

function setNativeTheme(next: ThemeFamily | null) {
  const prev = effectiveSystemTheme();
  nativeTheme = next;
  notifyIfChanged(prev);
}

function startSystemThemeStore() {
  if (storeInitialized || typeof window === 'undefined') return;
  storeInitialized = true;
  browserTheme = readBrowserSystemTheme();

  const stopMedia = subscribeMatchMediaTheme(setBrowserTheme);
  let stopDesktop = () => {};
  let disposed = false;

  if (isDesktopApp()) {
    let refreshInFlight = false;
    const refreshNativeTheme = async () => {
      if (disposed || refreshInFlight) return;
      refreshInFlight = true;
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const value = await invoke<string | null>('get_system_theme');
        if (disposed) return;
        const parsed = normalizeSystemTheme(value);
        if (parsed) setNativeTheme(parsed);
      } catch {
        // Keep browser media query fallback when the native command is unavailable.
      } finally {
        refreshInFlight = false;
      }
    };

    const onFocus = () => {
      void refreshNativeTheme();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshNativeTheme();
    };

    let unlistenNative: (() => void) | null = null;
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<string>('desktop:system-theme-changed', ({ payload }) => {
          const parsed = normalizeSystemTheme(payload);
          if (parsed && !disposed) setNativeTheme(parsed);
        }),
      )
      .then(stop => {
        if (disposed) stop();
        else unlistenNative = stop;
      })
      .catch(() => {});

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    void refreshNativeTheme();

    stopDesktop = () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      unlistenNative?.();
      unlistenNative = null;
    };
  }

  teardownStore = () => {
    disposed = true;
    stopMedia();
    stopDesktop();
    storeInitialized = false;
    teardownStore = null;
  };
}

export function subscribeSystemTheme(listener: () => void): () => void {
  startSystemThemeStore();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && teardownStore) {
      teardownStore();
    }
  };
}

export function getCurrentSystemTheme(): ThemeFamily {
  if (!storeInitialized && typeof window !== 'undefined') {
    browserTheme = readBrowserSystemTheme();
  }
  return effectiveSystemTheme();
}

export function useSystemTheme(): ThemeFamily {
  return useSyncExternalStore(
    subscribeSystemTheme,
    getCurrentSystemTheme,
    () => 'light',
  );
}
