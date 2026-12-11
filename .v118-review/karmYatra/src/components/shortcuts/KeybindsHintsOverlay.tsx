import { memo, useMemo } from 'react';
import { FEATURES } from '@/lib/features';
import type { LuminaSettings } from '@/types/settings';
import { buildContextualHintsChart } from '@/utils/shortcutHintsChart';
import { KeybindsHintsHud } from './KeybindsHintsHud';

export interface KeybindsHintsOverlayProps {
  route: string;
  subTab?: string;
  hasFocusedItem: boolean;
  modifierLabel: string;
  bindings: LuminaSettings['keyboardBindings'];
  enableCharacterShortcuts: boolean;
  showMatrixTab: boolean;
  showTrophiesTab: boolean;
}

export const KeybindsHintsOverlay = memo(function KeybindsHintsOverlay({
  route,
  subTab,
  hasFocusedItem,
  modifierLabel,
  bindings,
  enableCharacterShortcuts,
  showMatrixTab,
  showTrophiesTab,
}: KeybindsHintsOverlayProps) {
  const groups = useMemo(
    () =>
      buildContextualHintsChart({
        route,
        subTab,
        hasFocusedItem,
        bindings,
        enableCharacterShortcuts,
        includeTaskBoards: FEATURES.taskBoards && showMatrixTab,
        includeTrophies: showTrophiesTab,
      }),
    [bindings, enableCharacterShortcuts, hasFocusedItem, route, showMatrixTab, showTrophiesTab, subTab],
  );

  return <KeybindsHintsHud groups={groups} modifierLabel={modifierLabel} />;
});
