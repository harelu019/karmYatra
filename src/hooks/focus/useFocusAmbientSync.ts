// Coordinates user-started ambient audio playback with Focus/Break timer phases.
// Saved ambient preferences never auto-start audio on launch.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ambientMixForSelection,
  ambientSelectionForMix,
  focusAmbientPlaybackBlock,
} from '@/lib/ambientMixer';
import { normalizeAmbientMix, type AmbientMix } from '@/lib/ambientSounds';
import type { ActiveChill } from '@/types/chill';
import type { ActiveFocusSession } from '@/types/focus';
import type { LuminaSettings } from '@/types/settings';
import { focusAudio } from '@/utils/focusSound';
import { shouldAutoStartAmbientInFocus } from '@/utils/focusTimerRules';

export interface UseFocusAmbientSyncOptions {
  activeSession: ActiveFocusSession | null;
  settings: LuminaSettings;
  updateSettings: (partial: Partial<LuminaSettings>) => Promise<void>;
  chill: ActiveChill | null;
  chillSound: string;
  chillMix: AmbientMix;
  chillSoundPlaying: boolean;
  chillOwnedHere: boolean;
  toggleChillSound: (playing: boolean) => void;
}

export function useFocusAmbientSync({
  activeSession,
  settings,
  updateSettings,
  chill,
  chillSound,
  chillMix,
  chillSoundPlaying,
  chillOwnedHere,
  toggleChillSound,
}: UseFocusAmbientSyncOptions) {
  const [soundPlaying, setSoundPlaying] = useState(false);
  const ambientMutedRef = useRef(false);
  const userStartedAudioThisRunRef = useRef(false);

  const currentMix = useMemo<AmbientMix>(
    () => ambientMixForSelection(settings.soundDefault, settings.ambientMix, settings.ambientPresets),
    [settings.ambientMix, settings.ambientPresets, settings.soundDefault],
  );
  const currentSound = settings.soundDefault;

  const sessionStatus = activeSession?.status ?? null;
  const sessionPhase = activeSession?.phase ?? null;
  const activeMix = chill ? chillMix : currentMix;
  const playbackVolume = settings.soundVolume;
  const playbackEnabled = settings.soundEnabled;

  // Keep latest values accessible to user-triggered callbacks without rebuilding them on every tick.
  const latestRef = useRef({
    activeSession,
    settings,
    updateSettings,
    chill,
    chillSound,
    chillSoundPlaying,
    toggleChillSound,
    currentMix,
    currentSound,
    soundPlaying,
  });
  latestRef.current = {
    activeSession,
    settings,
    updateSettings,
    chill,
    chillSound,
    chillSoundPlaying,
    toggleChillSound,
    currentMix,
    currentSound,
    soundPlaying,
  };

  // Clear the per-run opt-in once a focus session returns to idle or is cleared.
  useEffect(() => {
    if (!sessionStatus || sessionStatus === 'idle') {
      userStartedAudioThisRunRef.current = false;
    }
  }, [sessionStatus]);

  // Adjust live playback volume without restarting or tearing down the playing mix.
  useEffect(() => {
    focusAudio.setVolume(playbackVolume);
  }, [playbackVolume]);

  // Drive the single ambient audio engine from the active session/break state.
  useEffect(() => {
    if (chill) {
      if (!playbackEnabled || !chillOwnedHere || !chillSoundPlaying || !activeMix.length) {
        focusAudio.stop();
        return;
      }
      void focusAudio.playMix(activeMix, playbackVolume);
      return;
    }

    const blockReason = focusAmbientPlaybackBlock(
      sessionStatus && sessionPhase ? { status: sessionStatus, phase: sessionPhase } : null,
      {
        soundEnabled: playbackEnabled,
        playAmbientOnlyInSession: settings.playAmbientOnlyInSession,
        soundFollowsTimer: settings.soundFollowsTimer,
      },
      false,
    );

    if (blockReason) {
      if (soundPlaying) setSoundPlaying(false);
      focusAudio.stop();
      return;
    }

    if (
      !soundPlaying &&
      shouldAutoStartAmbientInFocus(
        currentSound,
        playbackEnabled,
        ambientMutedRef.current,
        sessionStatus && sessionPhase ? { status: sessionStatus, phase: sessionPhase } : null,
        userStartedAudioThisRunRef.current,
      )
    ) {
      setSoundPlaying(true);
      return;
    }

    if (soundPlaying && activeMix.length > 0) {
      void focusAudio.playMix(activeMix, playbackVolume);
    } else {
      focusAudio.stop();
    }
  }, [
    activeMix,
    chill,
    chillOwnedHere,
    chillSoundPlaying,
    currentSound,
    playbackEnabled,
    playbackVolume,
    sessionPhase,
    sessionStatus,
    settings.playAmbientOnlyInSession,
    settings.soundFollowsTimer,
    soundPlaying,
  ]);

  useEffect(() => {
    return () => {
      focusAudio.stop();
    };
  }, []);

  const activateSessionAmbientFromGesture = useCallback(() => {
    userStartedAudioThisRunRef.current = true;
    void focusAudio.resumeFromUserGesture();
  }, []);

  const setCurrentMixFromUser = useCallback((mix: AmbientMix) => {
    const normalized = normalizeAmbientMix(mix);
    const { settings: currentSettings, updateSettings: patchSettings } = latestRef.current;
    const selection = ambientSelectionForMix(normalized, currentSettings.ambientPresets, currentSettings.soundDefault);
    void patchSettings({
      ambientMix: normalized,
      soundDefault: selection,
    });
  }, []);

  const setCurrentSoundFromUser = useCallback((sound: string) => {
    const { settings: currentSettings, updateSettings: patchSettings } = latestRef.current;
    const nextMix = ambientMixForSelection(sound, currentSettings.ambientMix, currentSettings.ambientPresets);
    if (sound === 'none') {
      ambientMutedRef.current = true;
      setSoundPlaying(false);
    } else {
      ambientMutedRef.current = false;
    }
    void patchSettings({
      soundDefault: sound,
      ambientMix: nextMix,
    });
  }, []);

  const setSoundPlayingFromUser = useCallback((playing: boolean) => {
    const { activeSession: session, settings: currentSettings, chill: activeChill } = latestRef.current;
    if (playing) {
      const block = focusAmbientPlaybackBlock(
        session ? { status: session.status, phase: session.phase } : null,
        currentSettings,
        Boolean(activeChill),
      );
      if (block) return;
      ambientMutedRef.current = false;
      userStartedAudioThisRunRef.current = true;
      void focusAudio.resumeFromUserGesture();
    } else {
      ambientMutedRef.current = true;
    }
    setSoundPlaying(playing);
  }, []);

  return {
    currentMix,
    currentSound,
    soundPlaying,
    setSoundPlaying,
    ambientMutedRef,
    setCurrentMixFromUser,
    setCurrentSoundFromUser,
    setSoundPlayingFromUser,
    activateSessionAmbientFromGesture,
  };
}
