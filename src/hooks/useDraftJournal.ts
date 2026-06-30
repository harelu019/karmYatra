import { useState, useEffect, useRef, useCallback } from 'react';

export interface UseDraftJournalReturn {
  draft: string;
  setDraft: (text: string) => void;
  savingState: 'idle' | 'saving' | 'saved';
  clearDraft: () => void;
  hasDraft: boolean;
}

export function useDraftJournal(uid: string): UseDraftJournalReturn {
  const [draft, setDraftState] = useState<string>('');
  const [savingState, setSavingState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [hasDraft, setHasDraft] = useState<boolean>(false);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const savedStateTimerRef = useRef<NodeJS.Timeout | null>(null);

  const storageKey = `lumina:${uid}:journal-draft`;

  // Load draft on mount/uid change
  useEffect(() => {
    if (!uid) {
      setDraftState('');
      setHasDraft(false);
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
  };
}
