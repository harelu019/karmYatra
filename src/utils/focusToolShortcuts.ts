/** Hidden page tools must yield to immersion; nested dialogs own their keys. */
export function focusToolOwnsShortcut({ immersive, visible, inImmersion, overlay }: {
  immersive: boolean;
  visible: boolean;
  inImmersion: boolean;
  overlay: 'none' | 'immersion' | 'other';
}): boolean {
  return visible && (immersive ? inImmersion && overlay === 'immersion' : !inImmersion && overlay === 'none');
}
