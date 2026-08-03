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

    debounceTimerRef.current = setTimeout(() => {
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
      }
    }, 3000);
  }, [uid, storageKey]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (savedStateTimerRef.current) clearTimeout(savedStateTimerRef.current);
    };
  }, []);

  return {
    draft,
    setDraft,
    savingState,
    clearDraft,
    hasDraft,
    isReady,
  };
}
