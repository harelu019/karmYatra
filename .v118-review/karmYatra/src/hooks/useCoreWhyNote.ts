import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { doc, getDoc, setDoc } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { toast } from '@/lib/toast';
import { createCoreWhySync } from '@/utils/coreWhySync';

const CORE_WHY_EVENT = 'karmyatra:core-why-updated';

export function useCoreWhyNote() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const [note, setNote] = useState<{ uid: string; value: string } | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const instanceKey = useMemo(() => Math.random().toString(36), []);
  const sync = useMemo(() => createCoreWhySync(uid, {
    storage: () => localStorage,
    load: async () => {
      const snapshot = await getDoc(doc(db, 'users', uid, 'userSettings', 'analysisCoaching'));
      const value = snapshot.data()?.coreWhyNote;
      return typeof value === 'string' ? value : null;
    },
    persist: value => setDoc(doc(db, 'users', uid, 'userSettings', 'analysisCoaching'), {
      coreWhyNote: value, updatedAt: new Date().toISOString(),
    }, { merge: true }),
    onChange: (value, local) => {
      setNote({ uid, value });
      if (local) window.dispatchEvent(new CustomEvent(CORE_WHY_EVENT, { detail: { uid, source: instanceKey } }));
    },
    onState: setSaveState,
    onError: () => toast.error('Your core why is kept on this device, but could not sync. Reopen this screen to retry.'),
  }), [uid, instanceKey]);

  useEffect(() => {
    setSaveState('idle');
    void sync.start();
    const onExternalUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ uid: string; source: string }>).detail;
      if (detail?.uid === uid && detail.source !== instanceKey) sync.receive();
    };
    const flush = () => { void sync.flush(); };
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener(CORE_WHY_EVENT, onExternalUpdate);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener(CORE_WHY_EVENT, onExternalUpdate);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hide);
      sync.stop();
    };
  }, [uid, sync, instanceKey]);

  const updateCoreWhyNote = useCallback((value: string, options?: { immediate?: boolean }) => {
    void sync.edit(value, options?.immediate);
  }, [sync]);
  const appendCoreWhyLine = useCallback(async (line: string) => {
    const cleaned = line.trim();
    if (!cleaned) return;
    const existing = sync.value.trim();
    await sync.edit(existing ? `${existing}\n• ${cleaned}` : cleaned, true);
  }, [sync]);

  return { coreWhyNote: note?.uid === uid ? note.value : sync.value, saveState, updateCoreWhyNote, appendCoreWhyLine };
}
