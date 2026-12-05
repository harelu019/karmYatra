import * as React from 'react';

export interface RadialBlobSpec {
  cxPct: number;
  cyPct: number;
  rxPct?: number;
  ryPct?: number;
  color: string;
  stopPct: number;
}

const TEXTURE_SIZE = 256;
const MAX_CACHE_ENTRIES = 48;
const textureCache = new Map<string, string>();

let themeVersion = 0;
let themeObserver: MutationObserver | null = null;
const themeListeners = new Set<() => void>();

function ensureThemeObserver() {
  if (themeObserver || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  themeObserver = new MutationObserver(() => {
    themeVersion += 1;
    themeListeners.forEach((listener) => listener());
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style'],
  });
}

/**
 * Subscribe to root theme/palette attribute changes so baked gradient textures
 * re-evaluate CSS custom properties once per theme switch.
 */
export function useThemePaletteRevision(): number {
  return React.useSyncExternalStore(
    (listener) => {
      ensureThemeObserver();
      themeListeners.add(listener);
      return () => {
        themeListeners.delete(listener);
        if (themeListeners.size === 0 && themeObserver) {
          themeObserver.disconnect();
          themeObserver = null;
        }
      };
    },
    () => themeVersion,
    () => 0,
  );
}

/** Resolve nested CSS `var(--token)` references using computed root styles. */
export function resolveCssColorVars(expr: string, styles: CSSStyleDeclaration): string {
  let out = expr;
  for (let depth = 0; depth < 4 && out.includes('var('); depth += 1) {
    out = out.replace(/var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,\s*([^)]+))?\)/g, (_match, name: string, fallback?: string) => {
      const val = styles.getPropertyValue(name).trim();
      return val || fallback?.trim() || '';
    });
  }
  return out.trim();
}

function toTransparentColor(resolvedColor: string): string {
  // Replace `/ alpha)` in modern CSS hsl()/rgb()/oklch() with `/ 0)` to avoid dark premultiplied fringes.
  if (/\/\s*[\d.]+%?\s*\)$/.test(resolvedColor)) {
    return resolvedColor.replace(/\/\s*[\d.]+%?\s*\)$/, '/ 0)');
  }
  // Handle legacy rgba(r, g, b, a) or hsla(h, s, l, a)
  if (/^(rgba|hsla)\(/i.test(resolvedColor)) {
    return resolvedColor.replace(/,\s*[\d.]+\s*\)$/, ', 0)');
  }
  return 'transparent';
}

function rememberTexture(key: string, dataUrl: string) {
  if (textureCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = textureCache.keys().next().value;
    if (oldest !== undefined) textureCache.delete(oldest);
  }
  textureCache.set(key, dataUrl);
}

/**
 * Bake soft radial-gradient blobs into a tiny 256x256 texture with subtle
 * triangular dithering (eliminates 8-bit banding on dark themes) so the GPU
 * samples a single cached bitmap instead of running per-pixel gradient shaders.
 */
export function bakeRadialTexture(blobs: readonly RadialBlobSpec[]): string | null {
  if (typeof document === 'undefined') return null;

  const styles = getComputedStyle(document.documentElement);
  const resolvedBlobs = blobs.map((blob) => ({
    ...blob,
    resolved: resolveCssColorVars(blob.color, styles),
  }));

  if (resolvedBlobs.some((blob) => !blob.resolved || blob.resolved.includes('var('))) {
    return null;
  }

  const cacheKey = resolvedBlobs
    .map((b) => `${b.cxPct},${b.cyPct},${b.rxPct ?? ''},${b.ryPct ?? ''},${b.stopPct},${b.resolved}`)
    .join('|');
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d', { alpha: true });
  } catch {
    return null;
  }
  if (!ctx) return null;

  ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

  for (const blob of resolvedBlobs) {
    const cx = (blob.cxPct / 100) * TEXTURE_SIZE;
    const cy = (blob.cyPct / 100) * TEXTURE_SIZE;
    const rx =
      blob.rxPct !== undefined
        ? (blob.rxPct / 100) * TEXTURE_SIZE
        : Math.max(cx, TEXTURE_SIZE - cx) * Math.SQRT2;
    const ry =
      blob.ryPct !== undefined
        ? (blob.ryPct / 100) * TEXTURE_SIZE
        : Math.max(cy, TEXTURE_SIZE - cy) * Math.SQRT2;

    if (rx <= 0 || ry <= 0) continue;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    const stop = Math.max(0.01, Math.min(1, blob.stopPct / 100));
    grad.addColorStop(0, blob.resolved);
    grad.addColorStop(stop, toTransparentColor(blob.resolved));
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.fillRect(-cx / rx - 1, -cy / ry - 1, TEXTURE_SIZE / rx + 2, TEXTURE_SIZE / ry + 2);
    ctx.restore();
  }

  // Subtle +/- 1 LSB dither on visible pixels to eliminate dark-mode gradient banding.
  try {
    const img = ctx.getImageData(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    const data = img.data;
    let seed = 0x9e3779b9;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      seed = (seed * 1664525 + 1013904223) | 0;
      const dither = ((seed >>> 24) & 1) === 0 ? 1 : -1;
      data[i] = Math.max(0, Math.min(255, data[i] + dither));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + dither));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + dither));
    }
    ctx.putImageData(img, 0, 0);
  } catch {
    // Non-fatal if canvas readback is restricted.
  }

  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/webp', 0.88);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/png');
    }
  } catch {
    return null;
  }
  if (!dataUrl) return null;

  rememberTexture(cacheKey, dataUrl);
  return dataUrl;
}

export function buildCssRadialBackground(blobs: readonly RadialBlobSpec[]): string {
  return blobs
    .map((b) => {
      const size = b.rxPct !== undefined && b.ryPct !== undefined ? `ellipse ${b.rxPct}% ${b.ryPct}%` : 'ellipse';
      return `radial-gradient(${size} at ${b.cxPct}% ${b.cyPct}%, ${b.color}, transparent ${b.stopPct}%)`;
    })
    .join(', ');
}
