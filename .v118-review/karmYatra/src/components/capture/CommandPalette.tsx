import React, { useState, useEffect, useRef } from 'react';
import { useSettings } from '@/context/SettingsContext';
import { shortcutBinding, shortcutMatches, shortcutPermitted, openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';

export interface CommandPaletteProps {
  onOpenQuickAdd: (initialText?: string) => void;
  onStartDay?: () => void;
  onEndDay?: () => void;
}

const LazyCommandPaletteDialog = React.lazy(() =>
  import('./CommandPaletteDialog').then((module) => ({ default: module.CommandPaletteDialog }))
);

export function CommandPalette({ onOpenQuickAdd, onStartDay, onEndDay }: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const openRef = useRef(false);
  const { settings } = useSettings();

  const setPaletteOpen = (next: boolean) => {
    openRef.current = next;
    setOpen(next);
  };

  useEffect(() => {
    const show = (explicit?: HTMLElement) => {
      if (openRef.current) return;
      opener.current = explicit ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setPaletteOpen(true);
    };
    const onKey = (event: KeyboardEvent) => {
      const binding = shortcutBinding(settings.keyboardBindings, 'commandPalette');
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !settings.enableShortcuts ||
        !shortcutPermitted(binding, settings.enableCharacterShortcuts) ||
        !shortcutMatches(event, binding) ||
        (!openRef.current && openKeyboardOverlay())
      ) {
        return;
      }
      event.preventDefault();
      if (event.repeat) return;
      if (openRef.current) setPaletteOpen(false);
      else show();
    };
    const onOpen = (event: Event) => show((event as CustomEvent<HTMLElement>).detail);
    window.addEventListener('keydown', onKey);
    window.addEventListener('lumina_open_command_palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('lumina_open_command_palette', onOpen);
    };
  }, [settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings]);

  if (!open) return null;

  return (
    <React.Suspense fallback={null}>
      <LazyCommandPaletteDialog
        open={open}
        onOpenChange={setPaletteOpen}
        opener={opener}
        onOpenQuickAdd={onOpenQuickAdd}
        onStartDay={onStartDay}
        onEndDay={onEndDay}
      />
    </React.Suspense>
  );
}
