import { readStoredAmbientMix } from '@/lib/ambientMixer';
import { normalizeAmbientMix, type AmbientMix } from '@/lib/ambientSounds';
import { deviceStateStorage } from '@/lib/storage/deviceState';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useChillSessions } from './useChillSessions';
import { toast } from '@/lib/toast';
import { advanceUntrackedIdleSince } from '@/utils/untrackedIdleSince';
import { configureChillAlert, finishStoredChill, readActiveChill, readChillPreferences, validChillDuration } from '@/utils/chillTime';
import type { ActiveChill, ChillAlertOptions, ChillOptions, ChillSession } from '@/types/chill';
import { decideChillStart } from '@/utils/chillStart';
import { reportNonFatal } from '@/lib/diagnostics';
import { safeJsonParse } from '@/lib/safeJson';

const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const WINDOW_ID = newId();

export function useChillTimer(uid: string) {
  const { save } = useChillSessions();
  const key = `karmyatra:chill-active:${uid}`;
  const alertKey = `${key}:alert-preferences`;
  const liveWorkspace = useRef(true);
  useEffect(() => {
    liveWorkspace.current = true;
    return () => { liveWorkspace.current = false; };
  }, []);
  const withTimerOwnership = useCallback(<T,>(action: () => T): T | undefined | Promise<T | undefined> => {
    const run = () => liveWorkspace.current ? action() : undefined;
    return navigator.locks ? navigator.locks.request(key, run) : run();
  }, [key]);
  const soundKey = `${key}:sound`;
  const read = (storageKey: string) => {
    try { return readActiveChill(deviceStateStorage.getItem(storageKey)); }
    catch { return null; }
  };
  const [chill, setChill] = useState(() => read(key));
  const [breakStartError, setBreakStartError] = useState<string | null>(null);
  const [chillPreferences, setChillPreferences] = useState(() => {
    try { return readChillPreferences(deviceStateStorage.getItem(alertKey)); }
    catch { return readChillPreferences(null); }
  });
  const preferencesRef = useRef(chillPreferences);
  const updateChillPreferences = (patch: Partial<ChillOptions>) => {
    const next = { ...preferencesRef.current, ...patch };
    try { deviceStateStorage.setItem(alertKey, JSON.stringify(next)); }
    catch {
      toast.error('Break preferences could not be saved on this device.', { id: 'chill-preferences-save' });
      return false;
    }
    preferencesRef.current = next;
    setChillPreferences(next);
    return true;
  };

  const [chillMix, setChillMix] = useState<AmbientMix>(() => {
    try { return readStoredAmbientMix(deviceStateStorage.getItem(soundKey)); }
    catch { return []; }
  });
  const chillSound = chillMix.length ? 'mix' : 'none';
  const [chillSoundPlaying, setChillSoundPlaying] = useState(false);
  const [chillOwnedHere, setChillOwnedHere] = useState(false);
  const current = useRef(chill);
  const getChill = useCallback(() => {
    try { return readActiveChill(deviceStateStorage.getItem(key)); }
    catch { return current.current; }
  }, [key]);

  const pendingRatingKey = `karmyatra:chill-pending-rating:${uid}`;
  const [pendingRatingChill, setPendingRatingChill] = useState<ChillSession | null>(() => {
    try {
      const raw = deviceStateStorage.getItem(pendingRatingKey);
      return safeJsonParse<ChillSession | null>(raw, {
        fallback: null,
        validate: (value): value is ChillSession | null =>
          value === null || (typeof value === 'object' && !Array.isArray(value) && typeof (value as ChillSession).id === 'string'),
        scope: 'useChillTimer.pendingRating.read',
      });
    } catch (error) {
      reportNonFatal('useChillTimer.pendingRating.read', error);
      return null;
    }
  });

  const setPendingRatingChillWithStorage = useCallback((session: ChillSession | null) => {
    setPendingRatingChill(session);
    try {
      if (session) deviceStateStorage.setItem(pendingRatingKey, JSON.stringify(session));
      else deviceStateStorage.removeItem(pendingRatingKey);
    } catch (error) {
      reportNonFatal('useChillTimer.pendingRating.write', error);
    }
  }, [pendingRatingKey]);

  const submitChillRating = useCallback((rating?: number, note?: string) => {
    const session = pendingRatingChill;
    if (!session) return;
    const finalNote = note !== undefined && note.trim() !== '' ? note.trim() : session.notes;
    const updated: ChillSession = {
      ...session,
      rating,
      ratingNote: note ? note.trim() : session.ratingNote,
      notes: finalNote,
    };
    save(updated);
    setPendingRatingChillWithStorage(null);
    toast.success('Break session saved');
  }, [pendingRatingChill, save, setPendingRatingChillWithStorage]);

  const skipChillRating = useCallback(() => {
    setPendingRatingChillWithStorage(null);
  }, [setPendingRatingChillWithStorage]);

  const setCurrent = useCallback((value: ActiveChill | null) => {
    current.current = value;
    setChill(value);
  }, []);

  const stopChill = useCallback(async (now = Date.now(), expectedId = getChill()?.id) => {
    if (!expectedId) return true;
    const finish = () => {
      const record = finishStoredChill(deviceStateStorage, key, now, save, expectedId);
      if (record === undefined) return;
      if (record) setPendingRatingChillWithStorage(record);
      advanceUntrackedIdleSince(uid, now, Date.now());
      setCurrent(null);
      setChillSoundPlaying(false);
      setChillOwnedHere(false);
      setBreakStartError(null);
    };
    try {
      // Tabs share the timer key. Only the first stop holding this lock can
      // finalize it. The stable record ID also deduplicates older WebViews.
      await withTimerOwnership(finish);
      return true;
    } catch {
      toast.error('Could not save Break time. Your timer is still available. Please try again.', { id: 'chill-save-error' });
      return false;
    }
  }, [uid, key, save, getChill, setCurrent, setPendingRatingChillWithStorage, withTimerOwnership]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) {
        const updated = getChill();
        setCurrent(updated);
        if (!updated || !updated.id.startsWith(WINDOW_ID)) {
          setChillOwnedHere(false);
          setChillSoundPlaying(false);
        }
      }
      if (event.key === soundKey) setChillMix(readStoredAmbientMix(event.newValue));
      if (event.key === alertKey) {
        const updated = readChillPreferences(event.newValue);
        preferencesRef.current = updated;
        setChillPreferences(updated);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key, alertKey, soundKey, getChill, setCurrent]);

  const startChill = (options: ChillOptions, now: number) => {
    const decision = decideChillStart(uid, getChill(), options);
    if (decision.kind === 'recover') setCurrent(decision.session);
    if (decision.kind !== 'start') {
      if ('error' in decision) {
        setBreakStartError(decision.error);
        toast.warning(decision.error, { id: 'break-start-blocked' });
      }
      return false;
    }
    const session: ActiveChill = { ...options, id: `${WINDOW_ID}_${newId()}`, startedAt: now, notes: '' };
    try {
      deviceStateStorage.setItem(key, JSON.stringify(session));
    } catch {
      const error = 'Break could not start because the timer cannot be saved on this device.';
      setBreakStartError(error);
      toast.error(error);
      return false;
    }
    setBreakStartError(null);
    setCurrent(session);
    setChillOwnedHere(true);
    setChillSoundPlaying(chillSound !== 'none');
    advanceUntrackedIdleSince(uid, now, now);
    return true;
  };

  const updateChillAlerts = (patch: Partial<ChillAlertOptions>) => {
    if (patch.reminderSeconds !== undefined && !validChillDuration(patch.reminderSeconds)) return null;
    const id = getChill()?.id;
    return withTimerOwnership(() => {
      const session = getChill();
      if (session?.id !== id || !updateChillPreferences(patch)) return null;
      if (!session) return preferencesRef.current;
      const updated = configureChillAlert(session, patch, Date.now());
      try { deviceStateStorage.setItem(key, JSON.stringify(updated)); }
      catch {
        toast.error('Preferences saved. The current timer’s alert could not be updated.');
        return null;
      }
      setCurrent(updated);
      return updated;
    });
  };

  const updateChillNotes = (notes: string) => {
    const id = getChill()?.id;
    if (!id) return;
    const failed = () => toast.error('Could not save this note. Please try again.', { id: 'chill-note-error' });
    try {
      void Promise.resolve(withTimerOwnership(() => {
        const session = getChill();
        if (session?.id !== id) return;
        const updated = { ...session, notes };
        deviceStateStorage.setItem(key, JSON.stringify(updated));
        setCurrent(updated);
      })).catch(failed);
    } catch { failed(); }
  };

  const selectChillMix = (layers: AmbientMix, _selection?: string, persist = true) => {
    const mix = normalizeAmbientMix(layers);
    try { if (persist) deviceStateStorage.setItem(soundKey, JSON.stringify(mix)); }
    catch { toast.error('The Break mix could not be saved on this device.'); }
    setChillMix(mix);
  };
  const selectChillSound = (sound: string) => selectChillMix(readStoredAmbientMix(sound));

  const toggleChillSound = (playing: boolean) => {
    if (playing && !getChill()) return;
    setChillOwnedHere(playing);
    setChillSoundPlaying(playing);
  };

  return {
    chill,
    withTimerOwnership,
    breakStartError,
    setBreakStartError,
    chillPreferences,
    updateChillPreferences,
    getChill,
    startChill,
    stopChill,
    updateChillAlerts,
    updateChillNotes,
    pendingRatingChill,
    setPendingRatingChill: setPendingRatingChillWithStorage,
    submitChillRating,
    skipChillRating,
    chillSound,
    chillMix,
    chillSoundPlaying,
    chillOwnedHere,
    selectChillSound,
    selectChillMix,
    toggleChillSound,
  };
}
