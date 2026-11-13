import { toast } from '@/lib/toast';
import { useState, useEffect, useRef, useCallback } from 'react';

export interface UseDraftJournalReturn {
  draft: string;
  setDraft: (text: string) => void;
  savingState: 'idle' | 'saving' | 'saved';
  clearDraft: () => void;
  hasDraft: boolean;
  /** True once `draft` reflects the storage value for the CURRENT uid/dateKey
   *  (i.e. it's safe to read `draft` for the active date). False for the one
   *  render where dateKey has changed but the async load hasn't landed yet. */
  isReady: boolean;
}

export function useDraftJournal(uid: string, dateKey?: string): UseDraftJournalReturn {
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

  // Scoping the key by date lets "today" and "yesterday" (late-night journaling)
  // keep independent drafts instead of clobbering one another.
  const storageKey = dateKey
    ? `lumina:${uid}:journal-draft:${dateKey}`
    : `lumina:${uid}:journal-draft`;

  const isReady = loadedKey === storageKey;

  // Load draft on mount/uid/dateKey change
  useEffect(() => {
    if (!uid) {
      setDraftState('');
      setHasDraft(false);
      setLoadedKey(storageKey);
      return;
    }
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        setDraftState(saved);
        setHasDraft(true);
      } else {
        setDraftState('');
        setHasDraft(false);
      }
    } catch {
      setDraftState('');
      setHasDraft(false);
    }
    setLoadedKey(storageKey);
  }, [uid, storageKey]);

  const clearDraft = useCallback(() => {
    pendingWriteRef.current = null;
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore
    }
    setDraftState('');
    setHasDraft(false);
    setSavingState('idle');
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    if (savedStateTimerRef.current) clearTimeout(savedStateTimerRef.current);
  }, [storageKey]);

  const setDraft = useCallback((text: string) => {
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
          localStorage.setItem(storageKey, text);
        } else {
          localStorage.removeItem(storageKey);
        }
        setSavingState('saved');
        
        if (savedStateTimerRef.current) clearTimeout(savedStateTimerRef.current);
        savedStateTimerRef.current = setTimeout(() => {
          setSavingState('idle');
        }, 2000);
      } catch {
        setSavingState('idle');
        toast.error('Draft could not be saved on this device. Copy your text before leaving.');
      }
    };
    pendingWriteRef.current = save;
    debounceTimerRef.current = setTimeout(save, 500);
  }, [uid, storageKey]);

  // Flush the exact old uid/date write before switching keys or leaving the page.
  useEffect(() => {
    const flush = () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      pendingWriteRef.current?.();
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      flush();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      if (savedStateTimerRef.current) clearTimeout(savedStateTimerRef.current);
    };
  }, [storageKey]);

  return {
    draft,
    setDraft,
    savingState,
    clearDraft,
    hasDraft,
    isReady,
  };
}
