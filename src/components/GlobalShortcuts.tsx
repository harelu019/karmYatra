import { useTasks } from '@/hooks/useTasks';
import { toast } from '@/lib/toast';
import * as React from 'react';
import { useLocation } from 'wouter';
import { KeyboardShortcutsModal } from '@/components/KeyboardShortcutsModal';
import { useSettings } from '@/context/SettingsContext';
import {
  NAV_SHORTCUTS,
  OPEN_SHORTCUTS_EVENT,
  SEQUENCE_KEY,
  SEQUENCE_TIMEOUT_MS,
  isTypingTarget,
  shortcutMatches,
  shortcutBinding,
} from '@/hooks/useKeyboardShortcuts';

/**
 * App-wide keyboard shortcut handler. Mounted once inside the router so it
 * can navigate, and lives for the lifetime of the app.
 * Supports:
 * - g sequence navigation (g t, g h, g k, g s for settings, etc.)
 * - Shift+F: toggles Focus workspace. Pressing again returns back to previous route!
 * - ?: opens shortcuts help modal
 */
export function GlobalShortcuts() {
  const [location, navigate] = useLocation();
  const { settings } = useSettings();
  const { undoLastTaskAction, redoLastTaskAction, canUndoTaskAction, canRedoTaskAction } = useTasks();
  const [helpOpen, setHelpOpen] = React.useState(false);
  const armedRef = React.useRef<string | null>(null);
  const armedTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousRouteRef = React.useRef<string>('/');

  const disarm = React.useCallback(() => {
    armedRef.current = null;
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
      if (!settings.enableShortcuts || e.defaultPrevented || e.isComposing) return;
      // Never hijack typing targets
      if (isTypingTarget(e.target)) {
        return;
      }

      // Check Shift+F toggle for Focus (Decision 2)
      const bindings = settings.keyboardBindings;
      const matches = (id: string) => shortcutMatches(e, shortcutBinding(bindings, id));
      if (matches('commandPalette')) { disarm(); return; }
      if (matches('focus')) {
        // Any open dialog owns the keyboard
        const otherDialogOpen =
          document.querySelector('[role="dialog"]:not([data-shortcuts-help])') != null;
        if (otherDialogOpen) return;

        e.preventDefault();
        disarm();

        if (location === '/focus') {
          // Return to previous route
          navigate(previousRouteRef.current || '/');
        } else {
          // Remember current route and jump to focus
          previousRouteRef.current = location;
          navigate('/focus');
        }
        return;
      }

      if (e.key === 'Escape') {
        if (helpOpen) setHelpOpen(false);
        disarm();
        return;
      }

      // Any other open dialog owns the keyboard
      const otherDialogOpen =
        document.querySelector('[role="dialog"]:not([data-shortcuts-help])') != null;
      if (otherDialogOpen) {
        disarm();
        return;
      }

      if (matches('task:undo') || matches('task:redo') || ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'y')) {
        const redo = !matches('task:undo');
        if (redo ? canRedoTaskAction : canUndoTaskAction) {
          e.preventDefault();
          void (redo ? redoLastTaskAction() : undoLastTaskAction()).catch((error) => toast.error(error instanceof Error ? error.message : 'Could not update task history'));
        }
        return;
      }

      if (matches('help')) {
        e.preventDefault();
        setHelpOpen((open) => !open);
        disarm();
        return;
      }

      if (matches('pomodoro') || matches('flow')) {
        e.preventDefault();
        const mode = matches('pomodoro') ? 'pomodoro' : 'flow';
        sessionStorage.setItem('lumina:pending-focus-mode', mode);
        navigate('/focus');
        window.dispatchEvent(new CustomEvent('lumina:focus-mode', { detail: mode }));
        return;
      }

      if (matches('quickAdd') && !armedRef.current) {
        e.preventDefault();
        window.dispatchEvent(new Event("lumina_open_quick_add"));
        return;
      }

      if (armedRef.current) {
        const prefix = armedRef.current;
        const match = NAV_SHORTCUTS.find((s) => {
          const [first, second] = shortcutBinding(bindings, `nav:${s.key}`).split(/\s+then\s+/i);
          return first.toLowerCase() === prefix && second && shortcutMatches(e, second);
        });
        disarm();
        if (match) {
          e.preventDefault();
          navigate(match.href);
        }
        return;
      }

      const prefix = NAV_SHORTCUTS.map((s) => shortcutBinding(bindings, `nav:${s.key}`).split(/\s+then\s+/i)[0]).find((key) => key && shortcutMatches(e, key));
      if (prefix) {
        e.preventDefault();
        armedRef.current = prefix.toLowerCase();
        armedTimeoutRef.current = setTimeout(disarm, settings.sequenceTimeoutMs || SEQUENCE_TIMEOUT_MS);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      disarm();
    };
  }, [helpOpen, location, navigate, disarm, settings, undoLastTaskAction, redoLastTaskAction, canUndoTaskAction, canRedoTaskAction]);

  return <KeyboardShortcutsModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />;
}
