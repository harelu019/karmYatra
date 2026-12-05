import * as React from 'react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  bakeRadialTexture,
  buildCssRadialBackground,
  useThemePaletteRevision,
  type RadialBlobSpec,
} from '@/utils/bakedGradient';

const STATIC_MESH_BLOBS: readonly RadialBlobSpec[] = [
  { cxPct: 0, cyPct: 0, rxPct: 51, ryPct: 46, color: 'hsl(var(--primary) / .20)', stopPct: 73 },
  { cxPct: 100, cyPct: 0, rxPct: 99, ryPct: 86, color: 'hsl(var(--chart-5) / .42)', stopPct: 71 },
  { cxPct: 100, cyPct: 100, rxPct: 94, ryPct: 75, color: 'hsl(var(--chart-2) / .40)', stopPct: 74 },
  { cxPct: 50, cyPct: 12, rxPct: 72, ryPct: 68, color: 'hsl(var(--chart-4) / .32)', stopPct: 70 },
];

function useBakedRadialImage(blobs: readonly RadialBlobSpec[]): string {
  const themeRevision = useThemePaletteRevision();
  const [bakedUrl, setBakedUrl] = React.useState<string | null>(null);
  const blobKey = blobs.map((b) => `${b.cxPct}:${b.cyPct}:${b.color}:${b.stopPct}`).join('|');

  React.useLayoutEffect(() => {
    setBakedUrl(bakeRadialTexture(blobs));
  }, [blobKey, themeRevision]); // eslint-disable-line react-hooks/exhaustive-deps

  return bakedUrl ? `url("${bakedUrl}")` : buildCssRadialBackground(blobs);
}

function StaticMeshLayer() {
  const backgroundImage = useBakedRadialImage(STATIC_MESH_BLOBS);
  return <div aria-hidden="true" className="page-glow-mesh" style={{ backgroundImage }} />;
}

function GlowLayer({ tint, opacity }: { tint: string; opacity: number }) {
  const blobs = React.useMemo<readonly RadialBlobSpec[]>(
    () => [{ cxPct: 20, cyPct: 15, color: tint, stopPct: 72 }],
    [tint],
  );
  const backgroundImage = useBakedRadialImage(blobs);
  return <div className="page-glow" style={{ opacity, backgroundImage }} />;
}

/**
 * Ambient workspace background:
 * - Static mode: renders one pre-baked 256x256 mesh layer (zero per-pixel radial shaders).
 * - Adaptive mode: mounts a single pre-baked glow layer at rest and only mounts a second
 *   compositor layer during the 550ms route crossfade.
 */
export function PageGlow({ tint, staticPalette, reduceMotion }: { tint: string; staticPalette: boolean; reduceMotion: boolean }) {
  const systemReduced = usePrefersReducedMotion();
  const immediate = reduceMotion || systemReduced;
  const [activeTint, setActiveTint] = React.useState(tint);
  const [fadingFrom, setFadingFrom] = React.useState<string | null>(null);
  const [incomingVisible, setIncomingVisible] = React.useState(true);
  const busy = React.useRef(false);
  const pendingTint = React.useRef<string | null>(null);
  const frame = React.useRef(0);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const startTransition = React.useCallback((nextTint: string) => {
    setFadingFrom((prev) => prev ?? activeTint);
    setActiveTint(nextTint);
    setIncomingVisible(false);
    busy.current = true;

    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => setIncomingVisible(true));
    });

    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setFadingFrom(null);
      busy.current = false;
      const queued = pendingTint.current;
      pendingTint.current = null;
      if (queued && queued !== nextTint) {
        startTransition(queued);
      }
    }, 550);
  }, [activeTint]);

  React.useEffect(() => {
    if (staticPalette || immediate) {
      cancelAnimationFrame(frame.current);
      clearTimeout(timer.current);
      busy.current = false;
      pendingTint.current = null;
      setFadingFrom(null);
      setActiveTint(tint);
      setIncomingVisible(true);
      return;
    }
    if (tint === activeTint && !busy.current) return;
    if (busy.current) {
      pendingTint.current = tint;
      return;
    }
    startTransition(tint);
  }, [tint, staticPalette, immediate, activeTint, startTransition]);

  React.useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    clearTimeout(timer.current);
  }, []);

  if (staticPalette) {
    return (
      <div aria-hidden="true" className="page-glow-stack">
        <StaticMeshLayer />
      </div>
    );
  }

  return (
    <div aria-hidden="true" className="page-glow-stack">
      {fadingFrom && fadingFrom !== activeTint && !immediate && (
        <GlowLayer key={`out:${fadingFrom}`} tint={fadingFrom} opacity={1} />
      )}
      <GlowLayer key={`in:${activeTint}`} tint={activeTint} opacity={immediate || incomingVisible ? 1 : 0} />
    </div>
  );
}
