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

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const notify = () => {
    globalThemeRevision++;
    textureCache.clear();
    themeListeners.forEach((fn) => fn());
  };
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (
        m.type === 'attributes' &&
        (m.attributeName === 'class' ||
          m.attributeName === 'data-theme' ||
          m.attributeName === 'style')
      ) {
        notify();
        break;
      }
    }
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style'],
  });
}

export function useThemePaletteRevision(): number {
  const [revision, setRevision] = useState(globalThemeRevision);
  useEffect(() => {
    const handler = () => setRevision(globalThemeRevision);
    themeListeners.add(handler);
    return () => {
      themeListeners.delete(handler);
    };
  }, []);
  return revision;
}

export function buildCssRadialBackground(blobs: readonly RadialBlobSpec[]): string {
  if (!blobs.length) return 'none';
  return blobs
    .map((b) => {
      const rx = b.rxPct !== undefined ? `${b.rxPct}%` : '50%';
      const ry = b.ryPct !== undefined ? `${b.ryPct}%` : '50%';
      return `radial-gradient(ellipse ${rx} ${ry} at ${b.cxPct}% ${b.cyPct}%, ${b.color} 0%, transparent ${b.stopPct}%)`;
    })
    .join(', ');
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
