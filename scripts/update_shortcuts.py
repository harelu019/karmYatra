with open("src/components/GlobalShortcuts.tsx") as f:
    code = f.read()

# Let's inspect GlobalShortcuts and update it
updated_code = """import * as React from 'react';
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
 * can navigate, and lives for the lifetime of the app.
 * Supports:
 * - g sequence navigation (g t, g h, g k, g s for settings, etc.)
 * - Shift+F: toggles Focus workspace. Pressing again returns back to previous route!
 * - ?: opens shortcuts help modal
 */
export function GlobalShortcuts() {
  const [location, navigate] = useLocation();
  const [helpOpen, setHelpOpen] = React.useState(false);
  const armedRef = React.useRef(false);
  const armedTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousRouteRef = React.useRef<string>('/');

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
      // Never hijack typing targets
      if (isTypingTarget(e.target)) {
        return;
      }

      // Check Shift+F toggle for Focus (Decision 2)
      if (e.key === 'F' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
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

      // Ignore if other modifiers are held
      if (e.metaKey || e.ctrlKey || e.altKey) {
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
  }, [helpOpen, location, navigate, disarm]);

  return <KeyboardShortcutsModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />;
}
"""

with open("src/components/GlobalShortcuts.tsx", "w") as f:
    f.write(updated_code)

print("Updated GlobalShortcuts.tsx")
