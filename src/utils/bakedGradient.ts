// Resolves theme-aware CSS colors before building stable gradients for app surfaces.

import { useEffect, useState } from 'react';

export interface RadialBlobSpec {
  cxPct: number;
  cyPct: number;
  rxPct?: number;
  ryPct?: number;
  color: string;
  stopPct: number;
}

const textureCache = new Map<string, string>();
let globalThemeRevision = 0;
const themeListeners = new Set<() => void>();
let themeObserver: MutationObserver | null = null;

function notifyThemeChanged() {
  globalThemeRevision++;
  textureCache.clear();
  themeListeners.forEach((fn) => fn());
}

function ensureThemeObserver() {
  if (themeObserver || typeof window === 'undefined' || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return;
  }
  themeObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (
        m.type === 'attributes' &&
        (m.attributeName === 'class' ||
          m.attributeName === 'data-theme' ||
          m.attributeName === 'style')
      ) {
        notifyThemeChanged();
        break;
      }
    }
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style'],
  });
}

function teardownThemeObserverIfIdle() {
  if (themeListeners.size === 0 && themeObserver) {
    themeObserver.disconnect();
    themeObserver = null;
  }
}

export function useThemePaletteRevision(): number {
  const [revision, setRevision] = useState(globalThemeRevision);
  useEffect(() => {
    const handler = () => setRevision(globalThemeRevision);
    themeListeners.add(handler);
    ensureThemeObserver();
    return () => {
      themeListeners.delete(handler);
      teardownThemeObserverIfIdle();
    };
  }, []);
  return revision;
}

export function buildCssRadialBackground(blobs: readonly RadialBlobSpec[]): string {
  if (!blobs.length) return 'none';
  return blobs
    .map((b) => {
      const size = b.rxPct !== undefined || b.ryPct !== undefined
        ? ` ${b.rxPct ?? 50}% ${b.ryPct ?? 50}%`
        : '';
      // CSS already starts the first color at 0%, so keeping it implicit is shorter and easier to read.
      return `radial-gradient(ellipse${size} at ${b.cxPct}% ${b.cyPct}%, ${b.color}, transparent ${b.stopPct}%)`;
    })
    .join(', ');
}

/** Resolve CSS variables from one computed style object, including nested fallbacks. */
export function resolveCssColorVars(
  value: string,
  styles?: Pick<CSSStyleDeclaration, 'getPropertyValue'>,
): string {
  const computed = styles ?? (typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : undefined);

  function resolve(input: string, resolving: Set<string>, depth: number): string {
    if (depth >= 16) return input;
    let output = '';
    let cursor = 0;

    while (cursor < input.length) {
      const start = input.indexOf('var(', cursor);
      if (start < 0) return output + input.slice(cursor);
      output += input.slice(cursor, start);

      let end = start + 4;
      let nested = 1;
      while (end < input.length && nested > 0) {
        if (input[end] === '(') nested++;
        else if (input[end] === ')') nested--;
        end++;
      }
      if (nested > 0) return output + input.slice(start);

      const expression = input.slice(start + 4, end - 1);
      let comma = -1;
      let innerDepth = 0;
      for (let index = 0; index < expression.length; index++) {
        if (expression[index] === '(') innerDepth++;
        else if (expression[index] === ')') innerDepth--;
        else if (expression[index] === ',' && innerDepth === 0) { comma = index; break; }
      }

      const name = (comma < 0 ? expression : expression.slice(0, comma)).trim();
      const fallback = comma < 0 ? undefined : expression.slice(comma + 1).trim();
      const definition = name.startsWith('--') ? computed?.getPropertyValue(name).trim() : '';
      if (definition && !resolving.has(name)) {
        const next = new Set(resolving);
        next.add(name);
        output += resolve(definition, next, depth + 1);
      } else if (fallback) {
        output += resolve(fallback, resolving, depth + 1);
      } else {
        output += input.slice(start, end);
      }
      cursor = end;
    }
    return output;
  }

  return resolve(value, new Set(), 0);
}

export function bakeRadialTexture(blobs: readonly RadialBlobSpec[]): string | null {
  if (typeof document === 'undefined') return null;

  const key = blobs
    .map((b) => `${b.cxPct}:${b.cyPct}:${b.rxPct}:${b.ryPct}:${b.color}:${b.stopPct}`)
    .join('|');
  const cached = textureCache.get(key);
  if (cached) return cached;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    for (const blob of blobs) {
      const cx = (blob.cxPct / 100) * 256;
      const cy = (blob.cyPct / 100) * 256;
      const r = Math.max((blob.rxPct ?? 50) / 100 * 256, (blob.ryPct ?? 50) / 100 * 256);
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);

      // Attempt to draw using color directly; if it's an unresolved CSS variable
      // that 2D canvas rejects, throw and fall back to pure CSS radial backgrounds.
      gradient.addColorStop(0, blob.color);
      gradient.addColorStop(blob.stopPct / 100, 'transparent');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 256);
    }

    const dataUrl = canvas.toDataURL('image/png');
    textureCache.set(key, dataUrl);
    return dataUrl;
  } catch {
    // Canvas doesn't directly parse complex CSS variable expressions in all engines.
    // Returning null triggers the seamless CSS radial-gradient fallback.
    return null;
  }
}
