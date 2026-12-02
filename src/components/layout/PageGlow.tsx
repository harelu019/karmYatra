import * as React from 'react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

/** Two bounded tint surfaces crossfade; the full-screen gradient stays static.
 * Rapid navigation queues the latest tint rather than accumulating GPU layers. */
export function PageGlow({ tint, staticPalette, reduceMotion }: { tint: string; staticPalette: boolean; reduceMotion: boolean }) {
  const systemReduced = usePrefersReducedMotion();
  const immediate = reduceMotion || systemReduced;
  const [layers, setLayers] = React.useState([tint, tint]);
  const [front, setFront] = React.useState(0);
  const busy = React.useRef(false);
  const frame = React.useRef(0);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    if (staticPalette || immediate) {
      cancelAnimationFrame(frame.current); clearTimeout(timer.current); busy.current = false;
      return;
    }
    if (busy.current || layers[front] === tint) return;
    const back = 1 - front;
    setLayers(previous => previous.map((color, index) => index === back ? tint : color));
    busy.current = true;
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => setFront(back));
    });
    timer.current = setTimeout(() => { busy.current = false; setRevision(value => value + 1); }, 550);
  }, [tint, staticPalette, immediate, revision, front, layers]);
  React.useEffect(() => () => { cancelAnimationFrame(frame.current); clearTimeout(timer.current); }, []);
  if (staticPalette) return null;
  if (immediate) return <div aria-hidden="true" className="page-glow" style={{ backgroundImage: `radial-gradient(ellipse at 20% 15%, ${tint}, transparent 72%)` }} />;
  return <div aria-hidden="true" className="page-glow-stack">{layers.map((color, index) => <div key={index} className="page-glow" style={{ opacity: index === front ? 1 : 0, backgroundImage: `radial-gradient(ellipse at 20% 15%, ${color}, transparent 72%)` }} />)}</div>;
}
