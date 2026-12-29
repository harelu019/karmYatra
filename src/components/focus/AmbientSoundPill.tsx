import { Headphones } from 'lucide-react';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { ambientMixLabel, focusAmbientPlaybackBlock } from '@/lib/ambientMixer';
import { FocusSoundController } from './FocusSoundController';
import { AnchoredToolPanel } from '@/components/ui/anchored-tool-panel';
import { useFocusToolShortcuts } from '@/hooks/useFocusToolShortcuts';

export function AmbientSoundPill({ immersive = false, kind = 'focus' }: { immersive?: boolean; kind?: 'focus' | 'break' }) {
  const timer = useFocusTimer();
  const { settings } = useSettings();
  const shortcuts = useFocusToolShortcuts(immersive, [{ id: 'focus:ambient', focusSelector: 'button:not(:disabled)' }]);
  const resting = kind === 'break';
  const mix = resting ? timer.chillMix : timer.currentMix;
  const blocked = resting
    ? !settings.soundEnabled ? 'Enable sound feedback in Settings to listen.' : !timer.chill ? 'Start a Break to listen.' : null
    : focusAmbientPlaybackBlock(timer.activeSession, settings, Boolean(timer.chill));
  const playing = !blocked && (resting ? timer.chillSoundPlaying : timer.soundPlaying);

  return <AnchoredToolPanel {...shortcuts} label="Ambient sound options" width={380} immersive={immersive} previewOnHover hideHeading unpadded
    trigger={<><Headphones className="size-3.5 shrink-0" aria-hidden="true" /><span className="focus-utility-pill-label max-w-36 truncate">{playing ? ambientMixLabel(mix, settings.ambientPresets) : 'Ambient sound'}</span></>}>
    <FocusSoundController canPlay={!blocked} blockedReason={blocked ?? undefined} currentMix={mix} isPlaying={playing}
      onChangeMix={resting ? timer.selectChillMix : timer.setCurrentMix}
      onTogglePlay={resting ? timer.toggleChillSound : timer.setSoundPlaying} preference={resting ? 'chill' : undefined} />
  </AnchoredToolPanel>;
}
