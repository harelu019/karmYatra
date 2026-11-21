import { Headphones } from 'lucide-react';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { FocusSoundController } from './FocusSoundController';
import { AnchoredToolPanel } from '@/components/ui/anchored-tool-panel';

export function AmbientSoundPill({ immersive = false, kind = 'focus' }: { immersive?: boolean; kind?: 'focus' | 'break' }) {
  const timer = useFocusTimer();
  const resting = kind === 'break';
  const sound = resting ? timer.chillSound : timer.currentSound;
  const playing = resting ? timer.chillSoundPlaying : timer.soundPlaying;

  return <AnchoredToolPanel label="Ambient sound options" width={340} immersive={immersive} previewOnHover hideHeading unpadded
    trigger={<><Headphones className="size-3" aria-hidden="true" />{playing ? sound.replace(/_/g, ' ') : 'Ambient sound'}</>}>
    <FocusSoundController canPlay={resting ? Boolean(timer.chill) : !timer.chill} currentSound={sound} isPlaying={playing}
      onSelectSound={resting ? timer.selectChillSound : timer.setCurrentSound}
      onTogglePlay={resting ? timer.toggleChillSound : timer.setSoundPlaying} preference={resting ? 'chill' : undefined} />
  </AnchoredToolPanel>;
}
