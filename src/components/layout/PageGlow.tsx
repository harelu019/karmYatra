import * as React from 'react';
import { useSettings } from '@/context/SettingsContext';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import staticColorfulBackground from '@/assets/static-colorful-background.webp';
import adaptivePageGlowBackground from '@/assets/adaptive-page-glow.webp';
import darkStaticBackground from '@/assets/dark-static-background-candidate-3.png';
import {
  bakeRadialTexture,
  buildCssRadialBackground,
  useThemePaletteRevision,
  type RadialBlobSpec,
} from '@/utils/bakedGradient';

const PAGE_GLOW_CROSSFADE_MS = 620;
const PAGE_GLOW_CLEANUP_MS = PAGE_GLOW_CROSSFADE_MS + 80;

const PAGE_GLOW_BACKGROUNDS = {
  light: {
    static: staticColorfulBackground,
    adaptive: adaptivePageGlowBackground,
  },
  dark: {
    static: darkStaticBackground,
    adaptive: darkStaticBackground,
  },
} as const;

function useBakedRadialImage(blobs: readonly RadialBlobSpec[]): string {
  const themeRevision = useThemePaletteRevision();
  const [bakedUrl, setBakedUrl] = React.useState<string | null>(null);
  const blobKey = blobs.map((b) => `${b.cxPct}:${b.cyPct}:${b.rxPct}:${b.ryPct}:${b.color}:${b.stopPct}`).join('|');

  React.useLayoutEffect(() => {
    setBakedUrl(bakeRadialTexture(blobs));
  }, [blobKey, themeRevision]); // eslint-disable-line react-hooks/exhaustive-deps

  return bakedUrl ? `url("${bakedUrl}")` : buildCssRadialBackground(blobs);
}

function StaticMeshLayer({ image }: { image: string }) {
  return <div aria-hidden="true" className="page-glow-mesh" style={{ backgroundImage: `url("${image}")` }} />;
}

function GlowLayer({
  tint,
  entering = false,
  exiting = false,
  onAnimationEnd,
}: {
  tint: string;
  entering?: boolean;
  exiting?: boolean;
  onAnimationEnd?: React.AnimationEventHandler<HTMLDivElement>;
}) {
  const blobs = React.useMemo<readonly RadialBlobSpec[]>(
    () => [{ cxPct: 3.333333, cyPct: 5, rxPct: 85, ryPct: 85, color: tint, stopPct: 72 }],
    [tint],
  );
  const backgroundImage = useBakedRadialImage(blobs);
  return (
    <div
      className={`page-glow${entering ? ' page-glow--incoming' : ''}${exiting ? ' page-glow--outgoing' : ''}`}
      style={{ backgroundImage }}
      onAnimationEnd={entering ? onAnimationEnd : undefined}
    />
  );
}

/**
 * Ambient workspace background:
 * - Static mode: renders one optimized, static image layer (zero per-pixel radial shaders).
 * - Adaptive mode: uses the supplied image as its base, then crossfades one pre-baked
 *   header-icon-tinted glow above it using opacity only.
 */
export function PageGlow({ tint, staticPalette, reduceMotion }: { tint: string | null; staticPalette: boolean; reduceMotion: boolean }) {
  const { resolvedTheme } = useSettings();
  const systemReduced = usePrefersReducedMotion();
  const immediate = reduceMotion || systemReduced;
  const backgrounds = PAGE_GLOW_BACKGROUNDS[resolvedTheme === 'dark' ? 'dark' : 'light'];
  const [activeTint, setActiveTint] = React.useState<string | null>(tint);
  const activeTintRef = React.useRef(tint);
  const [fadingFrom, setFadingFrom] = React.useState<string | null>(null);
  const busy = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const startTransition = React.useCallback((nextTint: string) => {
    const fromTint = activeTintRef.current;
    if (!fromTint) {
      activeTintRef.current = nextTint;
      setActiveTint(nextTint);
      return;
    }
    if (nextTint === fromTint) return;
    setFadingFrom(fromTint);
    activeTintRef.current = nextTint;
    setActiveTint(nextTint);
    busy.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!busy.current) return;
      busy.current = false;
      setFadingFrom(null);
    }, PAGE_GLOW_CLEANUP_MS);
  }, []);

  const finishTransition = React.useCallback((event: React.AnimationEvent<HTMLDivElement>) => {
    if (event.animationName !== 'page-glow-fade-in' || !busy.current) return;
    clearTimeout(timer.current);
    busy.current = false;
    setFadingFrom(null);
  }, []);

  React.useLayoutEffect(() => {
    if (staticPalette || immediate) {
      clearTimeout(timer.current);
      busy.current = false;
      setFadingFrom(null);
      activeTintRef.current = tint;
      setActiveTint(tint);
      return;
    }
    if (!tint) return;
    if (busy.current || tint === activeTintRef.current) return;
    startTransition(tint);
  }, [tint, staticPalette, immediate, fadingFrom, startTransition]);

  React.useEffect(() => () => {
    clearTimeout(timer.current);
  }, []);

  if (staticPalette) {
    return (
      <div aria-hidden="true" className="page-glow-stack">
        {backgrounds.static && <StaticMeshLayer image={backgrounds.static} />}
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="page-glow-stack page-glow-stack--adaptive"
      style={{
        backgroundImage: backgrounds.adaptive ? `url("${backgrounds.adaptive}")` : undefined,
        '--page-glow-opacity': resolvedTheme === 'dark' ? 0.42 : 0.30,
      } as React.CSSProperties}
    >
      {activeTint && fadingFrom && fadingFrom !== activeTint && !immediate && (
        <GlowLayer key={`out:${fadingFrom}`} tint={fadingFrom} exiting />
      )}
      {activeTint && <GlowLayer
        key={`in:${activeTint}`}
        tint={activeTint}
        entering={Boolean(fadingFrom && fadingFrom !== activeTint && !immediate)}
        onAnimationEnd={finishTransition}
      />}
    </div>
  );
}
