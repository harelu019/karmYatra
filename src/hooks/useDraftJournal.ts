import { deviceStateStorage, flushDeviceState } from '@/lib/storage/deviceState';
import { toast } from '@/lib/toast';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';

export interface UseDraftJournalReturn {
  draft: string;
  setDraft: (text: string) => void;
  savingState: 'idle' | 'saving' | 'saved';
  clearDraft: (expected?: string) => void;
  flushDraft: () => void;
  hasDraft: boolean;
  /** True once `draft` reflects the storage value for the CURRENT uid/dateKey
   *  (i.e. it's safe to read `draft` for the active date). False for the one
   *  render where dateKey has changed but the async load hasn't landed yet. */
  isReady: boolean;
}

export function useDraftJournal(uid: string, dateKey?: string): UseDraftJournalReturn {
  const currentDraft = useRef('');
  const source = useRef({});
  const [draft, setDraftState] = useState<string>('');
  const [savingState, setSavingState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [hasDraft, setHasDraft] = useState<boolean>(false);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const pendingWriteRef = useRef<(() => void) | null>(null);
  const savedStateTimerRef = useRef<NodeJS.Timeout | null>(null);
  // Tracks which storageKey `draft` currently corresponds to, so consumers
  // can tell "draft is for a stale key" apart from "draft is for this key
  // and it's genuinely empty" — both render as draft === ''.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  // Keep independent drafts for each activity date.
  const storageKey = dateKey
    ? `lumina:${uid}:journal-draft:${dateKey}`
    : `lumina:${uid}:journal-draft`;

  const activeKey = useRef(storageKey);
  activeKey.current = storageKey;
  const isReady = loadedKey === storageKey;

  // Load draft on mount/uid/dateKey change
  useEffect(() => {
    const read = () => {
      let saved = '';
      try { saved = uid ? deviceStateStorage.getItem(storageKey) ?? '' : ''; } catch { /* Storage is unavailable. */ }
      currentDraft.current = saved;
      setDraftState(saved);
      setHasDraft(Boolean(saved));
    };
    read();
    setLoadedKey(storageKey);
    const synchronize = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.key !== storageKey || detail.source === source.current) return;
      read();
    };
    const synchronizeStorage = (event: StorageEvent) => { if (event.key === storageKey && !pendingWriteRef.current) read(); };
    window.addEventListener('karmyatra:journal-draft-write', synchronize);
    window.addEventListener('storage', synchronizeStorage);
    return () => {
      window.removeEventListener('karmyatra:journal-draft-write', synchronize);
      window.removeEventListener('storage', synchronizeStorage);
    };
  }, [uid, storageKey]);

  const notifyDraftWrite = useCallback(() => {
    window.dispatchEvent(new CustomEvent('karmyatra:journal-draft-write', {
      detail: { key: storageKey, source: source.current },
    }));
  }, [storageKey]);

  const clearDraft = useCallback((expected?: string) => {
    if (expected !== undefined && currentDraft.current !== expected) return;
    try {
      if (expected !== undefined && deviceStateStorage.getItem(storageKey) !== expected) return;
      deviceStateStorage.removeItem(storageKey);
      notifyDraftWrite();
    } catch { /* Keep the in-memory state usable. */ }
    pendingWriteRef.current = null;
    currentDraft.current = '';
    setDraftState('');
    setHasDraft(false);
    setSavingState('idle');
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    if (savedStateTimerRef.current) clearTimeout(savedStateTimerRef.current);
  }, [storageKey, notifyDraftWrite]);

  const setDraft = useCallback((text: string) => {
    currentDraft.current = text;
    setDraftState(text);
    if (!uid) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    setSavingState('saving');
    setHasDraft(text.length > 0);

    const save = () => {
      pendingWriteRef.current = null;
      try {
        if (text.length > 0) {
          deviceStateStorage.setItem(storageKey, text);
        } else {
          deviceStateStorage.removeItem(storageKey);
        }
        notifyDraftWrite();
        void flushDeviceState(storageKey).then(() => {
          if (activeKey.current !== storageKey || currentDraft.current !== text) return;
          setSavingState('saved');
          if (savedStateTimerRef.current) clearTimeout(savedStateTimerRef.current);
          savedStateTimerRef.current = setTimeout(() => setSavingState('idle'), 2000);
        }, () => {
          if (activeKey.current === storageKey && currentDraft.current === text) setSavingState('idle');
          toast.error('Draft could not be saved durably on this device. Copy your text before leaving.');
        });
      } catch {
        setSavingState('idle');
        toast.error('Draft could not be saved on this device. Copy your text before leaving.');
      }
    };
    pendingWriteRef.current = save;
    debounceTimerRef.current = setTimeout(save, 500);
  }, [uid, storageKey, notifyDraftWrite]);

  const flushDraft = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    pendingWriteRef.current?.();
  }, []);

  // Flush the exact old uid/date write before switching keys or leaving the page.
  useEffect(() => {
    const flush = flushDraft;
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      flush();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      if (savedStateTimerRef.current) clearTimeout(savedStateTimerRef.current);
    };
  }, [storageKey, flushDraft]);

  return useMemo(() => ({
    draft,
    setDraft,
    savingState,
    clearDraft,
    flushDraft,
    hasDraft,
    isReady,
  }), [draft, setDraft, savingState, clearDraft, flushDraft, hasDraft, isReady]);
}
