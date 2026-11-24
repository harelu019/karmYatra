import { useEffect, useRef, useState } from 'react';
import { useSettings } from '@/context/SettingsContext';
import { canHandleFocusShortcut, openKeyboardOverlay, shortcutBinding, shortcutMatches, shortcutPermitted, useShortcutHints } from './useKeyboardShortcuts';
import { focusToolOwnsShortcut } from '@/utils/focusToolShortcuts';
import type { ToolPanelOpenRequest } from '@/components/ui/anchored-tool-panel';

export function useFocusToolShortcuts(immersive: boolean, actions: ReadonlyArray<{ id: string; focusSelector?: string }>) {
  const { settings } = useSettings();
  const showHints = useShortcutHints(settings);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [openRequest, requestOpen] = useState<ToolPanelOpenRequest>();
  const currentActions = useRef(actions);
  currentActions.current = actions;
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!settings.enableShortcuts || !canHandleFocusShortcut(event, immersive)) return;
      const trigger = triggerRef.current;
      const overlay = openKeyboardOverlay();
      if (!trigger || !focusToolOwnsShortcut({
        immersive,
        visible: trigger.getClientRects().length > 0 && !trigger.closest('[hidden], [inert], [aria-hidden="true"]'),
        inImmersion: Boolean(trigger.closest('[data-break-immersive-overlay]')),
        overlay: !overlay ? 'none' : overlay.hasAttribute('data-break-immersive-overlay') ? 'immersion' : 'other',
      })) return;
      const action = currentActions.current.find(item => {
        const binding = shortcutBinding(settings.keyboardBindings, item.id);
        return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event, binding);
      });
      if (!action) return;
      event.preventDefault();
      requestOpen(previous => ({
        token: (previous?.token ?? 0) + 1,
        focusSelector: action.focusSelector,
        restoreFocusTo: document.activeElement instanceof HTMLElement ? document.activeElement : trigger,
      }));
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [immersive, settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings]);
  const shortcuts = actions.map(action => shortcutBinding(settings.keyboardBindings, action.id))
    .filter(binding => shortcutPermitted(binding, settings.enableCharacterShortcuts));
  return { triggerRef, openRequest, shortcutLabel: showHints ? shortcuts.join(' · ') : undefined };
}
