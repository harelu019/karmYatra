import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { doc, getDoc, setDoc } from '@/lib/dataStore';
import { db } from '@/lib/firebase';

const CORE_WHY_STORAGE_PREFIX = 'karmyatra:core-why:v1:';
const CORE_WHY_EVENT = 'karmyatra:core-why-updated';

function readLocalCoreWhy(uid: string): string {
  try {
    return localStorage.getItem(`${CORE_WHY_STORAGE_PREFIX}${uid || 'device'}`) ?? '';
  } catch {
    return '';
  }
}

function writeLocalCoreWhy(uid: string, value: string): void {
  try {
    localStorage.setItem(`${CORE_WHY_STORAGE_PREFIX}${uid || 'device'}`, value);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function useCoreWhyNote() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const [coreWhyNote, setCoreWhyNote] = useState<string>(() => readLocalCoreWhy(uid));
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saveTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCoreWhyNote(readLocalCoreWhy(uid));
    if (!uid) return;

    let cancelled = false;
    const coachingRef = doc(db, 'users', uid, 'userSettings', 'analysisCoaching');
    getDoc(coachingRef)
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const remoteWhy = snap.data()?.coreWhyNote;
        if (typeof remoteWhy === 'string') {
          setCoreWhyNote(remoteWhy);
          writeLocalCoreWhy(uid, remoteWhy);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [uid]);

  useEffect(() => {
    const onExternalUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ uid: string; value: string }>).detail;
      if (detail && detail.uid === uid) {
        setCoreWhyNote(detail.value);
      }
    };
    window.addEventListener(CORE_WHY_EVENT, onExternalUpdate);
    return () => window.removeEventListener(CORE_WHY_EVENT, onExternalUpdate);
  }, [uid]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const persistToRemote = useCallback(
    async (value: string) => {
      if (!uid) return;
      setSaveState('saving');
      try {
        const coachingRef = doc(db, 'users', uid, 'userSettings', 'analysisCoaching');
        await setDoc(coachingRef, { coreWhyNote: value, updatedAt: new Date().toISOString() }, { merge: true });
        setSaveState('saved');
        if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = window.setTimeout(() => setSaveState('idle'), 1800);
      } catch {
        setSaveState('idle');
      }
    },
    [uid],
  );

  const updateCoreWhyNote = useCallback(
    (nextValue: string, options?: { immediate?: boolean }) => {
      setCoreWhyNote(nextValue);
      writeLocalCoreWhy(uid, nextValue);
      window.dispatchEvent(new CustomEvent(CORE_WHY_EVENT, { detail: { uid, value: nextValue } }));

      if (!uid) return;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      if (options?.immediate) {
        void persistToRemote(nextValue);
      } else {
        setSaveState('saving');
        saveTimerRef.current = window.setTimeout(() => {
          void persistToRemote(nextValue);
        }, 550);
      }
    },
    [uid, persistToRemote],
  );

  const appendCoreWhyLine = useCallback(
    async (line: string) => {
      const cleaned = line.trim();
      if (!cleaned) return;
      const existing = coreWhyNote.trim();
      const nextValue = existing ? `${existing}\n• ${cleaned}` : cleaned;
      setCoreWhyNote(nextValue);
      writeLocalCoreWhy(uid, nextValue);
      window.dispatchEvent(new CustomEvent(CORE_WHY_EVENT, { detail: { uid, value: nextValue } }));
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      await persistToRemote(nextValue);
    },
    [coreWhyNote, persistToRemote, uid],
  );

  return {
    coreWhyNote,
    saveState,
    updateCoreWhyNote,
    appendCoreWhyLine,
  };
}
