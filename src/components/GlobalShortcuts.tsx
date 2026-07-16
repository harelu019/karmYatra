import * as React from 'react';
import { useLocation } from 'wouter';
import { KeyboardShortcutsModal } from '@/components/KeyboardShortcutsModal';
import {
  NAV_SHORTCUTS,
  OPEN_SHORTCUTS_EVENT,
  SEQUENCE_KEY,
  SEQUENCE_TIMEOUT_MS,
  isTypingTarget,
} from '@/hooks/useKeyboardShortcuts';

/**
 * App-wide keyboard shortcut handler. Mounted once inside the router so it
 * can navigate, and lives for the lifetime of the app. Renders nothing
 * visible itself besides the shortcuts help modal.
 */
export function GlobalShortcuts() {
  const [, navigate] = useLocation();
  const [helpOpen, setHelpOpen] = React.useState(false);
  const armedRef = React.useRef(false);
  const armedTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const disarm = React.useCallback(() => {
    armedRef.current = false;
    if (armedTimeoutRef.current) {
      clearTimeout(armedTimeoutRef.current);
      armedTimeoutRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    const openHandler = () => setHelpOpen(true);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, openHandler);
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, openHandler);
  }, []);

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Never hijack typing, and ignore anything with a modifier held so
      // browser/OS shortcuts (Cmd+K, Ctrl+F, etc.) stay untouched.
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      if (e.key === 'Escape') {
        if (helpOpen) setHelpOpen(false);
        disarm();
        return;
      }

      // Any other open dialog (PIN pad, editors, confirmation sheets, ...)
      // owns the keyboard while it's up — don't let "g" sequences or "?"
      // leak through and yank focus away from it.
      const otherDialogOpen =
        document.querySelector('[role="dialog"]:not([data-shortcuts-help])') != null;
      if (otherDialogOpen) {
        disarm();
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setHelpOpen((open) => !open);
        disarm();
        return;
      }

      if (armedRef.current) {
        const match = NAV_SHORTCUTS.find((s) => s.key === e.key.toLowerCase());
        disarm();
        if (match) {
          e.preventDefault();
          navigate(match.href);
        }
        return;
      }

      if (e.key.toLowerCase() === SEQUENCE_KEY) {
        armedRef.current = true;
        armedTimeoutRef.current = setTimeout(disarm, SEQUENCE_TIMEOUT_MS);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      disarm();
    };
  }, [helpOpen, navigate, disarm]);

  return <KeyboardShortcutsModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />;
}
