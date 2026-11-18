import { useCallback, useEffect, useRef, useState } from 'react';
import { useChillSessions } from './useChillSessions';
import { toast } from '@/lib/toast';
import { advanceUntrackedIdleSince } from '@/utils/untrackedIdleSince';
import { chillDeadline, configureChillAlert, finishChillRecord, readActiveChill, readChillPreferences, validChillDuration } from '@/utils/chillTime';
import type { ActiveChill, ChillAlertOptions, ChillOptions, ChillSession } from '@/types/chill';
import { decideChillStart } from '@/utils/chillStart';

const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const WINDOW_ID = newId();

export function useChillTimer(uid: string) {
  const { save } = useChillSessions();
  const key = `karmyatra:chill-active:${uid}`;
  const completedKey = `${key}:completed`;
  const alertKey = `${key}:alert-preferences`;
  const soundKey = `${key}:sound`;
  const read = (storageKey: string) => {
    try { return readActiveChill(localStorage.getItem(storageKey)); }
    catch { return null; }
  };
  const [chill, setChill] = useState(() => read(key));
  const [breakStartError, setBreakStartError] = useState<string | null>(null);
  const [completedChill, setCompletedChill] = useState(() => read(completedKey));
  const [chillPreferences, setChillPreferences] = useState(() => {
    try { return readChillPreferences(localStorage.getItem(alertKey)); }
    catch { return readChillPreferences(null); }
  });
  const preferencesRef = useRef(chillPreferences);
  const updateChillPreferences = (patch: Partial<ChillOptions>) => {
    const next = { ...preferencesRef.current, ...patch };
    try { localStorage.setItem(alertKey, JSON.stringify(next)); }
    catch {
      toast.error('Break preferences could not be saved on this device.', { id: 'chill-preferences-save' });
      return false;
    }
    preferencesRef.current = next;
    setChillPreferences(next);
    return true;
  };

  const [chillSound, setChillSound] = useState(() => {
    try { return localStorage.getItem(soundKey) ?? 'none'; }
    catch { return 'none'; }
  });
  const [chillSoundPlaying, setChillSoundPlaying] = useState(false);
  const [chillOwnedHere, setChillOwnedHere] = useState(false);
  const current = useRef(chill);
  const getChill = useCallback(() => {
    try { return readActiveChill(localStorage.getItem(key)); }
    catch { return current.current; }
  }, [key]);

  const getChillForAlarm = useCallback(() => {
    const active = getChill();
    if (active) return active;
    try { return readActiveChill(localStorage.getItem(completedKey)); }
    catch { return null; }
  }, [getChill, completedKey]);

  const pendingRatingKey = `karmyatra:chill-pending-rating:${uid}`;
  const [pendingRatingChill, setPendingRatingChill] = useState<ChillSession | null>(() => {
    try {
      const raw = localStorage.getItem(pendingRatingKey);
      return raw ? (JSON.parse(raw) as ChillSession) : null;
    } catch { return null; }
  });

  const setPendingRatingChillWithStorage = useCallback((session: ChillSession | null) => {
    setPendingRatingChill(session);
    try {
      if (session) localStorage.setItem(pendingRatingKey, JSON.stringify(session));
      else localStorage.removeItem(pendingRatingKey);
    } catch {}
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

  const stopChill = useCallback((now = Date.now(), expectedId?: string) => {
    const session = getChill();
    if (!session || (expectedId && session.id !== expectedId)) return true;
    try {
      const deadline = chillDeadline(session);
      const record = finishChillRecord(session, now);
      if (record) {
        save(record);
        setPendingRatingChillWithStorage(record);
      }
      if (deadline !== null && deadline <= now) {
        localStorage.setItem(completedKey, JSON.stringify(session));
        setCompletedChill(session);
      }
      advanceUntrackedIdleSince(uid, deadline === null ? now : Math.min(now, deadline), now);
      localStorage.removeItem(key);
      setCurrent(null);
      setChillSoundPlaying(false);
      setChillOwnedHere(false);
      setBreakStartError(null);
      return true;
    } catch {
      toast.error('Could not save Break time. Your timer is still available. Please try again.', { id: 'chill-save-error' });
      return false;
    }
  }, [uid, key, completedKey, save, getChill, setCurrent, setPendingRatingChillWithStorage]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) {
        const updated = readActiveChill(event.newValue);
        setCurrent(updated);
        if (!updated || !updated.id.startsWith(WINDOW_ID)) {
          setChillOwnedHere(false);
          setChillSoundPlaying(false);
        }
      }
      if (event.key === alertKey) {
        const updated = readChillPreferences(event.newValue);
        preferencesRef.current = updated;
        setChillPreferences(updated);
      }
      if (event.key === completedKey) setCompletedChill(readActiveChill(event.newValue));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key, alertKey, completedKey, setCurrent]);

  useEffect(() => {
    if (!chill) return;
    const deadline = chillDeadline(chill);
    if (deadline === null) return;
    const reconcile = () => {
      if (Date.now() >= deadline) stopChill(Date.now(), chill.id);
    };
    const timeout = window.setTimeout(reconcile, Math.max(0, deadline - Date.now()));
    window.addEventListener('focus', reconcile);
    document.addEventListener('visibilitychange', reconcile);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('focus', reconcile);
      document.removeEventListener('visibilitychange', reconcile);
    };
  }, [chill?.id, chill?.mode, chill?.startedAt, chill?.durationSeconds, stopChill]);

  const startChill = (options: ChillOptions, now: number) => {
    let decision = decideChillStart(uid, getChill(), options, now);
    if (decision.kind === 'finish-expired') {
      if (!stopChill(now, decision.session.id)) {
        setBreakStartError('The previous Break could not be saved. Retry before starting another Break.');
        return false;
      }
      decision = decideChillStart(uid, getChill(), options, now);
    }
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
      localStorage.setItem(key, JSON.stringify(session));
      localStorage.removeItem(completedKey);
    } catch {
      const error = 'Break could not start because the timer cannot be saved on this device.';
      setBreakStartError(error);
      toast.error(error);
      return false;
    }
    setCompletedChill(null);
    setBreakStartError(null);
    setCurrent(session);
    setChillOwnedHere(true);
    setChillSoundPlaying(chillSound !== 'none');
    advanceUntrackedIdleSince(uid, now, now);
    return true;
  };

  const updateChillAlerts = (patch: Partial<ChillAlertOptions>) => {
    if (patch.reminderSeconds !== undefined && !validChillDuration(patch.reminderSeconds)) return null;
    const session = getChill();
    if (!updateChillPreferences(patch)) return null;
    if (!session || (chillDeadline(session) ?? Infinity) <= Date.now()) return preferencesRef.current;
    const updated = configureChillAlert(session, patch, Date.now());
    try { localStorage.setItem(key, JSON.stringify(updated)); }
    catch {
      toast.error('Preferences saved. The current timer’s alert could not be updated.');
      return null;
    }
    setCurrent(updated);
    return updated;
  };

  const updateChillNotes = (notes: string) => {
    const session = getChill();
    if (!session) return;
    const updated = { ...session, notes };
    try {
      localStorage.setItem(key, JSON.stringify(updated));
      setCurrent(updated);
    } catch { toast.error('Could not save this note. Please try again.', { id: 'chill-note-error' }); }
  };

  const selectChillSound = (sound: string) => {
    setChillSound(sound);
    try { localStorage.setItem(soundKey, sound); } catch { /* Keep the sound selection for this window. */ }
  };

  const toggleChillSound = (playing: boolean) => {
    if (playing && !getChill()) return;
    setChillOwnedHere(playing);
    setChillSoundPlaying(playing);
  };

  return {
    chill,
    completedChill,
    breakStartError,
    setBreakStartError,
    chillPreferences,
    updateChillPreferences,
    getChill,
    getChillForAlarm,
    startChill,
    stopChill,
    updateChillAlerts,
    updateChillNotes,
    pendingRatingChill,
    setPendingRatingChill: setPendingRatingChillWithStorage,
    submitChillRating,
    skipChillRating,
    chillSound,
    chillSoundPlaying,
    chillOwnedHere,
    selectChillSound,
    toggleChillSound,
  };
}
