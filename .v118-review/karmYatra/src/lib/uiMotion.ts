import { prefersReducedMotion } from '@/lib/confetti';

// Seconds for Motion; matching CSS tokens live in styles/ui-system.css.
// Finite fades for presence, position-only layout for lists, and a brief height
// collapse when removing a row or closing a disclosure. No filters or shadows.
export const UI_DURATION = { fast: .14, standard: .2, expand: .22 } as const;
export const UI_EASE: [number, number, number, number] = [.2, .8, .2, 1];
export const UI_TRANSITION = { duration: UI_DURATION.standard, ease: UI_EASE };
export const UI_LAYOUT_TRANSITION = { ...UI_TRANSITION };

export function fadeMotion(reduced = prefersReducedMotion()) {
  return {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { ...UI_TRANSITION, duration: reduced ? 0 : UI_DURATION.standard },
  };
}

export function collapseMotion(reduced = prefersReducedMotion()) {
  return {
    initial: { height: 0, opacity: 0 },
    animate: { height: 'auto', opacity: 1 },
    exit: { height: 0, opacity: 0 },
    transition: { duration: reduced ? 0 : UI_DURATION.expand, ease: UI_EASE },
  };
}

export function listItemMotion(reduced = prefersReducedMotion()) {
  return {
    layout: reduced ? undefined : 'position' as const,
    initial: { opacity: 0 },
    animate: { opacity: 1, height: 'auto' },
    exit: { opacity: 0, height: 0, marginTop: 0, marginBottom: 0,
      paddingTop: 0, paddingBottom: 0, borderTopWidth: 0, borderBottomWidth: 0 },
    transition: { duration: reduced ? 0 : UI_DURATION.standard, ease: UI_EASE,
      layout: { ...UI_LAYOUT_TRANSITION, duration: reduced ? 0 : UI_DURATION.standard } },
    style: { overflow: 'hidden' as const },
  };
}

export function surfaceMotion(reduced = prefersReducedMotion()) {
  return {
    initial: { opacity: 0, y: reduced ? 0 : 4 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: reduced ? 0 : 4 },
    transition: { ...UI_TRANSITION, duration: reduced ? 0 : UI_DURATION.standard },
  };
}

/** Floating notification cards, reminders, and corner alerts share one calm lift. */
export function notificationMotion(reduced = prefersReducedMotion()) {
  return {
    initial: { opacity: 0, y: reduced ? 0 : 10, scale: reduced ? 1 : 0.97 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: reduced ? 0 : 8, scale: reduced ? 1 : 0.97 },
    transition: { duration: reduced ? 0 : UI_DURATION.expand, ease: UI_EASE },
  };
}

/** Inline status banners expand and collapse cleanly without snapping layout. */
export function bannerMotion(reduced = prefersReducedMotion()) {
  return {
    initial: { opacity: 0, height: 0, y: reduced ? 0 : -4 },
    animate: { opacity: 1, height: 'auto', y: 0 },
    exit: { opacity: 0, height: 0, y: reduced ? 0 : -4 },
    transition: { duration: reduced ? 0 : UI_DURATION.expand, ease: UI_EASE },
    style: { overflow: 'hidden' as const },
  };
}

/** Side panels share the sheet's short horizontal slide. */
export function sidePanelMotion(reduced = prefersReducedMotion()) {
  return {
    initial: { x: reduced ? 0 : '100%' },
    animate: { x: 0 },
    exit: { x: reduced ? 0 : '100%' },
    transition: { ...UI_TRANSITION, duration: reduced ? 0 : UI_DURATION.standard },
  };
}

